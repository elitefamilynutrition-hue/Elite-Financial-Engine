'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

export default function InvestmentReviewBanner({ count }: { count?: number }) {
  const [fetched, setFetched] = useState(0);
  useEffect(() => {
    if (count != null) return;
    let cancelled = false;
    fetch('/api/lab/access')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled) setFetched(Number(json?.investment_review_count || 0));
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [count]);

  const n = count ?? fetched;
  if (n <= 0) return null;
  return (
    <div className="rounded-lg border border-amber-800/60 bg-amber-950/30 px-4 py-3 text-sm text-amber-100">
      {n} linked account{n === 1 ? '' : 's'} need an Investment Engine review.{' '}
      <Link href="/lab/god-mode" className="underline underline-offset-2 text-amber-50">
        Map 401(k), long-term, or Ignore
      </Link>
      .
    </div>
  );
}
