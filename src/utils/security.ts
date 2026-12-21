import type {
  CreateJobInput,
  ItemCategory,
  JobCard,
  JobStatus,
  PlanTier,
  RateLimitState,
} from '../types/domain';
import {
  FREE_PLAN_JOB_LIMIT,
  ITEM_CATEGORIES,
  JOB_STATUS_ORDER,
  PRO_FIRST_MONTH_PRICE_INR,
  PRO_PLAN_PRICE_INR,
} from '../types/domain';

const MAX_MONETARY_AMOUNT = 1_000_000;
export const MAX_LOGIN_ATTEMPTS = 5;
export const RATE_LIMIT_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_TRACK_ATTEMPTS = 10;
export const TRACK_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const TRACK_RATE_LIMIT_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB
/** Unambiguous uppercase alphanumeric charset (excludes confusing 0, O, 1, I) */
export const JOB_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const JOB_CODE_RANDOM_LENGTH = 6;

const BLOCKED_EXTENSIONS = [
  '.php',
  '.phtml',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.html',
  '.htm',
  '.svg',
  '.xml',
  '.sh',
  '.exe',
  '.bat',
  '.cmd',
  '.py',
];

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

/** Strips ASCII control characters, angle brackets used in HTML injection, trims & bounds length */
export function sanitizeText(value: unknown, maxLength = 200): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/** Normalizes and extracts strictly 10-digit Indian mobile number when +91, 91, or leading 0 prefix is used */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

/** Extracts the last 10 numeric digits so +91, 91, or 0 prefixes match consistently */
export function extractLast10Digits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/** Validates a 10-digit Indian mobile number (starts with 6-9) */
export function isValidIndianPhone(raw: string): boolean {
  const normalized = normalizePhone(raw);
  return /^[6-9]\d{9}$/.test(normalized);
}

export function isValidEmail(raw: string): boolean {
  const cleaned = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned) && cleaned.length <= 120;
}

/** Masks a phone number for public tracking display, keeping only the last 4 digits */
export function maskPhoneNumber(raw: string): string {
  const digits = extractLast10Digits(raw);
  if (digits.length < 4) return '******';
  return `${'*'.repeat(Math.max(6, digits.length - 4))}${digits.slice(-4)}`;
}

/**
 * Validates both:
 * - Legacy sequential Job IDs (e.g. JOB-1001, JOB-1042)
 * - New random unguessable Job IDs (e.g. JOB-8X4K2P, excluding 0, O, 1, I)
 */
export function isValidJobCode(raw: string): boolean {
  const cleaned = raw.trim().toUpperCase();
  return /^JOB-\d{4,}$/.test(cleaned) || /^JOB-[2-9A-HJ-NP-Z]{6,10}$/.test(cleaned);
}

/**
 * Generates a random, unguessable Job ID (e.g. JOB-8X4K2P) using CSPRNG.
 * Excludes confusing characters 0, O, 1, I.
 */
export function generateRandomJobCode(length = JOB_CODE_RANDOM_LENGTH): string {
  const safeLen = Math.max(6, Math.min(10, Math.floor(length)));
  const alphaLen = JOB_CODE_ALPHABET.length; // 32 (divides 256 evenly — zero modulo bias)
  const bytes = new Uint8Array(safeLen);

  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure random generator is unavailable in this environment.');
  }

  let suffix = '';
  for (let i = 0; i < safeLen; i += 1) {
    suffix += JOB_CODE_ALPHABET[bytes[i] % alphaLen];
  }
  return `JOB-${suffix}`;
}

export function formatJobCode(sequenceNumber: number): string {
  const safeNum = Math.max(1001, Math.floor(sequenceNumber));
  return `JOB-${safeNum}`;
}

export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // Fixed Asia/Kolkata (UTC+5:30)

/** Returns local calendar date in YYYY-MM-DD format (avoids UTC offset shifting IST dates). */
export function getLocalTodayIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns Asia/Kolkata (IST, UTC+5:30) calendar date in YYYY-MM-DD format. */
export function getIstTodayIso(nowMs: number = Date.now()): string {
  const shifted = new Date(nowMs + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Converts an ISO timestamp string to an Asia/Kolkata (IST, UTC+5:30) YYYY-MM-DD calendar date. */
export function toIstDateIso(iso: string | null | undefined): string {
  if (!iso || typeof iso !== 'string' || !iso.trim()) return '';
  const parsedMs = Date.parse(iso);
  if (Number.isNaN(parsedMs)) return '';
  return getIstTodayIso(parsedMs);
}

/** Returns true when deliveryDate has passed and the job is not yet Delivered (and not anonymised). */
export function isJobOverdue(
  job: Pick<JobCard, 'deliveryDate' | 'status' | 'customerDataDeletedAt'>,
  todayIsoDate: string = getIstTodayIso(),
): boolean {
  if (isJobAnonymized(job)) return false;
  const normalizedStatus = typeof job.status === 'string' ? job.status.trim().toLowerCase() : '';
  if (normalizedStatus === 'delivered' || normalizedStatus === 'cancelled') return false;
  const dateStr = typeof job.deliveryDate === 'string' ? job.deliveryDate.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  return dateStr < todayIsoDate;
}

/** Returns only non-cancelled jobs with pending balance > 0 for the Khata ledger. */
export function filterKhataJobs(jobs: readonly JobCard[]) {
  return jobs
    .filter((job) => job.status !== 'Cancelled')
    .map((job) => ({
      job,
      billing: calculateJobBilling(job.estimatedCost, job.advancePaid, job.finalCost, job.status),
    }))
    .filter((entry) => entry.billing.balanceAmount > 0);
}

export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100) / 100;
}

