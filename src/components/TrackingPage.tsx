import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Lock, Search, ShieldAlert, Star, Wrench } from 'lucide-react';
import type { AppRoute, PublicTrackingResult } from '../types/domain';
import { JOB_STATUS_ORDER } from '../types/domain';
import {
  getJobReviewStatus,
  getRateLimitStatus,
  submitJobReview,
  trackJobPublic,
} from '../lib/repository';
import { isSupabaseConfigured, SUPABASE_ENV_MISSING_MESSAGE } from '../lib/supabase';
import {
  formatINR,
  getStatusProgressIndex,
  REVIEW_TEXT_MAX_LENGTH,
  validateReviewInput,
} from '../utils/security';
import { TiltCard } from './TiltCard';
import { LogoMark } from './LogoMark';
import { ShopLogoImage } from './ShopLogoImage';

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
  const [reviewState, setReviewState] = useState<'idle' | 'form' | 'submitted' | 'already'>('idle');
  const [reviewRating, setReviewRating] = useState<number | null>(null);
  const [reviewSavedRating, setReviewSavedRating] = useState<number | null>(null);
  const [reviewText, setReviewText] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewAlreadySubmitted, setReviewAlreadySubmitted] = useState(false);
  const reviewLookupRef = useRef<{ jobCode: string; phone: string } | null>(null);
  const reviewReqIdRef = useRef(0);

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
    const reqId = reviewReqIdRef.current + 1;
    reviewReqIdRef.current = reqId;
    setError(null);
    setResult(null);
    setReviewState('idle');
    setReviewRating(null);
    setReviewSavedRating(null);
    setReviewText('');
    setReviewError(null);
    setReviewAlreadySubmitted(false);
    reviewLookupRef.current = null;
    setLoading(true);
    const submittedJobCode = jobCode;
    const submittedPhone = phone;
    const res = await trackJobPublic(submittedJobCode, submittedPhone);
    setLoading(false);
    if (res.ok) {
      setResult(res.result);
      if (res.result.status === 'Delivered') {
        reviewLookupRef.current = { jobCode: submittedJobCode, phone: submittedPhone };
        const statusRes = await getJobReviewStatus(submittedJobCode, submittedPhone);
        if (reviewReqIdRef.current !== reqId) return;
        if (statusRes.ok && statusRes.data.ok) {
          if (statusRes.data.has_review) {
            setReviewSavedRating(statusRes.data.rating);
            setReviewState('already');
          } else {
            setReviewState('form');
          }
        }
        // If call fails or ok is false, keep reviewState = 'idle' (hide silently)
      }
    } else {
      setError(res.error);
      const rl = getRateLimitStatus('track');
      setLockSeconds(rl.allowed ? 0 : Math.ceil(rl.remainingLockMs / 1000));
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewError(null);
    const check = validateReviewInput(reviewRating, reviewText);
    if (!check.ok || reviewRating === null) {
      setReviewError(!check.ok ? check.error : 'Kripya 1 se 5 ke beech star rating chunein.');
      return;
    }
    const creds = reviewLookupRef.current;
    if (!creds) {
      setReviewError('Job details dobara check karein aur fir try karein.');
      return;
    }

    setSubmittingReview(true);
    const res = await submitJobReview(creds.jobCode, creds.phone, reviewRating, reviewText);
    setSubmittingReview(false);

    if (!res.ok) {
      setReviewError(res.error || 'Review submit nahi ho paya. Dobara try karein.');
      return;
    }

    if (res.data.code === 'submitted') {
      setReviewSavedRating(reviewRating);
      setReviewState('submitted');
    } else if (res.data.code === 'already_reviewed') {
      setReviewState('already');
      setReviewError(null);
      setReviewSavedRating(null);
      setReviewText('');
      setReviewRating(null);
      setReviewAlreadySubmitted(true);
    } else if (res.data.code === 'not_delivered') {
      setReviewError('Review sirf Delivered job par hi diya ja sakta hai.');
    } else if (res.data.code === 'not_found') {
      setReviewError('Job record verify nahi ho paya.');
    } else if (res.data.code === 'invalid_rating') {
      setReviewError('Kripya 1 se 5 ke beech star rating chunein.');
    } else if (res.data.code === 'invalid_text') {
      setReviewError(`Review ${REVIEW_TEXT_MAX_LENGTH} characters se zyada nahi ho sakta.`);
    } else {
      setReviewError('Review submit nahi ho paya. Dobara try karein.');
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
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <LogoMark size={24} className="shrink-0" />
          <span>RepairWala Home</span>
        </button>

        <div className="mb-8">
          <p className="text-xs font-mono text-violet-300 mb-2">LIVE CUSTOMER TRACKING</p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white">
            Apne kaam ka live status dekhein
          </h1>
          <p className="mt-3 text-sm sm:text-base text-[#a1a1b0]">
            Login ki zaroorat nahi. Apna <strong className="text-white">Job ID</strong> (jaise{' '}
            JOB-8X4K2P) aur registered <strong className="text-white">10-digit mobile number</strong>{' '}
            daalo.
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
                  placeholder="JOB-8X4K2P"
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
              Read-only tracking: sirf sahi Job ID aur mobile match par status, problem, delivery
              date aur balance dikhta hai (15 min me 10 wrong attempts ke baad temporary block).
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
                {result.shopLogoPath ? (
                  <div className="mt-1.5 space-y-1.5">
                    <div className="flex items-center gap-3">
                      <ShopLogoImage
                        logoPath={result.shopLogoPath}
                        shopName={result.shopName}
                        variant="dark"
                        imgClassName="h-10 max-w-[120px] w-auto object-contain"
                      />
                      <h2 className="font-display text-2xl font-bold text-white">
                        {result.shopName}
                      </h2>
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-[11px] text-[#9b9ba8]">
                      <LogoMark size={16} className="shrink-0" />
                      <span>Powered by RepairWala</span>
                    </div>
                  </div>
                ) : (
                  <h2 className="font-display text-2xl font-bold text-white mt-1">
                    {result.shopName}
                  </h2>
                )}
                {!result.customerDataDeletedAt && result.maskedPhone && (
                  <p className="font-mono text-xs text-[#9b9ba8] mt-1">
                    Mobile: {result.maskedPhone}
                  </p>
                )}
                {!result.customerDataDeletedAt && result.problem && (
                  <p className="text-sm text-[#d4d4dc] mt-2 leading-relaxed">{result.problem}</p>
                )}
              </div>
              <div className="text-right">
                <p className="text-xs text-[#9b9ba8]">Current Status</p>
                <p
                  className={`text-lg font-semibold mt-0.5 ${
                    result.status === 'Cancelled' ? 'text-rose-300' : 'text-white'
                  }`}
                >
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

            {/* 4-Step Progress Bar (hidden for Cancelled jobs) */}
            {result.status !== 'Cancelled' && (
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
            )}

            {!result.customerDataDeletedAt && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-white/10 pt-5">
                <div>
                  <p className="text-xs text-[#9b9ba8]">Delivery Date</p>
                  <p className="font-mono text-sm font-medium text-white mt-1 tabular-nums">
                    {result.deliveryDate || '—'}
                  </p>
                </div>
                {result.status !== 'Cancelled' && (
                  <div className="sm:text-right">
                    <p className="text-xs text-[#9b9ba8]">Balance Due (Baki Paisa)</p>
                    <p className="font-mono text-lg font-bold text-violet-200 mt-1 tabular-nums">
                      {formatINR(result.balanceAmount ?? 0)}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Customer Review Section (STRICTLY Delivered jobs only) */}
            {result.status === 'Delivered' && reviewState !== 'idle' && (
              <div className="border-t border-white/10 pt-5 space-y-4">
                <h3 className="text-sm font-semibold text-white">Apna Experience Share Karein</h3>

                {reviewState === 'submitted' || (reviewState === 'already' && !reviewAlreadySubmitted) ? (
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/25 p-4 space-y-2">
                    {reviewSavedRating !== null && reviewSavedRating >= 1 && (
                      <div
                        className="flex items-center gap-1"
                        aria-label={`Rated ${reviewSavedRating} out of 5 stars`}
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`h-5 w-5 ${
                              n <= reviewSavedRating
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-[#5e5e6c]'
                            }`}
                            aria-hidden="true"
                          />
                        ))}
                      </div>
                    )}
                    <p className="text-sm font-medium text-emerald-200">
                      Review dene ke liye dhanyavaad!
                    </p>
                  </div>
                ) : reviewState === 'already' && reviewAlreadySubmitted ? (
                  <div className="rounded-2xl border border-amber-400/35 bg-amber-950/25 p-4">
                    <p className="text-sm font-medium text-amber-100">
                      Is job ka review pehle hi mil gaya hai.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleReviewSubmit} noValidate className="space-y-4">
                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[#b4b4c0]">Rating *</span>
                      <div className="flex items-center gap-2" role="group" aria-label="Select star rating">
                        {[1, 2, 3, 4, 5].map((n) => {
                          const filled = reviewRating !== null && n <= reviewRating;
                          return (
                            <button
                              key={n}
                              type="button"
                              disabled={submittingReview}
                              aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`}
                              aria-pressed={reviewRating === n}
                              onClick={() => {
                                setReviewRating(n);
                                if (reviewError) setReviewError(null);
                              }}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-white/15 bg-black/50 hover:border-amber-400/60 transition cursor-pointer disabled:opacity-50"
                            >
                              <Star
                                className={`h-5 w-5 ${
                                  filled ? 'fill-amber-400 text-amber-400' : 'text-[#7d7d8c]'
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="track-review-text"
                          className="text-xs font-medium text-[#b4b4c0]"
                        >
                          Review (Optional)
                        </label>
                        <span className="font-mono text-[11px] text-[#8f8fa0] tabular-nums">
                          {reviewText.trim().length}/{REVIEW_TEXT_MAX_LENGTH}
                        </span>
                      </div>
                      <textarea
                        id="track-review-text"
                        rows={3}
                        maxLength={REVIEW_TEXT_MAX_LENGTH}
                        disabled={submittingReview}
                        value={reviewText}
                        onChange={(e) => {
                          setReviewText(e.target.value);
                          if (reviewError) setReviewError(null);
                        }}
                        placeholder="Service kaisi lagi? Apna experience likhein..."
                        className="w-full rounded-2xl border border-white/15 bg-black/50 p-3.5 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
                      />
                    </div>

                    {reviewError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-3 text-xs sm:text-sm text-rose-200"
                      >
                        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{reviewError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={reviewRating === null || submittingReview}
                      className="min-h-[46px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-6 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {submittingReview ? 'Bhej rahe hain...' : 'Review Bhejo'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
