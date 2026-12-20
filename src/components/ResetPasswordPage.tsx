import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, ShieldAlert } from 'lucide-react';
import type { AppRoute } from '../types/domain';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  SUPABASE_ENV_MISSING_MESSAGE,
} from '../lib/supabase';
import {
  INVALID_OR_EXPIRED_RESET_MESSAGE,
  isRecoverySessionError,
  parseRecoveryUrlState,
  PASSWORD_UPDATED_MESSAGE,
  validateNewPasswordPair,
} from '../utils/passwordReset';
import { TiltCard } from './TiltCard';

interface ResetPasswordPageProps {
  onNavigate: (route: AppRoute) => void;
  onPasswordUpdated: (noticeMessage: string) => void;
}

type RecoverySessionStatus = 'checking' | 'ready' | 'invalid';

export const ResetPasswordPage: React.FC<ResetPasswordPageProps> = ({
  onNavigate,
  onPasswordUpdated,
}) => {
  const [sessionStatus, setSessionStatus] = useState<RecoverySessionStatus>('checking');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const updatedRef = useRef(false);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    let mounted = true;
    let fallbackTimer: number | null = null;
    let resolved = false;

    const markReady = () => {
      if (!mounted) return;
      resolved = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      setSessionStatus('ready');
    };

    const markInvalid = () => {
      if (!mounted || resolved) return;
      resolved = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      setSessionStatus('invalid');
    };

    const urlState =
      typeof window !== 'undefined'
        ? parseRecoveryUrlState(window.location.search, window.location.hash)
        : { hasError: false, hasRecoveryParams: false };

    if (urlState.hasError) {
      markInvalid();
      return () => {
        mounted = false;
      };
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        markReady();
        return;
      }
      if (
        session &&
        (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED')
      ) {
        markReady();
      }
    });

    (async () => {
      try {
        const { data, error: sessionErr } = await supabase.auth.getSession();
        if (!mounted || resolved) return;
        if (sessionErr) {
          markInvalid();
          return;
        }
        if (data.session) {
          markReady();
          return;
        }

        const waitMs = urlState.hasRecoveryParams ? 2500 : 450;
        fallbackTimer = window.setTimeout(async () => {
          if (!mounted || resolved) return;
          try {
            const retry = await supabase.auth.getSession();
            if (!mounted || resolved) return;
            if (retry.data.session) {
              markReady();
            } else {
              markInvalid();
            }
          } catch {
            markInvalid();
          }
        }, waitMs);
      } catch {
        markInvalid();
      }
    })();

    return () => {
      mounted = false;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!successMsg) return;
    const timer = window.setTimeout(() => {
      onPasswordUpdated(PASSWORD_UPDATED_MESSAGE);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [successMsg, onPasswordUpdated]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || inFlightRef.current || updatedRef.current) return;

    setError(null);

    const validation = validateNewPasswordPair(newPassword, confirmPassword);
    if (!validation.ok) {
      setError(validation.error);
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
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        if (isRecoverySessionError(updateError.message)) {
          setSessionStatus('invalid');
          setError(null);
        } else {
          setError(updateError.message || 'Could not update password. Please try again.');
        }
        return;
      }

      updatedRef.current = true;
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMsg(PASSWORD_UPDATED_MESSAGE);
      await supabase.auth.signOut();
    } catch {
      setError('Could not update password. Please try again.');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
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
              Set new password
            </h1>
            <p className="text-sm text-[#9b9ba8] mt-1.5">
              Apne shop account ke liye naya password choose karein.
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
          ) : successMsg ? (
            <div className="space-y-4">
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/35 bg-emerald-950/35 p-4 text-xs sm:text-sm text-emerald-200"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{successMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => onPasswordUpdated(PASSWORD_UPDATED_MESSAGE)}
                className="w-full min-h-[48px] inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer"
              >
                Back to login
              </button>
            </div>
          ) : sessionStatus === 'checking' ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] py-6 px-4 text-sm text-[#c8c8d4]"
            >
              <Loader2 className="h-4 w-4 animate-spin text-violet-300" aria-hidden="true" />
              <span>Verifying reset link...</span>
            </div>
          ) : sessionStatus === 'invalid' ? (
            <div className="space-y-4">
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-4 text-xs sm:text-sm text-rose-200"
              >
                <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{INVALID_OR_EXPIRED_RESET_MESSAGE}</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/forgot-password')}
                className="w-full min-h-[48px] inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer"
              >
                Request a new reset link
              </button>
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="text-sm text-violet-300 font-medium hover:text-violet-200 underline underline-offset-4 cursor-pointer"
                >
                  Back to login
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="reset-new-password" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  New password * <span className="text-[#7e7e8f]">(min 6 chars)</span>
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  autoComplete="new-password"
                  disabled={loading}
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
                <label htmlFor="reset-confirm-password" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  Confirm password *
                </label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  disabled={loading}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="••••••••"
                  className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
                />
              </div>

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
                <span>{loading ? 'Updating...' : 'Update password'}</span>
              </button>
            </form>
          )}

          {!successMsg && sessionStatus === 'ready' && (
            <div className="mt-6 border-t border-white/10 pt-5 text-center text-sm text-[#9b9ba8]">
              <button
                type="button"
                disabled={loading}
                onClick={() => onNavigate('/login')}
                className="text-violet-300 font-medium hover:text-violet-200 underline underline-offset-4 cursor-pointer disabled:opacity-50"
              >
                Back to login
              </button>
            </div>
          )}
        </TiltCard>
      </div>
    </div>
  );
};
