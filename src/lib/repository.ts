import type {
  CreateJobInput,
  ItemCategory,
  JobCard,
  JobStatus,
  PaymentIntentRecord,
  PublicTrackingResult,
  RateLimitState,
  ShopProfile,
  WaitlistEntry,
} from '../types/domain';
import {
  FREE_PLAN_JOB_LIMIT,
  PRO_PLAN_PRICE_PAISE,
} from '../types/domain';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import {
  calculateJobBilling,
  evaluateRateLimit,
  formatJobCode,
  isValidEmail,
  isValidIndianPhone,
  isValidJobCode,
  normalizePhone,
  recordFailedAttempt,
  roundMoney,
  sanitizeText,
  validateCreateJobInput,
  validateMoneyAmount,
} from '../utils/security';

const STORAGE_KEYS = {
  users: 'rw_v2_accounts',
  session: 'rw_v2_session',
  jobs: 'rw_v2_jobs',
  waitlist: 'rw_v2_waitlist',
  payments: 'rw_v2_payment_intents',
  rateLimitPrefix: 'rw_v2_rl_',
} as const;

// Known legacy/dummy storage keys cleared automatically on app startup
const LEGACY_DUMMY_KEYS = [
  'repairwala_jobs',
  'repairwala_demo',
  'repairwala_seed',
  'demo_jobs',
  'sample_jobs',
  'jobs_dummy',
  'mock_jobs',
];

interface LocalAccountRecord {
  shop: ShopProfile;
  passwordSalt: string;
  passwordHash: string;
}

export function clearLegacyDummyStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of LEGACY_DUMMY_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota/access errors
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function getRateLimitKey(bucket: 'auth' | 'track'): string {
  return `${STORAGE_KEYS.rateLimitPrefix}${bucket}`;
}

export function getRateLimitStatus(bucket: 'auth' | 'track') {
  const state = readJson<RateLimitState>(getRateLimitKey(bucket), {
    attempts: 0,
    lockedUntil: null,
  });
  return evaluateRateLimit(state, Date.now());
}

function bumpRateLimit(bucket: 'auth' | 'track'): RateLimitState {
  const current = readJson<RateLimitState>(getRateLimitKey(bucket), {
    attempts: 0,
    lockedUntil: null,
  });
  const next = recordFailedAttempt(current, Date.now());
  writeJson(getRateLimitKey(bucket), next);
  return next;
}

function resetRateLimit(bucket: 'auth' | 'track'): void {
  try {
    window.localStorage.removeItem(getRateLimitKey(bucket));
  } catch {
    // Ignore
  }
}

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${saltHex}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomHex(byteLen = 16): string {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Ensures every loaded job always has recalculated balanceAmount (defends against localStorage tampering) */
function hydrateJob(job: JobCard): JobCard {
  const billing = calculateJobBilling(job.estimatedCost, job.advancePaid, job.finalCost);
  return {
    ...job,
    estimatedCost: billing.totalCost && job.finalCost === null ? billing.totalCost : Math.max(0, roundMoney(job.estimatedCost)),
    advancePaid: billing.advancePaid,
    balanceAmount: billing.balanceAmount,
  };
}

export function getStorageModeLabel(): string {
  return isSupabaseConfigured ? 'Supabase Cloud (Postgres + RLS)' : 'Local Secure Fallback (Browser)';
}

export async function getActiveSessionShop(): Promise<ShopProfile | null> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return null;
    const { data: shopRow } = await supabase
      .from('shops')
      .select('*')
      .eq('id', data.user.id)
      .single();
    if (!shopRow) return null;
    return {
      id: shopRow.id,
      shopName: shopRow.shop_name,
      ownerName: shopRow.owner_name,
      email: data.user.email ?? '',
      phone: shopRow.phone,
      address: shopRow.address ?? '',
      role: shopRow.role,
      plan: shopRow.plan,
      planValidUntil: shopRow.plan_valid_until,
      dpdpConsentAt: shopRow.dpdp_consent_at,
      nextJobNumber: shopRow.next_job_number ?? 1001,
      createdAt: shopRow.created_at,
    };
  }

  const session = readJson<{ shopId: string; issuedAt: number } | null>(STORAGE_KEYS.session, null);
  if (!session) return null;
  const accounts = readJson<LocalAccountRecord[]>(STORAGE_KEYS.users, []);
  const match = accounts.find((acc) => acc.shop.id === session.shopId);
  if (!match) {
    window.localStorage.removeItem(STORAGE_KEYS.session);
    return null;
  }
  return match.shop;
}