function normalizeNullableNonNegativeMoney(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return roundMoney(num);
}

/**
 * Single authoritative effective-balance helper used across list rows, detail, bills, Khata, WhatsApp & stats.
 * Rule:
 * - Cancelled jobs always have an effective balance of 0 (no money is to be collected).
 * - All other statuses: max(0, (finalCost ?? estimatedCost ?? 0) - (advancePaid ?? 0)).
 */
export function getEffectiveJobBalance(params: {
  estimatedCost?: number | null;
  advancePaid?: number | null;
  finalCost?: number | null;
  status?: JobStatus | string | null;
}): number {
  const normalizedStatus = typeof params.status === 'string' ? params.status.trim().toLowerCase() : '';
  if (normalizedStatus === 'cancelled') {
    return 0;
  }

  const safeEst = normalizeNullableNonNegativeMoney(params.estimatedCost) ?? 0;
  const safeAdv = normalizeNullableNonNegativeMoney(params.advancePaid) ?? 0;
  const safeFinal = normalizeNullableNonNegativeMoney(params.finalCost);

  const totalCost = safeFinal !== null ? safeFinal : safeEst;
  const diff = roundMoney(totalCost - safeAdv);
  return diff > 0 ? diff : 0;
}

/**
 * Resolves customer-visible balance for public tracking:
 * - Cancelled jobs always resolve to 0 (even if a legacy/stale RPC returns a balance).
 * - Otherwise prefers finite server-computed balance, falling back to getEffectiveJobBalance.
 */
export function resolveTrackingBalance(params: {
  status?: JobStatus | string | null;
  serverBalance?: unknown;
  estimatedCost?: unknown;
  advancePaid?: unknown;
  finalCost?: unknown;
}): number {
  const normalizedStatus = typeof params.status === 'string' ? params.status.trim().toLowerCase() : '';
  if (normalizedStatus === 'cancelled') {
    return 0;
  }

  if (
    params.serverBalance !== undefined &&
    params.serverBalance !== null &&
    params.serverBalance !== '' &&
    Number.isFinite(Number(params.serverBalance))
  ) {
    return Math.max(0, roundMoney(Number(params.serverBalance)));
  }

  return getEffectiveJobBalance({
    estimatedCost: normalizeNullableNonNegativeMoney(params.estimatedCost) ?? 0,
    advancePaid: normalizeNullableNonNegativeMoney(params.advancePaid) ?? 0,
    finalCost: normalizeNullableNonNegativeMoney(params.finalCost),
    status: params.status,
  });
}

/**
 * Authoritative billing recalculation.
 * NEVER trust a balance sent from UI or API payload — always recompute from source fields.
 * Preserves recorded totalCost and advancePaid for history, while returning balanceAmount = 0 when Cancelled.
 */
export function calculateJobBilling(
  estimatedCost: number,
  advancePaid: number,
  finalCost: number | null,
  status?: JobStatus | string | null,
): {
  totalCost: number;
  advancePaid: number;
  balanceAmount: number;
  overpaidAmount: number;
} {
  const safeEst = normalizeNullableNonNegativeMoney(estimatedCost) ?? 0;
  const safeAdv = normalizeNullableNonNegativeMoney(advancePaid) ?? 0;
  const safeFinal = normalizeNullableNonNegativeMoney(finalCost);

  const totalCost = safeFinal !== null ? safeFinal : safeEst;
  const diff = roundMoney(totalCost - safeAdv);

  return {
    totalCost,
    advancePaid: safeAdv,
    balanceAmount: getEffectiveJobBalance({
      estimatedCost: safeEst,
      advancePaid: safeAdv,
      finalCost: safeFinal,
      status,
    }),
    overpaidAmount: diff < 0 ? Math.abs(diff) : 0,
  };
}

export function validateMoneyAmount(
  raw: unknown,
  label: string,
): { ok: true; value: number } | { ok: false; error: string } {
  const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim());
  if (!Number.isFinite(num)) {
    return { ok: false, error: `${label} ek sahi number hona chahiye.` };
  }
  if (num < 0) {
    return { ok: false, error: `${label} negative nahi ho sakta.` };
  }
  if (num > MAX_MONETARY_AMOUNT) {
    return { ok: false, error: `${label} Rs 10,00,000 se zyada nahi ho sakta.` };
  }
  return { ok: true, value: roundMoney(num) };
}

export function validateCreateJobInput(
  input: CreateJobInput,
): { ok: true; sanitized: CreateJobInput } | { ok: false; error: string } {
  const customerName = sanitizeText(input.customerName, 80);
  if (customerName.length < 2) {
    return { ok: false, error: 'Customer ka naam kam se kam 2 akshar ka hona chahiye.' };
  }

  const customerPhone = normalizePhone(input.customerPhone);
  if (!isValidIndianPhone(customerPhone)) {
    return { ok: false, error: 'Sahi 10-digit Indian mobile number daalo (6-9 se shuru).' };
  }

  if (!ITEM_CATEGORIES.includes(input.itemType)) {
    return { ok: false, error: 'Sahi item category chuno (Motor, Mobile, Bike, AC, Other).' };
  }

  const itemModel = sanitizeText(input.itemModel ?? '', 80);
  const problem = sanitizeText(input.problem, 500);
  if (problem.length < 3) {
    return { ok: false, error: 'Problem description kam se kam 3 akshar ka hona chahiye.' };
  }

  const estCheck = validateMoneyAmount(input.estimatedCost, 'Estimated cost');
  if (!estCheck.ok) return estCheck;

  const advCheck = validateMoneyAmount(input.advancePaid, 'Advance amount');
  if (!advCheck.ok) return advCheck;

  if (advCheck.value > estCheck.value) {
    return {
      ok: false,
      error: 'Advance amount, estimated cost se zyada nahi ho sakta.',
    };
  }

  if (!input.deliveryDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.deliveryDate)) {
    return { ok: false, error: 'Delivery date select karo.' };
  }

  if (input.dpdpConsent !== true) {
    return {
      ok: false,
      error: 'DPDP consent checkbox tick karna zaroori hai (customer permission).',
    };
  }

  const notes = sanitizeText(input.notes ?? '', 400);

  return {
    ok: true,
    sanitized: {
      customerName,
      customerPhone,
      itemType: input.itemType,
      itemModel,
      problem,
      estimatedCost: estCheck.value,
      advancePaid: advCheck.value,
      deliveryDate: input.deliveryDate,
      dpdpConsent: true,
      notes,
    },
  };
}

