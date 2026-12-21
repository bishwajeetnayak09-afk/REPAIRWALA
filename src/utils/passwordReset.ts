import { isValidEmail } from './security';

export const GENERIC_RESET_SENT_MESSAGE =
  'If an account exists with this email, a 6-digit verification code has been sent. Please check your inbox and spam folder.';

export const INVALID_OR_EXPIRED_RESET_MESSAGE =
  'This reset link is invalid or expired. Please request a new one.';

export const PASSWORD_UPDATED_MESSAGE =
  'Password updated successfully. Please login with your new password.';

export const MIN_RESET_PASSWORD_LENGTH = 6;
export const OTP_LENGTH = 6;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

/** Extracts up to 6 numeric digits from typed or pasted OTP text (e.g. "123 456" -> "123456"). */
export function sanitizeOtpInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, OTP_LENGTH);
}

export function validateOtpCode(
  raw: string,
): { ok: true; token: string } | { ok: false; error: string } {
  const token = sanitizeOtpInput(raw);
  if (token.length !== OTP_LENGTH) {
    return { ok: false, error: `Please enter the ${OTP_LENGTH}-digit code from your email.` };
  }
  return { ok: true, token };
}

/** Detects Supabase unconfirmed-email login errors from either error code or message. */
export function isEmailNotConfirmedError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code.trim().toLowerCase() : '';
  if (code === 'email_not_confirmed') return true;
  const msg = typeof error.message === 'string' ? error.message : '';
  return /email\s+not\s+confirmed|email_not_confirmed/i.test(msg);
}

/** Converts Supabase verifyOtp errors into clear retry/resend guidance. */
export function formatOtpVerifyError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): string {
  const code = typeof error?.code === 'string' ? error.code.trim().toLowerCase() : '';
  const msg = typeof error?.message === 'string' ? error.message : '';
  if (code === 'otp_expired' || /expired/i.test(msg)) {
    return 'Yeh code expire ho gaya hai. Resend code button se naya 6-digit code mangwayein.';
  }
  if (code === 'over_email_send_rate_limit' || /rate limit|too many requests/i.test(msg)) {
    return 'Bahut zyada attempts ho gaye. Thodi der baad dobara try karein.';
  }
  if (/invalid|token|otp/i.test(msg) || code === 'otp_disabled') {
    return 'Galat ya expire code hai. Code check karke dobara try karein ya Resend code dabayein.';
  }
  return msg || 'Code verify nahi ho paya. Dobara try karein ya Resend code dabayein.';
}

export function validateResetEmail(
  rawEmail: string,
): { ok: true; email: string } | { ok: false; error: string } {
  const email = rawEmail.trim();
  if (!email) {
    return { ok: false, error: 'Please enter your email address.' };
  }
  if (!isValidEmail(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  return { ok: true, email };
}

export function validateNewPasswordPair(
  newPassword: string,
  confirmPassword: string,
): { ok: true } | { ok: false; error: string } {
  if (newPassword.length < MIN_RESET_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `Password must be at least ${MIN_RESET_PASSWORD_LENGTH} characters.`,
    };
  }
  if (newPassword !== confirmPassword) {
    return { ok: false, error: 'Passwords do not match.' };
  }
  return { ok: true };
}

export function parseRecoveryUrlState(
  search: string,
  hash: string,
): { hasError: boolean; hasRecoveryParams: boolean } {
  const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashRaw = hash.startsWith('#') ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(hashRaw);

  const hasError = Boolean(
    queryParams.get('error') ||
      queryParams.get('error_code') ||
      hashParams.get('error') ||
      hashParams.get('error_code'),
  );

  const hasRecoveryParams = Boolean(
    queryParams.get('code') ||
      queryParams.get('token_hash') ||
      hashParams.get('access_token') ||
      queryParams.get('type') === 'recovery' ||
      hashParams.get('type') === 'recovery',
  );

  return { hasError, hasRecoveryParams };
}

export function isRecoverySessionError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /session missing|auth session|expired|invalid.*(token|link|jwt|claim)|jwt|not authenticated/i.test(
    message,
  );
}
