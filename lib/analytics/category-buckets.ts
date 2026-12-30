/**
 * Display rollup for Category Burn. Detailed PFC stays in DB for drill-down;
 * charts use these spend categories so unique household bills stay visible.
 */

export type CategoryBucketId =
  | 'housing'
  | 'utilities'
  | 'groceries'
  | 'fuel'
  | 'daycare'
  | 'medical'
  | 'insurance'
  | 'transport'
  | 'dining'
  | 'entertainment'
  | 'shopping'
  | 'travel'
  | 'subscriptions'
  | 'debt_service'
  | 'transfer'
  | 'income'
  | 'other';

export interface CategoryBucket {
  id: CategoryBucketId;
  label: string;
}

export const CATEGORY_BUCKETS: readonly CategoryBucket[] = [
  { id: 'housing', label: 'Housing' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'fuel', label: 'Fuel' },
  { id: 'daycare', label: 'Daycare & childcare' },
  { id: 'medical', label: 'Medical' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'transport', label: 'Transport' },
  { id: 'dining', label: 'Dining' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'travel', label: 'Travel' },
  { id: 'subscriptions', label: 'Subscriptions' },
  { id: 'debt_service', label: 'Required debt payments' },
  { id: 'transfer', label: 'Transfer / card payoff' },
  { id: 'income', label: 'Income' },
  { id: 'other', label: 'Other' },
] as const;

/** Old 8-bucket ids still accepted from saved UI state / tests. */
const LEGACY_BUCKET_ALIASES: Record<string, CategoryBucketId> = {
  essentials: 'groceries',
  food_drink: 'dining',
  fun_personal: 'entertainment',
};

const BUCKET_BY_ID = Object.fromEntries(CATEGORY_BUCKETS.map((b) => [b.id, b])) as Record<
  CategoryBucketId,
  CategoryBucket
>;

const SURVIVAL_CATEGORIES = new Set<CategoryBucketId>([
  'housing',
  'utilities',
  'groceries',
  'fuel',
  'daycare',
  'medical',
  'insurance',
  'transport',
  'debt_service',
]);

const CREEP_CATEGORIES = new Set<CategoryBucketId>([
  'dining',
  'entertainment',
  'shopping',
  'travel',
  'subscriptions',
]);

const TRANSFER_CATEGORIES = new Set<CategoryBucketId>(['transfer', 'income']);

const MEDICAL_DETAILED = new Set([
  'MEDICAL_PRIMARY_CARE',
  'MEDICAL_PHARMACIES_AND_SUPPLEMENTS',
  'MEDICAL_DENTAL_CARE',
  'MEDICAL_EYE_CARE',
  'MEDICAL_VETERINARY_SERVICES',
]);

const SUBSCRIPTION_HINTS = [
  'netflix',
  'spotify',
  'hulu',
  'disney',
  'whoop',
  'peloton',
  'icloud',
  'youtube premium',
];

function normalizeRaw(raw: string | null | undefined): string {
  return (raw || '').split(',')[0].trim().toUpperCase();
}

/** Infer Plaid primary from a stored detailed or primary string. */
export function pfcPrimaryFromCategory(raw: string | null | undefined): string {
  const code = normalizeRaw(raw);
  if (!code) return '';

  const knownPrimaries = [
    'INCOME',
    'TRANSFER_IN',
    'TRANSFER_OUT',
    'LOAN_PAYMENTS',
    'BANK_FEES',
    'ENTERTAINMENT',
    'FOOD_AND_DRINK',
    'GENERAL_MERCHANDISE',
    'GOVERNMENT_AND_NON_PROFIT',
    'HOME_IMPROVEMENT',
    'MEDICAL',
    'PERSONAL_CARE',
    'RENT_AND_UTILITIES',
    'TRANSPORTATION',
    'TRAVEL',
    'INSURANCE',
    'GENERAL_SERVICES',
  ];

  for (const primary of knownPrimaries) {
    if (code === primary || code.startsWith(`${primary}_`)) return primary;
  }

  return code;
}

export function isCustomSpendCategory(value: string | null | undefined): boolean {
  return Boolean(value && value.startsWith('custom:'));
}

export function customCategoryLabel(value: string): string {
  return value.replace(/^custom:/, '').trim() || 'Custom';
}

export function normalizeBucketId(raw: string | null | undefined): CategoryBucketId | null {
  const value = (raw || '').trim();
  if (!value) return null;
  if (isCustomSpendCategory(value)) return 'other';
  if (value in BUCKET_BY_ID) return value as CategoryBucketId;
  return LEGACY_BUCKET_ALIASES[value] || null;
}

export function intentFromSpendCategory(
  category: string | null | undefined
): 'survival' | 'creep' | 'transfer' | null {
  const id = normalizeBucketId(category);
  if (!id) return isCustomSpendCategory(category) ? null : null;
  if (SURVIVAL_CATEGORIES.has(id)) return 'survival';
  if (CREEP_CATEGORIES.has(id)) return 'creep';
  if (TRANSFER_CATEGORIES.has(id)) return 'transfer';
  return null;
}