/** Validates allowed image extension, MIME type, rejects dangerous/double extensions, and checks size */
export function validateUploadMetadata(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true; safeFilename: string; ext: string } | { ok: false; error: string } {
  const lowerName = file.name.trim().toLowerCase();

  // Reject any dangerous extension anywhere in filename (blocks shell.php.jpg, x.svg.png)
  const parts = lowerName.split('.');
  if (parts.length < 2) {
    return { ok: false, error: 'Sirf .jpg, .png, ya .webp photo upload kar sakte hain.' };
  }
  for (const part of parts.slice(1)) {
    if (BLOCKED_EXTENSIONS.includes(`.${part}`)) {
      return {
        ok: false,
        error: 'Security check: Ye file type (.php/.js/.html/.svg etc.) allowed nahi hai.',
      };
    }
  }

  const rawExt = `.${parts[parts.length - 1]}`;
  const validExts = ['.jpg', '.jpeg', '.png', '.webp'];
  if (!validExts.includes(rawExt)) {
    return { ok: false, error: 'Sirf JPG, PNG, ya WEBP photo hi allow hai.' };
  }

  const canonicalExt = ALLOWED_IMAGE_MIME_TO_EXT[file.type];
  if (!canonicalExt) {
    return { ok: false, error: 'Invalid image MIME type. Sirf JPG, PNG, ya WEBP upload karo.' };
  }

  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'Photo size 3 MB se chhota hona chahiye.' };
  }

  const randomToken =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

  return {
    ok: true,
    safeFilename: `job-${randomToken}${canonicalExt}`,
    ext: canonicalExt,
  };
}

/** Verifies real image file header magic bytes so renamed scripts cannot masquerade as images */
export function verifyImageMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    const riff =
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
    const webp =
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    return riff && webp;
  }
  return false;
}

/** Validates that advance/paid amount never exceeds the effective total (finalCost or estimatedCost). */
export function validateAdvanceWithinTotal(params: {
  estimatedCost: number;
  finalCost: number | null;
  advancePaid: number;
}): { ok: true; totalCap: number } | { ok: false; error: string } {
  const totalCap =
    params.finalCost !== null && Number.isFinite(params.finalCost) && params.finalCost >= 0
      ? roundMoney(params.finalCost)
      : roundMoney(Math.max(0, params.estimatedCost));
  const safeAdv = roundMoney(Math.max(0, params.advancePaid));
  if (safeAdv > totalCap) {
    return {
      ok: false,
      error: `Advance / paid amount total cost (${formatINR(totalCap)}) se zyada nahi ho sakta.`,
    };
  }
  return { ok: true, totalCap };
}

/** Pure sliding rate-limiter state machine (5 failed attempts -> 5-minute lockout) for login/auth */
export function evaluateRateLimit(
  state: RateLimitState,
  nowMs: number,
): { allowed: boolean; remainingLockMs: number; attemptsLeft: number } {
  if (state.lockedUntil && state.lockedUntil > nowMs) {
    return {
      allowed: false,
      remainingLockMs: state.lockedUntil - nowMs,
      attemptsLeft: 0,
    };
  }
  if (state.lockedUntil && state.lockedUntil <= nowMs) {
    return {
      allowed: true,
      remainingLockMs: 0,
      attemptsLeft: MAX_LOGIN_ATTEMPTS,
    };
  }
  return {
    allowed: true,
    remainingLockMs: 0,
    attemptsLeft: Math.max(0, MAX_LOGIN_ATTEMPTS - state.attempts),
  };
}

export function recordFailedAttempt(state: RateLimitState, nowMs: number): RateLimitState {
  const activeBase = state.lockedUntil && state.lockedUntil <= nowMs ? 0 : state.attempts;
  const nextAttempts = activeBase + 1;
  if (nextAttempts >= MAX_LOGIN_ATTEMPTS) {
    return {
      attempts: nextAttempts,
      lockedUntil: nowMs + RATE_LIMIT_LOCKOUT_MS,
    };
  }
  return {
    attempts: nextAttempts,
    lockedUntil: null,
  };
}

/**
 * Pure sliding-window rate limiter for public tracking (frontend-only safeguard):
 * Blocks for 15 minutes after 10 wrong attempts within a 15-minute window.
 */
