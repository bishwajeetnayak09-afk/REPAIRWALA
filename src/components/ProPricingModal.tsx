import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, Loader2, ShieldAlert, Sparkles, X } from 'lucide-react';
import type { AppRoute, PlanTier, ShopProfile } from '../types/domain';
import {
  FREE_PLAN_JOB_LIMIT,
  PRO_FIRST_MONTH_PRICE_INR,
  PRO_PLAN_PRICE_INR,
} from '../types/domain';
import {
  evaluateMonthlyJobLimit,
  evaluateProOfferPricing,
  formatPlanExpiryDate,
  isProPlanActive,
  isProPlanExpired,
} from '../utils/security';
import {
  refetchShopPlanStatus,
  startProUpgradeCheckout,
  type PaymentPhase,
} from '../lib/razorpayPayment';
import { WelcomeCodeSection } from './WelcomeCodeSection';

interface ProPricingModalProps {
  shop?: ShopProfile | null;
  monthlyJobCount?: number;
  onRefreshShop?: () => Promise<ShopProfile | null>;
  onPlanSynced?: (
    plan: PlanTier,
    planExpiresAt: string | null,
    welcomeCodeUsed?: boolean,
    hasSuccessfulPayment?: boolean,
  ) => void;
  onNavigate?: (route: AppRoute) => void;
  onClose: () => void;
}

function phaseButtonLabel(phase: PaymentPhase, idleLabel: string): string {
  if (phase === 'creating_order') return 'Order ban raha hai...';
  if (phase === 'loading_checkout') return 'Checkout khul raha hai...';
  if (phase === 'verifying') return 'Payment verify ho raha hai...';
  return idleLabel;
}

