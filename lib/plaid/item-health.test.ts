import { describe, expect, it } from 'vitest';
import {
  classifyPlaidItemError,
  toReauthItems,
  webhookCodeToItemStatus,
} from '@/lib/plaid/item-health';

describe('classifyPlaidItemError', () => {
  it('maps login and consent failures to login_required', () => {
    expect(classifyPlaidItemError('ITEM_LOGIN_REQUIRED')).toBe('login_required');
    expect(classifyPlaidItemError('PENDING_EXPIRATION')).toBe('login_required');
    expect(classifyPlaidItemError('USER_PERMISSION_REVOKED')).toBe('login_required');
  });

  it('maps other Plaid failures to error', () => {
    expect(classifyPlaidItemError('INTERNAL_SERVER_ERROR')).toBe('error');
    expect(classifyPlaidItemError(null)).toBe('error');
  });
});

describe('webhookCodeToItemStatus', () => {
  it('persists ITEM login failures without waiting for a manual sync', () => {
    expect(webhookCodeToItemStatus('ITEM', 'ERROR')).toBe('error');
    expect(webhookCodeToItemStatus('ITEM', 'PENDING_EXPIRATION')).toBe('login_required');
    expect(webhookCodeToItemStatus('ITEM', 'LOGIN_REPAIRED')).toBe('healthy');
  });

  it('ignores transaction webhooks', () => {
    expect(webhookCodeToItemStatus('TRANSACTIONS', 'SYNC_UPDATES_AVAILABLE')).toBeNull();
  });
});

describe('toReauthItems', () => {
  it('surfaces login_required and error items for the dashboard banner', () => {
    const items = toReauthItems([
      {
        item_id: 'item-ok',
        institution_name: 'Chase',
        item_status: 'healthy',
        last_synced_at: '2026-12-27T12:00:00.000Z',
        last_error_code: null,
        last_error_message: null,
      },
      {
        item_id: 'item-login',
        institution_name: 'Ally',
        item_status: 'login_required',
        last_synced_at: '2026-12-20T12:00:00.000Z',
        last_error_code: 'ITEM_LOGIN_REQUIRED',
        last_error_message: 'the login details of this item have changed',
      },
    ]);

    expect(items).toHaveLength(1);
    expect(items[0].item_id).toBe('item-login');
    expect(items[0].institution_name).toBe('Ally');
  });
});
