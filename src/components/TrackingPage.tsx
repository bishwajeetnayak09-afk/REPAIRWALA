import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Lock, Search, ShieldAlert, Wrench } from 'lucide-react';
import type { AppRoute, PublicTrackingResult } from '../types/domain';
import { JOB_STATUS_ORDER } from '../types/domain';
import { getRateLimitStatus, trackJobPublic } from '../lib/repository';
import { isSupabaseConfigured, SUPABASE_ENV_MISSING_MESSAGE } from '../lib/supabase';
import { formatINR, getStatusProgressIndex } from '../utils/security';
import { TiltCard } from './TiltCard';

interface TrackingPageProps {
  onNavigate: (route: AppRoute) => void;
}

export const TrackingPage: React.FC<TrackingPageProps> = ({ onNavigate }) => {
  const [jobCode, setJobCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('id') ?? '').toUpperCase();
  });
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicTrackingResult | null>(null);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    const syncLock = () => {
      const rl = getRateLimitStatus('track');
      setLockSeconds(rl.allowed ? 0 : Math.ceil(rl.remainingLockMs / 1000));
    };
    syncLock();
    const timer = window.setInterval(syncLock, 1000);
    return () => window.clearInterval(timer);
  }, [error]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    setLoading(true);
    const res = await trackJobPublic(jobCode, phone);
    setLoading(false);
    if (res.ok) {
      setResult(res.result);
    } else {
      setError(res.error);
      const rl = getRateLimitStatus('track');
      setLockSeconds(rl.allowed ? 0 : Math.ceil(rl.remainingLockMs / 1000));
    }
  };

  const progressIdx = result ? getStatusProgressIndex(result.status) : 0;

  return (
    <div className="relative min-h-screen bg-[#050507] text-[#F5F5F7] px-5 sm:px-8 py-10 overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-1/2 -translate-x-1/2 h-[34rem] w-[42rem] rounded-full bg-violet-700/20 blur-[140px]"
      />

      <div className="relative z-10 mx-auto max-w-2xl">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-2 text-sm text-[#a1a1b0] hover:text-white transition mb-8 min-h-[40px] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>RepairWala Home</span>
        </button>

        <div className="mb-8">
          <p className="text-xs font-mono text-violet-300 mb-2">LIVE CUSTOMER TRACKING</p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white">
            Apne kaam ka live status dekhein
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[#a1a1b0]">
            Login ki zaroorat nahi. Apna <strong className="text-white">Job ID</strong> (jaise JOB-1001) aur wahi{' '}
            <strong className="text-white">10-digit mobile number</strong> daalo jo dukaan me diya tha.
          </p>
        </div>

        <TiltCard maxTilt={2.5} className="p-6 sm:p-8">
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
            <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="track-job-id" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  Job ID
                </label>
                <input
                  id="track-job-id"
                  type="text"
                  required
                  value={jobCode}
                  onChange={(e) => setJobCode(e.target.value.toUpperCase())}
                  placeholder="JOB-1001"
                  disabled={lockSeconds > 0}
                  className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-50"
                />
              </div>
              <div>
                <label htmlFor="track-phone" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                  Registered Mobile Number
                </label>
                <input
                  id="track-phone"
                  type="tel"
                  inputMode="numeric"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="9876543210 (blank if deleted)"
                  disabled={lockSeconds > 0}
                  className="w-full min-h-[48px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-50"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || lockSeconds > 0}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>
                {lockSeconds > 0
                  ? `Locked (${Math.floor(lockSeconds / 60)}:${String(lockSeconds % 60).padStart(2, '0')})`
                  : loading
                  ? 'Checking...'
                  : 'Status Check Karein'}
              </span>
            </button>
          </form>
          )}

          <p className="mt-4 flex items-center gap-2 text-xs text-[#8f8fa0]">
            <Lock className="h-3.5 w-3.5 shrink-0 text-violet-300" aria-hidden="true" />
            <span>
              Privacy protection: Job ID aur phone match hone par hi details dikhti hain (5 galat try ke baad 5 min lockout).
            </span>
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-3 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-4 text-sm text-rose-200"
            >
              <ShieldAlert className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </TiltCard>

        {result && (
          <div className="mt-6 rw-glass rounded-3xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
              <div>
                <p className="font-mono text-xs text-violet-300">{result.jobCode}</p>
                <h2 className="font-display text-2xl font-bold text-white mt-1">{result.shopName}</h2>
                {!result.customerDataDeletedAt && result.itemType && (
                  <p className="text-sm text-[#a1a1b0] mt-1">
                    {result.itemType}
                    {result.itemModel ? ` · ${result.itemModel}` : ''}
                  </p>
                )}
                {!result.customerDataDeletedAt && result.problem && (
                  <p className="text-xs text-[#9b9ba8] mt-1">{result.problem}</p>
                )}
              </div>
              <div className="text-right">
                <p className="text-xs text-[#9b9ba8]">Current Status</p>
                <p className="text-lg font-semibold text-white mt-0.5">
                  {result.status === 'Ready' ? 'Kaam Ready Hai' : result.status}
                </p>
              </div>
            </div>

            {result.customerDataDeletedAt && (
              <div
                role="status"
                className="rounded-2xl border border-amber-400/35 bg-amber-950/25 px-4 py-3 text-xs text-amber-100"
              >
                Customer data deleted on{' '}
                {new Date(result.customerDataDeletedAt).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}{' '}
                — anonymised job record retained (job ID, shop &amp; status only; item, repair
                details, amounts, and customer personal data are hidden/removed).
              </div>
            )}

            {/* 4-Step Progress Bar */}
            <div>
              <div className="grid grid-cols-4 gap-2">
                {JOB_STATUS_ORDER.map((step, i) => {
                  const done = i <= progressIdx;
                  return (
                    <div key={step} className="space-y-2">
                      <div
                        className={`h-2 rounded-full transition-colors ${
                          done ? 'bg-gradient-to-r from-violet-500 to-blue-500' : 'bg-white/10'
                        }`}
                      />
                      <div className="flex items-center gap-1 text-xs font-medium">
                        {done ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-violet-300 shrink-0" aria-hidden="true" />
                        ) : (
                          <Wrench className="h-3.5 w-3.5 text-[#5e5e6c] shrink-0" aria-hidden="true" />
                        )}
                        <span className={done ? 'text-white' : 'text-[#6e6e7d]'}>{step}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {!result.customerDataDeletedAt && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-white/10 pt-5">
                <div>
                  <p className="text-xs text-[#9b9ba8]">Delivery Date</p>
                  <p className="font-mono text-sm font-medium text-white mt-1 tabular-nums">
                    {result.deliveryDate || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#9b9ba8]">Total Estimate</p>
                  <p className="font-mono text-sm font-medium text-white mt-1 tabular-nums">
                    {formatINR(result.finalCost ?? result.estimatedCost ?? 0)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#9b9ba8]">Advance Jama</p>
                  <p className="font-mono text-sm font-medium text-emerald-300 mt-1 tabular-nums">
                    {formatINR(result.advancePaid ?? 0)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#9b9ba8]">Baki Paisa</p>
                  <p className="font-mono text-sm font-semibold text-violet-200 mt-1 tabular-nums">
                    {formatINR(result.balanceAmount ?? 0)}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
