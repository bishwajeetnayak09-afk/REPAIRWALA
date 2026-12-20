import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, Sparkles, X } from 'lucide-react';
import type { PlanTier } from '../types/domain';
import {
  FREE_PLAN_JOB_LIMIT,
  PRO_FIRST_MONTH_PRICE_INR,
  PRO_PLAN_PRICE_INR,
} from '../types/domain';
import { evaluateMonthlyJobLimit } from '../utils/security';

interface ProPricingModalProps {
  currentPlan?: PlanTier;
  monthlyJobCount?: number;
  onClose: () => void;
}

export const ProPricingModal: React.FC<ProPricingModalProps> = ({
  currentPlan,
  monthlyJobCount,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  const usage =
    currentPlan !== undefined && monthlyJobCount !== undefined
      ? evaluateMonthlyJobLimit(currentPlan, monthlyJobCount, FREE_PLAN_JOB_LIMIT)
      : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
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
              <span>50% OFF FIRST MONTH · PRO OFFER</span>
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
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pricing modal"
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-white transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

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
              {usage && !usage.isPro ? 'Current Plan' : 'Included Forever'}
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
                  50% OFF 1st mo
                </span>
              </div>

              <div className="mt-2.5 flex items-baseline gap-2.5">
                <span className="font-display text-4xl font-extrabold text-white tabular-nums">
                  ₹{PRO_FIRST_MONTH_PRICE_INR}
                </span>
                <span className="text-xs sm:text-sm text-violet-200 font-medium">first month</span>
                <span className="font-mono text-sm text-[#8f8fa0] line-through tabular-nums">
                  ₹{PRO_PLAN_PRICE_INR}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[#c8c8d4]">
                Phir <strong className="text-white">₹{PRO_PLAN_PRICE_INR}/month</strong> · First-time
                Pro offer. Cancel anytime.
              </p>

              <ul className="mt-5 space-y-2.5 text-sm text-[#f0f0f6]">
                {[
                  'Unlimited jobs every month',
                  'All Free features included',
                  'Full historical Khata & Bill PDFs',
                  'Multi-device Supabase cloud access',
                  'Priority support & DPDP JSON export',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="h-4 w-4 text-blue-300 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-violet-600/60 to-blue-600/60 border border-white/15 px-4 text-sm font-semibold text-white/90 cursor-not-allowed"
              >
                Payment jald aa raha hai
              </button>
              <p className="text-[11px] text-center text-[#a1a1b0]">
                Online payment abhi connect nahi hua hai. Koi charge nahi katega aur plan change nahi
                hoga.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="relative z-10 flex items-center justify-end border-t border-white/10 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] px-5 text-sm font-medium text-white transition cursor-pointer"
          >
            Band Karo
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
