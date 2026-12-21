import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  CreditCard,
  Download,
  Image as ImageIcon,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { JobCard, PlanTier, ShopProfile } from '../types/domain';
import {
  FREE_PLAN_JOB_LIMIT,
  PRO_FIRST_MONTH_PRICE_INR,
  PRO_PLAN_PRICE_INR,
} from '../types/domain';
import {
  exportShopDataJson,
  getStorageModeLabel,
  removeShopLogo,
  updateShopProfile,
  uploadOrReplaceShopLogo,
} from '../lib/repository';
import {
  evaluateProOfferPricing,
  formatFreePlanUsage,
  formatPlanExpiryDate,
  isProPlanActiveForQuota,
  isProPlanExpired,
} from '../utils/security';
import { PWAInstallButton } from './PWAControls';
import { TiltCard } from './TiltCard';
import { WelcomeCodeSection } from './WelcomeCodeSection';
import { ShopLogoImage } from './ShopLogoImage';

interface SettingsViewProps {
  shop: ShopProfile;
  jobs: JobCard[];
  monthlyJobCount: number | null;
  onOpenProModal: () => void;
  onRefreshShop?: () => Promise<ShopProfile | null>;
  onPlanSynced?: (
    plan: PlanTier,
    planExpiresAt: string | null,
    welcomeCodeUsed?: boolean,
    hasSuccessfulPayment?: boolean,
  ) => void;
  onShopUpdated: (shop: ShopProfile) => void;
  onJobsCleared?: () => void;
  onLogout: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  shop,
  jobs,
  monthlyJobCount,
  onOpenProModal,
  onRefreshShop,
  onPlanSynced,
  onShopUpdated,
  onLogout,
}) => {
  const [shopName, setShopName] = useState(shop.shopName);
  const [ownerName, setOwnerName] = useState(shop.ownerName);
  const [phone, setPhone] = useState(shop.phone);
  const [address, setAddress] = useState(shop.address);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [logoBusy, setLogoBusy] = useState<'uploading' | 'removing' | null>(null);
  const [logoMsg, setLogoMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const quotaProActive = isProPlanActiveForQuota(shop.plan, shop.planExpiresAt);
  const quotaProExpired = !quotaProActive && isProPlanExpired(shop.plan, shop.planExpiresAt);
  const quotaExpiryLabel = quotaProActive ? formatPlanExpiryDate(shop.planExpiresAt) : '';
  const freeUsage =
    !quotaProActive && monthlyJobCount !== null
      ? formatFreePlanUsage(monthlyJobCount, FREE_PLAN_JOB_LIMIT)
      : null;
  const proPricing = evaluateProOfferPricing(shop.hasSuccessfulPayment);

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

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || logoBusy !== null) return;
    setLogoMsg(null);
    setLogoBusy('uploading');
    const res = await uploadOrReplaceShopLogo(shop, file);
    setLogoBusy(null);
    if (res.ok) {
      onShopUpdated(res.shop);
      setLogoMsg({ type: 'ok', text: 'Shop logo save ho gaya.' });
    } else {
      setLogoMsg({ type: 'err', text: res.error });
    }
  };

  const handleRemoveLogo = async () => {
    if (!shop.logoPath || logoBusy !== null) return;
    setLogoMsg(null);
    setLogoBusy('removing');
    const res = await removeShopLogo(shop);
    setLogoBusy(null);
    if (res.ok) {
      onShopUpdated(res.shop);
      setLogoMsg({ type: 'ok', text: 'Shop logo remove ho gaya.' });
    } else {
      setLogoMsg({ type: 'err', text: res.error });
    }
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
      <TiltCard maxTilt={1.5} className="p-6 sm:p-8 space-y-6">
        <div className="space-y-3 border-b border-white/10 pb-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">Shop Logo</h2>
              <p className="text-xs text-[#9b9ba8] mt-0.5">
                JPG, PNG, ya WEBP (max 2MB · SVG allowed nahi). Bill aur Dashboard par dikhega.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <ShopLogoImage
              logoPath={shop.logoPath}
              shopName={shop.shopName?.trim() || 'Apni Dukaan'}
              variant="dark"
              imgClassName="h-14 max-w-[160px] w-auto object-contain"
              fallback={
                <div className="h-16 w-16 rounded-2xl border border-dashed border-white/20 bg-white/[0.03] flex items-center justify-center shrink-0">
                  <ImageIcon className="h-6 w-6 text-[#6e6e7d]" aria-hidden="true" />
                </div>
              }
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={logoInputRef}
                id="shop-logo-input"
                type="file"
                disabled={logoBusy !== null}
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={handleLogoFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={logoBusy !== null}
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-2 min-h-[42px] rounded-2xl border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] px-4 text-xs sm:text-sm font-medium text-white transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {shop.logoPath ? (
                  <Camera className="h-4 w-4 text-violet-300" aria-hidden="true" />
                ) : (
                  <UploadCloud className="h-4 w-4 text-violet-300" aria-hidden="true" />
                )}
                <span>
                  {logoBusy === 'uploading'
                    ? 'Uploading logo...'
                    : shop.logoPath
                    ? 'Change Logo'
                    : 'Upload Logo'}
                </span>
              </button>

              {shop.logoPath && (
                <button
                  type="button"
                  disabled={logoBusy !== null}
                  onClick={handleRemoveLogo}
                  className="inline-flex items-center gap-2 min-h-[42px] rounded-2xl border border-rose-500/30 bg-rose-950/25 hover:bg-rose-950/45 px-4 text-xs sm:text-sm font-medium text-rose-200 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>{logoBusy === 'removing' ? 'Removing...' : 'Remove Logo'}</span>
                </button>
              )}
            </div>
          </div>

          {logoMsg && (
            <p
              role={logoMsg.type === 'err' ? 'alert' : 'status'}
              className={`text-xs sm:text-sm flex items-center gap-2 ${
                logoMsg.type === 'ok' ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {logoMsg.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{logoMsg.text}</span>
            </p>
          )}
        </div>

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

      {/* Plan & Billing */}
      <TiltCard maxTilt={1.5} className="p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Plan &amp; Billing</h2>
            <p
              className={`text-sm mt-1 font-mono tabular-nums ${
                quotaProActive
                  ? 'text-emerald-300'
                  : freeUsage?.isWarning
                  ? 'text-amber-300 font-semibold'
                  : 'text-[#c8c8d4]'
              }`}
            >
              {quotaProActive
                ? 'Pro plan: Unlimited job cards'
                : freeUsage
                ? freeUsage.text
                : `Free plan: ${FREE_PLAN_JOB_LIMIT} job cards/month`}
            </p>
          </div>
          <CreditCard className="h-6 w-6 text-violet-300" aria-hidden="true" />
        </div>

        <div className="rounded-2xl border border-violet-500/25 bg-violet-950/20 p-4 text-sm text-[#e4e4ee] space-y-1">
          <p className="font-semibold text-white">
            {quotaProActive
              ? quotaExpiryLabel
                ? `Pro active till ${quotaExpiryLabel}`
                : 'Pro plan active · Unlimited'
              : proPricing.isRenewal
              ? `Pro Renewal: Rs ${PRO_PLAN_PRICE_INR}/month - 30 days validity`
              : `Pro Offer: Rs ${PRO_FIRST_MONTH_PRICE_INR} first month, phir Rs ${PRO_PLAN_PRICE_INR}/month (50% OFF)`}
          </p>
          <p className="text-xs text-[#a9a9b8]">
            {quotaProExpired
              ? 'Pichhla Pro plan expire ho gaya hai — abhi Free plan active hai. '
              : ''}
            Backend: {getStorageModeLabel()}. Purane job cards kabhi delete ya hide nahi hote.
          </p>
        </div>

        <div className="flex flex-col items-start gap-2.5">
          {quotaProActive && (
            <div className="inline-flex items-center gap-2 min-h-[42px] rounded-2xl border border-emerald-500/40 bg-emerald-950/35 px-5 text-sm font-semibold text-emerald-200">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>
                {quotaExpiryLabel ? `Pro active till ${quotaExpiryLabel}` : 'Pro active'}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={onOpenProModal}
            className="min-h-[44px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-6 text-sm font-semibold text-white transition cursor-pointer"
          >
            {proPricing.buttonLabel}
          </button>
          <p className="text-[11px] text-[#a1a1b0]">
            One-time payment for 30 days. No auto-debit, renew manually whenever you want.
          </p>
        </div>

        <WelcomeCodeSection
          shop={shop}
          onRefreshShop={onRefreshShop}
          onPlanSynced={onPlanSynced}
        />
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