export const ProPricingModal: React.FC<ProPricingModalProps> = ({
  shop,
  monthlyJobCount,
  onRefreshShop,
  onPlanSynced,
  onNavigate,
  onClose,
}) => {
  const [phase, setPhase] = useState<PaymentPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [verifiedSuccess, setVerifiedSuccess] = useState(false);
  const [successExpiry, setSuccessExpiry] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const busy = phase !== 'idle';
  const dbProActive = isProPlanActive(shop?.plan, shop?.planExpiresAt);
  const proActive = dbProActive || verifiedSuccess;
  const proExpired = !verifiedSuccess && isProPlanExpired(shop?.plan, shop?.planExpiresAt);
  const hasPaidBefore = Boolean(shop?.hasSuccessfulPayment) || verifiedSuccess;
  const proPricing = evaluateProOfferPricing(hasPaidBefore);
  const isRenewal = proPricing.isRenewal;
  const activeExpiryText = formatPlanExpiryDate(successExpiry ?? shop?.planExpiresAt);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !inFlightRef.current) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  const usage =
    shop !== undefined && shop !== null && monthlyJobCount !== undefined
      ? evaluateMonthlyJobLimit(shop.plan, monthlyJobCount, FREE_PLAN_JOB_LIMIT, shop.planExpiresAt)
      : null;

  const handleUpgrade = async () => {
    if (inFlightRef.current || busy) return;

    if (!shop) {
      onClose();
      onNavigate?.('/login');
      return;
    }

    inFlightRef.current = true;
    setError(null);
    setVerifiedSuccess(false);
    setSuccessExpiry(null);

    try {
      const result = await startProUpgradeCheckout({
        onPhaseChange: setPhase,
        prefillName: shop.ownerName,
        prefillEmail: shop.email,
        prefillPhone: shop.phone,
        isActivePro: dbProActive,
        isRenewal,
      });

      if (result.ok) {
        // Refetch strictly (plan, plan_expires_at, welcome_code_used) + payment status from Supabase
        const freshPlan = await refetchShopPlanStatus(shop.id);
        if (onPlanSynced) {
          onPlanSynced(
            freshPlan?.plan ?? 'pro',
            freshPlan?.planExpiresAt ?? result.expiresAt ?? null,
            freshPlan?.welcomeCodeUsed,
            freshPlan?.hasSuccessfulPayment || true,
          );
        }
        if (onRefreshShop) {
          // Non-blocking full shop refresh; never stalls spinner
          void onRefreshShop();
        }
        const confirmedExpiry = freshPlan?.planExpiresAt ?? result.expiresAt ?? null;
        setError(null);
        setSuccessExpiry(confirmedExpiry);
        setVerifiedSuccess(true);
      } else {
        setError(result.error);
      }
    } catch {
      setError('Payment ho gaya ho toh page refresh karke check karein, dobara payment mat karein');
    } finally {
      inFlightRef.current = false;
      setPhase('idle');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !inFlightRef.current) onClose();
      }}
    >
      <div className="relative w-full max-w-3xl my-auto rounded-3xl border border-white/15 bg-[#09090f]/95 p-6 sm:p-8 shadow-2xl space-y-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 right-10 h-44 w-64 rounded-full bg-violet-600/20 blur-[90px]"
        />

        {/* Header */}
        <div className="relative z-10 flex items-start justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-mono text-violet-300">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isRenewal ? 'PRO PLAN · 30 DAYS RENEWAL' : '50% OFF FIRST MONTH · PRO OFFER'}
              </span>
            </p>
            <h2
              id="pro-modal-title"
              className="font-display text-2xl sm:text-3xl font-bold text-white mt-1.5"
            >
              Free vs Pro Comparison
            </h2>
            {usage && (
              <p className="mt-1.5 font-mono text-xs sm:text-sm text-[#c8c8d4]">
                {usage.usageLabel}
                {proExpired && ' · Previous Pro plan expired'}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close pricing modal"
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-white transition cursor-pointer shrink-0 disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Success Banner (ONLY after server verify_payment returns success: true) */}
        {verifiedSuccess || (proActive && !error) ? (
          <div
            role="status"
            className="relative z-10 flex items-start gap-2.5 rounded-2xl border border-emerald-500/40 bg-emerald-950/35 p-4 text-sm text-emerald-100"
          >
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-white">
                {verifiedSuccess
                  ? activeExpiryText
                    ? `Pro active ho gaya · Valid till ${activeExpiryText}`
                    : 'Pro active ho gaya'
                  : activeExpiryText
                  ? `Pro active till ${activeExpiryText}`
                  : 'Pro plan active hai'}
              </p>
              {verifiedSuccess && (
                <p className="text-xs text-emerald-200/90 mt-1">
                  Ab unlimited jobs create kar sakte ho.
                </p>
              )}
            </div>
          </div>
        ) : null}

        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="relative z-10 flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-950/35 p-4 text-sm text-rose-100"
          >
            <ShieldAlert className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Comparison Grid */}
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-5">
          {/* Free Plan */}
          <div className="rounded-2xl border border-white/12 bg-white/[0.025] p-6 flex flex-col justify-between space-y-5">
            <div>
              <p className="text-xs font-medium text-[#a1a1b0] uppercase tracking-wider">Free Plan</p>
              <div className="mt-2.5 flex items-baseline gap-2">
                <span className="font-display text-4xl font-extrabold text-white tabular-nums">
                  ₹0
                </span>
                <span className="text-sm text-[#9b9ba8]">/ month</span>
              </div>
              <p className="mt-2 text-xs text-[#a1a1b0]">
                Up to {FREE_PLAN_JOB_LIMIT} jobs per calendar month.
              </p>

              <ul className="mt-5 space-y-2.5 text-sm text-[#d4d4dc]">
                {[
                  `Up to ${FREE_PLAN_JOB_LIMIT} jobs per month`,
                  'WhatsApp status update & payment reminder',
                  'Printable Bill PDF & auto balance calculation',
                  'Khata ledger & customer tracking',
                  'Purane jobs hamesha safe & accessible',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-[#9b9ba8] mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/35 px-4 py-2.5 text-center text-xs font-medium text-[#b4b4c0]">
              {shop && !proActive ? 'Current Plan' : 'Included Forever'}
            </div>
          </div>

          {/* Pro Plan */}
          <div className="rounded-2xl border border-violet-500/45 bg-gradient-to-br from-violet-950/45 via-[#0d0d16] to-blue-950/30 p-6 flex flex-col justify-between space-y-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-violet-300 uppercase tracking-wider">
                  Pro Plan
                </p>
                <span className="font-mono text-[11px] font-semibold text-emerald-300">
                  {isRenewal ? 'RENEWAL · 30 DAYS' : '50% OFF 1st mo'}
                </span>
              </div>

              {isRenewal ? (
                <>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="font-display text-4xl font-extrabold text-white tabular-nums">
                      ₹{PRO_PLAN_PRICE_INR}
                    </span>
                    <span className="text-sm text-[#9b9ba8]">/ month</span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#c8c8d4]">
                    Pro renewal - <strong className="text-white">30 days</strong> validity.
                  </p>
                </>
              ) : (
                <>
                  <div className="mt-2.5 flex items-baseline gap-2.5">
                    <span className="font-display text-4xl font-extrabold text-white tabular-nums">
                      ₹{PRO_FIRST_MONTH_PRICE_INR}
                    </span>
                    <span className="text-xs sm:text-sm text-violet-200 font-medium">
                      first month
                    </span>
                    <span className="font-mono text-sm text-[#8f8fa0] line-through tabular-nums">
                      ₹{PRO_PLAN_PRICE_INR}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#c8c8d4]">
                    Phir <strong className="text-white">Rs {PRO_PLAN_PRICE_INR}/month</strong> - 30
                    days validity.
                  </p>
                </>
              )}

              <ul className="mt-5 space-y-2.5 text-sm text-[#f0f0f6]">
                {[
                  'Unlimited jobs every month',
                  'All Free features included',
                  'Full historical Khata & Bill PDFs',
                  'Multi-device Supabase cloud access',
                  'Pro plan expiry shown in dashboard',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-blue-300 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              {proActive && (
                <div className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/45 bg-emerald-950/40 px-4 text-sm font-semibold text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {activeExpiryText ? `Pro active till ${activeExpiryText}` : 'Pro active'}
                  </span>
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={handleUpgrade}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-4 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>
                  {shop ? phaseButtonLabel(phase, proPricing.buttonLabel) : 'Login & Upgrade to Pro'}
                </span>
              </button>
              <p className="text-[11px] text-center text-[#a1a1b0] leading-relaxed">
                One-time payment for 30 days. No auto-debit, renew manually whenever you want.
              </p>

              <WelcomeCodeSection
                shop={shop}
                onRefreshShop={onRefreshShop}
                onPlanSynced={onPlanSynced}
                compact
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="relative z-10 flex items-center justify-end border-t border-white/10 pt-4">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] px-5 text-sm font-medium text-white transition cursor-pointer disabled:opacity-40"
          >
            Band Karo
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
