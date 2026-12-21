import type {
  AuthUser,
  CreateJobInput,
  ItemCategory,
  JobCard,
  JobExpense,
  JobHistoryEntry,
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
import { isEmailNotConfirmedError } from '../utils/passwordReset';
import { prepareJobPhotoForUpload } from '../utils/imageCompression';
import { prepareShopLogoForUpload } from '../utils/logoCompression';
import {
  buildShopLogoStoragePath,
  extractShopLogoStoragePath,
  normalizeStoredLogoPath,
  SHOP_LOGOS_BUCKET,
} from '../utils/shopLogo';
import {
  buildJobPhotoStoragePath,
  extractJobPhotosStorageTarget,
  JOB_PHOTOS_BUCKET,
  normalizeStoredPhotoPath,
  SIGNED_URL_TTL_SECONDS,
  signedPhotoUrlCache,
} from '../utils/photo';
import {
  calculateJobBilling,
  canDeleteCustomerData,
  canMutateJobUpdate,
  evaluateRateLimit,
  evaluateTrackRateLimit,
  extractLast10Digits,
  generateRandomJobCode,
  getIstMonthBoundsIso,
  isConfirmDeletePhraseValid,
  isFreeJobLimitReachedError,
  isValidCategory,
  isValidEmail,
  isValidIndianPhone,
  isValidJobCode,
  maskPhoneNumber,
  MAX_TRACK_ATTEMPTS,
  normalizePhone,
  recordFailedAttempt,
  recordTrackFailedAttempt,
  roundMoney,
  sanitizeText,
  validateAdvanceWithinTotal,
  validateCancelReason,
  validateCreateJobInput,
  validateDeliveredPaymentAddition,
  validateJobExpenseInput,
  validateMoneyAmount,
  validateReviewInput,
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

function getRateLimitStorage(bucket: 'auth' | 'track'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    // Track bucket uses localStorage so refresh/new tab doesn't trivially reset frontend lockout
    return bucket === 'track' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function readRateLimit(bucket: 'auth' | 'track'): RateLimitState {
  const storage = getRateLimitStorage(bucket);
  if (!storage) return { attempts: 0, lockedUntil: null };
  try {
    const raw = storage.getItem(`${RATE_LIMIT_PREFIX}${bucket}`);
    if (!raw) return { attempts: 0, lockedUntil: null };
    return JSON.parse(raw) as RateLimitState;
  } catch {
    return { attempts: 0, lockedUntil: null };
  }
}

function writeRateLimit(bucket: 'auth' | 'track', state: RateLimitState): void {
  const storage = getRateLimitStorage(bucket);
  if (!storage) return;
  try {
    storage.setItem(`${RATE_LIMIT_PREFIX}${bucket}`, JSON.stringify(state));
  } catch {
    // Ignore storage access errors
  }
}

export function getRateLimitStatus(bucket: 'auth' | 'track') {
  const state = readRateLimit(bucket);
  return bucket === 'track'
    ? evaluateTrackRateLimit(state, Date.now())
    : evaluateRateLimit(state, Date.now());
}

function bumpRateLimit(bucket: 'auth' | 'track'): RateLimitState {
  const current = readRateLimit(bucket);
  const next =
    bucket === 'track'
      ? recordTrackFailedAttempt(current, Date.now())
      : recordFailedAttempt(current, Date.now());
  writeRateLimit(bucket, next);
  return next;
}

function resetRateLimit(bucket: 'auth' | 'track'): void {
  const storage = getRateLimitStorage(bucket);
  if (!storage) return;
  try {
    storage.removeItem(`${RATE_LIMIT_PREFIX}${bucket}`);
  } catch {
    // Ignore
  }
}

export function getStorageModeLabel(): string {
  return isSupabaseConfigured ? 'Supabase Cloud (PostgreSQL + RLS)' : 'Supabase Not Configured';
}

function normalizeStatus(raw: unknown): JobStatus {
  if (typeof raw !== 'string') return 'Pending';
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'cancelled') return 'Cancelled';
  const match = JOB_STATUS_ORDER.find((s) => s.toLowerCase() === cleaned);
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
    logoPath: normalizeStoredLogoPath(row.logo_path),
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

  const rawSerial = row.serial_no;
  const serialNo =
    rawSerial !== null && rawSerial !== undefined && Number.isFinite(Number(rawSerial))
      ? Math.floor(Number(rawSerial))
      : null;

  return {
    id: String(row.id ?? ''),
    shopId: String(row.shop_id ?? ''),
    jobCode: String(row.job_no ?? row.job_code ?? ''),
    serialNo,
    customerName: isDeleted || row.customer_name == null ? '' : String(row.customer_name),
    customerPhone:
      isDeleted || row.customer_phone == null ? '' : normalizePhone(String(row.customer_phone)),
    itemType,
    itemModel,
    problem: String(row.problem ?? ''),
    photoPath: isDeleted ? null : normalizeStoredPhotoPath(row.photo_path),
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
    delivered_at:
      typeof row.delivered_at === 'string' && row.delivered_at.trim()
        ? row.delivered_at
        : null,
    cancelled_at:
      typeof row.cancelled_at === 'string' && row.cancelled_at.trim()
        ? row.cancelled_at
        : null,
    cancel_reason:
      typeof row.cancel_reason === 'string' && row.cancel_reason.trim()
        ? row.cancel_reason
        : null,
    createdAt,
    updatedAt,
  };
}

/** Generates a unique random unguessable Job ID (e.g. JOB-8X4K2P), avoiding existing in-memory codes */
export function computeNextJobNo(existingJobs: readonly Pick<JobCard, 'jobCode'>[]): string {
  const taken = new Set(existingJobs.map((j) => j.jobCode.trim().toUpperCase()));
  for (let i = 0; i < 20; i += 1) {
    const candidate = generateRandomJobCode();
    if (!taken.has(candidate)) return candidate;
  }
  return generateRandomJobCode(8);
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
  | { ok: true; user: AuthUser | null; needsEmailConfirmation: boolean; email: string }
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
      email,
    };
  }

  return {
    ok: true,
    user: { id: data.user.id, email: data.user.email ?? email },
    needsEmailConfirmation: false,
    email: data.user.email ?? email,
  };
}

