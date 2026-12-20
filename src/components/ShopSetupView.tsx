import React, { useState } from 'react';
import { CheckCircle2, LogOut, ShieldAlert, Store } from 'lucide-react';
import type { AuthUser, ShopProfile } from '../types/domain';
import { createShopProfile } from '../lib/repository';
import { TiltCard } from './TiltCard';

interface ShopSetupViewProps {
  user: AuthUser;
  onComplete: (shop: ShopProfile) => void;
  onLogout: () => void;
}

export const ShopSetupView: React.FC<ShopSetupViewProps> = ({ user, onComplete, onLogout }) => {
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const res = await createShopProfile(user, {
      shopName,
      ownerName,
      phone,
      address,
    });
    setSaving(false);

    if (res.ok) {
      onComplete(res.shop);
    } else {
      setError(res.error);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#050507] text-[#F5F5F7] flex flex-col justify-center px-5 sm:px-8 py-10 overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[32rem] w-[42rem] rounded-full bg-violet-700/20 blur-[140px]"
      />

      <div className="relative z-10 mx-auto w-full max-w-md">
        <TiltCard maxTilt={2.5} className="p-7 sm:p-9">
          <div className="mb-6">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-violet-500/30 bg-violet-600/15 mb-4">
              <Store className="h-5 w-5 text-violet-300" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Apni Dukaan Setup Karein
            </h1>
            <p className="text-sm text-[#9b9ba8] mt-1.5">
              Signed in as <span className="text-white font-medium">{user.email}</span>. Dashboard
              aur Bill PDF ke liye shop details ek baar save karein.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="setup-shop" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Shop Ka Naam *
              </label>
              <input
                id="setup-shop"
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="Apni dukaan ka naam likhein"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="setup-owner" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Owner Ka Naam *
              </label>
              <input
                id="setup-owner"
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Aapka poora naam"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="setup-phone" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Shop Mobile Number (10-digit) *
              </label>
              <input
                id="setup-phone"
                type="tel"
                inputMode="numeric"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="setup-address" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Shop Address (Bill PDF par dikhega)
              </label>
              <input
                id="setup-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Market / Street, City"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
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
              disabled={saving}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Saving Shop...' : 'Shop Save Karo & Dashboard Kholo'}</span>
            </button>
          </form>

          <div className="mt-6 border-t border-white/10 pt-4 text-center">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 text-xs text-[#9b9ba8] hover:text-white transition min-h-[36px] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Logout / Dusre account se login karein</span>
            </button>
          </div>
        </TiltCard>
      </div>
    </div>
  );
};
