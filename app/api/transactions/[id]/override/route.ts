import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/require-user';
import { requireActiveSubscription } from '@/lib/auth/require-entitlement';
import { ApiError, readJsonBody, toErrorResponse } from '@/lib/http/api-error';
import { getServiceSupabase } from '@/lib/supabase-admin';
import type { OverrideReason, TransactionIntent } from '@/lib/analytics/intent';
import {
  categoryCodeForBucket,
  isCustomSpendCategory,
  isKnownBucketId,
  normalizeBucketId,
  type CategoryBucketId,
} from '@/lib/analytics/category-buckets';
import { isP2PName, merchantNetKey } from '@/lib/analytics/merchants';

const INTENTS = new Set<TransactionIntent>(['survival', 'creep', 'offense', 'transfer']);
const REASONS = new Set<OverrideReason>(['one_off', 'gift', 'reimbursed', 'business', 'miscategorized']);

interface OverrideBody {
  user_intent_override?: TransactionIntent | null;
  user_category_override?: string | null;
  user_spend_category?: string | null;
  category_bucket?: CategoryBucketId | string | null;
  exclude_from_burn?: boolean;
  override_reason?: OverrideReason | null;
  override_note?: string | null;
  reimbursement_tx_id?: string | null;
  reimbursement_amount?: number | null;
  learn_rule?: boolean;
  match_kind?: 'merchant' | 'person';
  applies_to_categories?: string[];
  custom_category_label?: string | null;
  clear?: boolean;
}