export function evaluateTrackRateLimit(
  state: RateLimitState,
  nowMs: number,
): { allowed: boolean; remainingLockMs: number; attemptsLeft: number } {
  if (state.lockedUntil && state.lockedUntil > nowMs) {
    return {
      allowed: false,
      remainingLockMs: state.lockedUntil - nowMs,
      attemptsLeft: 0,
    };
  }
  const cutoff = nowMs - TRACK_RATE_LIMIT_WINDOW_MS;
  const recent = Array.isArray(state.attemptTimestamps)
    ? state.attemptTimestamps.filter((ts) => typeof ts === 'number' && ts > cutoff && ts <= nowMs)
    : [];
  if (state.lockedUntil && state.lockedUntil <= nowMs) {
    return {
      allowed: true,
      remainingLockMs: 0,
      attemptsLeft: MAX_TRACK_ATTEMPTS,
    };
  }
  return {
    allowed: true,
    remainingLockMs: 0,
    attemptsLeft: Math.max(0, MAX_TRACK_ATTEMPTS - recent.length),
  };
}

export function recordTrackFailedAttempt(state: RateLimitState, nowMs: number): RateLimitState {
  const cutoff = nowMs - TRACK_RATE_LIMIT_WINDOW_MS;
  const base =
    state.lockedUntil && state.lockedUntil <= nowMs
      ? []
      : Array.isArray(state.attemptTimestamps)
      ? state.attemptTimestamps.filter((ts) => typeof ts === 'number' && ts > cutoff && ts <= nowMs)
      : [];
  const nextTimestamps = [...base, nowMs];
  if (nextTimestamps.length >= MAX_TRACK_ATTEMPTS) {
    return {
      attempts: nextTimestamps.length,
      attemptTimestamps: nextTimestamps,
      lockedUntil: nowMs + TRACK_RATE_LIMIT_LOCKOUT_MS,
    };
  }
  return {
    attempts: nextTimestamps.length,
    attemptTimestamps: nextTimestamps,
    lockedUntil: null,
  };
}

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? roundMoney(amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: safe % 1 === 0 ? 0 : 2,
  }).format(safe);
}

export function getStatusProgressIndex(status: JobStatus): number {
  const idx = JOB_STATUS_ORDER.indexOf(status);
  return idx >= 0 ? idx : 0;
}

/** Returns true once a job has been Delivered and its proof fields must stay locked. */
export function isJobLockedAfterDelivery(status: JobStatus | string | null | undefined): boolean {
  return typeof status === 'string' && status.trim().toLowerCase() === 'delivered';
}

/** Customer data deletion is allowed ONLY when status is Delivered or Cancelled. */
export function canDeleteCustomerData(
  status: JobStatus | string | null | undefined,
  customerDataDeletedAt?: string | null,
): { ok: true } | { ok: false; error: string } {
  if (customerDataDeletedAt && customerDataDeletedAt.trim().length > 0) {
    return { ok: false, error: 'Customer data pehle hi delete ho chuka hai.' };
  }
  const normalized = typeof status === 'string' ? status.trim().toLowerCase() : '';
  if (normalized !== 'delivered' && normalized !== 'cancelled') {
    return {
      ok: false,
      error: 'Customer data sirf Delivered ya Cancelled job par hi delete kiya ja sakta hai.',
    };
  }
  return { ok: true };
}

export const CANCEL_REASON_MIN_LENGTH = 3;
export const CANCEL_REASON_MAX_LENGTH = 500;

const CANCELLABLE_JOB_STATUSES = new Set(['pending', 'repairing', 'ready']);

/** Returns true ONLY for Pending, Repairing, or Ready (case-insensitive, trimmed). */
export function canCancelJobStatus(status: JobStatus | string | null | undefined): boolean {
  if (typeof status !== 'string') return false;
  return CANCELLABLE_JOB_STATUSES.has(status.trim().toLowerCase());
}

/** Validates cancel reason: required, trimmed length 3 to 500 characters. */
export function validateCancelReason(
  raw: unknown,
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (trimmed.length === 0) {
    return { ok: false, error: 'Cancel reason likhna zaroori hai.' };
  }
  if (trimmed.length < CANCEL_REASON_MIN_LENGTH) {
    return {
      ok: false,
      error: `Cancel reason kam se kam ${CANCEL_REASON_MIN_LENGTH} characters ka hona chahiye.`,
    };
  }
  if (trimmed.length > CANCEL_REASON_MAX_LENGTH) {
    return {
      ok: false,
      error: `Cancel reason ${CANCEL_REASON_MAX_LENGTH} characters se zyada nahi ho sakta.`,
    };
  }
  return { ok: true, value: trimmed };
}

/** Formats an ISO timestamp into readable date + time in Asia/Kolkata (IST). */
export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso || typeof iso !== 'string' || !iso.trim()) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(parsed);
}

/**
 * Validates adding a remaining payment to a Delivered job:
 * - Job must be Delivered and NOT anonymised
 * - Additional amount must be > 0 (paid_amount can only increase)
 * - Resulting paid_amount cannot exceed finalCost (or estimatedCost if finalCost is null)
 */