export async function signupShop(params: {
  shopName: string;
  ownerName: string;
  email: string;
  phone: string;
  password: string;
  address?: string;
  dpdpConsent: boolean;
}): Promise<{ ok: true; shop: ShopProfile } | { ok: false; error: string }> {
  const rl = getRateLimitStatus('auth');
  if (!rl.allowed) {
    return {
      ok: false,
      error: `Bahut zyada galat koshish hui. ${Math.ceil(rl.remainingLockMs / 60000)} minute baad try karo.`,
    };
  }

  const shopName = sanitizeText(params.shopName, 80);
  const ownerName = sanitizeText(params.ownerName, 80);
  const email = params.email.trim().toLowerCase();
  const phone = normalizePhone(params.phone);
  const address = sanitizeText(params.address ?? '', 180);

  if (shopName.length < 2) return { ok: false, error: 'Shop ka naam kam se kam 2 akshar ka daalo.' };
  if (ownerName.length < 2) return { ok: false, error: 'Owner ka naam daalo.' };
  if (!isValidEmail(email)) return { ok: false, error: 'Valid email address daalo.' };
  if (!isValidIndianPhone(phone)) return { ok: false, error: 'Sahi 10-digit Indian mobile number daalo.' };
  if (params.password.length < 8) {
    return { ok: false, error: 'Password kam se kam 8 characters ka rakho.' };
  }
  if (!params.dpdpConsent) {
    return { ok: false, error: 'Account banane ke liye DPDP privacy consent tick karna zaroori hai.' };
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase.auth.signUp({ email, password: params.password });
    if (error || !data.user) {
      bumpRateLimit('auth');
      return { ok: false, error: error?.message ?? 'Signup fail hua. Dobara try karo.' };
    }
    const { error: profileErr } = await supabase.from('shops').insert({
      id: data.user.id,
      shop_name: shopName,
      owner_name: ownerName,
      phone,
      address,
      role: 'owner',
      plan: 'free',
      dpdp_consent_at: new Date().toISOString(),
    });
    if (profileErr) {
      return { ok: false, error: 'Shop profile save nahi ho paya.' };
    }
    resetRateLimit('auth');
    const shop = await getActiveSessionShop();
    if (!shop) return { ok: false, error: 'Email verify karne ke baad login karo.' };
    return { ok: true, shop };
  }

  const accounts = readJson<LocalAccountRecord[]>(STORAGE_KEYS.users, []);
  if (accounts.some((a) => a.shop.email === email)) {
    bumpRateLimit('auth');
    return { ok: false, error: 'Ye email pehle se registered hai. Login karo.' };
  }

  const now = new Date().toISOString();
  const salt = randomHex(16);
  const hash = await hashPassword(params.password, salt);

  const newShop: ShopProfile = {
    id: crypto.randomUUID(),
    shopName,
    ownerName,
    email,
    phone,
    address,
    role: 'owner',
    plan: 'free',
    planValidUntil: null,
    dpdpConsentAt: now,
    nextJobNumber: 1001,
    createdAt: now,
  };

  accounts.push({ shop: newShop, passwordSalt: salt, passwordHash: hash });
  writeJson(STORAGE_KEYS.users, accounts);
  writeJson(STORAGE_KEYS.session, { shopId: newShop.id, issuedAt: Date.now() });
  resetRateLimit('auth');
  return { ok: true, shop: newShop };
}

