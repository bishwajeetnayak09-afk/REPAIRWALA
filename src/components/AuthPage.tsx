import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import type { AppRoute, AuthUser } from '../types/domain';
import {
  getRateLimitStatus,
  getStorageModeLabel,
  loginWithEmail,
  signupWithEmail,
} from '../lib/repository';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  SUPABASE_ENV_MISSING_MESSAGE,
} from '../lib/supabase';
import {
  formatOtpVerifyError,
  GENERIC_RESET_SENT_MESSAGE,
  OTP_LENGTH,
  OTP_RESEND_COOLDOWN_SECONDS,
  PASSWORD_UPDATED_MESSAGE,
  sanitizeOtpInput,
  validateNewPasswordPair,
  validateOtpCode,
  validateResetEmail,
} from '../utils/passwordReset';
import { TiltCard } from './TiltCard';

interface AuthPageProps {
  mode: 'login' | 'signup' | 'forgot';
  externalNotice?: string | null;
  onClearExternalNotice?: () => void;
  onNavigate: (route: AppRoute) => void;
  onAuthenticated: (user: AuthUser) => void;
  onPasswordUpdated?: (noticeMessage: string) => void;
}

type OtpFlow = null | 'signup' | 'recovery';

export const AuthPage: React.FC<AuthPageProps> = ({
  mode,
  externalNotice,
  onClearExternalNotice,
  onNavigate,
  onAuthenticated,
  onPasswordUpdated,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dpdpConsent, setDpdpConsent] = useState(false);

  // In-memory only OTP & recovery state (never stored in localStorage/sessionStorage or logged)
  const [otpFlow, setOtpFlow] = useState<OtpFlow>(null);
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  // Recovery password step state (allows retrying updateUser without re-entering OTP)
  const [recoveryVerified, setRecoveryVerified] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    setError(null);
    setNotice(mode === 'login' ? externalNotice ?? null : null);
    setOtpFlow(null);
    setOtpEmail('');
    setOtpCode('');
    setResendCooldown(0);
    setResending(false);
    setRecoveryVerified(false);
    setNewPassword('');
    setConfirmPassword('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (mode === 'login' && externalNotice) {
      setNotice(externalNotice);
    }
  }, [mode, externalNotice]);

  useEffect(() => {
    const syncLock = () => {
      const rl = getRateLimitStatus('auth');
      setLockSeconds(rl.allowed ? 0 : Math.ceil(rl.remainingLockMs / 1000));
    };
    syncLock();
    const timer = window.setInterval(syncLock, 1000);
    return () => window.clearInterval(timer);
  }, [error]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const handleOtpInputChange = (raw: string) => {
    setOtpCode(sanitizeOtpInput(raw));
    if (error) setError(null);
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const digits = sanitizeOtpInput(pasted);
    if (digits) {
      e.preventDefault();
      setOtpCode(digits);
      if (error) setError(null);
    }
  };

  const enterSignupOtpStep = (targetEmail: string, initialNotice: string, startCooldown: boolean) => {
    setOtpFlow('signup');
    setOtpEmail(targetEmail.trim().toLowerCase());
    setOtpCode('');
    setPassword('');
    setError(null);
    setNotice(initialNotice);
    setResendCooldown(startCooldown ? OTP_RESEND_COOLDOWN_SECONDS : 0);
  };

  const handleResendCode = async () => {
    if (!otpFlow || !otpEmail || resending || loading || resendCooldown > 0 || recoveryVerified) {
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase) {
      setError(SUPABASE_ENV_MISSING_MESSAGE);
      return;
    }

    setError(null);
    setNotice(null);
    setResending(true);
    try {
      if (otpFlow === 'signup') {
        const { error: resendErr } = await supabase.auth.resend({
          type: 'signup',
          email: otpEmail,
        });
        if (resendErr) {
          setError(formatOtpVerifyError(resendErr));
          return;
        }
        setNotice('Naya 6-digit verification code bhej diya gaya hai. Inbox aur spam folder check karein.');
      } else {
        await supabase.auth.resetPasswordForEmail(otpEmail);
        setNotice(GENERIC_RESET_SENT_MESSAGE);
      }
      setResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
    } catch {
      setError('Code dobara bhej nahi paye. Thodi der baad try karein.');
    } finally {
      setResending(false);
    }
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || inFlightRef.current) return;

    setError(null);
    setNotice(null);

    const otpCheck = validateOtpCode(otpCode);
    if (!otpCheck.ok) {
      setError(otpCheck.error);
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setError(SUPABASE_ENV_MISSING_MESSAGE);
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    try {
      const { data, error: verifyErr } = await supabase.auth.verifyOtp({
        email: otpEmail,
        token: otpCheck.token,
        type: 'signup',
      });

      if (verifyErr) {
        setError(formatOtpVerifyError(verifyErr));
        return;
      }

      const verifiedUser = data.session?.user ?? data.user;
      if (!verifiedUser) {
        setError('Verification poora nahi hua. Naya code mangwayein ya login karke try karein.');
        return;
      }

      setOtpCode('');
      setOtpFlow(null);
      onAuthenticated({
        id: verifiedUser.id,
        email: verifiedUser.email ?? otpEmail,
      });
    } catch {
      setError('Verification request fail hua. Dobara try karein.');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleRecoveryOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || inFlightRef.current) return;

    setError(null);
    setNotice(null);

    // Validate password pair before consuming a valid one-time OTP
    const passwordCheck = validateNewPasswordPair(newPassword, confirmPassword);
    if (!passwordCheck.ok) {
      setError(passwordCheck.error);
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setError(SUPABASE_ENV_MISSING_MESSAGE);
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    try {
      // Step 1: Verify recovery OTP only if not already verified in this attempt
      if (!recoveryVerified) {
        const otpCheck = validateOtpCode(otpCode);
        if (!otpCheck.ok) {
          setError(otpCheck.error);
          return;
        }

        const { error: verifyErr } = await supabase.auth.verifyOtp({
          email: otpEmail,
          token: otpCheck.token,
          type: 'recovery',
        });

        if (verifyErr) {
          setError(formatOtpVerifyError(verifyErr));
          return;
        }

        setRecoveryVerified(true);
        setOtpCode('');
      }

      // Step 2: Update password (if this fails, recoveryVerified stays true so user can retry without OTP)
      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateErr) {
        setError(
          updateErr.message ||
            'Code verify ho gaya, lekin password update nahi ho paya. Naya password dubara try karein.',
        );
        return;
      }

      setNewPassword('');
      setConfirmPassword('');
      setOtpCode('');
      setOtpFlow(null);
      setRecoveryVerified(false);

      await supabase.auth.signOut();
      if (onPasswordUpdated) {
        onPasswordUpdated(PASSWORD_UPDATED_MESSAGE);
      } else {
        onNavigate('/login');
      }
    } catch {
      setError('Password reset fail hua. Dobara try karein.');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || inFlightRef.current) return;

    setError(null);
    setNotice(null);
    onClearExternalNotice?.();

    if (mode === 'forgot') {
      const emailCheck = validateResetEmail(email);
      if (!emailCheck.ok) {
        setError(emailCheck.error);
        return;
      }

      const supabase = getSupabaseClient();
      if (!supabase) {
        setError(SUPABASE_ENV_MISSING_MESSAGE);
        return;
      }

      inFlightRef.current = true;
      setLoading(true);
      try {
        await supabase.auth.resetPasswordForEmail(emailCheck.email.toLowerCase());
      } catch {
        // Keep generic message so account existence is never leaked
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
      setOtpFlow('recovery');
      setOtpEmail(emailCheck.email.toLowerCase());
      setOtpCode('');
      setRecoveryVerified(false);
      setNewPassword('');
      setConfirmPassword('');
      setResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
      setNotice(GENERIC_RESET_SENT_MESSAGE);
      return;
    }

    setLoading(true);

    if (mode === 'login') {
      const res = await loginWithEmail(email, password);
      setLoading(false);
      if (res.ok) {
        onAuthenticated(res.user);
      } else if (res.needsEmailConfirmation) {
        enterSignupOtpStep(
          res.email ?? email,
          'Aapka email abhi verify nahi hua hai. Apne inbox ka 6-digit code daalein ya Resend code dabayein.',
          false,
        );
      } else {
        setError(res.error);
        const rl = getRateLimitStatus('auth');
        setLockSeconds(rl.allowed ? 0 : Math.ceil(rl.remainingLockMs / 1000));
      }
      return;
    }

    const res = await signupWithEmail({ email, password, dpdpConsent });
    setLoading(false);
    if (res.ok) {
      if (res.needsEmailConfirmation || !res.user) {
        enterSignupOtpStep(
          res.email ?? email,
          'Account ban gaya! Email me bheja gaya 6-digit verification code yahan daalein.',
          true,
        );
      } else {
        onAuthenticated(res.user);
      }
    } else {
      setError(res.error);
      const rl = getRateLimitStatus('auth');
      setLockSeconds(rl.allowed ? 0 : Math.ceil(rl.remainingLockMs / 1000));
    }
  };

  const handleBackFromOtp = () => {
    setError(null);
    setNotice(null);
    setOtpCode('');
    setOtpFlow(null);
    setRecoveryVerified(false);
    setNewPassword('');
    setConfirmPassword('');
    setResendCooldown(0);
  };

  const heading =
    otpFlow === 'signup'
      ? 'Verify Your Email'
      : otpFlow === 'recovery'
      ? 'Reset Password with Code'
      : mode === 'login'
      ? 'Shop Owner Login'
      : mode === 'forgot'
      ? 'Forgot password'
      : 'Naya Shop Account Banao';

  const subtitle =
    otpFlow === 'signup'
      ? 'Email inbox me aaya 6-digit verification code enter karein.'
      : otpFlow === 'recovery'
      ? recoveryVerified
        ? 'Code verify ho gaya hai. Ab apna naya password set karein.'
        : 'Email me bheja gaya 6-digit code aur apna naya password enter karein.'
      : mode === 'login'
      ? 'Protected dashboard kholne ke liye sign in karein.'
      : mode === 'forgot'
      ? 'Apna registered email daalein, hum 6-digit reset code bhej denge.'
      : 'Email aur password se signup karein. Verify karte hi shop setup khul jayega.';

  return (
    <div className="relative min-h-screen bg-[#050507] text-[#F5F5F7] flex flex-col justify-center px-5 sm:px-8 py-10 overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[32rem] w-[42rem] rounded-full bg-violet-700/20 blur-[140px]"
      />

      <div className="relative z-10 mx-auto w-full max-w-md">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm text-[#a1a1b0] hover:text-white transition mb-6 min-h-[40px] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Home</span>
        </button>

        <TiltCard maxTilt={2.5} className="p-7 sm:p-9">
          <div className="mb-7">
            <span className="font-display text-lg font-extrabold text-white">RepairWala</span>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-3">
              {heading}
            </h1>
            <p className="text-sm text-[#9b9ba8] mt-1.5">{subtitle}</p>
          </div>

          {!isSupabaseConfigured ? (
            <div
              role="alert"
              className="rounded-2xl border border-amber-400/40 bg-amber-950/35 p-4 text-sm text-amber-100 space-y-2"
            >
              <div className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                <span>Supabase Setup Required</span>
              </div>
              <p className="text-xs leading-relaxed text-amber-100/90">
                {SUPABASE_ENV_MISSING_MESSAGE}
              </p>
            </div>
          ) : otpFlow === 'signup' ? (
            <form onSubmit={handleVerifySignupOtp} noValidate className="space-y-4">
              <div>
                <label htmlFor="otp-email" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  Email Address
                </label>
                <input
                  id="otp-email"
                  type="email"
                  readOnly
                  value={otpEmail}
                  className="w-full min-h-[46px] rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-sm text-[#d4d4dc] cursor-not-allowed focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="signup-otp" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  6-Digit Verification Code *
                </label>
                <input
                  id="signup-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={OTP_LENGTH}
                  required
                  disabled={loading}
                  value={otpCode}
                  onChange={(e) => handleOtpInputChange(e.target.value)}
                  onPaste={handleOtpPaste}
                  placeholder="123456"
                  className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-black/50 px-4 text-center font-mono text-xl tracking-[0.45em] text-white placeholder:text-[#4e4e5e] placeholder:tracking-[0.25em] focus:border-violet-400 focus:outline-none disabled:opacity-60"
                />
              </div>

              {notice && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-950/35 p-3.5 text-xs sm:text-sm text-emerald-200"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-3.5 text-xs sm:text-sm text-rose-200"
                >
                  <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{loading ? 'Verifying...' : 'Verify'}</span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <button
                  type="button"
                  disabled={resending || loading || resendCooldown > 0}
                  onClick={handleResendCode}
                  className="text-violet-300 hover:text-violet-200 font-medium underline underline-offset-4 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {resending
                    ? 'Sending...'
                    : resendCooldown > 0
                    ? `Resend code (${resendCooldown}s)`
                    : 'Resend code'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleBackFromOtp}
                  className="text-[#9b9ba8] hover:text-white cursor-pointer disabled:opacity-50"
                >
                  Back
                </button>
              </div>
            </form>
          ) : otpFlow === 'recovery' ? (
            <form onSubmit={handleRecoveryOtpSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="recovery-email" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  Email Address
                </label>
                <input
                  id="recovery-email"
                  type="email"
                  readOnly
                  value={otpEmail}
                  className="w-full min-h-[46px] rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-sm text-[#d4d4dc] cursor-not-allowed focus:outline-none"
                />
              </div>

              {recoveryVerified ? (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-950/35 p-3 text-xs text-emerald-200"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Code verified. Now set your new password below.</span>
                </div>
              ) : (
                <div>
                  <label htmlFor="recovery-otp" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                    6-Digit Reset Code *
                  </label>
                  <input
                    id="recovery-otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={OTP_LENGTH}
                    required
                    disabled={loading}
                    value={otpCode}
                    onChange={(e) => handleOtpInputChange(e.target.value)}
                    onPaste={handleOtpPaste}
                    placeholder="123456"
                    className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-black/50 px-4 text-center font-mono text-xl tracking-[0.45em] text-white placeholder:text-[#4e4e5e] placeholder:tracking-[0.25em] focus:border-violet-400 focus:outline-none disabled:opacity-60"
                  />
                </div>
              )}

              <div>
                <label htmlFor="recovery-new-password" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  New Password * <span className="text-[#7e7e8f]">(min 6 chars)</span>
                </label>
                <input
                  id="recovery-new-password"
                  type="password"
                  required
                  disabled={loading}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="••••••••"
                  className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="recovery-confirm-password"
                  className="block text-xs font-medium text-[#b4b4c0] mb-1.5"
                >
                  Confirm New Password *
                </label>
                <input
                  id="recovery-confirm-password"
                  type="password"
                  required
                  disabled={loading}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="••••••••"
                  className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
                />
              </div>

              {notice && !recoveryVerified && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-950/35 p-3.5 text-xs sm:text-sm text-emerald-200"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-3.5 text-xs sm:text-sm text-rose-200"
                >
                  <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {loading
                    ? 'Updating...'
                    : recoveryVerified
                    ? 'Update Password'
                    : 'Verify & Reset Password'}
                </span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                {!recoveryVerified ? (
                  <button
                    type="button"
                    disabled={resending || loading || resendCooldown > 0}
                    onClick={handleResendCode}
                    className="text-violet-300 hover:text-violet-200 font-medium underline underline-offset-4 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {resending
                      ? 'Sending...'
                      : resendCooldown > 0
                      ? `Resend code (${resendCooldown}s)`
                      : 'Resend code'}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleBackFromOtp}
                  className="text-[#9b9ba8] hover:text-white cursor-pointer disabled:opacity-50"
                >
                  Back
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmit} noValidate={mode === 'forgot'} className="space-y-4">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  Email Address *
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required={mode !== 'forgot'}
                  disabled={loading}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (mode === 'forgot' && error) setError(null);
                  }}
                  placeholder="owner@myshop.in"
                  className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
                />
              </div>

              {mode !== 'forgot' && (
                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                    Password * {mode === 'signup' && <span className="text-[#7e7e8f]">(min 8 chars)</span>}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
                  />
                  {mode === 'login' && (
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onNavigate('/forgot-password')}
                        className="text-xs font-medium text-violet-300 hover:text-violet-200 underline underline-offset-4 cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mode === 'signup' && (
                <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5 text-xs text-[#c8c8d4] leading-relaxed cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dpdpConsent}
                    onChange={(e) => setDpdpConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-violet-500 shrink-0"
                  />
                  <span>
                    Main RepairWala{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('/privacy')}
                      className="text-violet-300 underline underline-offset-2 cursor-pointer"
                    >
                      Privacy Policy (DPDP Act)
                    </button>{' '}
                    se sehmat hoon aur customer data sirf repair tracking ke liye store karunga.
                  </span>
                </label>
              )}

              {notice && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-950/35 p-3.5 text-xs sm:text-sm text-emerald-200"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-3.5 text-xs sm:text-sm text-rose-200"
                >
                  <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || (mode !== 'forgot' && lockSeconds > 0)}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : mode === 'login' ? (
                  <Lock className="h-4 w-4" aria-hidden="true" />
                ) : mode === 'forgot' ? (
                  <Mail className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {mode !== 'forgot' && lockSeconds > 0
                    ? `Locked (${Math.floor(lockSeconds / 60)}:${String(lockSeconds % 60).padStart(2, '0')})`
                    : loading
                    ? mode === 'forgot'
                      ? 'Sending...'
                      : 'Please wait...'
                    : mode === 'login'
                    ? 'Dashboard Me Login Karein'
                    : mode === 'forgot'
                    ? 'Send reset code'
                    : 'Free Shop Account Banao'}
                </span>
              </button>
            </form>
          )}

          <div className="mt-6 border-t border-white/10 pt-5 text-center text-sm text-[#9b9ba8]">
            {mode === 'login' && !otpFlow ? (
              <>
                Naya shop hai?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/signup')}
                  className="text-violet-300 font-medium hover:text-violet-200 underline underline-offset-4 cursor-pointer"
                >
                  Account Banao
                </button>
              </>
            ) : mode === 'forgot' || otpFlow ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => onNavigate('/login')}
                className="text-violet-300 font-medium hover:text-violet-200 underline underline-offset-4 cursor-pointer disabled:opacity-50"
              >
                Back to login
              </button>
            ) : (
              <>
                Pehle se account hai?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="text-violet-300 font-medium hover:text-violet-200 underline underline-offset-4 cursor-pointer"
                >
                  Login Karein
                </button>
              </>
            )}
          </div>

          <p className="mt-4 text-center text-[11px] text-[#707080]">
            Backend: {getStorageModeLabel()}
          </p>
        </TiltCard>
      </div>
    </div>
  );
};
