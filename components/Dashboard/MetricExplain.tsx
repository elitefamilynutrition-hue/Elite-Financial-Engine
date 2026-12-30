'use client';

import React, { useEffect, useRef, useState } from 'react';

/** Compact circular (i) button with click-to-toggle explanation popover. */
export function InfoTip({
  title,
  body,
  align = 'left',
}: {
  title: string;
  body: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span ref={wrapRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`About ${title}`}
        aria-expanded={open}
        className="w-4 h-4 rounded-full border border-zinc-700 bg-zinc-900/80 text-[10px] font-mono font-semibold text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 inline-flex items-center justify-center transition leading-none"
      >
        i
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={title}
          className={`absolute top-full mt-2 z-40 w-64 rounded-lg border border-zinc-700 bg-zinc-950/95 p-3 shadow-xl text-left backdrop-blur ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <p className="text-[11px] font-semibold text-zinc-100 mb-1">{title}</p>
          <p className="text-[11px] leading-relaxed text-zinc-400 font-normal normal-case tracking-normal">
            {body}
          </p>
        </div>
      )}
    </span>
  );
}

/** Compact education block under dashboard metrics. */
export function MetricExplain({
  headline,
  body,
  tone = 'neutral',
}: {
  headline: string;
  body: string;
  tone?: 'good' | 'ok' | 'bad' | 'neutral';
}) {
  const toneClass =
    tone === 'good'
      ? 'border-emerald-900/50 bg-emerald-950/20'
      : tone === 'bad'
        ? 'border-rose-900/50 bg-rose-950/20'
        : tone === 'ok'
          ? 'border-amber-900/40 bg-amber-950/15'
          : 'border-zinc-800 bg-zinc-950/50';

  return (
    <div className={`rounded-lg border p-3 space-y-1 ${toneClass}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">What this means</p>
      <p className="text-sm font-medium text-zinc-100">{headline}</p>
      <p className="text-[11px] leading-relaxed text-zinc-400">{body}</p>
    </div>
  );
}

export function ContributorList({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: {
    merchant_key: string;
    display_name: string;
    amount: number;
    monthly_amount?: number;
    pct: number;
    count: number;
    intent?: string;
  }[];
  empty?: string;
}) {
  return (
    <div className="space-y-2 pt-2 border-t border-zinc-800">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{title}</p>
      {rows.length === 0 ? (
        <p className="text-[11px] text-zinc-600">{empty || 'No contributors in this window.'}</p>
      ) : (
        <ul className="space-y-1.5 max-h-40 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.merchant_key} className="flex justify-between gap-3 text-[11px]">
              <div className="min-w-0">
                <p className="text-zinc-300 truncate font-medium">{r.display_name}</p>
                <p className="text-[10px] text-zinc-600 font-mono">
                  {r.count}×{r.intent ? ` · ${r.intent}` : ''}
                </p>
              </div>
              <div className="text-right shrink-0 font-mono text-zinc-400">
                <p>
                  $
                  {(r.monthly_amount ?? r.amount).toLocaleString('en-US', {
                    maximumFractionDigits: 0,
                  })}
                  {r.monthly_amount != null ? '/mo' : ''}
                </p>
                <p className="text-[10px] text-zinc-600">
                  {r.monthly_amount != null
                    ? `$${r.amount.toLocaleString('en-US', { maximumFractionDigits: 0 })} window · ${r.pct.toFixed(0)}%`
                    : `${r.pct.toFixed(0)}%`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
