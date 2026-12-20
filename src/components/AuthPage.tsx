import React, { useEffect, useState } from 'react';
import { ArrowLeft, Lock, ShieldAlert, UserPlus } from 'lucide-react';
import type { AppRoute, ShopProfile } from '../types/domain';
import {
  getRateLimitStatus,
  getStorageModeLabel,
  loginShop,
  signupShop,
} from '../lib/repository';
import { TiltCard } from './TiltCard';

interface AuthPageProps {
  mode: 'login' | 'signup';
  onNavigate: (route: AppRoute) => void;
  onSuccess: (shop: ShopProfile) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ mode, onNavigate, onSuccess }) => {
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [address, setAddress] = useState('');
  const [dpdpConsent, setDpdpConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    setError(null);
  }, [mode]);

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
    setError(null);
    setLoading(true);
    const res =
      mode === 'login'
        ? await loginShop(email, password)
        : await signupShop({
            shopName,
            ownerName,
            email,
            phone,
            password,
            address,
            dpdpConsent,
          });
    setLoading(false);

    if (res.ok) {
      onSuccess(res.shop);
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
              {mode === 'login' ? 'Shop Owner Login' : 'Naya Shop Account Banao'}
            </h1>
            <p className="text-sm text-[#9b9ba8] mt-1.5">
              {mode === 'login'
                ? 'Protected dashboard kholne ke liye sign in karein.'
                : '0 dummy data — fresh dashboard se apna kaam shuru karein.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label htmlFor="auth-shop" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                    Shop Ka Naam *
                  </label>
                  <input
                    id="auth-shop"
                    type="text"
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="Shree Ganesh Motor Binding"
                    className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="auth-owner" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                      Owner Name *
                    </label>
                    <input
                      id="auth-owner"
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Rajesh Verma"
                      className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-phone" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                      Mobile (10-digit) *
                    </label>
                    <input
                      id="auth-phone"
                      type="tel"
                      inputMode="numeric"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9876543210"
                      className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="auth-address" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                    Shop Address (Optional, Bill PDF pe dikhega)
                  </label>
                  <input
                    id="auth-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Main Market, Kanpur"
                    className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Email Address *
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@myshop.in"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
              />
            </div>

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
            </div>

            {mode === 'signup' && (
              <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5 text-xs text-[#c8c8d4] leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={dpdpConsent}
                  onChange={(e) => setDpdpConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-violet-500 shrink-0"
                />
                <span>
                  Customer ne apna naam/number status update ke liye dene ki permission di hai, aur
                  main RepairWala{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('/privacy')}
                    className="text-violet-300 underline underline-offset-2 cursor-pointer"
                  >
                    Privacy Policy (DPDP Act)
                  </button>{' '}
                  se sehmat hoon.
                </span>
              </label>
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
              disabled={loading || lockSeconds > 0}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
            >
              {mode === 'login' ? (
                <Lock className="h-4 w-4" aria-hidden="true" />
              ) : (
                <UserPlus className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {lockSeconds > 0
                  ? `Locked (${Math.floor(lockSeconds / 60)}:${String(lockSeconds % 60).padStart(2, '0')})`
                  : loading
                  ? 'Please wait...'
                  : mode === 'login'
                  ? 'Dashboard Me Login Karein'
                  : 'Free Shop Account Banao'}
              </span>
            </button>
          </form>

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
            Backend mode: {getStorageModeLabel()}
          </p>
        </TiltCard>
      </div>
    </div>
  );
};
