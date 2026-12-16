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

/**
 * Estimate resident local wage tax on a taxable-income / wage proxy.
 * Uses flat curated rates (NYC progressive collapsed to a planning flat).
 */
export function estimateLocalIncomeTax({
  stateOfResidence,
  city,
  postalCode,
  wageProxy,
}: {
  stateOfResidence?: string | null;
  city?: string | null;
  postalCode?: string | null;
  wageProxy: number;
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

  const tax = round2(income * rule.flatRate);
  return {
    modeled: true,
    locality: rule.label,
    tax,
    rate_pct: round2(rule.flatRate * 100),
    method: zip && rule.zipPrefixes.includes(zip.slice(0, 3)) ? 'zip_prefix' : 'city_alias',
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
