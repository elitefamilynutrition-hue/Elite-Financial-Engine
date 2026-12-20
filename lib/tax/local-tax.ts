/**
 * Curated local / municipal wage-tax estimates for break-even coaching.
 * Lookup prefers ZIP prefix, then normalized city + state.
 * Not exhaustive — Ohio RITA / PA EIT / NYC non-resident nuances are simplified.
 */

export type LocalTaxResult =
  | {
      modeled: true;
      locality: string;
      tax: number;
      rate_pct: number;
      method: string;
    }
  | {
      modeled: false;
      locality: null;
      tax: 0;
      reason: string;
    };

type LocalityRule = {
  id: string;
  label: string;
  state: string;
  /** Flat resident wage rate (decimal). */
  flatRate: number;
  cityAliases: string[];
  /** 3-digit ZIP prefixes (USPS sectional center). */
  zipPrefixes: string[];
};

/**
 * Resident flat (or effective mid) rates — educational approximations for TY2026 planning.
 * Prefer verifying against city/state guidance before filing.
 */
const LOCALITIES: LocalityRule[] = [
  {
    id: 'nyc',
    label: 'New York City',
    state: 'NY',
    flatRate: 0.03876, // top resident NYC local approx used as planning flat
    cityAliases: [
      'new york',
      'new york city',
      'nyc',
      'manhattan',
      'brooklyn',
      'queens',
      'bronx',
      'staten island',
    ],
    zipPrefixes: ['100', '101', '102', '103', '104', '111', '112', '113', '114', '116'],
  },
  {
    id: 'yonkers',
    label: 'Yonkers',
    state: 'NY',
    flatRate: 0.01667,
    cityAliases: ['yonkers'],
    zipPrefixes: ['107'],
  },
  {
    id: 'philadelphia',
    label: 'Philadelphia',
    state: 'PA',
    flatRate: 0.0375,
    cityAliases: ['philadelphia', 'philly'],
    zipPrefixes: ['191'],
  },
  {
    id: 'pittsburgh',
    label: 'Pittsburgh',
    state: 'PA',
    flatRate: 0.03,
    cityAliases: ['pittsburgh'],
    zipPrefixes: ['152'],
  },
  {
    id: 'detroit',
    label: 'Detroit',
    state: 'MI',
    flatRate: 0.024,
    cityAliases: ['detroit'],
    zipPrefixes: ['482'],
  },
  {
    id: 'grand_rapids',
    label: 'Grand Rapids',
    state: 'MI',
    flatRate: 0.015,
    cityAliases: ['grand rapids'],
    zipPrefixes: ['495'],
  },
  {
    id: 'baltimore',
    label: 'Baltimore',
    state: 'MD',
    flatRate: 0.032,
    cityAliases: ['baltimore'],
    zipPrefixes: ['212'],
  },
  {
    id: 'kansas_city_mo',
    label: 'Kansas City',
    state: 'MO',
    flatRate: 0.01,
    cityAliases: ['kansas city'],
    zipPrefixes: ['641'],
  },
  {
    id: 'st_louis',
    label: 'St. Louis',
    state: 'MO',
    flatRate: 0.01,
    cityAliases: ['st louis', 'saint louis', 'st. louis'],
    zipPrefixes: ['631'],
  },
  {
    id: 'cincinnati',
    label: 'Cincinnati',
    state: 'OH',
    flatRate: 0.018,
    cityAliases: ['cincinnati'],
    zipPrefixes: ['452'],
  },
  {
    id: 'columbus_oh',
    label: 'Columbus',
    state: 'OH',
    flatRate: 0.025,
    cityAliases: ['columbus'],
    zipPrefixes: ['430', '431', '432'],
  },
  {
    id: 'cleveland',
    label: 'Cleveland',
    state: 'OH',
    flatRate: 0.025,
    cityAliases: ['cleveland'],
    zipPrefixes: ['441'],
  },
  {
    id: 'toledo',
    label: 'Toledo',
    state: 'OH',
    flatRate: 0.0225,
    cityAliases: ['toledo'],
    zipPrefixes: ['436'],
  },
  {
    id: 'dayton',
    label: 'Dayton',
    state: 'OH',
    flatRate: 0.0225,
    cityAliases: ['dayton'],
    zipPrefixes: ['454'],
  },
  {
    id: 'akron',
    label: 'Akron',
    state: 'OH',
    flatRate: 0.025,
    cityAliases: ['akron'],
    zipPrefixes: ['443'],
  },
  {
    id: 'wilmington_de',
    label: 'Wilmington',
    state: 'DE',
    flatRate: 0.0125,
    cityAliases: ['wilmington'],
    zipPrefixes: ['198'],
  },
  {
    id: 'birmingham_al',
    label: 'Birmingham',
    state: 'AL',
    flatRate: 0.01,
    cityAliases: ['birmingham'],
    zipPrefixes: ['352'],
  },
  {
    id: 'louisville',
    label: 'Louisville',
    state: 'KY',
    flatRate: 0.022,
    cityAliases: ['louisville'],
    zipPrefixes: ['402'],
  },
  {
    id: 'lexington',
    label: 'Lexington',
    state: 'KY',
    flatRate: 0.0225,
    cityAliases: ['lexington'],
    zipPrefixes: ['405'],
  },
  {
    id: 'denver',
    label: 'Denver',
    state: 'CO',
    // Denver has no city wage tax — occupational privilege is tiny; treat as 0 modeled
    flatRate: 0,
    cityAliases: ['denver'],
    zipPrefixes: ['802'],
  },
];

