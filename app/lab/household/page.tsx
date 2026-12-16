'use client';

import { HouseholdPanel } from '@/components/HouseholdPanel';

export default function LabHouseholdPage() {
  return (
    <div className="space-y-6 max-w-xl">
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-wider text-amber-500">Lab · Household</p>
        <h1 className="text-2xl font-bold text-white">Household tenancy</h1>
        <p className="text-sm text-zinc-400 leading-relaxed">
          Same controls as Command Center → Configure Targets → Household. Combined Balance Sheet
          for members; personal Survival Floor stays per-user.
        </p>
      </div>
      <HouseholdPanel />
    </div>
  );
}
