import { NextResponse } from 'next/server';
import { plaidClient } from '@/lib/plaid';
import { getServiceSupabase } from '@/lib/supabase-admin';
import { decryptToken } from '@/lib/crypto';
import { syncAccountsForItem } from '@/lib/plaid/sync-accounts';
import { classifyPlaidTransaction, toCategoryString } from '@/lib/plaid/classify';
import {
  claimWebhookDeliveryDurable,
  getWebhookIdempotencyKey,
  verifyPlaidWebhook,
  WebhookVerificationError,
} from '@/lib/plaid/verify-webhook';
import {
  classifyPlaidItemError,
  stampPlaidItemHealth,
  webhookCodeToItemStatus,
} from '@/lib/plaid/item-health';

export async function POST(req: Request) {
  // 1. Raw body first — SHA-256 must match Plaid's exact bytes (whitespace-sensitive).
  const rawBody = await req.text();

  let requestBodySha256: string;
  try {
    ({ requestBodySha256 } = await verifyPlaidWebhook(rawBody, req.headers));
  } catch (err: unknown) {
    const message = err instanceof WebhookVerificationError ? err.message : 'Invalid webhook signature';
    console.warn(`[Plaid Webhook] Verification failed: ${message}`);
    // Do not ACK forged / invalid requests — Plaid retries only help real deliveries.
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  const idempotencyKey = getWebhookIdempotencyKey(rawBody, requestBodySha256);

  let payload: {
    webhook_type?: string;
    webhook_code?: string;
    item_id?: string;
    error?: { error_code?: string };
  };
  try {
    payload = JSON.parse(rawBody) as typeof payload;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const claimed = await claimWebhookDeliveryDurable(idempotencyKey, {
    itemId: payload.item_id,
    webhookType: payload.webhook_type,
    webhookCode: payload.webhook_code,
  });
  if (!claimed) {
    console.log('[Plaid Webhook] Duplicate delivery — ACK without re-sync');
    return NextResponse.json({ status: 'ACKNOWLEDGED', duplicate: true });
  }

  try {
    const { webhook_type, webhook_code, item_id } = payload;

    if (!item_id) {
      return NextResponse.json({ status: 'ACKNOWLEDGED' });
    }

    console.log(`[Plaid Webhook] Ingested: type=${webhook_type}, code=${webhook_code}, item_id=${item_id}`);

    const itemStatus = webhookCodeToItemStatus(webhook_type, webhook_code);
    if (itemStatus) {
      const supabase = getServiceSupabase();
      const { data: item } = await supabase
        .from('plaid_items')
        .select('item_id, user_id')
        .eq('item_id', item_id)
        .maybeSingle();
      if (item?.user_id) {
        const errorCode =
          webhook_code === 'ERROR'
            ? (payload.error?.error_code ?? 'ITEM_ERROR')
            : webhook_code || null;
        await stampPlaidItemHealth(supabase, item.item_id, item.user_id, {
          item_status:
            webhook_code === 'ERROR' ? classifyPlaidItemError(errorCode) : itemStatus,
          last_error_code: itemStatus === 'healthy' ? null : errorCode,
          last_error_message:
            itemStatus === 'healthy' ? null : `Plaid webhook ${webhook_code || 'ITEM'}`,
          ...(itemStatus === 'healthy' ? { last_synced_at: new Date().toISOString() } : {}),
        });
      }
    }

    // Sync only — no Gemini / AI triage here (batch cron later).
    if (
      webhook_type === 'TRANSACTIONS' &&
      (webhook_code === 'SYNC_UPDATES_AVAILABLE' || webhook_code === 'DEFAULT_UPDATE')
    ) {
      const supabase = getServiceSupabase();

      const { data: item, error: itemError } = await supabase
        .from('plaid_items')
        .select('item_id, user_id, access_token, next_cursor')
        .eq('item_id', item_id)
        .single();

      if (itemError || !item?.user_id) {
        console.warn(`[Plaid Webhook] Item not found: ${item_id}`);
        return NextResponse.json({ message: 'Item not registered' }, { status: 404 });
      }

      const accessToken = decryptToken(item.access_token);
      let cursor = item.next_cursor || undefined;
      let hasMore = true;

      try {
        await syncAccountsForItem({ accessToken, userId: item.user_id });
      } catch (balErr: unknown) {
        console.warn(
          `[Plaid Webhook] Balance update failed:`,
          balErr instanceof Error ? balErr.message : balErr
        );
      }

      while (hasMore) {
        const syncRes = await plaidClient.transactionsSync({
          access_token: accessToken,
          cursor: cursor,
          count: 100,
        });

        const data = syncRes.data;
        hasMore = data.has_more;
        cursor = data.next_cursor;

        // Same pending→posted hygiene as /api/plaid/sync-transactions.
        const pendingIdsToDrop: string[] = [];
        const toUpsert = [...data.added, ...data.modified].map((tx) => {
          const classified = classifyPlaidTransaction(tx);
          const pendingParentId =
            !tx.pending && tx.pending_transaction_id ? tx.pending_transaction_id : null;
          if (pendingParentId) pendingIdsToDrop.push(pendingParentId);
          return {
            user_id: item.user_id,
            plaid_transaction_id: tx.transaction_id,
            account_id: tx.account_id,
            name: tx.name,
            merchant_name: tx.merchant_name || null,
            amount: tx.amount,
            date: tx.date,
            category: toCategoryString(tx),
            pending: tx.pending,
            pending_transaction_id: pendingParentId,
            is_internal_transfer: classified.is_internal_transfer,
            transaction_intent: classified.transaction_intent,
          };
        });

        if (toUpsert.length > 0) {
          await supabase.from('transactions').upsert(toUpsert, { onConflict: 'plaid_transaction_id' });
        }

        if (pendingIdsToDrop.length > 0) {
          await supabase
            .from('transactions')
            .delete()
            .in('plaid_transaction_id', pendingIdsToDrop)
            .eq('user_id', item.user_id)
            .eq('pending', true);
        }

        if (data.removed.length > 0) {
          const removedIds = data.removed.map((r) => r.transaction_id);
          await supabase
            .from('transactions')
            .delete()
            .in('plaid_transaction_id', removedIds)
            .eq('user_id', item.user_id);
        }
      }

      await supabase
        .from('plaid_items')
        .update({
          next_cursor: cursor,
          updated_at: new Date().toISOString(),
        })
        .eq('item_id', item_id)
        .eq('user_id', item.user_id);

      await stampPlaidItemHealth(supabase, item_id, item.user_id, {
        item_status: 'healthy',
        last_synced_at: new Date().toISOString(),
        last_error_code: null,
        last_error_message: null,
      });

      console.log(`[Plaid Webhook] Sync complete for item: ${item_id}`);
    }

    return NextResponse.json({ status: 'ACKNOWLEDGED' });
  } catch (err: unknown) {
    // Post-verify transient failures: ACK so Plaid can retry a valid delivery.
    console.error('[Plaid Webhook Error]:', err instanceof Error ? err.message : err);
    return NextResponse.json({ status: 'ACKNOWLEDGED' });
  }
}