export async function loginWithEmail(
  emailRaw: string,
  password: string,
): Promise<
  | { ok: true; user: AuthUser }
  | { ok: false; error: string; needsEmailConfirmation?: boolean; email?: string }
> {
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
    // Do not penalize rate limit for unconfirmed email; let UI switch to OTP verification
    if (isEmailNotConfirmedError(error)) {
      return {
        ok: false,
        error: 'Email abhi verify nahi hua hai. Apna 6-digit verification code daalein.',
        needsEmailConfirmation: true,
        email,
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
  signedPhotoUrlCache.clear();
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

export function getShopLogoPublicUrl(logoPath: string | null | undefined): string | null {
  const objectPath = extractShopLogoStoragePath(logoPath);
  if (!objectPath) return null;
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data } = supabase.storage.from(SHOP_LOGOS_BUCKET).getPublicUrl(objectPath);
  return typeof data?.publicUrl === 'string' && data.publicUrl.trim() ? data.publicUrl.trim() : null;
}

export async function uploadOrReplaceShopLogo(
  shop: ShopProfile,
  file: File,
): Promise<{ ok: true; shop: ShopProfile } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const prep = await prepareShopLogoForUpload(file);
  if (!prep.ok) return prep;

  const pathRes = buildShopLogoStoragePath(shop.id, prep.logo.ext);
  if (!pathRes.ok) return pathRes;

  const oldLogoPath = normalizeStoredLogoPath(shop.logoPath);

  // 1. Upload new file first (upsert: false, first folder = shop.id)
  const uploadRes = await supabase.storage
    .from(SHOP_LOGOS_BUCKET)
    .upload(pathRes.path, prep.logo.blob, {
      contentType: prep.logo.contentType,
      upsert: false,
      cacheControl: '31536000',
    });

  if (uploadRes.error) {
    return {
      ok: false,
      error: uploadRes.error.message || 'Shop logo upload nahi ho paya. Dobara try karein.',
    };
  }

  // 2. Update shops.logo_path
  const updateRes = await supabase
    .from('shops')
    .update({ logo_path: pathRes.path })
    .eq('id', shop.id)
    .eq('owner_id', shop.ownerId)
    .select('*')
    .single();

  if (updateRes.error || !updateRes.data) {
    // Clean up newly uploaded orphan file
    const { error: cleanupErr } = await supabase.storage
      .from(SHOP_LOGOS_BUCKET)
      .remove([pathRes.path]);
    if (cleanupErr) {
      console.warn('[RepairWala] Orphan shop logo cleanup failed:', cleanupErr.message);
    }
    return {
      ok: false,
      error:
        updateRes.error?.message ||
        'Logo upload hua lekin shop profile me save nahi ho paya. Dobara try karein.',
    };
  }

  // 3. Delete old storage object if any (non-blocking cleanup)
  const oldObjectPath = extractShopLogoStoragePath(oldLogoPath);
  if (oldObjectPath && oldObjectPath !== pathRes.path) {
    const { error: oldDelErr } = await supabase.storage
      .from(SHOP_LOGOS_BUCKET)
      .remove([oldObjectPath]);
    if (oldDelErr && !/not found|no such/i.test(oldDelErr.message || '')) {
      console.warn('[RepairWala] Old shop logo storage cleanup failed:', oldDelErr.message);
    }
  }

  return {
    ok: true,
    shop: mapShopRow(
      updateRes.data as Record<string, unknown>,
      shop.email,
      shop.hasSuccessfulPayment,
    ),
  };
}

export async function removeShopLogo(
  shop: ShopProfile,
): Promise<{ ok: true; shop: ShopProfile } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const oldLogoPath = normalizeStoredLogoPath(shop.logoPath);

  // 1. Clear shops.logo_path first
  const updateRes = await supabase
    .from('shops')
    .update({ logo_path: null })
    .eq('id', shop.id)
    .eq('owner_id', shop.ownerId)
    .select('*')
    .single();

  if (updateRes.error || !updateRes.data) {
    return {
      ok: false,
      error: updateRes.error?.message || 'Shop logo remove nahi ho paya. Dobara try karein.',
    };
  }

  // 2. Delete storage object (non-blocking cleanup)
  const oldObjectPath = extractShopLogoStoragePath(oldLogoPath);
  if (oldObjectPath) {
    const { error: delErr } = await supabase.storage
      .from(SHOP_LOGOS_BUCKET)
      .remove([oldObjectPath]);
    if (delErr && !/not found|no such/i.test(delErr.message || '')) {
      console.warn('[RepairWala] Shop logo storage cleanup failed:', delErr.message);
    }
  }

  return {
    ok: true,
    shop: mapShopRow(
      updateRes.data as Record<string, unknown>,
      shop.email,
      shop.hasSuccessfulPayment,
    ),
  };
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
    const jobs = orderedRes.data.map((row) => mapJobRow(row as Record<string, unknown>));
    void batchSignJobPhotoUrls(jobs.map((j) => j.photoPath));
    return { ok: true, jobs };
  }

  // Fallback query without order if table does not expose a created_at column
  const fallbackRes = await supabase.from('jobs').select('*').eq('shop_id', shopId);
  if (fallbackRes.error || !fallbackRes.data) {
    return {
      ok: false,
      error: fallbackRes.error?.message ?? 'Jobs load nahi ho paaye.',
    };
  }

  const jobs = fallbackRes.data.map((row) => mapJobRow(row as Record<string, unknown>));
  void batchSignJobPhotoUrls(jobs.map((j) => j.photoPath));
  return { ok: true, jobs };
}