export function merchantSpendHint(
  name?: string | null,
  merchantName?: string | null
): CategoryBucketId | null {
  const blob = `${name || ''} ${merchantName || ''}`.toLowerCase();
  if (!blob.trim()) return null;
  if (blob.includes('learning experience') || blob.includes('daycare') || blob.includes('childcare')) {
    return 'daycare';
  }
  if (blob.includes('costco') || blob.includes('trader joe') || blob.includes('butcher')) {
    return 'groceries';
  }
  if (/\bsrp\b/.test(blob) || blob.includes('salt river')) return 'utilities';
  if (blob.includes('bridgecrest')) return 'debt_service';
  if (SUBSCRIPTION_HINTS.some((h) => blob.includes(h))) return 'subscriptions';
  if (
    blob.includes('shell') ||
    blob.includes('chevron') ||
    blob.includes('exxon') ||
    blob.includes('circle k') ||
    blob.includes('qt ') ||
    blob.includes('quiktrip')
  ) {
    return 'fuel';
  }
  return null;
}

export function resolveCategoryBucketId(raw: string | null | undefined): CategoryBucketId {
  const asBucket = normalizeBucketId(raw);
  if (asBucket) return asBucket;

  const code = normalizeRaw(raw);
  if (!code) return 'other';

  if (code.includes('INSURANCE')) return 'insurance';
  if (MEDICAL_DETAILED.has(code) || code.startsWith('MEDICAL')) return 'medical';
  if (code === 'FOOD_AND_DRINK_GROCERIES') return 'groceries';
  if (code.includes('CHILD') || code.includes('DAYCARE')) return 'daycare';
  if (code.startsWith('RENT_AND_UTILITIES_RENT')) return 'housing';
  if (code.startsWith('RENT_AND_UTILITIES')) return 'utilities';
  if (code.includes('GAS') && code.startsWith('TRANSPORTATION')) return 'fuel';
  if (code.startsWith('LOAN_PAYMENTS_CAR') || code.startsWith('LOAN_PAYMENTS_STUDENT')) {
    return 'debt_service';
  }
  if (code.startsWith('TRANSFER_') || code.startsWith('LOAN_PAYMENTS_CREDIT_CARD')) return 'transfer';
  if (code.startsWith('INCOME')) return 'income';

  const primary = pfcPrimaryFromCategory(code);

  if (primary === 'RENT_AND_UTILITIES') return 'housing';
  if (primary === 'MEDICAL') return 'medical';
  if (primary === 'INSURANCE') return 'insurance';
  if (primary === 'FOOD_AND_DRINK') return 'dining';
  if (primary === 'TRANSPORTATION') return 'transport';
  if (primary === 'TRAVEL') return 'travel';
  if (primary === 'GENERAL_MERCHANDISE' || primary === 'HOME_IMPROVEMENT') return 'shopping';
  if (primary === 'ENTERTAINMENT' || primary === 'PERSONAL_CARE' || primary === 'GENERAL_SERVICES') {
    return 'entertainment';
  }
  if (primary === 'LOAN_PAYMENTS') return 'debt_service';
  if (primary === 'TRANSFER_IN' || primary === 'TRANSFER_OUT') return 'transfer';
  if (primary === 'INCOME') return 'income';

  return 'other';
}

export function resolveCategoryBucket(raw: string | null | undefined): CategoryBucket {
  return BUCKET_BY_ID[resolveCategoryBucketId(raw)];
}

export function bucketLabel(id: CategoryBucketId | string): string {
  if (isCustomSpendCategory(id)) return customCategoryLabel(id);
  const normalized = normalizeBucketId(id);
  return (normalized && BUCKET_BY_ID[normalized]?.label) || 'Other';
}

/** True when a transaction's stored category rolls into the given display bucket. */
export function categoryMatchesBucket(
  raw: string | null | undefined,
  bucketId: CategoryBucketId
): boolean {
  return resolveCategoryBucketId(raw) === bucketId;
}

/**
 * Representative Plaid detailed PFC written when the user reassigns a burn bucket.
 * Sync keeps the original `category`; this goes in `user_category_override`.
 */
export const BUCKET_OVERRIDE_CATEGORY: Record<CategoryBucketId, string> = {
  housing: 'RENT_AND_UTILITIES_RENT',
  utilities: 'RENT_AND_UTILITIES_GAS_AND_ELECTRICITY',
  groceries: 'FOOD_AND_DRINK_GROCERIES',
  fuel: 'TRANSPORTATION_GAS',
  daycare: 'GENERAL_SERVICES_CHILDCARE',
  medical: 'MEDICAL_PRIMARY_CARE',
  insurance: 'GENERAL_SERVICES_INSURANCE',
  dining: 'FOOD_AND_DRINK_RESTAURANT',
  transport: 'TRANSPORTATION_TAXIS_AND_RIDE_SHARES',
  travel: 'TRAVEL_FLIGHTS',
  shopping: 'GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE',
  entertainment: 'ENTERTAINMENT_TV_AND_MOVIES',
  subscriptions: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES',
  debt_service: 'LOAN_PAYMENTS_CAR_PAYMENT',
  transfer: 'TRANSFER_OUT_ACCOUNT_TRANSFER',
  income: 'INCOME_OTHER',
  other: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES',
};

export function categoryCodeForBucket(bucketId: CategoryBucketId): string {
  return BUCKET_OVERRIDE_CATEGORY[bucketId];
}

export function isKnownBucketId(value: string): value is CategoryBucketId {
  return value in BUCKET_BY_ID || value in LEGACY_BUCKET_ALIASES;
}