export async function loginShop(
  emailRaw: string,
  password: string,
): Promise<{ ok: true; shop: ShopProfile } | { ok: false; error: string }> {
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
      error: left > 0 ? `Email ya password galat hai. ${left} attempt bache.` : '5 galat attempts ke baad account 5 minute ke liye lock ho gaya.',
    };
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const next = bumpRateLimit('auth');
      const left = Math.max(0, 5 - next.attempts);
      return {
        ok: false,
        error: left > 0 ? `Galat email ya password. ${left} attempt bache.` : '5 galat attempts ke baad 5 minute lockout active hai.',
      };
    }
    resetRateLimit('auth');
    const shop = await getActiveSessionShop();
    if (!shop) return { ok: false, error: 'Shop profile nahi mila.' };
    return { ok: true, shop };
  }

  const accounts = readJson<LocalAccountRecord[]>(STORAGE_KEYS.users, []);
  const account = accounts.find((a) => a.shop.email === email);
  if (!account) {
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

  const checkHash = await hashPassword(password, account.passwordSalt);
  if (checkHash !== account.passwordHash) {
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

  writeJson(STORAGE_KEYS.session, { shopId: account.shop.id, issuedAt: Date.now() });
  resetRateLimit('auth');
  return { ok: true, shop: account.shop };
}

export async function logoutShop(): Promise<void> {
  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  try {
    window.localStorage.removeItem(STORAGE_KEYS.session);
  } catch {
    // Ignore
  }
}

export async function updateShopProfile(
  shopId: string,
  updates: { shopName: string; ownerName: string; phone: string; address: string },
): Promise<{ ok: true; shop: ShopProfile } | { ok: false; error: string }> {
  const shopName = sanitizeText(updates.shopName, 80);
  const ownerName = sanitizeText(updates.ownerName, 80);
  const phone = normalizePhone(updates.phone);
  const address = sanitizeText(updates.address, 180);

  if (shopName.length < 2) return { ok: false, error: 'Shop naam valid nahi hai.' };
  if (ownerName.length < 2) return { ok: false, error: 'Owner naam valid nahi hai.' };
  if (!isValidIndianPhone(phone)) return { ok: false, error: 'Sahi 10-digit Indian phone daalo.' };

  const supabase = getSupabaseClient();
  if (supabase) {
    const { error } = await supabase
      .from('shops')
      .update({ shop_name: shopName, owner_name: ownerName, phone, address, updated_at: new Date().toISOString() })
      .eq('id', shopId);
    if (error) return { ok: false, error: 'Profile update fail hua.' };
    const refreshed = await getActiveSessionShop();
    if (!refreshed) return { ok: false, error: 'Session expired.' };
    return { ok: true, shop: refreshed };
  }

  const accounts = readJson<LocalAccountRecord[]>(STORAGE_KEYS.users, []);
  const idx = accounts.findIndex((a) => a.shop.id === shopId);
  if (idx === -1) return { ok: false, error: 'Account nahi mila.' };

  // Notice: plan & role fields are explicitly preserved — cannot be modified from profile update
  accounts[idx].shop = {
    ...accounts[idx].shop,
    shopName,
    ownerName,
    phone,
    address,
  };
  writeJson(STORAGE_KEYS.users, accounts);
  return { ok: true, shop: accounts[idx].shop };
}

export async function listShopJobs(shopId: string): Promise<JobCard[]> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase
      .from('jobs')
      .select('*')
      .eq('shop_id', shopId)
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data.map((row) =>
      hydrateJob({
        id: row.id,
        shopId: row.shop_id,
        jobCode: row.job_code,
        customerName: row.customer_name,
        customerPhone: row.customer_phone,
        itemType: row.item_type,
        itemModel: row.item_model ?? '',
        problem: row.problem,
        photoDataUrl: row.photo_path ?? null,
        photoFilename: null,
        estimatedCost: Number(row.estimated_cost),
        advancePaid: Number(row.advance_paid),
        finalCost: row.final_cost !== null ? Number(row.final_cost) : null,
        balanceAmount: Number(row.balance_amount),
        status: row.status,
        deliveryDate: row.delivery_date,
        dpdpConsent: true,
        dpdpConsentAt: row.dpdp_consent_at,
        notes: row.notes ?? '',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }),
    );
  }

  const allJobs = readJson<JobCard[]>(STORAGE_KEYS.jobs, []);
  return allJobs
    .filter((j) => j.shopId === shopId)
    .map(hydrateJob)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createJobCard(
  shop: ShopProfile,
  input: CreateJobInput,
): Promise<{ ok: true; job: JobCard; nextJobNumber: number } | { ok: false; error: string }> {
  const validation = validateCreateJobInput(input);
  if (!validation.ok) return validation;

  const existingJobs = await listShopJobs(shop.id);
  if (shop.plan === 'free' && existingJobs.length >= FREE_PLAN_JOB_LIMIT) {
    return {
      ok: false,
      error: `Free plan limit (${FREE_PLAN_JOB_LIMIT} jobs) poori ho gayi. Pro plan (Rs 299/month) activate karein.`,
    };
  }

  const clean = validation.sanitized;
  const billing = calculateJobBilling(clean.estimatedCost, clean.advancePaid, null);
  const now = new Date().toISOString();

  // Always compute next code sequentially starting at JOB-1001
  const maxExisting = existingJobs.reduce((max, j) => {
    const match = j.jobCode.match(/(\d+)$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, shop.nextJobNumber - 1);
  const seq = Math.max(1001, shop.nextJobNumber, maxExisting + 1);
  const jobCode = formatJobCode(seq);

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase
      .from('jobs')
      .insert({
        shop_id: shop.id,
        job_code: jobCode,
        customer_name: clean.customerName,
        customer_phone: clean.customerPhone,
        item_type: clean.itemType,
        item_model: clean.itemModel ?? '',
        problem: clean.problem,
        photo_path: clean.photoDataUrl ?? null,
        estimated_cost: clean.estimatedCost,
        advance_paid: clean.advancePaid,
        final_cost: null,
        status: 'Pending',
        delivery_date: clean.deliveryDate,
        dpdp_consent: true,
        dpdp_consent_at: now,
        notes: clean.notes ?? '',
      })
      .select()
      .single();

    if (error || !data) {
      return { ok: false, error: 'Job card save nahi ho paya. Dobara try karo.' };
    }
    await supabase.from('shops').update({ next_job_number: seq + 1 }).eq('id', shop.id);
    const created = hydrateJob({
      id: data.id,
      shopId: shop.id,
      jobCode: data.job_code,
      customerName: data.customer_name,
      customerPhone: data.customer_phone,
      itemType: data.item_type,
      itemModel: data.item_model ?? '',
      problem: data.problem,
      photoDataUrl: data.photo_path ?? null,
      photoFilename: clean.photoFilename ?? null,
      estimatedCost: Number(data.estimated_cost),
      advancePaid: Number(data.advance_paid),
      finalCost: null,
      balanceAmount: Number(data.balance_amount),
      status: data.status,
      deliveryDate: data.delivery_date,
      dpdpConsent: true,
      dpdpConsentAt: now,
      notes: data.notes ?? '',
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    });
    return { ok: true, job: created, nextJobNumber: seq + 1 };
  }

  const newJob: JobCard = {
    id: crypto.randomUUID(),
    shopId: shop.id,
    jobCode,
    customerName: clean.customerName,
    customerPhone: clean.customerPhone,
    itemType: clean.itemType,
    itemModel: clean.itemModel ?? '',
    problem: clean.problem,
    photoDataUrl: clean.photoDataUrl ?? null,
    photoFilename: clean.photoFilename ?? null,
    estimatedCost: clean.estimatedCost,
    advancePaid: clean.advancePaid,
    finalCost: null,
    balanceAmount: billing.balanceAmount,
    status: 'Pending',
    deliveryDate: clean.deliveryDate,
    dpdpConsent: true,
    dpdpConsentAt: now,
    notes: clean.notes ?? '',
    createdAt: now,
    updatedAt: now,
  };

  const allJobs = readJson<JobCard[]>(STORAGE_KEYS.jobs, []);
  allJobs.unshift(newJob);
  writeJson(STORAGE_KEYS.jobs, allJobs);

  const accounts = readJson<LocalAccountRecord[]>(STORAGE_KEYS.users, []);
  const accIdx = accounts.findIndex((a) => a.shop.id === shop.id);
  if (accIdx !== -1) {
    accounts[accIdx].shop.nextJobNumber = seq + 1;
    writeJson(STORAGE_KEYS.users, accounts);
  }

  return { ok: true, job: newJob, nextJobNumber: seq + 1 };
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
  if (updates.finalCost !== undefined && updates.finalCost !== null) {
    const check = validateMoneyAmount(updates.finalCost, 'Final cost');
    if (!check.ok) return check;
  }
  if (updates.advancePaid !== undefined) {
    const check = validateMoneyAmount(updates.advancePaid, 'Advance / Paid amount');
    if (!check.ok) return check;
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.status) payload.status = updates.status;
    if (updates.finalCost !== undefined) payload.final_cost = updates.finalCost;
    if (updates.advancePaid !== undefined) payload.advance_paid = updates.advancePaid;
    if (updates.notes !== undefined) payload.notes = sanitizeText(updates.notes, 400);
    if (updates.deliveryDate) payload.delivery_date = updates.deliveryDate;

    const { data, error } = await supabase
      .from('jobs')
      .update(payload)
      .eq('id', jobId)
      .eq('shop_id', shopId)
      .select()
      .single();

    if (error || !data) return { ok: false, error: 'Job update nahi ho paya.' };
    return {
      ok: true,
      job: hydrateJob({
        id: data.id,
        shopId: data.shop_id,
        jobCode: data.job_code,
        customerName: data.customer_name,
        customerPhone: data.customer_phone,
        itemType: data.item_type,
        itemModel: data.item_model ?? '',
        problem: data.problem,
        photoDataUrl: data.photo_path ?? null,
        photoFilename: null,
        estimatedCost: Number(data.estimated_cost),
        advancePaid: Number(data.advance_paid),
        finalCost: data.final_cost !== null ? Number(data.final_cost) : null,
        balanceAmount: Number(data.balance_amount),
        status: data.status,
        deliveryDate: data.delivery_date,
        dpdpConsent: true,
        dpdpConsentAt: data.dpdp_consent_at,
        notes: data.notes ?? '',
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      }),
    };
  }

  const allJobs = readJson<JobCard[]>(STORAGE_KEYS.jobs, []);
  const idx = allJobs.findIndex((j) => j.id === jobId && j.shopId === shopId);
  if (idx === -1) return { ok: false, error: 'Job card nahi mila ya access denied hai.' };

  const current = allJobs[idx];
  const nextFinal = updates.finalCost !== undefined ? updates.finalCost : current.finalCost;
  const nextAdv = updates.advancePaid !== undefined ? roundMoney(updates.advancePaid) : current.advancePaid;
  const billing = calculateJobBilling(current.estimatedCost, nextAdv, nextFinal);

  const updated: JobCard = {
    ...current,
    status: updates.status ?? current.status,
    finalCost: nextFinal !== null ? roundMoney(nextFinal) : null,
    advancePaid: billing.advancePaid,
    balanceAmount: billing.balanceAmount,
    notes: updates.notes !== undefined ? sanitizeText(updates.notes, 400) : current.notes,
    deliveryDate: updates.deliveryDate ?? current.deliveryDate,
    updatedAt: new Date().toISOString(),
  };

  allJobs[idx] = updated;
  writeJson(STORAGE_KEYS.jobs, allJobs);
  return { ok: true, job: updated };
}