/**
 * Fetches exact count of job cards created in the current Asia/Kolkata (IST) calendar month.
 * No status filter is applied (Cancelled, Delivered, Repairing, Pending all count).
 * Uses head: true so no rows are transferred.
 */
export async function fetchMonthlyJobCount(
  shopId: string,
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const cleanShopId = typeof shopId === 'string' ? shopId.trim() : '';
  if (!cleanShopId) {
    return { ok: false, error: 'Shop ID missing.' };
  }
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { startIso, endIso } = getIstMonthBoundsIso();
  const { count, error } = await supabase
    .from('jobs')
    .select('id', { count: 'exact', head: true })
    .eq('shop_id', cleanShopId)
    .gte('created_at', startIso)
    .lt('created_at', endIso);

  if (error || typeof count !== 'number') {
    return {
      ok: false,
      error: error?.message ?? 'Monthly usage count load nahi ho paya.',
    };
  }

  return { ok: true, count: Math.max(0, count) };
}

export async function createJobCard(
  shop: ShopProfile,
  input: CreateJobInput,
): Promise<
  | { ok: true; job: JobCard; nextJobNumber: number }
  | { ok: false; error: string; limitReached?: boolean }
> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const validation = validateCreateJobInput(input);
  if (!validation.ok) return validation;

  const existingRes = await listShopJobs(shop.id);
  const existingJobs = existingRes.ok ? existingRes.jobs : [];
  // Do NOT block job creation using the loaded jobs list length; backend enforces the authoritative IST-month quota.

  const clean = validation.sanitized;
  const itemText = serializeItem(clean.itemType, clean.itemModel);
  const takenCodes = new Set(existingJobs.map((j) => j.jobCode.trim().toUpperCase()));

  let insertedRow: Record<string, unknown> | null = null;
  let lastError: { code?: string; message?: string } | null = null;

  // Retry random Job ID generation if the DB reports a unique constraint conflict (23505)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let jobNo = generateRandomJobCode();
    let guard = 0;
    while (takenCodes.has(jobNo) && guard < 10) {
      jobNo = generateRandomJobCode();
      guard += 1;
    }
    takenCodes.add(jobNo);

    const fullPayload = {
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
      delivery_date: clean.deliveryDate,
      notes: clean.notes ?? '',
    };

    let insertRes = await supabase.from('jobs').insert(fullPayload).select('*').single();

    // Graceful fallback if live DB table has not yet added delivery_date / notes columns
    if (
      insertRes.error &&
      /(delivery_date|notes)/i.test(insertRes.error.message || '')
    ) {
      const { delivery_date: _d, notes: _n, ...legacyPayload } = fullPayload;
      insertRes = await supabase.from('jobs').insert(legacyPayload).select('*').single();
    }

    if (!insertRes.error && insertRes.data) {
      insertedRow = insertRes.data as Record<string, unknown>;
      lastError = null;
      break;
    }

    lastError = insertRes.error;
    if (insertRes.error?.code !== '23505') {
      break;
    }
  }

  if (!insertedRow) {
    if (isFreeJobLimitReachedError(lastError?.message)) {
      return {
        ok: false,
        error: FREE_LIMIT_REACHED_MESSAGE,
        limitReached: true,
      };
    }
    return {
      ok: false,
      error: lastError?.message ?? 'Job card save nahi ho paya. Dobara try karo.',
    };
  }

  const mapped = mapJobRow(insertedRow);
  return {
    ok: true,
    job: {
      ...mapped,
      deliveryDate: mapped.deliveryDate || clean.deliveryDate,
      notes: mapped.notes || (clean.notes ?? ''),
    },
    nextJobNumber: existingJobs.length + 2,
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
    deliveryDate?: string | null;
  },
): Promise<{ ok: true; job: JobCard } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  // Enforce Delivered lock & read-only lock after customer data deletion before attempting any update
  const { data: existingRow, error: existingError } = await supabase
    .from('jobs')
    .select('id, status, estimate, final_amount, paid_amount, customer_data_deleted_at, delivered_at, cancelled_at, cancel_reason')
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

  const existingEst = Number(rowObj.estimate ?? 0);
  const existingFinal =
    rowObj.final_amount !== null &&
    rowObj.final_amount !== undefined &&
    rowObj.final_amount !== '' &&
    Number.isFinite(Number(rowObj.final_amount))
      ? Number(rowObj.final_amount)
      : null;
  const existingPaid = Number(rowObj.paid_amount ?? 0);

  const effectiveFinal =
    updates.finalCost !== undefined ? updates.finalCost : existingFinal;
  const effectivePaid =
    updates.advancePaid !== undefined ? updates.advancePaid : existingPaid;

  const capCheck = validateAdvanceWithinTotal({
    estimatedCost: existingEst,
    finalCost: effectiveFinal,
    advancePaid: effectivePaid,
  });
  if (!capCheck.ok) {
    return capCheck;
  }

  const payload: Record<string, unknown> = {};
  if (updates.status) payload.status = updates.status;
  if (updates.finalCost !== undefined) {
    payload.final_amount = updates.finalCost !== null ? roundMoney(updates.finalCost) : null;
  }
  if (updates.advancePaid !== undefined) {
    payload.paid_amount = roundMoney(updates.advancePaid);
  }
  if (updates.notes !== undefined) {
    payload.notes = sanitizeText(updates.notes, 400);
  }
  if (updates.deliveryDate !== undefined) {
    if (updates.deliveryDate === null || updates.deliveryDate.trim() === '') {
      payload.delivery_date = null;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(updates.deliveryDate.trim())) {
      payload.delivery_date = updates.deliveryDate.trim();
    }
  }

  let updateRes = await supabase
    .from('jobs')
    .update(payload)
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .neq('status', 'Delivered')
    .is('customer_data_deleted_at', null)
    .select('*')
    .maybeSingle();

  // Graceful fallback if live DB table does not have delivery_date / notes columns yet
  if (updateRes.error && /(delivery_date|notes)/i.test(updateRes.error.message || '')) {
    const { delivery_date: _d, notes: _n, ...legacyPayload } = payload;
    updateRes = await supabase
      .from('jobs')
      .update(legacyPayload)
      .eq('id', jobId)
      .eq('shop_id', shopId)
      .neq('status', 'Delivered')
      .is('customer_data_deleted_at', null)
      .select('*')
      .maybeSingle();
  }

  if (updateRes.error) {
    return { ok: false, error: updateRes.error.message || 'Job update nahi ho paya.' };
  }
  if (!updateRes.data) {
    return {
      ok: false,
      error:
        'Job record lock hai — Delivered ya customer-data-deleted job ko edit nahi kiya ja sakta.',
    };
  }

  const mapped = mapJobRow(updateRes.data as Record<string, unknown>);
  return {
    ok: true,
    job: {
      ...mapped,
      notes: updates.notes !== undefined ? sanitizeText(updates.notes, 400) : mapped.notes,
      deliveryDate:
        updates.deliveryDate === undefined
          ? mapped.deliveryDate
          : updates.deliveryDate === null || updates.deliveryDate.trim() === ''
          ? ''
          : mapped.deliveryDate || updates.deliveryDate.trim(),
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
    .select('id, status, estimate, final_amount, paid_amount, customer_data_deleted_at, delivered_at, cancelled_at, cancel_reason')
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

/**
 * Cancels an active job card (owner side only).
 * Sends ONLY status = 'Cancelled' and cancel_reason = trimmed reason.
 * Never sends cancelled_at or delivered_at — the database trigger sets them.
 */
export async function cancelJobCard(
  shopId: string,
  jobId: string,
  rawReason: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const check = validateCancelReason(rawReason);
  if (!check.ok) {
    return check;
  }

  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase
    .from('jobs')
    .update({
      status: 'Cancelled',
      cancel_reason: check.value,
    })
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .neq('status', 'Delivered')
    .neq('status', 'Cancelled')
    .is('customer_data_deleted_at', null)
    .select('*')
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message || 'Job cancel nahi ho paya.' };
  }
  if (!data) {
    return {
      ok: false,
      error: 'Job cancel nahi ho sakta (already Delivered, Cancelled ya read-only).',
    };
  }

  return { ok: true };
}

