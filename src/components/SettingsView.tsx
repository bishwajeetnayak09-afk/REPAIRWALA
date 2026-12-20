import React, { useState } from 'react';
import { CheckCircle2, CreditCard, Download, LogOut, ShieldCheck, Trash2 } from 'lucide-react';
import type { JobCard, PaymentIntentRecord, ShopProfile } from '../types/domain';
import { FREE_PLAN_JOB_LIMIT, PRO_PLAN_PRICE_INR } from '../types/domain';
import {
  createProPaymentIntent,
  exportShopDataJson,
  getStorageModeLabel,
  updateShopProfile,
  wipeAllShopJobs,
} from '../lib/repository';
import { PWAInstallButton } from './PWAControls';
import { TiltCard } from './TiltCard';
import { resolvePaymentConfig } from '../utils/paymentConfig';

interface SettingsViewProps {
  shop: ShopProfile;
  jobs: JobCard[];
  onShopUpdated: (shop: ShopProfile) => void;
  onJobsCleared: () => void;
  onLogout: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  shop,
  jobs,
  onShopUpdated,
  onJobsCleared,
  onLogout,
}) => {
  const [shopName, setShopName] = useState(shop.shopName);
  const [ownerName, setOwnerName] = useState(shop.ownerName);
  const [phone, setPhone] = useState(shop.phone);
  const [address, setAddress] = useState(shop.address);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [paymentIntent, setPaymentIntent] = useState<PaymentIntentRecord | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    const res = await updateShopProfile(shop.id, shop.ownerId, shop.email, {
      shopName,
      ownerName,
      phone,
      address,
    });
    if (res.ok) {
      onShopUpdated(res.shop);
      setProfileMsg({ type: 'ok', text: 'Shop profile save ho gaya.' });
    } else {
      setProfileMsg({ type: 'err', text: res.error });
    }
  };

  const paymentConfig = resolvePaymentConfig({
    VITE_PAYMENT_PROVIDER: import.meta.env?.VITE_PAYMENT_PROVIDER,
    VITE_RAZORPAY_KEY_ID: import.meta.env?.VITE_RAZORPAY_KEY_ID,
  });

  const handleStartUpgrade = (provider: 'razorpay' | 'dodo') => {
    if (provider === 'razorpay' && !paymentConfig.razorpayEnabled) return;
    if (provider === 'dodo' && !paymentConfig.dodoEnabled) return;
    // Creates an idempotent payment intent — NEVER unlocks Pro plan on frontend!
    const intent = createProPaymentIntent(provider);
    setPaymentIntent(intent);
  };

  const handleExportData = () => {
    const json = exportShopDataJson(shop, jobs);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `repairwala-dpdp-export-${shop.phone}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleWipeAll = async () => {
    const res = await wipeAllShopJobs(shop.id);
    setConfirmWipe(false);
    if (res.ok) {
      onJobsCleared();
    } else {
      setProfileMsg({ type: 'err', text: res.error });
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Dukaan Settings
        </h1>
        <p className="text-sm text-[#9b9ba8] mt-1">
          Yahan saved shop naam, phone aur address automatically Dashboard header, Bill PDF aur
          WhatsApp message me use hoga.
        </p>
      </div>

      {/* Shop Profile */}
      <TiltCard maxTilt={1.5} className="p-6 sm:p-8">
        <h2 className="font-display text-lg font-semibold text-white mb-5">Shop Details</h2>
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="set-shop" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Shop Name
              </label>
              <input
                id="set-shop"
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white focus:border-violet-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-owner" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Owner Name
              </label>
              <input
                id="set-owner"
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white focus:border-violet-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="set-phone" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Shop Phone (10-digit)
              </label>
              <input
                id="set-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white focus:border-violet-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="set-address" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Shop Address
              </label>
              <input
                id="set-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white focus:border-violet-400 focus:outline-none"
              />
            </div>
          </div>

          {profileMsg && (
            <p
              role="status"
              className={`text-sm flex items-center gap-2 ${
                profileMsg.type === 'ok' ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{profileMsg.text}</span>
            </p>
          )}

          <button
            type="submit"
            className="min-h-[44px] rounded-2xl bg-white text-[#050507] hover:bg-violet-100 px-6 text-sm font-semibold transition cursor-pointer"
          >
            Profile Update Karo
          </button>
        </form>
      </TiltCard>

      {/* Subscription & Webhook-Verified Payment Architecture */}
      <TiltCard maxTilt={1.5} className="p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Plan &amp; Billing</h2>
            <p className="text-sm text-[#9b9ba8] mt-1">
              Current Plan:{' '}
              <strong className="text-white uppercase">{shop.plan}</strong> ·{' '}
              <span className="font-mono tabular-nums">
                {jobs.length}/{shop.plan === 'free' ? FREE_PLAN_JOB_LIMIT : '∞'}
              </span>{' '}
              jobs used
            </p>
          </div>
          <CreditCard className="h-6 w-6 text-violet-300" aria-hidden="true" />
        </div>

        {!paymentConfig.razorpayEnabled && !paymentConfig.dodoEnabled ? (
          <div
            role="status"
            className="rounded-2xl border border-violet-500/25 bg-violet-950/20 p-4 text-sm text-[#e4e4ee]"
          >
            <p className="font-semibold text-white">Payment jald aa raha hai</p>
            <p className="text-xs text-[#a9a9b8] mt-1">
              Abhi payment gateway disabled hai. Backend: {getStorageModeLabel()}.
            </p>
          </div>
        ) : (
          <p className="text-xs sm:text-sm text-[#a9a9b8] leading-relaxed">
            Security rule: Pro plan (₹{PRO_PLAN_PRICE_INR}/month) kabhi bhi frontend button click se
            unlock nahi hota. Real payment sirf server-side HMAC webhook verify (Razorpay / Dodo
            Payments) aur idempotency check ke baad active hota hai.
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={!paymentConfig.razorpayEnabled}
            onClick={() => handleStartUpgrade('razorpay')}
            className="min-h-[44px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-5 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:from-violet-600 disabled:hover:to-blue-600"
          >
            {paymentConfig.razorpayEnabled
              ? 'Upgrade via Razorpay (₹299/mo)'
              : 'Payment jald aa raha hai'}
          </button>
          {paymentConfig.dodoEnabled && (
            <button
              type="button"
              onClick={() => handleStartUpgrade('dodo')}
              className="min-h-[44px] rounded-2xl border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] px-5 text-sm font-medium text-white transition cursor-pointer"
            >
              Prepare Dodo Intent (₹299/mo)
            </button>
          )}
        </div>

        {paymentIntent && (
          <div className="rounded-2xl border border-violet-500/30 bg-violet-950/25 p-4 text-xs space-y-1.5 text-[#d4d4dc]">
            <p className="font-semibold text-white">Idempotent Checkout Intent Created</p>
            <p className="font-mono break-all">Key: {paymentIntent.idempotencyKey}</p>
            <p className="font-mono">
              Provider: {paymentIntent.provider} · Amount: ₹{paymentIntent.amountPaise / 100} · Status:{' '}
              {paymentIntent.status}
            </p>
            <p className="text-[#a1a1b0] pt-1">
              Connect Supabase Edge Function <span className="font-mono">payment-webhook</span> with
              your live Razorpay/Dodo webhook secret to auto-verify and activate Pro.
            </p>
          </div>
        )}
      </TiltCard>

      {/* DPDP Controls & PWA Install */}
      <div className="rw-glass rounded-3xl p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-blue-300" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-white">
            DPDP Act Data Controls &amp; App
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <PWAInstallButton />
          <button
            type="button"
            onClick={handleExportData}
            className="inline-flex items-center gap-2 min-h-[44px] rounded-full border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] px-5 text-sm font-medium text-white transition cursor-pointer"
          >
            <Download className="h-4 w-4 text-blue-300" aria-hidden="true" />
            <span>Export All Data (JSON)</span>
          </button>

          {!confirmWipe ? (
            <button
              type="button"
              onClick={() => setConfirmWipe(true)}
              className="inline-flex items-center gap-2 min-h-[44px] rounded-full border border-rose-500/35 bg-rose-950/30 hover:bg-rose-900/45 px-5 text-sm font-medium text-rose-200 transition cursor-pointer"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Clear All Job Cards</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleWipeAll}
                className="min-h-[44px] rounded-full bg-rose-600 hover:bg-rose-500 px-5 text-sm font-semibold text-white cursor-pointer"
              >
                Confirm Clear All
              </button>
              <button
                type="button"
                onClick={() => setConfirmWipe(false)}
                className="min-h-[44px] rounded-full border border-white/15 px-4 text-sm text-[#a1a1b0] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 min-h-[44px] rounded-full border border-white/15 hover:bg-white/10 px-5 text-sm font-medium text-[#d4d4dc] hover:text-white transition cursor-pointer ml-auto"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Logout</span>
          </button>
        </div>
      </div>
    </div>
  );
};