function missingRelation(message: string | undefined): boolean {
  return /does not exist|schema cache|could not find|user_spend_category/i.test(message || '');
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    await requireActiveSubscription(user);
    const { id } = await context.params;
    if (!id) throw ApiError.badRequest('Transaction id is required.');

    const body = await readJsonBody<OverrideBody>(request);
    const supabase = getServiceSupabase();

    const { data: existing, error: lookupError } = await supabase
      .from('transactions')
      .select('id, user_id, amount, date, name, merchant_name')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (lookupError) throw lookupError;
    if (!existing) throw ApiError.notFound('Transaction not found.');

    if (body.clear) {
      const { error } = await supabase
        .from('transactions')
        .update({
          user_intent_override: null,
          user_category_override: null,
          user_spend_category: null,
          exclude_from_burn: false,
          override_reason: null,
          override_note: null,
          reimbursement_tx_id: null,
        })
        .eq('id', id)
        .eq('user_id', user.id);
      if (error && missingRelation(error.message)) {
        const fallback = await supabase
          .from('transactions')
          .update({
            user_intent_override: null,
            user_category_override: null,
            exclude_from_burn: false,
            override_reason: null,
            override_note: null,
            reimbursement_tx_id: null,
          })
          .eq('id', id)
          .eq('user_id', user.id);
        if (fallback.error) throw fallback.error;
      } else if (error) {
        throw error;
      }

      await supabase
        .from('transaction_reimbursements')
        .delete()
        .eq('user_id', user.id)
        .eq('outflow_tx_id', id);

      return NextResponse.json({ status: 'SUCCESS', cleared: true });
    }

    const patch: Record<string, unknown> = {};

    if (body.user_intent_override !== undefined) {
      if (body.user_intent_override !== null && !INTENTS.has(body.user_intent_override)) {
        throw ApiError.badRequest('Invalid user_intent_override.');
      }
      patch.user_intent_override = body.user_intent_override;
    }

    let spendCategory: string | null | undefined = body.user_spend_category;
    if (body.custom_category_label) {
      const label = body.custom_category_label.trim().slice(0, 40);
      if (!label) throw ApiError.badRequest('Custom category label is required.');
      spendCategory = `custom:${label}`;
    }

    if (body.category_bucket !== undefined) {
      if (body.category_bucket === null) {
        spendCategory = null;
        patch.user_category_override = null;
      } else if (!isKnownBucketId(String(body.category_bucket)) && !isCustomSpendCategory(String(body.category_bucket))) {
        throw ApiError.badRequest('Invalid category_bucket.');
      } else {
        spendCategory = normalizeBucketId(String(body.category_bucket)) || String(body.category_bucket);
        const bucket = normalizeBucketId(String(spendCategory));
        if (bucket) patch.user_category_override = categoryCodeForBucket(bucket);
        if (body.override_reason === undefined) {
          patch.override_reason = 'miscategorized';
        }
      }
    } else if (body.user_category_override !== undefined) {
      if (
        body.user_category_override !== null &&
        typeof body.user_category_override === 'string' &&
        body.user_category_override.length > 120
      ) {
        throw ApiError.badRequest('user_category_override too long.');
      }
      patch.user_category_override = body.user_category_override;
    }

    if (spendCategory !== undefined) {
      if (spendCategory !== null && spendCategory.length > 80) {
        throw ApiError.badRequest('user_spend_category too long.');
      }
      patch.user_spend_category = spendCategory;
    }

    if (body.override_reason !== undefined) {
      if (body.override_reason !== null && !REASONS.has(body.override_reason)) {
        throw ApiError.badRequest('Invalid override_reason.');
      }
      patch.override_reason = body.override_reason;
    }

    if (body.override_note !== undefined) {
      patch.override_note = body.override_note;
    }

    const linkingPartial =
      typeof body.reimbursement_tx_id === 'string' &&
      Boolean(body.reimbursement_tx_id) &&
      body.exclude_from_burn !== true;

    if (body.reimbursement_tx_id !== undefined) {
      patch.reimbursement_tx_id = body.reimbursement_tx_id;
    }

    const reason = (body.override_reason ?? undefined) as OverrideReason | null | undefined;
    if (body.exclude_from_burn !== undefined) {
      patch.exclude_from_burn = Boolean(body.exclude_from_burn);
    } else if (reason === 'one_off' || reason === 'gift' || reason === 'business') {
      patch.exclude_from_burn = true;
    } else if (reason === 'reimbursed' && !linkingPartial && body.reimbursement_amount == null) {
      patch.exclude_from_burn = true;
    }

    if (
      body.user_intent_override === undefined &&
      (reason === 'business' || (reason === 'reimbursed' && patch.exclude_from_burn === true))
    ) {
      patch.user_intent_override = 'transfer';
    }

    if (linkingPartial) {
      patch.exclude_from_burn = false;
      patch.override_reason = body.override_reason || 'reimbursed';
      if (body.user_intent_override === undefined) {
        patch.user_intent_override = null;
      }
    }

    if (Object.keys(patch).length === 0 && !body.learn_rule && !body.reimbursement_tx_id) {
      throw ApiError.badRequest('No override fields provided.');
    }

    if (typeof patch.reimbursement_tx_id === 'string' && patch.reimbursement_tx_id) {
      const { data: inflow, error: inflowError } = await supabase
        .from('transactions')
        .select('id, amount, user_id')
        .eq('id', patch.reimbursement_tx_id)
        .eq('user_id', user.id)
        .maybeSingle();
      if (inflowError) throw inflowError;
      if (!inflow) throw ApiError.badRequest('Reimbursement transaction not found.');
      if (Number(inflow.amount) >= 0) {
        throw ApiError.badRequest('Reimbursement link must point to an inflow (negative amount).');
      }

      const outflowAmt = Math.abs(Number(existing.amount || 0));
      const inflowAmt = Math.abs(Number(inflow.amount || 0));
      const requested = Number(body.reimbursement_amount);
      const amount = Number.isFinite(requested) && requested > 0
        ? Math.min(requested, outflowAmt, inflowAmt)
        : Math.min(outflowAmt, inflowAmt);

      const { error: allocError } = await supabase.from('transaction_reimbursements').upsert(
        {
          user_id: user.id,
          outflow_tx_id: id,
          inflow_tx_id: inflow.id,
          amount,
        },
        { onConflict: 'user_id,outflow_tx_id,inflow_tx_id' }
      );
      if (allocError && !missingRelation(allocError.message)) throw allocError;
    }

    if (Object.keys(patch).length > 0) {
      const { error: updateError } = await supabase
        .from('transactions')
        .update(patch)
        .eq('id', id)
        .eq('user_id', user.id);
      if (updateError && missingRelation(updateError.message) && 'user_spend_category' in patch) {
        const { user_spend_category: _ignored, ...legacy } = patch;
        const fallback = await supabase
          .from('transactions')
          .update(legacy)
          .eq('id', id)
          .eq('user_id', user.id);
        if (fallback.error) throw fallback.error;
      } else if (updateError) {
        throw updateError;
      }
    }

    if (body.learn_rule) {
      const matchKey = merchantNetKey(existing.name, existing.merchant_name);
      const matchKind =
        body.match_kind ||
        (isP2PName(existing.name, existing.merchant_name) ? 'person' : 'merchant');
      const { error: ruleError } = await supabase.from('classification_rules').upsert(
        {
          user_id: user.id,
          match_key: matchKey,
          match_kind: matchKind,
          spend_category: (patch.user_spend_category as string | null | undefined) ?? spendCategory ?? null,
          intent: (patch.user_intent_override as TransactionIntent | null | undefined) ?? body.user_intent_override ?? null,
          applies_to_categories: Array.isArray(body.applies_to_categories)
            ? body.applies_to_categories.slice(0, 12)
            : [],
          created_from_tx_id: id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,match_kind,match_key' }
      );
      if (ruleError && !missingRelation(ruleError.message)) throw ruleError;
    }

    const { data: updated, error: readError } = await supabase
      .from('transactions')
      .select(
        'id, user_intent_override, user_category_override, user_spend_category, exclude_from_burn, override_reason, override_note, reimbursement_tx_id, transaction_intent, category'
      )
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (readError && missingRelation(readError.message)) {
      return NextResponse.json({ status: 'SUCCESS', transaction: { id } });
    }
    if (readError) throw readError;

    return NextResponse.json({ status: 'SUCCESS', transaction: updated });
  } catch (error) {
    return toErrorResponse(error, 'transaction-override');
  }
}