export async function batchSignJobPhotoUrls(
  rawPaths: readonly (string | null | undefined)[],
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const toFetchSet = new Set<string>();

  for (const raw of rawPaths) {
    const target = extractJobPhotosStorageTarget(raw);
    if (!target || target.bucket !== JOB_PHOTOS_BUCKET) continue;
    const cached = signedPhotoUrlCache.get(target.objectPath);
    if (cached) {
      result[target.objectPath] = cached;
    } else {
      toFetchSet.add(target.objectPath);
    }
  }

  const toFetch = Array.from(toFetchSet);
  if (toFetch.length === 0) return result;

  const supabase = getSupabaseClient();
  if (!supabase) return result;

  const CHUNK_SIZE = 50;
  for (let i = 0; i < toFetch.length; i += CHUNK_SIZE) {
    const chunk = toFetch.slice(i, i + CHUNK_SIZE);
    const { data, error } = await supabase.storage
      .from(JOB_PHOTOS_BUCKET)
      .createSignedUrls(chunk, SIGNED_URL_TTL_SECONDS);

    if (error || !Array.isArray(data)) continue;
    for (const item of data) {
      if (item && typeof item.path === 'string' && typeof item.signedUrl === 'string' && item.signedUrl) {
        signedPhotoUrlCache.set(item.path, item.signedUrl, SIGNED_URL_TTL_SECONDS);
        result[item.path] = item.signedUrl;
      }
    }
  }

  return result;
}

