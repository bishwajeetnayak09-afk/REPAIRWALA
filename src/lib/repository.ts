import type {
  AuthUser,
  CreateJobInput,
  ItemCategory,
  JobCard,
  JobStatus,
  PaymentIntentRecord,
  PlanTier,
  PublicTrackingResult,
  RateLimitState,
  ShopProfile,
  UserRole,
} from '../types/domain';
import {
  FREE_LIMIT_REACHED_MESSAGE,
  FREE_PLAN_JOB_LIMIT,
  ITEM_CATEGORIES,
  JOB_STATUS_ORDER,
  PRO_PLAN_PRICE_PAISE,
} from '../types/domain';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  SUPABASE_ENV_MISSING_MESSAGE,
} from './supabase';
import { fetchShopHasSuccessfulPayment } from './razorpayPayment';
import {
  calculateJobBilling,
  canDeleteCustomerData,
  canMutateJobUpdate,
  countJobsInCalendarMonth,
  evaluateRateLimit,
  extractLast10Digits,
  formatJobCode,
  isConfirmDeletePhraseValid,
  isProPlanActive,
  isValidCategory,
  isValidEmail,
  isValidIndianPhone,
  isValidJobCode,
  normalizePhone,
  recordFailedAttempt,
  roundMoney,
  sanitizeText,
  validateCreateJobInput,
  validateDeliveredPaymentAddition,
  validateMoneyAmount,
} from '../utils/security';

const RATE_LIMIT_PREFIX = 'rw_rl_';

// Clear any legacy dummy or old local-fallback keys from browser storage on startup
const LEGACY_KEYS_TO_CLEAR = [
  'repairwala_jobs',
  'repairwala_demo',
  'repairwala_seed',
  'demo_jobs',
  'sample_jobs',
  'jobs_dummy',
  'mock_jobs',
  'rw_v2_accounts',
  'rw_v2_session',
  'rw_v2_jobs',
  'rw_v2_waitlist',
  'rw_v2_payment_intents',
];

export function clearLegacyDummyStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of LEGACY_KEYS_TO_CLEAR) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

function readRateLimit(bucket: 'auth' | 'track'): RateLimitState {
  if (typeof window === 'undefined') return { attempts: 0, lockedUntil: null };
  try {
    const raw = window.sessionStorage.getItem(`${RATE_LIMIT_PREFIX}${bucket}`);
    if (!raw) return { attempts: 0, lockedUntil: null };
    return JSON.parse(raw) as RateLimitState;
  } catch {
    return { attempts: 0, lockedUntil: null };
  }
}

