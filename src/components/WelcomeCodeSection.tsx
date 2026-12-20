import React, { useRef, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import type { PlanTier, ShopProfile } from '../types/domain';
import { getSupabaseClient, SUPABASE_ENV_MISSING_MESSAGE } from '../lib/supabase';
import { refetchShopPlanStatus } from '../lib/razorpayPayment';
import { isProPlanActive } from '../utils/security';

interface WelcomeCodeSectionProps {
  shop?: ShopProfile | null;
  onRefreshShop?: () => Promise<ShopProfile | null>;
  onPlanSynced?: (
    plan: PlanTier,
    planExpiresAt: string | null,
    welcomeCodeUsed?: boolean,
    hasSuccessfulPayment?: boolean,
  ) => void;
  onActivated?: () => void;
  compact?: boolean;
}

interface RedeemRpcPayload {
  ok?: boolean;
  message?: string;
}

export const WelcomeCodeSection: React.FC<WelcomeCodeSectionProps> = ({
  shop,
  onRefreshShop,
  onPlanSynced,
  onActivated,
  compact = false,
}) => {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const hasActivePro = isProPlanActive(shop?.plan, shop?.planExpiresAt);
  const isEligible =
    Boolean(shop) &&
    shop!.role === 'owner' &&
    !shop!.welcomeCodeUsed &&
    !hasActivePro;

  if (!isEligible && !successMsg) {
    return null;
  }

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || inFlightRef.current || !shop) return;

    const trimmed = code.trim();
    if (!trimmed) {
      setErrorMsg('Please enter a code');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setErrorMsg(SUPABASE_ENV_MISSING_MESSAGE);
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const { data, error } = await supabase.rpc('redeem_welcome_code', {
        p_code: code.trim(),
      });

      if (error) {
        setErrorMsg('Could not apply code. Please try again.');
        return;
      }

      const payload = (Array.isArray(data) ? data[0] : data) as RedeemRpcPayload | null;
      if (!payload || payload.ok !== true) {
        const msg =
          typeof payload?.message === 'string' && payload.message.trim().length > 0
            ? payload.message.trim()
            : 'Invalid or unavailable welcome code.';
        setErrorMsg(msg);
        return;
      }

      // Refresh shop/plan state using the exact same method used after successful Razorpay payment
      const freshPlan = await refetchShopPlanStatus(shop.id);
      if (freshPlan && onPlanSynced) {
        onPlanSynced(
          freshPlan.plan,
          freshPlan.planExpiresAt,
          freshPlan.welcomeCodeUsed,
          freshPlan.hasSuccessfulPayment,
        );
      }
      if (onRefreshShop) {
        void onRefreshShop();
      }

      setCode('');
      setErrorMsg(null);
      setSuccessMsg('Welcome Pro activated for 30 days');
      onActivated?.();
    } catch {
      setErrorMsg('Network error. Please try again.');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  if (successMsg) {
    return (
      <div
        role="status"
        className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/35 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-emerald-100"
      >
        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
        <span>{successMsg}</span>
      </div>
    );
  }

  return (
    <div
      className={
        compact
          ? 'mt-3 pt-3 border-t border-white/10 space-y-2'
          : 'mt-4 pt-4 border-t border-white/10 space-y-2.5'
      }
    >
      <p className="text-xs font-medium text-[#d4d4dc]">Have a welcome code?</p>
      <form onSubmit={handleApply} className="flex items-center gap-2">
        <input
          type="text"
          value={code}
          disabled={loading}
          onChange={(e) => {
            setCode(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          placeholder="Enter code"
          aria-label="Welcome code"
          className="min-w-0 flex-1 min-h-[40px] rounded-xl border border-white/15 bg-black/50 px-3 text-xs sm:text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-xl border border-white/15 bg-white/[0.08] hover:bg-white/[0.15] px-4 text-xs sm:text-sm font-semibold text-white transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          <span>{loading ? 'Applying...' : 'Apply'}</span>
        </button>
      </form>
      {errorMsg && (
        <p role="alert" className="text-xs text-rose-300">
          {errorMsg}
        </p>
      )}
    </div>
  );
};