export async function getJobPhotoSignedUrl(
  photoPath: string | null | undefined,
  options?: { forceRefresh?: boolean },
): Promise<{ ok: true; signedUrl: string } | { ok: false; error: string }> {
  const target = extractJobPhotosStorageTarget(photoPath);
  if (!target) {
    return { ok: false, error: 'Photo path valid nahi hai.' };
  }

  if (options?.forceRefresh) {
    signedPhotoUrlCache.invalidate(target.objectPath);
  } else {
    const cached = signedPhotoUrlCache.get(target.objectPath);
    if (cached) {
      return { ok: true, signedUrl: cached };
    }
  }

  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase.storage
    .from(target.bucket)
    .createSignedUrl(target.objectPath, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    return {
      ok: false,
      error: error?.message || 'Photo load karne ke liye signed URL nahi ban paya.',
    };
  }

  signedPhotoUrlCache.set(target.objectPath, data.signedUrl, SIGNED_URL_TTL_SECONDS);
  return { ok: true, signedUrl: data.signedUrl };
}

export async function uploadAndAttachJobPhoto(
  shopId: string,
  jobId: string,
  file: File,
): Promise<{ ok: true; job: JobCard; signedUrl: string | null } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const existingRes = await supabase
    .from('jobs')
    .select('id, status, customer_data_deleted_at')
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .maybeSingle();

  if (existingRes.error) {
    return { ok: false, error: existingRes.error.message || 'Job verify nahi ho paya.' };
  }
  if (!existingRes.data) {
    return { ok: false, error: 'Job card nahi mila.' };
  }

  const existingRow = existingRes.data as Record<string, unknown>;
  const lockCheck = canMutateJobUpdate(
    typeof existingRow.status === 'string' ? existingRow.status : '',
    typeof existingRow.customer_data_deleted_at === 'string'
      ? existingRow.customer_data_deleted_at
      : null,
  );
  if (!lockCheck.ok) return lockCheck;

  const prep = await prepareJobPhotoForUpload(file);
  if (!prep.ok) return prep;

  const pathRes = buildJobPhotoStoragePath(shopId, jobId, prep.photo.ext);
  if (!pathRes.ok) return pathRes;

  const uploadRes = await supabase.storage
    .from(JOB_PHOTOS_BUCKET)
    .upload(pathRes.path, prep.photo.blob, {
      contentType: prep.photo.contentType,
      upsert: false,
      cacheControl: '3600',
    });

  if (uploadRes.error) {
    return {
      ok: false,
      error: uploadRes.error.message || 'Photo upload nahi ho paya. Dobara try karein.',
    };
  }

  const updateRes = await supabase
    .from('jobs')
    .update({ photo_path: pathRes.path })
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .is('customer_data_deleted_at', null)
    .select('*')
    .maybeSingle();

  if (updateRes.error || !updateRes.data) {
    await supabase.storage.from(JOB_PHOTOS_BUCKET).remove([pathRes.path]);
    return {
      ok: false,
      error:
        updateRes.error?.message ||
        'Photo upload hua lekin job card me link save nahi ho paya. Dobara try karein.',
    };
  }

  const mapped = mapJobRow(updateRes.data as Record<string, unknown>);
  const signedRes = await getJobPhotoSignedUrl(mapped.photoPath, { forceRefresh: true });
  return {
    ok: true,
    job: mapped,
    signedUrl: signedRes.ok ? signedRes.signedUrl : null,
  };
}

export async function replaceJobPhoto(
  shopId: string,
  jobId: string,
  file: File,
): Promise<
  | { ok: true; job: JobCard; signedUrl: string | null; warning?: string }
  | { ok: false; error: string }
> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const existingRes = await supabase
    .from('jobs')
    .select('id, status, photo_path, customer_data_deleted_at')
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .maybeSingle();

  if (existingRes.error) {
    return { ok: false, error: existingRes.error.message || 'Job verify nahi ho paya.' };
  }
  if (!existingRes.data) {
    return { ok: false, error: 'Job card nahi mila.' };
  }

  const existingRow = existingRes.data as Record<string, unknown>;
  const lockCheck = canMutateJobUpdate(
    typeof existingRow.status === 'string' ? existingRow.status : '',
    typeof existingRow.customer_data_deleted_at === 'string'
      ? existingRow.customer_data_deleted_at
      : null,
  );
  if (!lockCheck.ok) return lockCheck;

  const oldPhotoPath = normalizeStoredPhotoPath(existingRow.photo_path);

  const prep = await prepareJobPhotoForUpload(file);
  if (!prep.ok) return prep;

  const pathRes = buildJobPhotoStoragePath(shopId, jobId, prep.photo.ext);
  if (!pathRes.ok) return pathRes;

  const uploadRes = await supabase.storage
    .from(JOB_PHOTOS_BUCKET)
    .upload(pathRes.path, prep.photo.blob, {
      contentType: prep.photo.contentType,
      upsert: false,
      cacheControl: '3600',
    });

  if (uploadRes.error) {
    return {
      ok: false,
      error: uploadRes.error.message || 'Naya photo upload nahi ho paya. Purana photo safe hai.',
    };
  }

  const updateRes = await supabase
    .from('jobs')
    .update({ photo_path: pathRes.path })
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .is('customer_data_deleted_at', null)
    .select('*')
    .maybeSingle();

  if (updateRes.error || !updateRes.data) {
    await supabase.storage.from(JOB_PHOTOS_BUCKET).remove([pathRes.path]);
    return {
      ok: false,
      error:
        updateRes.error?.message ||
        'Naya photo job card me update nahi ho paya. Purana photo safe hai.',
    };
  }

  let warning: string | undefined;
  if (oldPhotoPath && oldPhotoPath !== pathRes.path) {
    const delOldRes = await removeStoredJobPhoto(supabase, oldPhotoPath);
    if (!delOldRes.ok) {
      warning = `Naya photo save ho gaya, lekin purana storage file clean nahi ho paya: ${delOldRes.error}`;
    }
  }

  const mapped = mapJobRow(updateRes.data as Record<string, unknown>);
  const signedRes = await getJobPhotoSignedUrl(mapped.photoPath, { forceRefresh: true });
  return {
    ok: true,
    job: mapped,
    signedUrl: signedRes.ok ? signedRes.signedUrl : null,
    ...(warning ? { warning } : {}),
  };
}