function writeRateLimit(bucket: 'auth' | 'track', state: RateLimitState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${RATE_LIMIT_PREFIX}${bucket}`, JSON.stringify(state));
  } catch {
    // Ignore storage access errors
  }
}

export function getRateLimitStatus(bucket: 'auth' | 'track') {
  return evaluateRateLimit(readRateLimit(bucket), Date.now());
}

function bumpRateLimit(bucket: 'auth' | 'track'): RateLimitState {
  const next = recordFailedAttempt(readRateLimit(bucket), Date.now());
  writeRateLimit(bucket, next);
  return next;
}

function resetRateLimit(bucket: 'auth' | 'track'): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(`${RATE_LIMIT_PREFIX}${bucket}`);
  } catch {
    // Ignore
  }
}

export function getStorageModeLabel(): string {
  return isSupabaseConfigured ? 'Supabase Cloud (PostgreSQL + RLS)' : 'Supabase Not Configured';
}

function normalizeStatus(raw: unknown): JobStatus {
  if (typeof raw !== 'string') return 'Pending';
  const match = JOB_STATUS_ORDER.find((s) => s.toLowerCase() === raw.trim().toLowerCase());
  return match ?? 'Pending';
}

function normalizeRole(raw: unknown): UserRole {
  return raw === 'staff' ? 'staff' : 'owner';
}

function normalizePlan(raw: unknown): PlanTier {
  return raw === 'pro' ? 'pro' : 'free';
}

function serializeItem(itemType: ItemCategory, itemModel?: string): string {
  const cleanModel = sanitizeText(itemModel ?? '', 80);
  return cleanModel ? `${itemType} · ${cleanModel}` : itemType;
}

function parseItem(rawItem: unknown): { itemType: ItemCategory; itemModel: string } {
  const str = typeof rawItem === 'string' ? rawItem.trim() : '';
  if (!str) return { itemType: 'Other', itemModel: '' };

  if (str.includes('·')) {
    const [head, ...rest] = str.split('·');
    const maybeCat = head.trim();
    const model = rest.join('·').trim();
    if (isValidCategory(maybeCat)) {
      return { itemType: maybeCat, itemModel: model };
    }
    return { itemType: 'Other', itemModel: str };
  }

  const exactMatch = ITEM_CATEGORIES.find((c) => c.toLowerCase() === str.toLowerCase());
  if (exactMatch) return { itemType: exactMatch, itemModel: '' };

  return { itemType: 'Other', itemModel: str };
}

function mapShopRow(
  row: Record<string, unknown>,
  email: string,
  hasSuccessfulPayment = false,
): ShopProfile {
  const id = String(row.id ?? '');
  const ownerId = String(row.owner_id ?? id);
  return {
    id,
    ownerId,
    shopName: String(row.shop_name ?? '').trim(),
    ownerName: String(row.owner_name ?? '').trim(),
    email,
    phone: normalizePhone(String(row.phone ?? '')),
    address: String(row.address ?? '').trim(),
    role: normalizeRole(row.role),
    plan: normalizePlan(row.plan),
    planExpiresAt:
      typeof row.plan_expires_at === 'string'
        ? row.plan_expires_at
        : typeof row.plan_valid_until === 'string'
        ? row.plan_valid_until
        : null,
    planValidUntil:
      typeof row.plan_expires_at === 'string'
        ? row.plan_expires_at
        : typeof row.plan_valid_until === 'string'
        ? row.plan_valid_until
        : null,
    welcomeCodeUsed: Boolean(row.welcome_code_used),
    hasSuccessfulPayment,
    dpdpConsentAt:
      typeof row.dpdp_consent_at === 'string'
        ? row.dpdp_consent_at
        : typeof row.created_at === 'string'
        ? row.created_at
        : new Date().toISOString(),
    nextJobNumber: 1001,
    createdAt:
      typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
  };
}

function mapJobRow(row: Record<string, unknown>): JobCard {
  const estimateRaw = row.estimate ?? row.estimated_cost ?? 0;
  const paidRaw = row.paid_amount ?? row.advance_paid ?? 0;
  const finalRaw = row.final_amount !== undefined ? row.final_amount : row.final_cost;

  const estimatedCost = Number.isFinite(Number(estimateRaw)) ? Math.max(0, roundMoney(Number(estimateRaw))) : 0;
  const advancePaid = Number.isFinite(Number(paidRaw)) ? Math.max(0, roundMoney(Number(paidRaw))) : 0;
  const finalCost =
    finalRaw !== null && finalRaw !== undefined && finalRaw !== '' && Number.isFinite(Number(finalRaw))
      ? Math.max(0, roundMoney(Number(finalRaw)))
      : null;

  const billing = calculateJobBilling(estimatedCost, advancePaid, finalCost);
  const { itemType, itemModel } = parseItem(row.item ?? row.item_type);
  const createdAt = typeof row.created_at === 'string' ? row.created_at : new Date().toISOString();
  const updatedAt = typeof row.updated_at === 'string' ? row.updated_at : createdAt;
  const customerDataDeletedAt =
    typeof row.customer_data_deleted_at === 'string' && row.customer_data_deleted_at.trim()
      ? row.customer_data_deleted_at
      : null;
  const isDeleted = Boolean(customerDataDeletedAt);

  return {
    id: String(row.id ?? ''),
    shopId: String(row.shop_id ?? ''),
    jobCode: String(row.job_no ?? row.job_code ?? ''),
    customerName: isDeleted || row.customer_name == null ? '' : String(row.customer_name),
    customerPhone:
      isDeleted || row.customer_phone == null ? '' : normalizePhone(String(row.customer_phone)),
    itemType,
    itemModel,
    problem: String(row.problem ?? ''),
    photoDataUrl:
      isDeleted || typeof row.photo_path !== 'string' || !row.photo_path ? null : row.photo_path,
    photoFilename: null,
    estimatedCost,
    advancePaid: billing.advancePaid,
    finalCost,
    // Always recomputed from final/estimate - paid_amount; never trusted from client or stale column
    balanceAmount: billing.balanceAmount,
    status: normalizeStatus(row.status),
    deliveryDate: typeof row.delivery_date === 'string' ? row.delivery_date : '',
    dpdpConsent: true,
    dpdpConsentAt: createdAt,
    customerDataDeletedAt,
    notes: typeof row.notes === 'string' ? row.notes : '',
    createdAt,
    updatedAt,
  };
}

/** Generate next sequential JOB-1001, JOB-1002... based on existing jobs count for the shop */
export function computeNextJobNo(existingJobs: readonly Pick<JobCard, 'jobCode'>[]): string {
  const fromCount = 1001 + existingJobs.length;
  const maxExisting = existingJobs.reduce((max, j) => {
    const match = j.jobCode.match(/(\d+)$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 1000);
  return formatJobCode(Math.max(fromCount, maxExisting + 1));
}

export async function getAuthUser(): Promise<AuthUser | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return {
    id: data.user.id,
    email: data.user.email ?? '',
  };
}

export function subscribeToAuthChanges(
  onChange: (user: AuthUser | null, event?: string) => void,
): () => void {
  const supabase = getSupabaseClient();
  if (!supabase) return () => {};
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    if (session?.user) {
      onChange(
        {
          id: session.user.id,
          email: session.user.email ?? '',
        },
        event,
      );
    } else {
      onChange(null, event);
    }
  });
  return () => {
    subscription.unsubscribe();
  };
}

export async function getShopByOwnerId(
  user: AuthUser,
): Promise<{ ok: true; shop: ShopProfile | null } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase
    .from('shops')
    .select('*, welcome_code_used')
    .eq('owner_id', user.id)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      error: `Shop profile load nahi ho paya: ${error.message}`,
    };
  }
  if (!data) {
    return { ok: true, shop: null };
  }
  const shopRow = data as Record<string, unknown>;
  const hasSuccessfulPayment = await fetchShopHasSuccessfulPayment(String(shopRow.id ?? ''));
  return { ok: true, shop: mapShopRow(shopRow, user.email, hasSuccessfulPayment) };
}

export async function createShopProfile(
  user: AuthUser,
  params: { shopName: string; ownerName: string; phone: string; address: string },
): Promise<{ ok: true; shop: ShopProfile } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const shopName = sanitizeText(params.shopName, 80);
  const ownerName = sanitizeText(params.ownerName, 80);
  const phone = normalizePhone(params.phone);
  const address = sanitizeText(params.address, 180);

  if (shopName.length < 2) {
    return { ok: false, error: 'Shop ka naam kam se kam 2 akshar ka daalo.' };
  }
  if (ownerName.length < 2) {
    return { ok: false, error: 'Owner ka naam kam se kam 2 akshar ka daalo.' };
  }
  if (!isValidIndianPhone(phone)) {
    return { ok: false, error: 'Sahi 10-digit Indian mobile number daalo.' };
  }

  const { data, error } = await supabase
    .from('shops')
    .insert({
      owner_id: user.id,
      shop_name: shopName,
      owner_name: ownerName,
      phone,
      address,
    })
    .select('*')
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error?.message ?? 'Shop details save nahi ho paaye. Dobara try karo.',
    };
  }

  return { ok: true, shop: mapShopRow(data as Record<string, unknown>, user.email) };
}

export async function signupWithEmail(params: {
  email: string;
  password: string;
  dpdpConsent: boolean;
}): Promise<
  | { ok: true; user: AuthUser | null; needsEmailConfirmation: boolean }
  | { ok: false; error: string }
> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const rl = getRateLimitStatus('auth');
  if (!rl.allowed) {
    const mins = Math.max(1, Math.ceil(rl.remainingLockMs / 60000));
    return {
      ok: false,
      error: `Bahut zyada galat koshish hui. ${mins} minute baad try karo.`,
    };
  }

  const email = params.email.trim().toLowerCase();
  if (!isValidEmail(email)) return { ok: false, error: 'Valid email address daalo.' };
  if (params.password.length < 8) {
    return { ok: false, error: 'Password kam se kam 8 characters ka rakho.' };
  }
  if (!params.dpdpConsent) {
    return {
      ok: false,
      error: 'Account banane ke liye DPDP privacy consent tick karna zaroori hai.',
    };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password: params.password,
  });

  if (error) {
    bumpRateLimit('auth');
    return { ok: false, error: error.message || 'Signup fail hua. Dobara try karo.' };
  }

  resetRateLimit('auth');

  // If email confirmation is enabled in Supabase, data.session will be null
  if (!data.session || !data.user) {
    return {
      ok: true,
      user: null,
      needsEmailConfirmation: true,
    };
  }

  return {
    ok: true,
    user: { id: data.user.id, email: data.user.email ?? email },
    needsEmailConfirmation: false,
  };
}

export async function loginWithEmail(
  emailRaw: string,
  password: string,
): Promise<{ ok: true; user: AuthUser } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const rl = getRateLimitStatus('auth');
  if (!rl.allowed) {
    const mins = Math.max(1, Math.ceil(rl.remainingLockMs / 60000));
    return {
      ok: false,
      error: `5 galat attempts ke baad login lock hai. ${mins} minute baad try karo.`,
    };
  }

  const email = emailRaw.trim().toLowerCase();
  if (!isValidEmail(email) || password.length < 1) {
    const next = bumpRateLimit('auth');
    const left = Math.max(0, 5 - next.attempts);
    return {
      ok: false,
      error:
        left > 0
          ? `Email ya password galat hai. ${left} attempt bache.`
          : '5 galat attempts ke baad login 5 minute ke liye lock ho gaya.',
    };
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    const msg = error?.message ?? '';
    // Do not penalize rate limit solely for unverified email notice
    if (/email not confirmed/i.test(msg)) {
      return {
        ok: false,
        error: 'Pehle apna email inbox check karke account verify karo, phir login karein.',
      };
    }
    const next = bumpRateLimit('auth');
    const left = Math.max(0, 5 - next.attempts);
    return {
      ok: false,
      error:
        left > 0
          ? `Galat email ya password. ${left} attempt bache.`
          : '5 galat attempts ke baad 5 minute lockout active hai.',
    };
  }

  resetRateLimit('auth');
  return {
    ok: true,
    user: { id: data.user.id, email: data.user.email ?? email },
  };
}

export async function logoutShop(): Promise<void> {
  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
}

export async function updateShopProfile(
  shopId: string,
  ownerId: string,
  email: string,
  updates: { shopName: string; ownerName: string; phone: string; address: string },
): Promise<{ ok: true; shop: ShopProfile } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const shopName = sanitizeText(updates.shopName, 80);
  const ownerName = sanitizeText(updates.ownerName, 80);
  const phone = normalizePhone(updates.phone);
  const address = sanitizeText(updates.address, 180);

  if (shopName.length < 2) return { ok: false, error: 'Shop naam valid nahi hai.' };
  if (ownerName.length < 2) return { ok: false, error: 'Owner naam valid nahi hai.' };
  if (!isValidIndianPhone(phone)) return { ok: false, error: 'Sahi 10-digit Indian phone daalo.' };

  const { data, error } = await supabase
    .from('shops')
    .update({
      shop_name: shopName,
      owner_name: ownerName,
      phone,
      address,
    })
    .eq('id', shopId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'Profile update fail hua.' };
  }

  const shopRow = data as Record<string, unknown>;
  const hasSuccessfulPayment = await fetchShopHasSuccessfulPayment(shopId);
  return { ok: true, shop: mapShopRow(shopRow, email, hasSuccessfulPayment) };
}

export async function listShopJobs(
  shopId: string,
): Promise<{ ok: true; jobs: JobCard[] } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const orderedRes = await supabase
    .from('jobs')
    .select('*')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false });

  if (!orderedRes.error && orderedRes.data) {
    return {
      ok: true,
      jobs: orderedRes.data.map((row) => mapJobRow(row as Record<string, unknown>)),
    };
  }

  // Fallback query without order if table does not expose a created_at column
  const fallbackRes = await supabase.from('jobs').select('*').eq('shop_id', shopId);
  if (fallbackRes.error || !fallbackRes.data) {
    return {
      ok: false,
      error: fallbackRes.error?.message ?? 'Jobs load nahi ho paaye.',
    };
  }

  return {
    ok: true,
    jobs: fallbackRes.data.map((row) => mapJobRow(row as Record<string, unknown>)),
  };
}

export async function createJobCard(
  shop: ShopProfile,
  input: CreateJobInput,
): Promise<{ ok: true; job: JobCard; nextJobNumber: number } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const validation = validateCreateJobInput(input);
  if (!validation.ok) return validation;

  const existingRes = await listShopJobs(shop.id);
  if (!existingRes.ok) return existingRes;

  const existingJobs = existingRes.jobs;
  const proActive = isProPlanActive(shop.plan, shop.planExpiresAt);
  const monthlyJobCount = countJobsInCalendarMonth(existingJobs);
  if (!proActive && monthlyJobCount >= FREE_PLAN_JOB_LIMIT) {
    return {
      ok: false,
      error: FREE_LIMIT_REACHED_MESSAGE,
    };
  }

  const clean = validation.sanitized;
  const jobNo = computeNextJobNo(existingJobs);
  const seqMatch = jobNo.match(/(\d+)$/);
  const nextSeq = seqMatch ? Number(seqMatch[1]) + 1 : 1001 + existingJobs.length + 1;
  const itemText = serializeItem(clean.itemType, clean.itemModel);

  const { data, error } = await supabase
    .from('jobs')
    .insert({
      shop_id: shop.id,
      job_no: jobNo,
      customer_name: clean.customerName,
      customer_phone: clean.customerPhone,
      item: itemText,
      problem: clean.problem,
      status: 'Pending',
      estimate: clean.estimatedCost,
      final_amount: null,
      paid_amount: clean.advancePaid,
    })
    .select('*')
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error?.message ?? 'Job card save nahi ho paya. Dobara try karo.',
    };
  }

  const mapped = mapJobRow(data as Record<string, unknown>);
  return {
    ok: true,
    job: {
      ...mapped,
      deliveryDate: mapped.deliveryDate || clean.deliveryDate,
      notes: mapped.notes || (clean.notes ?? ''),
    },
    nextJobNumber: nextSeq,
  };
}

export async function updateJobDetails(
  shopId: string,
  jobId: string,
  updates: {
    status?: JobStatus;
    finalCost?: number | null;
    advancePaid?: number;
    notes?: string;
    deliveryDate?: string;
  },
): Promise<{ ok: true; job: JobCard } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  // Enforce Delivered lock & read-only lock after customer data deletion before attempting any update
  const { data: existingRow, error: existingError } = await supabase
    .from('jobs')
    .select('id, status, customer_data_deleted_at')
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .maybeSingle();

  if (existingError) {
    return { ok: false, error: existingError.message || 'Job status verify nahi ho paya.' };
  }
  if (!existingRow) {
    return { ok: false, error: 'Job card nahi mila.' };
  }

  const rowObj = existingRow as Record<string, unknown>;
  const currentStatus = normalizeStatus(rowObj.status);
  const existingDeletedAt =
    typeof rowObj.customer_data_deleted_at === 'string' && rowObj.customer_data_deleted_at.trim()
      ? rowObj.customer_data_deleted_at
      : null;
  const lockCheck = canMutateJobUpdate(currentStatus, existingDeletedAt);
  if (!lockCheck.ok) {
    return lockCheck;
  }

  if (updates.finalCost !== undefined && updates.finalCost !== null) {
    const check = validateMoneyAmount(updates.finalCost, 'Final cost');
    if (!check.ok) return check;
  }
  if (updates.advancePaid !== undefined) {
    const check = validateMoneyAmount(updates.advancePaid, 'Advance / Paid amount');
    if (!check.ok) return check;
  }

  const payload: Record<string, unknown> = {};
  if (updates.status) payload.status = updates.status;
  if (updates.finalCost !== undefined) {
    payload.final_amount = updates.finalCost !== null ? roundMoney(updates.finalCost) : null;
  }
  if (updates.advancePaid !== undefined) {
    payload.paid_amount = roundMoney(updates.advancePaid);
  }

  const { data, error } = await supabase
    .from('jobs')
    .update(payload)
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .neq('status', 'Delivered')
    .is('customer_data_deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message || 'Job update nahi ho paya.' };
  }
  if (!data) {
    return {
      ok: false,
      error:
        'Job record lock hai — Delivered ya customer-data-deleted job ko edit nahi kiya ja sakta.',
    };
  }

  const mapped = mapJobRow(data as Record<string, unknown>);
  return {
    ok: true,
    job: {
      ...mapped,
      notes: updates.notes !== undefined ? sanitizeText(updates.notes, 400) : mapped.notes,
      deliveryDate: updates.deliveryDate ?? mapped.deliveryDate,
    },
  };
}

/**
 * Records an additional remaining payment on a Delivered job that still has pending balance.
 * Allows ONLY `paid_amount` to increase up to `final_amount` (or `estimate` if `final_amount` is null).
 */
export async function recordDeliveredJobPayment(
  shopId: string,
  jobId: string,
  addAmount: number,
): Promise<{ ok: true; job: JobCard } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data: existingRow, error: existingError } = await supabase
    .from('jobs')
    .select('id, status, estimate, final_amount, paid_amount, customer_data_deleted_at')
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .maybeSingle();

  if (existingError) {
    return { ok: false, error: existingError.message || 'Job payment status check nahi ho paya.' };
  }
  if (!existingRow) {
    return { ok: false, error: 'Job card nahi mila.' };
  }

  const rowObj = existingRow as Record<string, unknown>;
  const currentStatus = normalizeStatus(rowObj.status);
  const existingDeletedAt =
    typeof rowObj.customer_data_deleted_at === 'string' && rowObj.customer_data_deleted_at.trim()
      ? rowObj.customer_data_deleted_at
      : null;
  const estimateNum = Number(rowObj.estimate ?? 0);
  const paidNum = Number(rowObj.paid_amount ?? 0);
  const finalNum =
    rowObj.final_amount !== null &&
    rowObj.final_amount !== undefined &&
    rowObj.final_amount !== '' &&
    Number.isFinite(Number(rowObj.final_amount))
      ? Number(rowObj.final_amount)
      : null;

  const check = validateDeliveredPaymentAddition({
    currentStatus,
    customerDataDeletedAt: existingDeletedAt,
    estimatedCost: estimateNum,
    finalCost: finalNum,
    currentPaid: paidNum,
    addAmount,
  });
  if (!check.ok) {
    return check;
  }

  const { data, error } = await supabase
    .from('jobs')
    .update({ paid_amount: check.nextPaid })
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .eq('status', 'Delivered')
    .is('customer_data_deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message || 'Payment record nahi ho payi.' };
  }
  if (!data) {
    return { ok: false, error: 'Delivered job payment update nahi ho paya.' };
  }

  return {
    ok: true,
    job: mapJobRow(data as Record<string, unknown>),
  };
}

async function removeStoredJobPhoto(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  photoPath: string | null | undefined,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!photoPath || typeof photoPath !== 'string') return { ok: true };
  const trimmed = photoPath.trim();
  // Inline data:image/* values live directly in photo_path and are erased when photo_path is set to null
  if (!trimmed || /^data:image\//i.test(trimmed)) return { ok: true };

  let bucket = '';
  let objectPath = '';
  const urlMatch = trimmed.match(
    /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/i,
  );

  if (urlMatch) {
    bucket = decodeURIComponent(urlMatch[1]);
    objectPath = decodeURIComponent(urlMatch[2]);
  } else {
    const cleanRel = trimmed.replace(/^\/+/, '');
    const slashIdx = cleanRel.indexOf('/');
    if (slashIdx > 0) {
      bucket = cleanRel.slice(0, slashIdx);
      objectPath = cleanRel.slice(slashIdx + 1);
    } else {
      bucket = 'job-photos';
      objectPath = cleanRel;
    }
  }

  if (!bucket || !objectPath) return { ok: true };

  const { error } = await supabase.storage.from(bucket).remove([objectPath]);
  if (error && !/not found|no such/i.test(error.message || '')) {
    return {
      ok: false,
      error: error.message || 'Storage se customer photo file delete nahi ho payi.',
    };
  }
  return { ok: true };
}

/**
 * DPDP Act Right to Erasure:
 * Deletes any stored photo file from Supabase Storage (if referenced by photo_path),
 * clears ONLY personal identifiers (customer_name, customer_phone, photo_path),
 * and sets customer_data_deleted_at while retaining the anonymised job record as read-only proof.
 * Never deletes the job row.
 */
export async function deleteJobCard(
  shopId: string,
  jobId: string,
  confirmPhrase: string,
): Promise<{ ok: true; job: JobCard } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  if (!isConfirmDeletePhraseValid(confirmPhrase)) {
    return { ok: false, error: 'Customer data delete karne ke liye DELETE type karein.' };
  }

  // Fetch existing status, photo_path & deletion state first
  let existingRes = await supabase
    .from('jobs')
    .select('id, status, photo_path, customer_data_deleted_at')
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .maybeSingle();

  if (existingRes.error && /photo_path/i.test(existingRes.error.message || '')) {
    existingRes = await supabase
      .from('jobs')
      .select('id, status, customer_data_deleted_at')
      .eq('id', jobId)
      .eq('shop_id', shopId)
      .maybeSingle();
  }

  if (existingRes.error) {
    return {
      ok: false,
      error: existingRes.error.message || 'Job verify nahi ho paya.',
    };
  }
  if (!existingRes.data) {
    return { ok: false, error: 'Job card nahi mila.' };
  }

  const existingObj = existingRes.data as Record<string, unknown>;
  const existingDeletedAt =
    typeof existingObj.customer_data_deleted_at === 'string' &&
    existingObj.customer_data_deleted_at.trim().length > 0
      ? existingObj.customer_data_deleted_at
      : null;

  const eligibility = canDeleteCustomerData(
    typeof existingObj.status === 'string' ? existingObj.status : '',
    existingDeletedAt,
  );
  if (!eligibility.ok) {
    return eligibility;
  }

  const storedPhotoPath =
    typeof existingObj.photo_path === 'string' ? existingObj.photo_path : null;
  const storageRemoveRes = await removeStoredJobPhoto(supabase, storedPhotoPath);
  if (!storageRemoveRes.ok) {
    return storageRemoveRes;
  }

  const deletedAt = new Date().toISOString();

  let updateRes = await supabase
    .from('jobs')
    .update({
      customer_name: null,
      customer_phone: null,
      photo_path: null,
      customer_data_deleted_at: deletedAt,
    })
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .in('status', ['Delivered', 'Cancelled'])
    .is('customer_data_deleted_at', null)
    .select('*')
    .maybeSingle();

  // Fallback if photo_path column has not been added to live table yet
  if (updateRes.error && /photo_path/i.test(updateRes.error.message || '')) {
    updateRes = await supabase
      .from('jobs')
      .update({
        customer_name: null,
        customer_phone: null,
        customer_data_deleted_at: deletedAt,
      })
      .eq('id', jobId)
      .eq('shop_id', shopId)
      .in('status', ['Delivered', 'Cancelled'])
      .is('customer_data_deleted_at', null)
      .select('*')
      .maybeSingle();
  }

  if (updateRes.error || !updateRes.data) {
    return {
      ok: false,
      error: updateRes.error?.message ?? 'Customer data delete nahi ho paya.',
    };
  }

  return {
    ok: true,
    job: {
      ...mapJobRow(updateRes.data as Record<string, unknown>),
      customerName: '',
      customerPhone: '',
      photoDataUrl: null,
      photoFilename: null,
      customerDataDeletedAt:
        typeof (updateRes.data as Record<string, unknown>).customer_data_deleted_at === 'string'
          ? String((updateRes.data as Record<string, unknown>).customer_data_deleted_at)
          : deletedAt,
    },
  };
}

/**
 * IDOR-Safe Public Tracking:
 * - Active jobs STRICTLY require BOTH exact Job ID AND matching 10-digit Indian phone number.
 * - Anonymised jobs (customer_data_deleted_at is set) have zero PII and can be verified by Job ID.
 * Executed via Supabase RPC `track_job` so public visitors can never list other customers' jobs.
 */
export async function trackJobPublic(
  rawJobCode: string,
  rawPhone: string,
): Promise<{ ok: true; result: PublicTrackingResult } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const rl = getRateLimitStatus('track');
  if (!rl.allowed) {
    const mins = Math.max(1, Math.ceil(rl.remainingLockMs / 60000));
    return {
      ok: false,
      error: `Security lockout: 5 galat tracking search ke baad ${mins} minute baad try karein.`,
    };
  }

  const jobCode = rawJobCode.trim().toUpperCase();
  const hasPhoneInput = rawPhone.trim().length > 0;
  const phone = extractLast10Digits(rawPhone);

  if (!isValidJobCode(jobCode) || (hasPhoneInput && !isValidIndianPhone(phone))) {
    const next = bumpRateLimit('track');
    const left = Math.max(0, 5 - next.attempts);
    return {
      ok: false,
      error:
        left > 0
          ? `Valid Job ID (jaise JOB-1001) aur sahi 10-digit phone number daalo. (${left} attempt bache)`
          : '5 galat koshish ke baad tracking search 5 minute ke liye lock ho gaya.',
    };
  }

  const { data, error } = await supabase.rpc('track_job', {
    p_job_code: jobCode,
    p_phone: hasPhoneInput ? phone : '',
  });

  if (error) {
    // Do not penalize user attempt count if RPC function is missing in database
    if (/could not find the function|does not exist|schema cache/i.test(error.message)) {
      return {
        ok: false,
        error:
          'Public tracking abhi Supabase me enable nahi hai. supabase/schema.sql se track_job RPC function run karein.',
      };
    }
    const next = bumpRateLimit('track');
    const left = Math.max(0, 5 - next.attempts);
    return {
      ok: false,
      error:
        left > 0
          ? `Job ID ya mobile number match nahi hua. (${left} attempt bache)`
          : '5 galat koshish ke baad tracking search 5 minute ke liye lock ho gaya.',
    };
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!row) {
    const next = bumpRateLimit('track');
    const left = Math.max(0, 5 - next.attempts);
    return {
      ok: false,
      error:
        left > 0
          ? hasPhoneInput
            ? `Job ID ya mobile number match nahi hua. (${left} attempt bache)`
            : `Active job dekhne ke liye registered 10-digit mobile number bhi daalo (ya sahi anonymised Job ID check karein). (${left} attempt bache)`
          : '5 galat koshish ke baad tracking search 5 minute ke liye lock ho gaya.',
    };
  }

  resetRateLimit('track');

  const customerDataDeletedAt =
    typeof row.customer_data_deleted_at === 'string' && row.customer_data_deleted_at.trim()
      ? row.customer_data_deleted_at
      : null;

  // For anonymised jobs, return ONLY job_no, shop_name, status, and customer_data_deleted_at (all other fields null)
  if (customerDataDeletedAt) {
    return {
      ok: true,
      result: {
        jobCode: String(row.job_no ?? row.job_code ?? jobCode),
        shopName: String(row.shop_name ?? '').trim() || 'Repair Shop',
        itemType: null,
        itemModel: '',
        problem: null,
        status: normalizeStatus(row.status),
        deliveryDate: '',
        estimatedCost: null,
        finalCost: null,
        advancePaid: null,
        balanceAmount: null,
        customerDataDeletedAt,
        createdAt: null,
        updatedAt: null,
      },
    };
  }

  const estimateNum = Number(row.estimate ?? row.estimated_cost ?? 0);
  const paidNum = Number(row.paid_amount ?? row.advance_paid ?? 0);
  const rawFinal = row.final_amount !== undefined ? row.final_amount : row.final_cost;
  const finalNum =
    rawFinal !== null && rawFinal !== undefined && rawFinal !== '' && Number.isFinite(Number(rawFinal))
      ? Number(rawFinal)
      : null;

  const billing = calculateJobBilling(estimateNum, paidNum, finalNum);
  const { itemType, itemModel } = parseItem(row.item ?? row.item_type);

  return {
    ok: true,
    result: {
      jobCode: String(row.job_no ?? row.job_code ?? jobCode),
      shopName: String(row.shop_name ?? '').trim() || 'Repair Shop',
      itemType,
      itemModel,
      problem: typeof row.problem === 'string' ? row.problem : '',
      status: normalizeStatus(row.status),
      deliveryDate: typeof row.delivery_date === 'string' ? row.delivery_date : '',
      estimatedCost: Number.isFinite(estimateNum) ? estimateNum : 0,
      finalCost: finalNum,
      advancePaid: billing.advancePaid,
      balanceAmount: billing.balanceAmount,
      customerDataDeletedAt: null,
      createdAt: typeof row.created_at === 'string' ? row.created_at : undefined,
      updatedAt:
        typeof row.updated_at === 'string'
          ? row.updated_at
          : typeof row.created_at === 'string'
          ? row.created_at
          : new Date().toISOString(),
    },
  };
}

/**
 * Payment Upgrade Intent Creator (in-memory only).
 * IMPORTANT: Never marks plan='pro' on the client! Real activation only occurs via
 * HMAC-verified Razorpay / Dodo webhook inside `supabase/functions/payment-webhook/index.ts`.
 */
export function createProPaymentIntent(provider: 'razorpay' | 'dodo'): PaymentIntentRecord {
  return {
    idempotencyKey: `rw_pro_${crypto.randomUUID()}`,
    provider,
    amountPaise: PRO_PLAN_PRICE_PAISE,
    currency: 'INR',
    status: 'awaiting_webhook',
    createdAt: new Date().toISOString(),
  };
}

export async function joinWaitlist(
  emailRaw: string,
  shopCategory: ItemCategory,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const email = emailRaw.trim().toLowerCase();
  if (!isValidEmail(email)) {
    return { ok: false, error: 'Sahi email address daalo.' };
  }

  const { error } = await supabase.from('waitlist').insert({
    email,
    shop_category: shopCategory,
  });

  if (error) {
    if (error.code === '23505') {
      return { ok: true, message: 'Aapka email pehle se waitlist me hai.' };
    }
    return { ok: false, error: 'Waitlist join karne me problem aayi.' };
  }

  return { ok: true, message: 'Aap waitlist me add ho gaye. Launch updates email pe milenge.' };
}

/** DPDP Act Data Export for the authenticated shop owner */
export function exportShopDataJson(shop: ShopProfile, jobs: JobCard[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      standard: 'DPDP Act 2023 (India)',
      shop,
      jobs,
    },
    null,
    2,
  );
}

/** DPDP Act Complete Erasure for a shop owner */
export async function wipeAllShopJobs(
  shopId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };
  const { error } = await supabase.from('jobs').delete().eq('shop_id', shopId);
  if (error) return { ok: false, error: error.message || 'Delete fail hua.' };
  return { ok: true };
}