/** DPDP Act Right to Erasure: permanently removes a customer's job card & photo */
export async function deleteJobCard(
  shopId: string,
  jobId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { error } = await supabase.from('jobs').delete().eq('id', jobId).eq('shop_id', shopId);
    if (error) return { ok: false, error: 'Delete fail hua.' };
    return { ok: true };
  }

  const allJobs = readJson<JobCard[]>(STORAGE_KEYS.jobs, []);
  const filtered = allJobs.filter((j) => !(j.id === jobId && j.shopId === shopId));
  if (filtered.length === allJobs.length) {
    return { ok: false, error: 'Job nahi mila ya delete permission nahi hai.' };
  }
  writeJson(STORAGE_KEYS.jobs, filtered);
  return { ok: true };
}

/**
 * IDOR-Safe Public Tracking:
 * STRICTLY requires BOTH exact Job ID AND matching 10-digit Indian phone number.
 * Rate limited to 5 failed attempts -> 5-minute lockout.
 */
export async function trackJobPublic(
  rawJobCode: string,
  rawPhone: string,
): Promise<{ ok: true; result: PublicTrackingResult } | { ok: false; error: string }> {
  const rl = getRateLimitStatus('track');
  if (!rl.allowed) {
    const mins = Math.max(1, Math.ceil(rl.remainingLockMs / 60000));
    return {
      ok: false,
      error: `Security lockout: 5 galat tracking search ke baad ${mins} minute baad try karein.`,
    };
  }

  const jobCode = rawJobCode.trim().toUpperCase();
  const phone = normalizePhone(rawPhone);

  if (!isValidJobCode(jobCode) || !isValidIndianPhone(phone)) {
    const next = bumpRateLimit('track');
    const left = Math.max(0, 5 - next.attempts);
    return {
      ok: false,
      error:
        left > 0
          ? `Valid Job ID (jaise JOB-1001) aur 10-digit phone number dono daalo. (${left} attempt bache)`
          : '5 galat koshish ke baad tracking search 5 minute ke liye lock ho gaya.',
    };
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase.rpc('track_job', {
      p_job_code: jobCode,
      p_phone: phone,
    });
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) {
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
    resetRateLimit('track');
    const billing = calculateJobBilling(
      Number(row.estimated_cost),
      Number(row.advance_paid),
      row.final_cost !== null ? Number(row.final_cost) : null,
    );
    return {
      ok: true,
      result: {
        jobCode: row.job_code,
        shopName: row.shop_name,
        itemType: row.item_type,
        itemModel: row.item_model ?? '',
        status: row.status,
        deliveryDate: row.delivery_date,
        estimatedCost: Number(row.estimated_cost),
        finalCost: row.final_cost !== null ? Number(row.final_cost) : null,
        advancePaid: billing.advancePaid,
        balanceAmount: billing.balanceAmount,
        updatedAt: row.updated_at,
      },
    };
  }

  const allJobs = readJson<JobCard[]>(STORAGE_KEYS.jobs, []);
  const accounts = readJson<LocalAccountRecord[]>(STORAGE_KEYS.users, []);
  const matched = allJobs.find(
    (j) => j.jobCode.toUpperCase() === jobCode && normalizePhone(j.customerPhone) === phone,
  );

  if (!matched) {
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

  resetRateLimit('track');
  const shop = accounts.find((a) => a.shop.id === matched.shopId)?.shop;
  const billing = calculateJobBilling(matched.estimatedCost, matched.advancePaid, matched.finalCost);

  // Return strictly minimal public fields (DPDP data minimization — no customer phone/name leaked back)
  return {
    ok: true,
    result: {
      jobCode: matched.jobCode,
      shopName: shop?.shopName ?? 'RepairWala Partner Shop',
      itemType: matched.itemType,
      itemModel: matched.itemModel,
      status: matched.status,
      deliveryDate: matched.deliveryDate,
      estimatedCost: matched.estimatedCost,
      finalCost: matched.finalCost,
      advancePaid: billing.advancePaid,
      balanceAmount: billing.balanceAmount,
      updatedAt: matched.updatedAt,
    },
  };
}

/**
 * Payment Upgrade Intent Creator (Idempotent).
 * IMPORTANT: Never marks plan='pro' on the client! Real activation only occurs via
 * HMAC-verified Razorpay / Dodo webhook inside `supabase/functions/payment-webhook/index.ts`.
 */
export function createProPaymentIntent(provider: 'razorpay' | 'dodo'): PaymentIntentRecord {
  const existing = readJson<PaymentIntentRecord[]>(STORAGE_KEYS.payments, []);
  const pending = existing.find(
    (p) => p.provider === provider && p.status === 'awaiting_webhook',
  );
  if (pending) return pending;

  const intent: PaymentIntentRecord = {
    idempotencyKey: `rw_pro_${crypto.randomUUID()}`,
    provider,
    amountPaise: PRO_PLAN_PRICE_PAISE,
    currency: 'INR',
    status: 'awaiting_webhook',
    createdAt: new Date().toISOString(),
  };
  existing.unshift(intent);
  writeJson(STORAGE_KEYS.payments, existing);
  return intent;
}

export async function joinWaitlist(
  emailRaw: string,
  shopCategory: ItemCategory,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const email = emailRaw.trim().toLowerCase();
  if (!isValidEmail(email)) {
    return { ok: false, error: 'Sahi email address daalo.' };
  }

  const supabase = getSupabaseClient();
  if (supabase) {
    const { error } = await supabase.from('waitlist').insert({
      email,
      shop_category: shopCategory,
    });
    if (error && error.code !== '23505') {
      return { ok: false, error: 'Waitlist join karne me problem aayi.' };
    }
    return { ok: true, message: 'Aap waitlist me add ho gaye. Launch updates email pe milenge.' };
  }

  const list = readJson<WaitlistEntry[]>(STORAGE_KEYS.waitlist, []);
  if (list.some((item) => item.email === email)) {
    return { ok: true, message: 'Aapka email pehle se waitlist me hai.' };
  }
  list.push({ email, shopCategory, createdAt: new Date().toISOString() });
  writeJson(STORAGE_KEYS.waitlist, list);
  return { ok: true, message: 'Badhai! Aap RepairWala early access waitlist me jud gaye.' };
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

/** DPDP Act Complete Local Erasure for a shop owner */
export async function wipeAllShopJobs(shopId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.from('jobs').delete().eq('shop_id', shopId);
    return;
  }
  const allJobs = readJson<JobCard[]>(STORAGE_KEYS.jobs, []);
  writeJson(
    STORAGE_KEYS.jobs,
    allJobs.filter((j) => j.shopId !== shopId),
  );
}
