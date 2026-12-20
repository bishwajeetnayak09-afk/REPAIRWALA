import { isValidEmail } from './security';

export const GENERIC_RESET_SENT_MESSAGE =
  'If an account exists with this email, a password reset link has been sent. Please check your inbox and spam folder.';

export const INVALID_OR_EXPIRED_RESET_MESSAGE =
  'This reset link is invalid or expired. Please request a new one.';

export const PASSWORD_UPDATED_MESSAGE =
  'Password updated successfully. Please login with your new password.';

export const MIN_RESET_PASSWORD_LENGTH = 6;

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
