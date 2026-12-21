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
    <div className="relative min-h-screen bg-[#050507] text-[#F5F5F7] flex flex-col justify-center px-4 sm:px-6 py-8 sm:py-12 overflow-x-hidden">
      {/* Layered dark ambient backdrop: subtle grid, grain, violet + deep blue orbs */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 rw-auth-grid" />
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 rw-grain opacity-[0.14]" />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-24 left-1/2 -translate-x-1/2 h-[26rem] w-[30rem] sm:h-[34rem] sm:w-[44rem] rounded-full bg-violet-600/22 blur-[125px] rw-auth-orb"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -bottom-28 right-0 sm:right-[10%] h-[22rem] w-[24rem] sm:h-[30rem] sm:w-[36rem] rounded-full bg-blue-700/20 blur-[130px] rw-auth-orb"
      />

      <div className="relative z-10 mx-auto w-full max-w-md min-w-0">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#b4b4c4] hover:text-white transition mb-6 min-h-[44px] pr-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Back to Home</span>
        </button>

        {/* Brand mark + wordmark + Hinglish tagline */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 via-violet-600 to-blue-600 font-display text-2xl font-black text-white shadow-[0_10px_30px_-8px_rgba(124,58,237,0.75)] ring-1 ring-white/20"
            >
              R
            </span>
            <span className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-white">
              RepairWala
            </span>
          </div>
          <p className="mt-2 text-xs sm:text-sm font-medium tracking-wide text-[#a8a8b8]">
            Dukaan ka digital register
          </p>
        </div>

        {/* Gradient border frame wrapping glass card */}
        <div className="rounded-3xl p-[1px] bg-gradient-to-br from-violet-400/40 via-white/12 to-blue-500/35 shadow-[0_32px_90px_-28px_rgba(109,40,217,0.52),0_16px_48px_-24px_rgba(37,99,235,0.3)]">
          <TiltCard
            maxTilt={1.5}
            className="rw-auth-card p-6 sm:p-8"
          >
            <div className="mb-6">
              <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-white">
                {heading}
              </h1>
              <p className="text-sm text-[#a8a8b8] mt-1.5 leading-relaxed">{subtitle}</p>
            </div>

          {!isSupabaseConfigured ? (
            <div
              role="alert"
              className="rounded-2xl border border-amber-400/35 bg-amber-950/35 backdrop-blur-md p-4 text-sm text-amber-100 space-y-2"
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
                <label htmlFor="otp-email" className="block text-xs font-medium text-[#c8c8d4] mb-1.5">
                  Email Address
                </label>
                <input
                  id="otp-email"
                  type="email"
                  readOnly
                  value={otpEmail}
                  className="w-full min-h-[48px] rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-sm text-[#d4d4dc] cursor-not-allowed focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="signup-otp" className="block text-xs font-medium text-[#c8c8d4] mb-1.5">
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
                  className="w-full min-h-[58px] rounded-2xl border border-violet-400/25 bg-[#06060b]/95 px-4 pl-[calc(1rem+0.42em)] text-center font-mono text-2xl sm:text-[28px] font-semibold tracking-[0.42em] text-white placeholder:text-[#454556] placeholder:tracking-[0.3em] transition focus:border-violet-400 focus:ring-2 focus:ring-violet-500/35 focus:outline-none disabled:opacity-50"
                />
              </div>

              {notice && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-950/35 backdrop-blur-md p-3.5 text-xs sm:text-sm text-emerald-100 leading-relaxed"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-400/35 bg-rose-950/35 backdrop-blur-md p-3.5 text-xs sm:text-sm text-rose-100 leading-relaxed"
                >
                  <ShieldAlert className="h-4 w-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-violet-500 to-blue-600 hover:from-violet-500 hover:via-violet-400 hover:to-blue-500 active:scale-[0.99] text-sm font-semibold text-white shadow-[0_12px_32px_-10px_rgba(124,58,237,0.65)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0a12] cursor-pointer disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed"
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
                  className="inline-flex items-center min-h-[44px] px-1 text-violet-300 hover:text-violet-200 font-medium hover:underline underline-offset-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded-lg cursor-pointer disabled:text-[#8f8fa2] disabled:no-underline disabled:cursor-not-allowed"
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
                  className="inline-flex items-center min-h-[44px] px-2 text-[#b4b4c4] hover:text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded-lg cursor-pointer disabled:opacity-45"
                >
                  Back
                </button>
              </div>
            </form>
          ) : otpFlow === 'recovery' ? (
            <form onSubmit={handleRecoveryOtpSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="recovery-email" className="block text-xs font-medium text-[#c8c8d4] mb-1.5">
                  Email Address
                </label>
                <input
                  id="recovery-email"
                  type="email"
                  readOnly
                  value={otpEmail}
                  className="w-full min-h-[48px] rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-sm text-[#d4d4dc] cursor-not-allowed focus:outline-none"
                />
              </div>

              {recoveryVerified ? (
                <div
                  role="status"
                  className="flex items-center gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-950/35 backdrop-blur-md p-3.5 text-xs sm:text-sm text-emerald-100"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0" aria-hidden="true" />
                  <span>Code verified. Now set your new password below.</span>
                </div>
              ) : (
                <div>
                  <label htmlFor="recovery-otp" className="block text-xs font-medium text-[#c8c8d4] mb-1.5">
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
                    className="w-full min-h-[58px] rounded-2xl border border-violet-400/25 bg-[#06060b]/95 px-4 pl-[calc(1rem+0.42em)] text-center font-mono text-2xl sm:text-[28px] font-semibold tracking-[0.42em] text-white placeholder:text-[#454556] placeholder:tracking-[0.3em] transition focus:border-violet-400 focus:ring-2 focus:ring-violet-500/35 focus:outline-none disabled:opacity-50"
                  />
                </div>
              )}

              <div>
                <label htmlFor="recovery-new-password" className="block text-xs font-medium text-[#c8c8d4] mb-1.5">
                  New Password * <span className="text-[#8e8ea0]">(min 6 chars)</span>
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
                  className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-[#06060b]/90 px-4 text-sm text-white placeholder:text-[#666678] transition focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30 focus:outline-none disabled:opacity-50"
                />
              </div>

              <div>
                <label
                  htmlFor="recovery-confirm-password"
                  className="block text-xs font-medium text-[#c8c8d4] mb-1.5"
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
                  className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-[#06060b]/90 px-4 text-sm text-white placeholder:text-[#666678] transition focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30 focus:outline-none disabled:opacity-50"
                />
              </div>

              {notice && !recoveryVerified && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-950/35 backdrop-blur-md p-3.5 text-xs sm:text-sm text-emerald-100 leading-relaxed"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-400/35 bg-rose-950/35 backdrop-blur-md p-3.5 text-xs sm:text-sm text-rose-100 leading-relaxed"
                >
                  <ShieldAlert className="h-4 w-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-violet-500 to-blue-600 hover:from-violet-500 hover:via-violet-400 hover:to-blue-500 active:scale-[0.99] text-sm font-semibold text-white shadow-[0_12px_32px_-10px_rgba(124,58,237,0.65)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0a12] cursor-pointer disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed"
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
                    className="inline-flex items-center min-h-[44px] px-1 text-violet-300 hover:text-violet-200 font-medium hover:underline underline-offset-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded-lg cursor-pointer disabled:text-[#8f8fa2] disabled:no-underline disabled:cursor-not-allowed"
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
                  className="inline-flex items-center min-h-[44px] px-2 text-[#b4b4c4] hover:text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded-lg cursor-pointer disabled:opacity-45"
                >
                  Back
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmit} noValidate={mode === 'forgot'} className="space-y-4">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-[#c8c8d4] mb-1.5">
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
                  className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-[#06060b]/90 px-4 text-sm text-white placeholder:text-[#666678] transition focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30 focus:outline-none disabled:opacity-50"
                />
              </div>

              {mode !== 'forgot' && (
                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium text-[#c8c8d4] mb-1.5">
                    Password * {mode === 'signup' && <span className="text-[#8e8ea0]">(min 8 chars)</span>}
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-[#06060b]/90 px-4 text-sm text-white placeholder:text-[#666678] transition focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30 focus:outline-none"
                  />
                  {mode === 'login' && (
                    <div className="mt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => onNavigate('/forgot-password')}
                        className="inline-flex items-center min-h-[44px] px-1 text-xs font-medium text-violet-300 hover:text-violet-200 hover:underline underline-offset-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded-lg cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mode === 'signup' && (
                <label className="flex items-start gap-3 rounded-2xl border border-white/12 bg-white/[0.03] p-3.5 text-xs text-[#d2d2de] leading-relaxed cursor-pointer transition hover:border-violet-400/30">
                  <input
                    type="checkbox"
                    checked={dpdpConsent}
                    onChange={(e) => setDpdpConsent(e.target.checked)}
                    className="mt-0.5 h-5 w-5 rounded accent-violet-500 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70"
                  />
                  <span>
                    Main RepairWala{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('/privacy')}
                      className="text-violet-300 hover:text-violet-200 font-medium hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded cursor-pointer"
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
                  className="flex items-start gap-2.5 rounded-2xl border border-emerald-400/35 bg-emerald-950/35 backdrop-blur-md p-3.5 text-xs sm:text-sm text-emerald-100 leading-relaxed"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-400/35 bg-rose-950/35 backdrop-blur-md p-3.5 text-xs sm:text-sm text-rose-100 leading-relaxed"
                >
                  <ShieldAlert className="h-4 w-4 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading || (mode !== 'forgot' && lockSeconds > 0)}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-violet-500 to-blue-600 hover:from-violet-500 hover:via-violet-400 hover:to-blue-500 active:scale-[0.99] text-sm font-semibold text-white shadow-[0_12px_32px_-10px_rgba(124,58,237,0.65)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a0a12] cursor-pointer disabled:opacity-45 disabled:shadow-none disabled:cursor-not-allowed"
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

          <div className="mt-6 border-t border-white/10 pt-4 text-center text-sm text-[#a8a8b8]">
            {mode === 'login' && !otpFlow ? (
              <div className="inline-flex flex-wrap items-center justify-center gap-x-1.5">
                <span>Naya shop hai?</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/signup')}
                  className="inline-flex items-center min-h-[44px] px-1 text-violet-300 font-semibold hover:text-violet-200 hover:underline underline-offset-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded-lg cursor-pointer"
                >
                  Account Banao
                </button>
              </div>
            ) : mode === 'forgot' || otpFlow ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => onNavigate('/login')}
                className="inline-flex items-center min-h-[44px] px-2 text-violet-300 font-semibold hover:text-violet-200 hover:underline underline-offset-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded-lg cursor-pointer disabled:opacity-45"
              >
                Back to login
              </button>
            ) : (
              <div className="inline-flex flex-wrap items-center justify-center gap-x-1.5">
                <span>Pehle se account hai?</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="inline-flex items-center min-h-[44px] px-1 text-violet-300 font-semibold hover:text-violet-200 hover:underline underline-offset-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 rounded-lg cursor-pointer"
                >
                  Login Karein
                </button>
              </div>
            )}
          </div>
          </TiltCard>
        </div>
      </div>
    </div>
  );
};
