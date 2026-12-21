import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOtpVerifyError,
  isEmailNotConfirmedError,
  isRecoverySessionError,
  parseRecoveryUrlState,
  sanitizeOtpInput,
  validateNewPasswordPair,
  validateOtpCode,
  validateResetEmail,
} from './passwordReset';

test('validateResetEmail trims whitespace and rejects empty or invalid emails', () => {
  assert.deepEqual(validateResetEmail('   '), {
    ok: false,
    error: 'Please enter your email address.',
  });
  assert.deepEqual(validateResetEmail('not-an-email'), {
    ok: false,
    error: 'Please enter a valid email address.',
  });
  assert.deepEqual(validateResetEmail('  owner@shop.in  '), {
    ok: true,
    email: 'owner@shop.in',
  });
});

test('validateNewPasswordPair enforces minimum 6 characters and exact match', () => {
  assert.equal(validateNewPasswordPair('12345', '12345').ok, false);
  assert.equal(validateNewPasswordPair('123456', '654321').ok, false);
  assert.deepEqual(validateNewPasswordPair('secret1', 'secret1'), { ok: true });
});

test('parseRecoveryUrlState detects expired link errors and valid recovery params', () => {
  assert.deepEqual(
    parseRecoveryUrlState('', '#error=access_denied&error_code=otp_expired'),
    { hasError: true, hasRecoveryParams: false },
  );
  assert.deepEqual(
    parseRecoveryUrlState('?error=invalid_request', ''),
    { hasError: true, hasRecoveryParams: false },
  );
  assert.deepEqual(
    parseRecoveryUrlState('?code=abc123', ''),
    { hasError: false, hasRecoveryParams: true },
  );
  assert.deepEqual(
    parseRecoveryUrlState('', '#access_token=tok&type=recovery'),
    { hasError: false, hasRecoveryParams: true },
  );
  assert.deepEqual(parseRecoveryUrlState('', ''), {
    hasError: false,
    hasRecoveryParams: false,
  });
});

test('isRecoverySessionError distinguishes expired/missing session errors from policy errors', () => {
  assert.equal(isRecoverySessionError('Auth session missing!'), true);
  assert.equal(isRecoverySessionError('Token has expired or is invalid'), true);
  assert.equal(
    isRecoverySessionError('New password should be different from the old password.'),
    false,
  );
});

test('OTP helpers sanitize pasted digits, enforce 6 digits, detect unconfirmed email, and format errors', () => {
  assert.equal(sanitizeOtpInput('123 456'), '123456');
  assert.equal(sanitizeOtpInput('Code: 98-76-54 extra 12'), '987654');
  assert.equal(sanitizeOtpInput('12ab'), '12');

  assert.equal(validateOtpCode('12345').ok, false);
  assert.deepEqual(validateOtpCode('123 456'), { ok: true, token: '123456' });

  assert.equal(isEmailNotConfirmedError({ code: 'email_not_confirmed', message: 'Denied' }), true);
  assert.equal(isEmailNotConfirmedError({ message: 'Email not confirmed' }), true);
  assert.equal(isEmailNotConfirmedError({ code: 'invalid_credentials', message: 'Bad login' }), false);

  assert.match(formatOtpVerifyError({ code: 'otp_expired', message: 'Token has expired' }), /expire/i);
  assert.match(formatOtpVerifyError({ message: 'Invalid token' }), /galat|expire/i);
  assert.match(formatOtpVerifyError({ code: 'over_email_send_rate_limit' }), /attempts/i);
});
