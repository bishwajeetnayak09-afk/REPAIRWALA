import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, Lock, Mail, ShieldAlert, UserPlus } from 'lucide-react';
import type { AppRoute, AuthUser } from '../types/domain';
import {
  getRateLimitStatus,
  getStorageModeLabel,
  loginWithEmail,
  signupWithEmail,
} from '../lib/repository';
import { getSupabaseClient, isSupabaseConfigured, SUPABASE_ENV_MISSING_MESSAGE } from '../lib/supabase';
import { GENERIC_RESET_SENT_MESSAGE, validateResetEmail } from '../utils/passwordReset';
import { TiltCard } from './TiltCard';

interface AuthPageProps {
  mode: 'login' | 'signup' | 'forgot';
  externalNotice?: string | null;
  onClearExternalNotice?: () => void;
  onNavigate: (route: AppRoute) => void;
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  mode,
  externalNotice,
  onClearExternalNotice,
  onNavigate,
  onAuthenticated,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [dpdpConsent, setDpdpConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);
  const resetInFlightRef = useRef(false);

  useEffect(() => {
    setError(null);
    setNotice(mode === 'login' ? externalNotice ?? null : null);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || resetInFlightRef.current) return;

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

      resetInFlightRef.current = true;
      setLoading(true);
      try {
        await supabase.auth.resetPasswordForEmail(emailCheck.email, {
          redirectTo: window.location.origin + '/reset-password',
        });
        setNotice(GENERIC_RESET_SENT_MESSAGE);
      } catch {
        setNotice(GENERIC_RESET_SENT_MESSAGE);
      } finally {
        resetInFlightRef.current = false;
        setLoading(false);
      }
      return;
    }

    setLoading(true);

    if (mode === 'login') {
      const res = await loginWithEmail(email, password);
      setLoading(false);
      if (res.ok) {
        onAuthenticated(res.user);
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
        setNotice(
          'Account ban gaya! Apna email inbox check karein, verification link click karein, phir Login karein.',
        );
        setPassword('');
      } else {
        onAuthenticated(res.user);
      }
    } else {
      setError(res.error);
      const rl = getRateLimitStatus('auth');
      setLockSeconds(rl.allowed ? 0 : Math.ceil(rl.remainingLockMs / 1000));
    }
  };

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
              {mode === 'login'
                ? 'Shop Owner Login'
                : mode === 'forgot'
                ? 'Forgot password'
                : 'Naya Shop Account Banao'}
            </h1>
            <p className="text-sm text-[#9b9ba8] mt-1.5">
              {mode === 'login'
                ? 'Protected dashboard kholne ke liye sign in karein.'
                : mode === 'forgot'
                ? 'Apna registered email daalein, hum password reset link bhej denge.'
                : 'Email aur password se signup karein. Pehle login ke baad shop details set hongi.'}
            </p>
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
                    ? 'Send reset link'
                    : 'Free Shop Account Banao'}
                </span>
              </button>
            </form>
          )}

          <div className="mt-6 border-t border-white/10 pt-5 text-center text-sm text-[#9b9ba8]">
            {mode === 'login' ? (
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
            ) : mode === 'forgot' ? (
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