export async function deleteJobPhoto(
  shopId: string,
  jobId: string,
): Promise<{ ok: true; job: JobCard } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const existingRes = await supabase
    .from('jobs')
    .select('id, status, photo_path, customer_data_deleted_at')
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .maybeSingle();

  if (existingRes.error) {
    return { ok: false, error: existingRes.error.message || 'Job verify nahi ho paya.' };
  }
  if (!existingRes.data) {
    return { ok: false, error: 'Job card nahi mila.' };
  }

  const existingRow = existingRes.data as Record<string, unknown>;
  const lockCheck = canMutateJobUpdate(
    typeof existingRow.status === 'string' ? existingRow.status : '',
    typeof existingRow.customer_data_deleted_at === 'string'
      ? existingRow.customer_data_deleted_at
      : null,
  );
  if (!lockCheck.ok) return lockCheck;

  const currentPhotoPath = normalizeStoredPhotoPath(existingRow.photo_path);
  if (currentPhotoPath) {
    const storageRemoveRes = await removeStoredJobPhoto(supabase, currentPhotoPath);
    if (!storageRemoveRes.ok) {
      return storageRemoveRes;
    }
  }

  const updateRes = await supabase
    .from('jobs')
    .update({ photo_path: null })
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .is('customer_data_deleted_at', null)
    .select('*')
    .maybeSingle();

  if (updateRes.error || !updateRes.data) {
    return {
      ok: false,
      error: updateRes.error?.message || 'Job card se photo remove nahi ho paya.',
    };
  }

  signedPhotoUrlCache.invalidate(currentPhotoPath);
  return {
    ok: true,
    job: mapJobRow(updateRes.data as Record<string, unknown>),
  };
}

async function removeStoredJobPhoto(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  photoPath: string | null | undefined,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const target = extractJobPhotosStorageTarget(photoPath);
  if (!target) return { ok: true };

  signedPhotoUrlCache.invalidate(target.objectPath);

  const { error } = await supabase.storage.from(target.bucket).remove([target.objectPath]);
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
    .select('id, status, photo_path, customer_data_deleted_at, delivered_at, cancelled_at, cancel_reason')
    .eq('id', jobId)
    .eq('shop_id', shopId)
    .maybeSingle();

  if (existingRes.error && /photo_path/i.test(existingRes.error.message || '')) {
    existingRes = await supabase
      .from('jobs')
      .select('id, status, customer_data_deleted_at, delivered_at, cancelled_at, cancel_reason')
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
      photoPath: null,
      customerDataDeletedAt:
        typeof (updateRes.data as Record<string, unknown>).customer_data_deleted_at === 'string'
          ? String((updateRes.data as Record<string, unknown>).customer_data_deleted_at)
          : deletedAt,
    },
  };
}