export function validateDeliveredPaymentAddition(params: {
  currentStatus: JobStatus | string | null | undefined;
  customerDataDeletedAt?: string | null;
  estimatedCost: number;
  finalCost: number | null;
  currentPaid: number;
  addAmount: unknown;
}): { ok: true; nextPaid: number; remainingBalance: number } | { ok: false; error: string } {
  if (params.customerDataDeletedAt && params.customerDataDeletedAt.trim().length > 0) {
    return {
      ok: false,
      error: 'Customer data delete hone ke baad job record read-only hai.',
    };
  }
  if (!isJobLockedAfterDelivery(params.currentStatus)) {
    return {
      ok: false,
      error: 'Delivered job payment helper sirf Delivered jobs ke liye hai.',
    };
  }

  const amountCheck = validateMoneyAmount(params.addAmount, 'Payment amount');
  if (!amountCheck.ok) return amountCheck;

  if (amountCheck.value <= 0) {
    return { ok: false, error: 'Payment amount ₹0 se zyada honi chahiye.' };
  }

  const cap =
    params.finalCost !== null && Number.isFinite(params.finalCost) && params.finalCost >= 0
      ? roundMoney(params.finalCost)
      : roundMoney(Math.max(0, params.estimatedCost));
  const safeCurrentPaid = roundMoney(Math.max(0, params.currentPaid));
  const pendingBalance = getEffectiveJobBalance({
    estimatedCost: params.estimatedCost,
    advancePaid: safeCurrentPaid,
    finalCost: params.finalCost,
    status: params.currentStatus,
  });

  if (pendingBalance <= 0) {
    return { ok: false, error: 'Is Delivered job par koi baki balance pending nahi hai.' };
  }

  const nextPaid = roundMoney(safeCurrentPaid + amountCheck.value);
  if (nextPaid > cap) {
    return {
      ok: false,
      error: `Payment baki balance (${formatINR(pendingBalance)}) se zyada nahi ho sakti.`,
    };
  }

  return {
    ok: true,
    nextPaid,
    remainingBalance: getEffectiveJobBalance({
      estimatedCost: params.estimatedCost,
      advancePaid: nextPaid,
      finalCost: params.finalCost,
      status: params.currentStatus,
    }),
  };
}

/** Rejects general edits when customer data is deleted (read-only) or the existing job is already Delivered. */
export function canMutateJobUpdate(
  existingStatus: JobStatus | string | null | undefined,
  customerDataDeletedAt?: string | null,
): { ok: true } | { ok: false; error: string } {
  if (customerDataDeletedAt && customerDataDeletedAt.trim().length > 0) {
    return {
      ok: false,
      error: 'Customer data delete hone ke baad job record read-only hai — edit nahi ki ja sakti.',
    };
  }
  if (isJobLockedAfterDelivery(existingStatus)) {
    return {
      ok: false,
      error:
        'Delivered job lock hai — sirf baki payment add ki ja sakti hai; status, final cost ya details edit nahi hongi.',
    };
  }
  return { ok: true };
}

/** Strictly requires typing DELETE before erasing customer personal data. */
export function isConfirmDeletePhraseValid(input: string): boolean {
  return input.trim() === 'DELETE';
}

/** Returns true when customer personal data has been erased under DPDP Act. */
export function isJobAnonymized(
  job: Pick<JobCard, 'customerDataDeletedAt'> | { customerDataDeletedAt?: string | null },
): boolean {
  return Boolean(job.customerDataDeletedAt && job.customerDataDeletedAt.trim().length > 0);
}

/** Strips personal customer identifiers (name, phone, photos) while retaining the job record. */
export function anonymizeJobRecord(job: JobCard, deletedAtIso: string): JobCard {
  return {
    ...job,
    customerName: '',
    customerPhone: '',
    photoPath: null,
    customerDataDeletedAt: deletedAtIso,
  };
}

