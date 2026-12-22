'use client';

import React, { useEffect, useState } from 'react';
import { usePlaidLink } from 'react-plaid-link';

export interface ReauthItem {
  item_id: string;
  institution_name: string | null;
  error_code?: string | null;
  message: string;
}

export function PlaidReconnectButton({
  itemId,
  institutionName,
  onSuccess,
}: {
  itemId: string;
  institutionName?: string | null;
  onSuccess: () => void;
}) {
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingOpen, setPendingOpen] = useState(false);

  const { open, ready } = usePlaidLink({
    token: linkToken,
    onSuccess: () => {
      // Plaid Link update mode refreshes credentials in place — no token exchange needed.
      setPendingOpen(false);
      setLinkToken(null);
      onSuccess();
    },
    onExit: () => {
      setPendingOpen(false);
    },
  });

  useEffect(() => {
    if (pendingOpen && ready && linkToken) {
      setPendingOpen(false);
      open();
    }
  }, [pendingOpen, ready, linkToken, open]);

  const handleClick = async () => {
    setError(null);
    if (linkToken && ready) {
      open();
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/plaid/create-link-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: itemId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.link_token) {
        throw new Error(data.error || `Reconnect failed (${res.status})`);
      }
      setLinkToken(data.link_token);
      setPendingOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start reconnect');
    } finally {
      setLoading(false);
    }
  };

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={handleClick}
        disabled={loading}
        title={institutionName ? `Reconnect ${institutionName}` : `Reconnect item ${itemId}`}
        className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-100 font-semibold text-[10px] transition disabled:opacity-50"
      >
        {loading ? 'Opening…' : 'Reconnect'}
      </button>
      {error && <span className="text-[10px] text-rose-400">{error}</span>}
    </span>
  );
}