/**
 * IDOR-Safe Public Tracking (Read-Only, No OTP):
 * - Active jobs STRICTLY require BOTH exact Job ID AND matching 10-digit Indian phone number.
 * - Returns only limited fields (jobCode, shopName, maskedPhone, status, problem, deliveryDate, balanceAmount).
 * - Wrong ID or wrong mobile returns ONLY the generic error "Job not found".
 * - Frontend-only rate limit: 10 wrong attempts in 15 minutes -> 15-minute temporary block.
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
      error: `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`,
    };
  }

  const jobCode = rawJobCode.trim().toUpperCase();
  const hasPhoneInput = rawPhone.trim().length > 0;
  const phone = extractLast10Digits(rawPhone);

  if (!isValidJobCode(jobCode) || (hasPhoneInput && !isValidIndianPhone(phone))) {
    const next = bumpRateLimit('track');
    if (next.lockedUntil && next.lockedUntil > Date.now()) {
      return {
        ok: false,
        error: `Too many failed attempts (${MAX_TRACK_ATTEMPTS} in 15 min). Try again in 15 minutes.`,
      };
    }
    return { ok: false, error: 'Job not found' };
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
    if (next.lockedUntil && next.lockedUntil > Date.now()) {
      return {
        ok: false,
        error: `Too many failed attempts (${MAX_TRACK_ATTEMPTS} in 15 min). Try again in 15 minutes.`,
      };
    }
    return { ok: false, error: 'Job not found' };
  }

  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!row) {
    const next = bumpRateLimit('track');
    if (next.lockedUntil && next.lockedUntil > Date.now()) {
      return {
        ok: false,
        error: `Too many failed attempts (${MAX_TRACK_ATTEMPTS} in 15 min). Try again in 15 minutes.`,
      };
    }
    return { ok: false, error: 'Job not found' };
  }

  resetRateLimit('track');

  const customerDataDeletedAt =
    typeof row.customer_data_deleted_at === 'string' && row.customer_data_deleted_at.trim()
      ? row.customer_data_deleted_at
      : null;

  // For anonymised jobs, return ONLY job_no, shop_name, status, and customer_data_deleted_at
  if (customerDataDeletedAt) {
    return {
      ok: true,
      result: {
        jobCode: String(row.job_no ?? row.job_code ?? jobCode),
        shopName: String(row.shop_name ?? '').trim() || 'Repair Shop',
        maskedPhone: null,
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

  // Prefer server-computed balance from updated track_job RPC; fallback safely if legacy RPC is live
  const hasServerBalance =
    row.balance !== undefined && row.balance !== null && Number.isFinite(Number(row.balance));
  const fallbackBilling = calculateJobBilling(
    Number(row.estimate ?? row.estimated_cost ?? 0),
    Number(row.paid_amount ?? row.advance_paid ?? 0),
    row.final_amount !== null && row.final_amount !== undefined && row.final_amount !== ''
      ? Number(row.final_amount)
      : null,
  );
  const balanceAmount = hasServerBalance
    ? Math.max(0, roundMoney(Number(row.balance)))
    : fallbackBilling.balanceAmount;

  const maskedPhone =
    typeof row.masked_phone === 'string' && row.masked_phone.trim()
      ? row.masked_phone.trim()
      : hasPhoneInput
      ? maskPhoneNumber(phone)
      : null;

  const shopLogoPath = normalizeStoredLogoPath(row.logo_path ?? row.shop_logo_path);

  return {
    ok: true,
    result: {
      jobCode: String(row.job_no ?? row.job_code ?? jobCode),
      shopName: String(row.shop_name ?? '').trim() || 'Repair Shop',
      shopLogoPath,
      maskedPhone,
      itemType: null,
      itemModel: '',
      problem: typeof row.problem === 'string' ? row.problem : '',
      status: normalizeStatus(row.status),
      deliveryDate: typeof row.delivery_date === 'string' ? row.delivery_date : '',
      // Never expose raw cost/expense/estimate/profit on customer tracking view
      estimatedCost: null,
      finalCost: null,
      advancePaid: null,
      balanceAmount,
      customerDataDeletedAt: null,
      createdAt: null,
      updatedAt:
        typeof row.updated_at === 'string'
          ? row.updated_at
          : typeof row.created_at === 'string'
          ? row.created_at
          : null,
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

function parseNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? roundMoney(num) : null;
}

function mapJobHistoryRow(row: Record<string, unknown>): JobHistoryEntry {
  return {
    id: String(row.id ?? ''),
    job_id: String(row.job_id ?? ''),
    shop_id: String(row.shop_id ?? ''),
    event_type: String(row.event_type ?? ''),
    old_status: typeof row.old_status === 'string' && row.old_status.trim() ? row.old_status : null,
    new_status: typeof row.new_status === 'string' && row.new_status.trim() ? row.new_status : null,
    old_paid_amount: parseNullableNumber(row.old_paid_amount),
    new_paid_amount: parseNullableNumber(row.new_paid_amount),
    old_final_amount: parseNullableNumber(row.old_final_amount),
    new_final_amount: parseNullableNumber(row.new_final_amount),
    changed_fields: Array.isArray(row.changed_fields)
      ? row.changed_fields.filter((v): v is string => typeof v === 'string')
      : [],
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
  };
}

/**
 * Read-only owner history fetch from public.job_history.
 * Never inserts, updates, or deletes history rows.
 */
export async function listJobHistory(
  jobId: string,
  shopId: string,
): Promise<{ ok: true; data: JobHistoryEntry[] } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase
    .from('job_history')
    .select(
      'id, job_id, shop_id, event_type, old_status, new_status, old_paid_amount, new_paid_amount, old_final_amount, new_final_amount, changed_fields, created_at',
    )
    .eq('job_id', jobId)
    .eq('shop_id', shopId)
    .order('created_at', { ascending: true });

  if (error) {
    return {
      ok: false,
      error: error.message || 'Job history load nahi ho payi.',
    };
  }

  return {
    ok: true,
    data: (data ?? []).map((row) => mapJobHistoryRow(row as Record<string, unknown>)),
  };
}

function mapJobExpenseRow(row: Record<string, unknown>): JobExpense {
  const num = Number(row.amount ?? 0);
  return {
    id: String(row.id ?? ''),
    job_id: String(row.job_id ?? ''),
    shop_id: String(row.shop_id ?? ''),
    label: String(row.label ?? ''),
    amount: Number.isFinite(num) ? roundMoney(num) : 0,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : '',
  };
}

/** Lists owner-only expenses for a job ordered by created_at ascending. */
export async function listJobExpenses(
  jobId: string,
  shopId: string,
): Promise<{ ok: true; data: JobExpense[] } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase
    .from('job_expenses')
    .select('id, job_id, shop_id, label, amount, created_at, updated_at')
    .eq('job_id', jobId)
    .eq('shop_id', shopId)
    .order('created_at', { ascending: true });

  if (error) {
    return {
      ok: false,
      error: error.message || 'Kharcha list load nahi ho payi.',
    };
  }

  return {
    ok: true,
    data: (data ?? []).map((row) => mapJobExpenseRow(row as Record<string, unknown>)),
  };
}