/** Builds a safe wa.me link with sanitized Hinglish status message */
export function buildWhatsAppUrl(job: JobCard, shopName: string, mode: 'status' | 'khata' = 'status'): string {
  if (isJobAnonymized(job)) return '';
  const phone = normalizePhone(job.customerPhone);
  if (!isValidIndianPhone(phone)) return '';
  const billing = calculateJobBilling(job.estimatedCost, job.advancePaid, job.finalCost, job.status);
  const safeShop = sanitizeText(shopName, 60) || 'RepairWala Shop';
  const safeCustomer = sanitizeText(job.customerName, 60);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const trackUrl = origin ? `${origin}/track?id=${encodeURIComponent(job.jobCode)}` : '';

  const balanceLine =
    billing.balanceAmount > 0
      ? `Baki Paisa (Balance): ${formatINR(billing.balanceAmount)}`
      : `Payment Status: Full Paid (${formatINR(0)} balance)`;

  let message = '';
  if (job.status === 'Cancelled') {
    message = [
      `Namaste ${safeCustomer} ji,`,
      `${safeShop} me aapke repair job ka update:`,
      `Job ID: ${job.jobCode}`,
      `Item: ${job.itemType}${job.itemModel ? ` (${job.itemModel})` : ''}`,
      `Status: Cancelled`,
      trackUrl ? `Details Dekhein: ${trackUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  } else if (mode === 'khata') {
    message = [
      `Namaste ${safeCustomer} ji,`,
      `${safeShop} se payment reminder:`,
      `Job ID: ${job.jobCode} (${job.itemType}${job.itemModel ? ` - ${job.itemModel}` : ''})`,
      `Status: ${job.status}`,
      `Total Bill: ${formatINR(billing.totalCost)}`,
      `Advance Jama: ${formatINR(billing.advancePaid)}`,
      balanceLine,
      trackUrl ? `Live Status: ${trackUrl}` : '',
      `Kripya baki payment clear karein. Dhanyawad.`,
    ]
      .filter(Boolean)
      .join('\n');
  } else if (job.status === 'Ready') {
    message = [
      `Namaste ${safeCustomer} ji,`,
      `Aapka kaam ready hai!`,
      `Shop: ${safeShop}`,
      `Job ID: ${job.jobCode}`,
      `Item: ${job.itemType}${job.itemModel ? ` (${job.itemModel})` : ''}`,
      `Status: Ready`,
      `Total Cost: ${formatINR(billing.totalCost)}`,
      `Advance: ${formatINR(billing.advancePaid)}`,
      balanceLine,
      trackUrl ? `Live Status: ${trackUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  } else {
    message = [
      `Namaste ${safeCustomer} ji,`,
      `${safeShop} me aapke repair job ka update:`,
      `Job ID: ${job.jobCode}`,
      `Item: ${job.itemType}${job.itemModel ? ` (${job.itemModel})` : ''}`,
      `Status: ${job.status}`,
      job.deliveryDate ? `Delivery Date: ${job.deliveryDate}` : '',
      balanceLine,
      trackUrl ? `Track Karein: ${trackUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return `https://wa.me/91${phone}?text=${encodeURIComponent(message)}`;
}

/** Computes accurate dashboard KPI metrics straight from job records (always recalculates billing) */
export function computeDashboardStats(jobs: readonly JobCard[], todayIsoDate: string = getIstTodayIso()) {
  let todayCount = 0;
  let pendingCount = 0;
  let repairingCount = 0;
  let readyCount = 0;
  let deliveredCount = 0;
  let totalBakiPaisa = 0;
  let totalRevenueCollected = 0;

  for (const job of jobs) {
    if (toIstDateIso(job.createdAt) === todayIsoDate) todayCount += 1;
    if (job.status === 'Pending') pendingCount += 1;
    else if (job.status === 'Repairing') repairingCount += 1;
    else if (job.status === 'Ready') readyCount += 1;
    else if (job.status === 'Delivered') deliveredCount += 1;

    const billing = calculateJobBilling(job.estimatedCost, job.advancePaid, job.finalCost, job.status);
    totalBakiPaisa = roundMoney(totalBakiPaisa + billing.balanceAmount);
    totalRevenueCollected = roundMoney(totalRevenueCollected + billing.advancePaid);
  }

  return {
    totalJobs: jobs.length,
    todayCount,
    pendingCount,
    repairingCount,
    readyCount,
    deliveredCount,
    totalBakiPaisa,
    totalRevenueCollected,
  };
}

export function isValidCategory(value: string): value is ItemCategory {
  return ITEM_CATEGORIES.includes(value as ItemCategory);
}

/** Counts jobs created within the current calendar month (local time). */
export function countJobsInCalendarMonth(
  jobs: readonly Pick<JobCard, 'createdAt'>[],
  referenceDate: Date = new Date(),
): number {
  const targetYear = referenceDate.getFullYear();
  const targetMonth = referenceDate.getMonth();
  let count = 0;

  for (const job of jobs) {
    if (!job.createdAt) continue;
    const parsed = new Date(job.createdAt);
    if (Number.isNaN(parsed.getTime())) continue;
    if (parsed.getFullYear() === targetYear && parsed.getMonth() === targetMonth) {
      count += 1;
    }
  }
  return count;
}

/**
 * Authoritative Pro plan activity check:
 * Pro is active ONLY if plan is "pro" AND plan_expires_at is a valid timestamp in the future.
 */
export function isProPlanActive(
  plan: PlanTier | string | null | undefined,
  planExpiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (typeof plan !== 'string' || plan.trim().toLowerCase() !== 'pro') return false;
  if (!planExpiresAt || typeof planExpiresAt !== 'string') return false;
  const expiryMs = Date.parse(planExpiresAt);
  if (Number.isNaN(expiryMs)) return false;
  return expiryMs > nowMs;
}

/** True when DB says plan is "pro" (with missing/past expiry) or "free" with a past Pro expiry timestamp. */
export function isProPlanExpired(
  plan: PlanTier | string | null | undefined,
  planExpiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (typeof plan !== 'string') return false;
  const normalized = plan.trim().toLowerCase();
  if (normalized === 'pro') {
    return !isProPlanActive(plan, planExpiresAt, nowMs);
  }
  if (normalized === 'free' && typeof planExpiresAt === 'string' && planExpiresAt.length > 0) {
    const expiryMs = Date.parse(planExpiresAt);
    return !Number.isNaN(expiryMs) && expiryMs <= nowMs;
  }
  return false;
}

/** Formats plan expiry timestamp into a clean Indian date (e.g., 19 Jan 2027). */
export function formatPlanExpiryDate(planExpiresAt: string | null | undefined): string {
  if (!planExpiresAt || typeof planExpiresAt !== 'string') return '';
  const parsed = new Date(planExpiresAt);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}


/**
 * Computes UTC ISO boundaries [startIso, endIso) for the current Asia/Kolkata (IST) calendar month.
 * Uses fixed UTC+5:30 shift and Date.UTC so it never depends on browser local timezone.
 */
export function getIstMonthBoundsIso(nowMs: number = Date.now()): {
  startIso: string;
  endIso: string;
  istYear: number;
  istMonth: number;
} {
  const shifted = new Date(nowMs + IST_OFFSET_MS);
  const istYear = shifted.getUTCFullYear();
  const istMonth = shifted.getUTCMonth();
  const startUtcMs = Date.UTC(istYear, istMonth, 1) - IST_OFFSET_MS;
  const endUtcMs = Date.UTC(istYear, istMonth + 1, 1) - IST_OFFSET_MS;
  return {
    startIso: new Date(startUtcMs).toISOString(),
    endIso: new Date(endUtcMs).toISOString(),
    istYear,
    istMonth,
  };
}

/**
 * Backend-aligned Active Pro definition for the monthly free job quota:
 * shops.plan = 'pro' AND (shops.plan_expires_at is null OR in the future).
 */
export function isProPlanActiveForQuota(
  plan: PlanTier | string | null | undefined,
  planExpiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (typeof plan !== 'string' || plan.trim().toLowerCase() !== 'pro') return false;
  if (!planExpiresAt || typeof planExpiresAt !== 'string' || !planExpiresAt.trim()) {
    return true;
  }
  const expiryMs = Date.parse(planExpiresAt);
  if (Number.isNaN(expiryMs)) return false;
  return expiryMs > nowMs;
}

/** Formats free-plan monthly job card usage with non-negative remaining count and warning flag (>= 45). */
export function formatFreePlanUsage(
  usedCount: number,
  limit = FREE_PLAN_JOB_LIMIT,
): {
  used: number;
  remaining: number;
  isWarning: boolean;
  limitReached: boolean;
  text: string;
} {
  const used = Math.max(0, Math.floor(Number.isFinite(usedCount) ? usedCount : 0));
  const remaining = Math.max(0, limit - used);
  return {
    used,
    remaining,
    isWarning: used >= 45,
    limitReached: used >= limit,
    text: `${used} of ${limit} job cards used this month, ${remaining} left`,
  };
}

/** Detects the backend FREE_JOB_LIMIT_REACHED error message without leaking raw error codes to users. */
export function isFreeJobLimitReachedError(errorMessage: unknown): boolean {
  if (typeof errorMessage !== 'string') return false;
  return errorMessage.toUpperCase().includes('FREE_JOB_LIMIT_REACHED');
}

/** Authoritative monthly free-plan quota evaluator (default free = 50 jobs/month). */
export function evaluateMonthlyJobLimit(
  plan: PlanTier | string | null | undefined,
  monthlyJobCount: number,
  limit = FREE_PLAN_JOB_LIMIT,
  planExpiresAt?: string | null,
  nowMs: number = Date.now(),
): {
  isPro: boolean;
  isExpiredPro: boolean;
  allowed: boolean;
  limitReached: boolean;
  remaining: number;
  usageLabel: string;
  expiryLabel: string;
} {
  const activePro = isProPlanActive(plan, planExpiresAt, nowMs);
  if (activePro) {
    return {
      isPro: true,
      isExpiredPro: false,
      allowed: true,
      limitReached: false,
      remaining: Number.POSITIVE_INFINITY,
      usageLabel: 'Pro plan: Unlimited',
      expiryLabel: formatPlanExpiryDate(planExpiresAt),
    };
  }

  const safeCount = Math.max(0, Math.floor(Number.isFinite(monthlyJobCount) ? monthlyJobCount : 0));
  const limitReached = safeCount >= limit;
  return {
    isPro: false,
    isExpiredPro: isProPlanExpired(plan, planExpiresAt, nowMs),
    allowed: !limitReached,
    limitReached,
    remaining: Math.max(0, limit - safeCount),
    usageLabel: `Free plan: ${safeCount}/${limit} jobs this month`,
    expiryLabel: '',
  };
}

const SUCCESSFUL_PAYMENT_STATUSES = new Set([
  'paid',
  'verified',
  'captured',
  'success',
  'succeeded',
  'completed',
  'settled',
]);

/**
 * Determines whether a shop has at least one genuine successful payment row.
 * Never treats Rs 0 / welcome / promo rows or unpaid order statuses as paid.
 */
export function hasSuccessfulPaymentRecord(rows: unknown): boolean {
  if (!Array.isArray(rows)) return false;

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;

    const sourceHint = String(
      row.source ?? row.provider ?? row.method ?? row.payment_method ?? '',
    )
      .trim()
      .toLowerCase();
    if (/welcome|promo|coupon|free/.test(sourceHint)) continue;

    const rawAmount = row.amount_paise ?? row.amount;
    if (rawAmount !== undefined && rawAmount !== null && rawAmount !== '') {
      const amountNum = Number(rawAmount);
      if (!Number.isFinite(amountNum) || amountNum <= 0) continue;
    }

    if (typeof row.status === 'string' && row.status.trim().length > 0) {
      if (SUCCESSFUL_PAYMENT_STATUSES.has(row.status.trim().toLowerCase())) {
        return true;
      }
      continue;
    }

    const hasPaymentId = Boolean(
      (typeof row.razorpay_payment_id === 'string' && row.razorpay_payment_id.trim()) ||
        (typeof row.payment_id === 'string' && row.payment_id.trim()) ||
        (typeof row.provider_payment_id === 'string' && row.provider_payment_id.trim()) ||
        (typeof row.verified_at === 'string' && row.verified_at.trim()) ||
        (typeof row.paid_at === 'string' && row.paid_at.trim()),
    );
    if (hasPaymentId) return true;
  }

  return false;
}

/**
 * Decides Rs 49 (first paid Pro) vs Rs 99 (renewal) and "Upgrade" vs "Renew" button labels
 * strictly from whether a successful payment exists for the shop.
 * Never depends on plan, plan_expires_at, or welcome_code_used.
 */
export function evaluateProOfferPricing(hasSuccessfulPayment: boolean): {
  hasPaidBefore: boolean;
  isRenewal: boolean;
  priceInr: number;
  buttonLabel: string;
} {
  if (hasSuccessfulPayment) {
    return {
      hasPaidBefore: true,
      isRenewal: true,
      priceInr: PRO_PLAN_PRICE_INR,
      buttonLabel: `Renew Pro ₹${PRO_PLAN_PRICE_INR}`,
    };
  }

  return {
    hasPaidBefore: false,
    isRenewal: false,
    priceInr: PRO_FIRST_MONTH_PRICE_INR,
    buttonLabel: `Upgrade to Pro - Rs ${PRO_FIRST_MONTH_PRICE_INR}`,
  };
}

export const JOB_EXPENSE_LABEL_MIN = 1;
export const JOB_EXPENSE_LABEL_MAX = 100;
export const JOB_EXPENSE_AMOUNT_MAX = 1_000_000;

/** Validates job expense input before calling Supabase: label 1-100 chars trimmed, amount > 0 and <= 1,000,000. */
export function validateJobExpenseInput(
  rawLabel: unknown,
  rawAmount: unknown,
): { ok: true; label: string; amount: number } | { ok: false; error: string } {
  const label = typeof rawLabel === 'string' ? rawLabel.trim() : '';
  if (label.length < JOB_EXPENSE_LABEL_MIN) {
    return { ok: false, error: 'Kharcha ka naam (label) likhna zaroori hai.' };
  }
  if (label.length > JOB_EXPENSE_LABEL_MAX) {
    return {
      ok: false,
      error: `Kharcha ka naam ${JOB_EXPENSE_LABEL_MAX} characters se zyada nahi ho sakta.`,
    };
  }

  const amountStr = typeof rawAmount === 'number' ? String(rawAmount) : String(rawAmount ?? '').trim();
  if (!amountStr) {
    return { ok: false, error: 'Kharcha amount likhna zaroori hai.' };
  }
  const num = Number(amountStr);
  if (!Number.isFinite(num) || num <= 0) {
    return { ok: false, error: 'Amount ₹0 se zyada hona chahiye.' };
  }
  if (num > JOB_EXPENSE_AMOUNT_MAX) {
    return { ok: false, error: 'Amount ₹10,00,000 se zyada nahi ho sakta.' };
  }

  return { ok: true, label, amount: roundMoney(num) };
}

/**
 * Computes job profit from finalAmount (or estimate fallback) minus summed expense amounts.
 * Null/undefined expense amounts count as 0. Profit can be negative (never clamped).
 */
export function calculateJobProfit(
  finalAmount: number | null | undefined,
  estimate: number | null | undefined,
  expenses: readonly { amount?: number | null }[],
): { base: number; totalExpense: number; profit: number; isEstimate: boolean } {
  let totalExpense = 0;
  for (const exp of expenses) {
    const raw = exp?.amount;
    const val = raw === null || raw === undefined ? 0 : Number(raw);
    if (Number.isFinite(val)) {
      totalExpense = roundMoney(totalExpense + val);
    }
  }

  const hasFinal =
    finalAmount !== null &&
    finalAmount !== undefined &&
    Number.isFinite(Number(finalAmount)) &&
    Number(finalAmount) > 0;

  const base = hasFinal
    ? roundMoney(Number(finalAmount))
    : estimate !== null && estimate !== undefined && Number.isFinite(Number(estimate))
    ? roundMoney(Number(estimate))
    : 0;

  const isEstimate = !hasFinal;
  const profit = roundMoney(base - totalExpense);

  return { base, totalExpense, profit, isEstimate };
}

/**
 * Computes monthly profit for jobs Delivered within [startIso, endIso).
 * Compares timestamps numerically via Date.parse; excludes invalid/null delivered_at and non-Delivered jobs.
 * Final amount null/undefined counts as 0. Profit can be negative (never clamped).
 */
export function calculateMonthlyProfit(
  jobs: readonly Pick<JobCard, 'id' | 'status' | 'delivered_at' | 'finalCost'>[],
  expenses: readonly { job_id: string; amount?: number | null }[],
  startIso: string,
  endIso: string,
): { profit: number; deliveredCount: number; totalFinal: number; totalExpense: number } {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { profit: 0, deliveredCount: 0, totalFinal: 0, totalExpense: 0 };
  }

  const includedIds = new Set<string>();
  let deliveredCount = 0;
  let totalFinal = 0;

  for (const job of jobs) {
    if (job.status !== 'Delivered') continue;
    if (!job.delivered_at || typeof job.delivered_at !== 'string') continue;
    const deliveredMs = Date.parse(job.delivered_at);
    if (Number.isNaN(deliveredMs)) continue;
    if (deliveredMs < startMs || deliveredMs >= endMs) continue;

    includedIds.add(job.id);
    deliveredCount += 1;

    const finalVal =
      job.finalCost !== null && job.finalCost !== undefined && Number.isFinite(Number(job.finalCost))
        ? Number(job.finalCost)
        : 0;
    totalFinal = roundMoney(totalFinal + finalVal);
  }

  let totalExpense = 0;
  for (const exp of expenses) {
    if (!includedIds.has(exp.job_id)) continue;
    const raw = exp.amount;
    const expVal = raw === null || raw === undefined ? 0 : Number(raw);
    if (Number.isFinite(expVal)) {
      totalExpense = roundMoney(totalExpense + expVal);
    }
  }

  return {
    profit: roundMoney(totalFinal - totalExpense),
    deliveredCount,
    totalFinal,
    totalExpense,
  };
}

export const REVIEW_TEXT_MAX_LENGTH = 500;

/** Validates customer review input: rating integer 1-5, optional text trimmed length <= 500. */
export function validateReviewInput(
  rating: unknown,
  text: unknown,
): { ok: true } | { ok: false; error: string } {
  if (
    typeof rating !== 'number' ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    return { ok: false, error: 'Kripya 1 se 5 ke beech star rating chunein.' };
  }

  if (text !== null && text !== undefined && typeof text !== 'string') {
    return { ok: false, error: 'Review text valid nahi hai.' };
  }
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (trimmed.length > REVIEW_TEXT_MAX_LENGTH) {
    return {
      ok: false,
      error: `Review ${REVIEW_TEXT_MAX_LENGTH} characters se zyada nahi ho sakta.`,
    };
  }

  return { ok: true };
}