function normalizeState(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = String(raw).trim().toUpperCase().slice(0, 2);
  return /^[A-Z]{2}$/.test(s) ? s : null;
}

function normalizeCity(raw: string | null | undefined): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeZip(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 3) return null;
  return digits.slice(0, 5);
}

function findByZip(zip: string, state: string | null): LocalityRule | null {
  const prefix = zip.slice(0, 3);
  const matches = LOCALITIES.filter((l) => l.zipPrefixes.includes(prefix));
  if (matches.length === 0) return null;
  if (state) {
    const inState = matches.find((m) => m.state === state);
    if (inState) return inState;
  }
  return matches[0] ?? null;
}

function findByCity(city: string, state: string | null): LocalityRule | null {
  if (!city) return null;
  const candidates = LOCALITIES.filter((l) => {
    if (state && l.state !== state) return false;
    return l.cityAliases.some((alias) => city === alias || city.includes(alias));
  });
  return candidates[0] ?? null;
}

import { normalizeFilingStatus, type FilingStatus } from '@/lib/tax/brackets';

type NycBracket = { upTo: number; rate: number };

/** NYC resident progressive brackets (2025/2026 NY IT-2105-I). */
const NYC_BRACKETS: Record<FilingStatus, NycBracket[]> = {
  Single: [
    { upTo: 12_000, rate: 0.03078 },
    { upTo: 25_000, rate: 0.03762 },
    { upTo: 50_000, rate: 0.03819 },
    { upTo: Number.POSITIVE_INFINITY, rate: 0.03876 },
  ],
  'Married Filing Separately': [
    { upTo: 12_000, rate: 0.03078 },
    { upTo: 25_000, rate: 0.03762 },
    { upTo: 50_000, rate: 0.03819 },
    { upTo: Number.POSITIVE_INFINITY, rate: 0.03876 },
  ],
  'Married Filing Jointly': [
    { upTo: 21_600, rate: 0.03078 },
    { upTo: 45_000, rate: 0.03762 },
    { upTo: 90_000, rate: 0.03819 },
    { upTo: Number.POSITIVE_INFINITY, rate: 0.03876 },
  ],
  'Head of Household': [
    { upTo: 14_400, rate: 0.03078 },
    { upTo: 30_000, rate: 0.03762 },
    { upTo: 60_000, rate: 0.03819 },
    { upTo: Number.POSITIVE_INFINITY, rate: 0.03876 },
  ],
};

function progressiveNycTax(income: number, filingStatus: string | null | undefined): number {
  const brackets = NYC_BRACKETS[normalizeFilingStatus(filingStatus)];
  let tax = 0;
  let prev = 0;
  for (const b of brackets) {
    const slice = Math.min(income, b.upTo) - prev;
    if (slice <= 0) break;
    tax += slice * b.rate;
    prev = b.upTo;
    if (income <= b.upTo) break;
  }
  return round2(tax);
}

/**
 * Estimate resident local wage tax on a taxable-income / wage proxy.
 * Uses progressive brackets for NYC and curated flat rates for other localities.
 */
export function estimateLocalIncomeTax({
  stateOfResidence,
  city,
  postalCode,
  wageProxy,
  filingStatus,
}: {
  stateOfResidence?: string | null;
  city?: string | null;
  postalCode?: string | null;
  wageProxy: number;
  filingStatus?: string | null;
}): LocalTaxResult {
  const state = normalizeState(stateOfResidence);
  const zip = normalizeZip(postalCode);
  const cityNorm = normalizeCity(city);
  const income = Math.max(0, Number(wageProxy) || 0);

  if (!zip && !cityNorm) {
    return {
      modeled: false,
      locality: null,
      tax: 0,
      reason: 'Add city or ZIP in Settings for local tax estimates',
    };
  }

  const rule = (zip ? findByZip(zip, state) : null) || findByCity(cityNorm, state);

  if (!rule) {
    return {
      modeled: false,
      locality: null,
      tax: 0,
      reason: cityNorm
        ? `No curated local wage tax for ${cityNorm}${state ? `, ${state}` : ''} — federal/state only`
        : `ZIP ${zip} not in curated local-tax table — federal/state only`,
    };
  }

  const isNyc = rule.id === 'nyc';
  const tax = isNyc ? progressiveNycTax(income, filingStatus) : round2(income * rule.flatRate);
  const effectiveRatePct =
    isNyc && income > 0 ? round2((tax / income) * 100) : round2(rule.flatRate * 100);
  const matchMethod =
    zip && rule.zipPrefixes.includes(zip.slice(0, 3)) ? 'zip_prefix' : 'city_alias';

  return {
    modeled: true,
    locality: rule.label,
    tax,
    rate_pct: effectiveRatePct,
    method: isNyc ? `${matchMethod}_progressive` : matchMethod,
  };
}

export function listCuratedLocalities(): { label: string; state: string; rate_pct: number }[] {
  return LOCALITIES.map((l) => ({
    label: l.label,
    state: l.state,
    rate_pct: round2(l.flatRate * 100),
  }));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