/** Adds an owner-only job expense after validating label (1-100 trimmed) and amount (>0 and <= 1,000,000). */
export async function addJobExpense(
  jobId: string,
  shopId: string,
  label: string,
  amount: number | string,
): Promise<{ ok: true; data: JobExpense } | { ok: false; error: string }> {
  const check = validateJobExpenseInput(label, amount);
  if (!check.ok) return check;

  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase
    .from('job_expenses')
    .insert({
      job_id: jobId,
      shop_id: shopId,
      label: check.label,
      amount: check.amount,
    })
    .select('id, job_id, shop_id, label, amount, created_at, updated_at')
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error?.message || 'Kharcha add nahi ho paya.',
    };
  }

  return {
    ok: true,
    data: mapJobExpenseRow(data as Record<string, unknown>),
  };
}

/** Deletes an owner-only job expense filtered strictly by both expense id and shop_id. */
export async function deleteJobExpense(
  expenseId: string,
  shopId: string,
): Promise<{ ok: true; data: { id: string } } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase
    .from('job_expenses')
    .delete()
    .eq('id', expenseId)
    .eq('shop_id', shopId)
    .select('id')
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      error: error.message || 'Kharcha delete nahi ho paya.',
    };
  }
  if (!data) {
    return { ok: false, error: 'Kharcha record nahi mila.' };
  }

  return { ok: true, data: { id: String((data as Record<string, unknown>).id ?? expenseId) } };
}

/**
 * Fetches minimal expense rows (job_id, amount) for a list of job IDs scoped by shop_id.
 * Returns empty array immediately without calling Supabase when jobIds is empty.
 */
export async function listJobExpensesForJobs(
  jobIds: readonly string[],
  shopId: string,
): Promise<{ ok: true; data: { job_id: string; amount: number }[] } | { ok: false; error: string }> {
  if (!Array.isArray(jobIds) || jobIds.length === 0) {
    return { ok: true, data: [] };
  }

  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase
    .from('job_expenses')
    .select('job_id, amount')
    .eq('shop_id', shopId)
    .in('job_id', jobIds as string[]);

  if (error) {
    return {
      ok: false,
      error: error.message || 'Monthly expenses load nahi ho paye.',
    };
  }

  return {
    ok: true,
    data: (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      const num = Number(r.amount ?? 0);
      return {
        job_id: String(r.job_id ?? ''),
        amount: Number.isFinite(num) ? roundMoney(num) : 0,
      };
    }),
  };
}

/**
 * Submits a customer review strictly via the submit_job_review RPC.
 * Never inserts into public.job_reviews directly. Never logs phone or job code.
 */
export async function submitJobReview(
  jobCode: string,
  phone: string,
  rating: number,
  text: string,
): Promise<{ ok: true; data: { ok: boolean; code: string } } | { ok: false; error: string }> {
  const check = validateReviewInput(rating, text);
  if (!check.ok) return check;

  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase.rpc('submit_job_review', {
    p_job_code: jobCode.trim().toUpperCase(),
    p_phone: phone.trim(),
    p_rating: rating,
    p_review_text: typeof text === 'string' ? text.trim() : '',
  });

  if (error) {
    return { ok: false, error: error.message || 'Review submit nahi ho paya.' };
  }

  const row = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    data: {
      ok: Boolean(row.ok),
      code: typeof row.code === 'string' ? row.code : '',
    },
  };
}

/**
 * Checks whether a delivered job already has a review via get_job_review_status RPC.
 * Never logs phone or job code.
 */
export async function getJobReviewStatus(
  jobCode: string,
  phone: string,
): Promise<
  { ok: true; data: { ok: boolean; has_review: boolean; rating: number | null } } | { ok: false; error: string }
> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase.rpc('get_job_review_status', {
    p_job_code: jobCode.trim().toUpperCase(),
    p_phone: phone.trim(),
  });

  if (error) {
    return { ok: false, error: error.message || 'Review status load nahi ho paya.' };
  }

  const row = (data ?? {}) as Record<string, unknown>;
  const rawRating = row.rating;
  const rating =
    rawRating !== null && rawRating !== undefined && Number.isFinite(Number(rawRating))
      ? Math.round(Number(rawRating))
      : null;

  return {
    ok: true,
    data: {
      ok: Boolean(row.ok),
      has_review: Boolean(row.has_review),
      rating,
    },
  };
}

/**
 * Owner read-only SELECT from public.job_reviews for a single job card scoped by shop_id.
 * Never inserts, updates, or deletes job_reviews.
 */
export async function listJobReview(
  jobId: string,
  shopId: string,
): Promise<
  | { ok: true; data: { rating: number; review_text: string | null; created_at: string } | null }
  | { ok: false; error: string }
> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };

  const { data, error } = await supabase
    .from('job_reviews')
    .select('rating, review_text, created_at')
    .eq('job_id', jobId)
    .eq('shop_id', shopId)
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message || 'Customer review load nahi ho paya.' };
  }

  if (!data) {
    return { ok: true, data: null };
  }

  const row = data as Record<string, unknown>;
  const ratingNum = Number(row.rating ?? 0);
  return {
    ok: true,
    data: {
      rating: Number.isFinite(ratingNum) ? Math.round(ratingNum) : 0,
      review_text:
        typeof row.review_text === 'string' && row.review_text.trim()
          ? row.review_text
          : null,
      created_at: typeof row.created_at === 'string' ? row.created_at : '',
    },
  };
}
