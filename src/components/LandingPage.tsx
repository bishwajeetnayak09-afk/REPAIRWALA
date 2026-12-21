import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  FileText,
  IndianRupee,
  Lock,
  MessageCircle,
  Search,
  ShieldCheck,
  Smartphone,
  Wrench,
} from 'lucide-react';
import type { AppRoute, ItemCategory, PlanTier, ShopProfile } from '../types/domain';
import {
  FREE_PLAN_JOB_LIMIT,
  ITEM_CATEGORIES,
  PRO_FIRST_MONTH_PRICE_INR,
  PRO_PLAN_PRICE_INR,
} from '../types/domain';
import { joinWaitlist } from '../lib/repository';
import { evaluateProOfferPricing, formatPlanExpiryDate, isProPlanActive } from '../utils/security';
import { TiltCard } from './TiltCard';
import { PWAInstallButton } from './PWAControls';
import { ProPricingModal } from './ProPricingModal';
import { Hero3DShowcase } from './Hero3DShowcase';
import { WelcomeCodeSection } from './WelcomeCodeSection';
import { LogoMark } from './LogoMark';

const HERO_MOTOR_IMG = '/src/assets/images/hero_electric_motor_1797757616926.jpg';
const MACRO_MOTOR_IMG = '/src/assets/images/feature_workshop_motor_1797757617133.jpg';
const MACRO_MOBILE_IMG = '/src/assets/images/feature_mobile_diag_1797757617849.jpg';

interface LandingPageProps {
  isAuthenticated: boolean;
  activeShop?: ShopProfile | null;
  onRefreshShop?: () => Promise<ShopProfile | null>;
  onPlanSynced?: (
    plan: PlanTier,
    planExpiresAt: string | null,
    welcomeCodeUsed?: boolean,
    hasSuccessfulPayment?: boolean,
  ) => void;
  onNavigate: (route: AppRoute) => void;
}

const FAQ_ITEMS = [
  {
    q: 'Kya ye app Android phone pe bina Play Store chalega?',
    a: 'Haan. RepairWala ek installable PWA hai. Chrome me "Install App" pe tap karein aur ye direct home screen pe asli app ki tarah khulega.',
  },
  {
    q: 'Mera customer data aur baki paisa safe hai kya?',
    a: 'Haan. Har shop ka data alag protected session me rehta hai. Tracking page pe Job ID aur matching 10-digit phone dono verify hote hain, aur DPDP Act 2023 ke mutabik customer data delete karne ka button shop owner ke paas hai.',
  },
  {
    q: 'Free plan me kya milega aur Pro Rs 99/month kab lagta hai?',
    a: 'Free plan Rs 0 me har month 50 job cards, WhatsApp status updates, printable bill, khata ledger, aur public tracking sab milta hai. Unlimited jobs ke liye Pro plan Rs 99/month hai — first-time offer me pehle month sirf Rs 49, phir Rs 99/month.',
  },
  {
    q: 'Kya customer ko WhatsApp update automatic bhej sakte hain?',
    a: 'Ek tap me pre-filled Hindi+English WhatsApp message khulta hai jisme Job ID, item, total bill, aur live tracking link automatically jud jaata hai.',
  },
  {
    q: 'Kya app me pehle se dummy ya fake data hota hai?',
    a: 'Bilkul nahi. Jab aap account banate ho, dashboard 0 jobs aur Rs 0 se start hota hai taaki aapka asli hisab kabhi mix na ho.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  isAuthenticated,
  activeShop,
  onRefreshShop,
  onPlanSynced,
  onNavigate,
}) => {
  const [heroTilt, setHeroTilt] = useState({ x: 0, y: 0 });
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistCategory, setWaitlistCategory] = useState<ItemCategory>('Motor');
  const [waitlistMsg, setWaitlistMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submittingWaitlist, setSubmittingWaitlist] = useState(false);
  const [showProModal, setShowProModal] = useState(false);
  const proActive = isProPlanActive(activeShop?.plan, activeShop?.planExpiresAt);
  const proPricing = evaluateProOfferPricing(Boolean(activeShop?.hasSuccessfulPayment));
  const proExpiryText = formatPlanExpiryDate(activeShop?.planExpiresAt);

  const handleHeroMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setHeroTilt({ x: nx * 24, y: ny * 18 });
  };

  const handleWaitlistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaitlistMsg(null);
    setSubmittingWaitlist(true);
    const res = await joinWaitlist(waitlistEmail, waitlistCategory);
    setSubmittingWaitlist(false);
    if (res.ok) {
      setWaitlistMsg({ type: 'ok', text: res.message });
      setWaitlistEmail('');
    } else {
      setWaitlistMsg({ type: 'err', text: res.error });
    }
  };

  return (
    <div className="relative min-h-screen bg-[#050507] text-[#F5F5F7] overflow-x-hidden">
      {/* Subtle fixed film grain texture */}
      <div className="pointer-events-none fixed inset-0 rw-grain opacity-[0.16] z-0" aria-hidden="true" />

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 border-b border-white/[0.07] bg-[#050507]/75 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-8 px-5 sm:px-8">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogoMark size={32} className="h-7 w-7 sm:h-8 sm:w-8 shrink-0" />
            <span>RepairWala</span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#b4b4c0]"
          >
            <a href="#features" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#pricing" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            <button
              type="button"
              onClick={() => onNavigate('/track')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Track Job
            </button>
          </nav>

          <button
            type="button"
            onClick={() => onNavigate(isAuthenticated ? '/dashboard' : '/login')}
            className="inline-flex items-center justify-center rounded-full bg-white text-[#050507] hover:bg-violet-100 px-5 py-2 text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
          >
            {isAuthenticated ? 'Dashboard' : 'Shop Login'}
          </button>
        </div>
      </header>

      <main className="relative z-10">
        {/* === 1. 100vh 3D BHAUKAL HERO === */}
        <section
          onMouseMove={handleHeroMove}
          onMouseLeave={() => setHeroTilt({ x: 0, y: 0 })}
          className="relative flex min-h-[calc(100vh-4rem)] flex-col justify-between overflow-hidden px-5 sm:px-8 lg:px-12 py-8 sm:py-10"
        >
          {/* Volumetric purple-blue ambient glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[38rem] w-[38rem] sm:h-[46rem] sm:w-[46rem] rounded-full opacity-55 blur-[130px]"
            style={{
              background:
                'radial-gradient(circle at 38% 45%, rgba(124, 58, 237, 0.58) 0%, rgba(37, 99, 235, 0.36) 48%, rgba(5, 5, 7, 0) 76%)',
            }}
          />

          {/* Top quiet line */}
          <div className="relative z-10 mx-auto w-full max-w-7xl flex items-center justify-between text-xs sm:text-sm text-[#a1a1b0]">
            <span>Motor Binding · Mobile · Bike · AC Repair</span>
            <span className="hidden sm:inline">Made for Indian Workshops</span>
          </div>

          {/* Center Monumental Typography + Overlapping Floating 3D Motor */}
          <div className="relative z-10 my-auto flex flex-col items-center justify-center py-6 sm:py-10">
            <h1
              className="font-display select-none text-center font-black tracking-[-0.045em] leading-[0.86] text-white whitespace-nowrap"
              style={{
                fontSize: 'clamp(3.1rem, 12.6vw, 12.4rem)',
                textShadow: '0 24px 90px rgba(124, 58, 237, 0.25)',
              }}
            >
              REPAIRWALA
            </h1>

            {/* Rotating 3D Repair Category Showcase + Category Chips */}
            <Hero3DShowcase heroTilt={heroTilt} fallbackImg={HERO_MOTOR_IMG} />
          </div>

          {/* Bottom Split: Paragraph Bottom-Left, Stats Bottom-Right */}
          <div className="relative z-20 mx-auto w-full max-w-7xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-6 space-y-5">
              <p className="max-w-lg text-base sm:text-lg text-[#d1d1dc] leading-relaxed">
                Paper register aur khoye hue parchi ka jhanjhat khatam. Apne mobile se{' '}
                <strong className="text-white font-semibold">JOB-1001</strong> banao, WhatsApp pe
                &ldquo;Kaam Ready Hai&rdquo; bhejo, aur har customer ka{' '}
                <strong className="text-white font-semibold">Baki Paisa</strong> ek jagah rakho.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate(isAuthenticated ? '/dashboard' : '/signup')}
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] rounded-full bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-7 py-3 text-sm font-semibold text-white shadow-[0_14px_40px_-10px_rgba(124,58,237,0.65)] transition cursor-pointer whitespace-nowrap"
                >
                  <span>{isAuthenticated ? 'Dashboard Kholo' : 'Free Me Shuru Karein'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/track')}
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] px-6 py-3 text-sm font-medium text-white transition cursor-pointer whitespace-nowrap"
                >
                  <Search className="w-4 h-4 text-blue-300" aria-hidden="true" />
                  <span>Track Repair Status</span>
                </button>
                <PWAInstallButton />
              </div>
            </div>

            <div className="lg:col-span-6 lg:justify-self-end grid grid-cols-3 gap-6 sm:gap-10 border-t lg:border-t-0 border-white/10 pt-5 lg:pt-0">
              <div>
                <div className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums">
                  {FREE_PLAN_JOB_LIMIT}
                </div>
                <div className="text-xs sm:text-sm text-[#9b9ba8] mt-1">Free Jobs / Month</div>
              </div>
              <div>
                <div className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums">
                  ₹{PRO_PLAN_PRICE_INR}
                </div>
                <div className="text-xs sm:text-sm text-[#9b9ba8] mt-1">
                  Pro · ₹{PRO_FIRST_MONTH_PRICE_INR} 1st mo
                </div>
              </div>
              <div>
                <div className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums">
                  PWA
                </div>
                <div className="text-xs sm:text-sm text-[#9b9ba8] mt-1">Android App Feel</div>
              </div>
            </div>
          </div>
        </section>

        {/* === 2. ASYMMETRIC BENTO FEATURES === */}
        <section id="features" className="mx-auto max-w-7xl px-5 sm:px-8 py-20 sm:py-28">
          <div className="max-w-2xl mb-12">
            <p className="text-xs sm:text-sm font-medium text-violet-300 mb-3">
              Workshop Operations
            </p>
            <h2
              className="font-display font-bold tracking-tight text-white text-balance"
              style={{ fontSize: 'clamp(2rem, 4vw, 3.25rem)', lineHeight: 1.08 }}
            >
              Har repair shop ke daily kaam ke liye bana ek system
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
            {/* Large showcase card 1: Macro Motor Winding */}
            <TiltCard maxTilt={3.5} className="md:col-span-7 overflow-hidden flex flex-col justify-between min-h-[340px] relative">
              <img
                src={MACRO_MOTOR_IMG}
                alt="Precision copper motor winding coils under violet-blue lighting"
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover opacity-55"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#050507] via-[#050507]/70 to-transparent"
              />
              <div className="relative z-10 p-7 sm:p-9 mt-auto">
                <p className="text-xs font-mono text-violet-300 mb-2">JOB-1001 · AUTO ID</p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Naya Kaam Add Karo 20 second me
                </h3>
                <p className="mt-3 max-w-lg text-sm sm:text-base text-[#c8c8d4] leading-relaxed">
                  Customer naam, 10-digit WhatsApp number, item category (Motor, Mobile, Bike, AC),
                  photo upload (sirf verified jpg/png/webp), estimated cost, advance aur delivery date.
                </p>
              </div>
            </TiltCard>

            {/* Right stacked capability */}
            <TiltCard maxTilt={4} className="md:col-span-5 p-7 sm:p-9 flex flex-col justify-between">
              <div className="h-12 w-12 rounded-2xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center">
                <IndianRupee className="h-6 w-6 text-violet-300" aria-hidden="true" />
              </div>
              <div className="mt-10">
                <p className="text-xs font-mono text-blue-300 mb-2">KHATA &amp; AUTO BALANCE</p>
                <h3 className="font-display text-2xl font-bold text-white">
                  Sabka Baki Paisa ek jagah
                </h3>
                <p className="mt-3 text-sm sm:text-base text-[#a9a9b8] leading-relaxed">
                  Balance hamesha formula se calculate hota hai (<span className="font-mono text-white whitespace-nowrap">final − advance</span>).
                  Koi calculation galti ya price tampering possible nahi.
                </p>
              </div>
            </TiltCard>

            {/* Bottom left */}
            <TiltCard maxTilt={4} className="md:col-span-5 p-7 sm:p-9 flex flex-col justify-between">
              <div className="h-12 w-12 rounded-2xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center">
                <MessageCircle className="h-6 w-6 text-blue-300" aria-hidden="true" />
              </div>
              <div className="mt-10">
                <p className="text-xs font-mono text-violet-300 mb-2">WHATSAPP UPDATES</p>
                <h3 className="font-display text-2xl font-bold text-white">
                  &ldquo;Kaam Ready Hai&rdquo; ek click me
                </h3>
                <p className="mt-3 text-sm sm:text-base text-[#a9a9b8] leading-relaxed">
                  Direct <span className="font-mono text-white">wa.me</span> link khulta hai ready-made
                  Hinglish bill, baki paisa aur live status link ke saath. Paid SMS ki zaroorat nahi.
                </p>
              </div>
            </TiltCard>

            {/* Bottom right showcase image */}
            <TiltCard maxTilt={3.5} className="md:col-span-7 overflow-hidden flex flex-col justify-between min-h-[320px] relative">
              <img
                src={MACRO_MOBILE_IMG}
                alt="Smartphone internal diagnostic tools on dark obsidian surface"
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover opacity-55"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#050507] via-[#050507]/72 to-transparent"
              />
              <div className="relative z-10 p-7 sm:p-9 mt-auto">
                <p className="text-xs font-mono text-blue-300 mb-2">PUBLIC TRACKING + SECURITY</p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-white">
                  Customer khud status dekhe — bina bar-bar call kiye
                </h3>
                <p className="mt-3 max-w-lg text-sm sm:text-base text-[#c8c8d4] leading-relaxed">
                  Job ID aur matching phone number daalne pe hi live progress bar dikhta hai.
                  Galat ID try karke kisi aur ka data dekhna block hai.
                </p>
              </div>
            </TiltCard>
          </div>
        </section>

        {/* === 3. HOW IT WORKS === */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-5 sm:px-8 py-16 sm:py-24 border-t border-white/[0.06]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-4">
              <p className="text-xs sm:text-sm font-medium text-blue-300 mb-3">Kaise Kaam Karta Hai</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance">
                Teen simple step me puri dukaan digital
              </h2>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-6">
              {[
                {
                  num: '01',
                  title: 'Naya Kaam Add Karo',
                  desc: 'Customer ka naam, WhatsApp number, problem, photo aur advance jama daalte hi JOB-1001 ready.',
                  icon: Wrench,
                },
                {
                  num: '02',
                  title: 'Status & Bill Update',
                  desc: 'Pending → Repairing → Ready update karein. Final cost daalte hi balance auto-calculate ho jaata hai.',
                  icon: FileText,
                },
                {
                  num: '03',
                  title: 'WhatsApp & Handover',
                  desc: 'Ek tap me bill PDF print karein ya WhatsApp reminder bhejein. Customer khud live status track kar sakta hai.',
                  icon: Smartphone,
                },
              ].map((step) => {
                const Icon = step.icon;
                return (
                  <div key={step.num} className="rw-glass rounded-3xl p-6 flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-8">
                      <span className="font-mono text-sm text-violet-300">{step.num}.</span>
                      <Icon className="h-5 w-5 text-[#9b9ba8]" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-display text-lg font-semibold text-white">{step.title}</h3>
                      <p className="mt-2.5 text-sm text-[#a1a1b0] leading-relaxed">{step.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* === 4. PRICING (FREE vs PRO ₹49 1st mo, then ₹99/month) === */}
        <section id="pricing" className="mx-auto max-w-7xl px-5 sm:px-8 py-16 sm:py-24 border-t border-white/[0.06]">
          <div className="max-w-xl mb-12">
            <p className="text-xs sm:text-sm font-medium text-violet-300 mb-3">Seedha Pricing</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance">
              Chhote shop ke liye Free, badhte kaam ke liye Pro
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl">
            <TiltCard maxTilt={3} className="p-8 flex flex-col justify-between">
              <div>
                <p className="text-sm font-medium text-[#b4b4c0]">Naye shops ke liye</p>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="font-display text-5xl font-extrabold text-white tabular-nums">₹0</span>
                  <span className="text-sm text-[#9b9ba8]">/ month</span>
                </div>
                <p className="mt-3 text-sm text-[#a1a1b0]">
                  Har month {FREE_PLAN_JOB_LIMIT} jobs tak bilkul free. Kisi card ki zaroorat nahi.
                </p>

                <ul className="mt-7 space-y-3 text-sm text-[#d4d4dc]">
                  {[
                    `Up to ${FREE_PLAN_JOB_LIMIT} jobs per month (JOB-1001 se start)`,
                    'WhatsApp status update & payment reminder',
                    'Printable Bill PDF & Auto balance calculation',
                    'Customer public tracking (ID + Phone verified)',
                    'DPDP consent & customer data delete control',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="h-4 w-4 text-violet-300 mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => onNavigate(isAuthenticated ? '/dashboard' : '/signup')}
                className="mt-8 w-full min-h-[48px] rounded-2xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-sm font-semibold text-white transition cursor-pointer"
              >
                Free Plan Start Karein
              </button>
            </TiltCard>

            <TiltCard
              maxTilt={3}
              className="p-8 flex flex-col justify-between border-violet-500/40 bg-gradient-to-br from-violet-950/35 via-[#0b0b12] to-blue-950/25"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-violet-300">Busy workshops ke liye</p>
                  <span className="font-mono text-xs font-semibold text-emerald-300">
                    {activeShop && proPricing.isRenewal ? '30 days renewal' : '50% OFF first month'}
                  </span>
                </div>
                {activeShop && proPricing.isRenewal ? (
                  <>
                    <div className="mt-3 flex flex-wrap items-baseline gap-2">
                      <span className="font-display text-5xl font-extrabold text-white tabular-nums">
                        ₹{PRO_PLAN_PRICE_INR}
                      </span>
                      <span className="text-sm text-[#9b9ba8]">/ month</span>
                    </div>
                    <p className="mt-2 text-sm text-[#e4e4ee]">
                      Pro renewal: <strong className="text-white">Rs {PRO_PLAN_PRICE_INR}/month</strong> for 30 days validity.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
                      <span className="font-display text-5xl font-extrabold text-white tabular-nums">
                        ₹{PRO_FIRST_MONTH_PRICE_INR}
                      </span>
                      <span className="text-sm font-medium text-violet-200">first month</span>
                      <span className="font-mono text-base text-[#8f8fa0] line-through tabular-nums">
                        ₹{PRO_PLAN_PRICE_INR}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-[#e4e4ee]">
                      First-time Pro offer: <strong className="text-white">Rs {PRO_FIRST_MONTH_PRICE_INR} first month</strong>, then{' '}
                      <strong className="text-white">Rs {PRO_PLAN_PRICE_INR}/month</strong>.
                    </p>
                  </>
                )}
                <p className="mt-2 text-sm text-[#c8c8d4]">
                  Unlimited jobs, multi-device Supabase cloud sync, aur verified payment billing.
                </p>

                <ul className="mt-7 space-y-3 text-sm text-[#e4e4ee]">
                  {[
                    'Unlimited job cards every month & full khata',
                    'Supabase Postgres cloud sync',
                    'Secure Razorpay payment - 30 days Pro, no auto-debit',
                    'Multi-device access (Owner mobile + Counter PC)',
                    'Pro plan expiry shown in dashboard',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="h-4 w-4 text-blue-300 mt-0.5 shrink-0" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {proActive ? (
                <div className="mt-8 space-y-2.5">
                  <div className="w-full min-h-[46px] inline-flex items-center justify-center rounded-2xl border border-emerald-500/45 bg-emerald-950/35 px-4 text-sm font-semibold text-emerald-200">
                    {proExpiryText ? `Pro active till ${proExpiryText}` : 'Pro active'}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowProModal(true)}
                    className="w-full min-h-[46px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer"
                  >
                    {proPricing.buttonLabel}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowProModal(true)}
                  className="mt-8 w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-sm font-semibold text-white transition cursor-pointer"
                >
                  {activeShop ? proPricing.buttonLabel : 'Pro lo'}
                </button>
              )}

              <WelcomeCodeSection
                shop={activeShop}
                onRefreshShop={onRefreshShop}
                onPlanSynced={onPlanSynced}
              />
            </TiltCard>
          </div>
        </section>

        {/* === 5. SECURITY & DPDP SUMMARY STRIP === */}
        <section className="mx-auto max-w-7xl px-5 sm:px-8 py-12">
          <div className="rw-glass rounded-3xl p-7 sm:p-10 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="flex items-start gap-4">
              <Lock className="h-5 w-5 text-violet-300 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-white">Protected Login &amp; Lockout</h3>
                <p className="mt-1.5 text-sm text-[#a1a1b0] leading-relaxed">
                  Dashboard bina auth open nahi hota. 5 galat attempt pe login aur tracking 5 min lock.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <ShieldCheck className="h-5 w-5 text-blue-300 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-white">Safe Photo &amp; Price Checks</h3>
                <p className="mt-1.5 text-sm text-[#a1a1b0] leading-relaxed">
                  Sirf genuine jpg/png/webp magic-byte verified photos allowed. Balance hamesha recalculated.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <FileText className="h-5 w-5 text-violet-300 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-white">India DPDP Act Ready</h3>
                <p className="mt-1.5 text-sm text-[#a1a1b0] leading-relaxed">
                  Explicit consent checkbox, data minimization, Privacy Policy, aur one-click customer delete.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* === 6. FAQ === */}
        <section id="faq" className="mx-auto max-w-4xl px-5 sm:px-8 py-16 sm:py-24">
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight mb-10">
            Aksar Poochhe Jaane Wale Sawaal
          </h2>
          <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 py-5 text-left cursor-pointer group"
                  >
                    <span className="text-base font-medium text-white group-hover:text-violet-200 transition-colors">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`h-5 w-5 text-[#9b9ba8] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-violet-300' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <p className="pb-5 text-sm sm:text-base text-[#a9a9b8] leading-relaxed max-w-3xl">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* === 7. WAITLIST FORM === */}
        <section className="mx-auto max-w-4xl px-5 sm:px-8 pb-24">
          <div className="rw-glass rounded-3xl p-8 sm:p-12 text-center relative overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-48 w-96 rounded-full bg-violet-600/25 blur-[90px]"
            />
            <div className="relative z-10">
              <h2 className="font-display text-2xl sm:text-4xl font-bold text-white tracking-tight text-balance">
                Cloud Sync &amp; Android APK launch pe pehle pao
              </h2>
              <p className="mt-3 text-sm sm:text-base text-[#a9a9b8] max-w-xl mx-auto">
                Apna email chhod dein. Sirf zaroori launch updates bheje jayenge — koi spam nahi.
              </p>

              <form
                onSubmit={handleWaitlistSubmit}
                className="mt-7 mx-auto max-w-xl flex flex-col sm:flex-row gap-3"
              >
                <label htmlFor="waitlist-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="waitlist-email"
                  type="email"
                  required
                  value={waitlistEmail}
                  onChange={(e) => setWaitlistEmail(e.target.value)}
                  placeholder="shopowner@email.com"
                  className="flex-1 min-h-[48px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none"
                />
                <label htmlFor="waitlist-cat" className="sr-only">
                  Shop category
                </label>
                <select
                  id="waitlist-cat"
                  value={waitlistCategory}
                  onChange={(e) => setWaitlistCategory(e.target.value as ItemCategory)}
                  className="min-h-[48px] rounded-2xl border border-white/15 bg-[#0b0b12] px-4 text-sm text-white focus:border-violet-400 focus:outline-none"
                >
                  {ITEM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c} Repair
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={submittingWaitlist}
                  className="min-h-[48px] rounded-2xl bg-white text-[#050507] hover:bg-violet-100 px-6 text-sm font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  {submittingWaitlist ? 'Saving...' : 'Join Waitlist'}
                </button>
              </form>

              {waitlistMsg && (
                <p
                  role="status"
                  className={`mt-4 text-sm ${
                    waitlistMsg.type === 'ok' ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {waitlistMsg.text}
                </p>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* === 8. FOOTER + LEGAL + PORTFOLIO "BUILT BY" === */}
      <footer className="relative z-10 border-t border-white/[0.08] bg-[#040406]">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 py-14 grid grid-cols-1 md:grid-cols-12 gap-10">
          <div className="md:col-span-5 space-y-4">
            <div className="inline-flex items-center gap-2">
              <LogoMark size={32} className="shrink-0" />
              <span className="font-display text-xl font-extrabold text-white">RepairWala</span>
            </div>
            <p className="text-sm text-[#9b9ba8] max-w-sm leading-relaxed">
              Local Indian repair shops ke liye banaya gaya luxury dark job-card, WhatsApp update,
              aur baki paisa khata platform.
            </p>
            <div className="pt-1">
              <PWAInstallButton compact />
            </div>
          </div>

          <div className="md:col-span-2 space-y-2.5 text-sm">
            <p className="font-semibold text-white mb-3">Product</p>
            <button type="button" onClick={() => onNavigate('/login')} className="block text-[#9b9ba8] hover:text-white transition cursor-pointer">
              Shop Login
            </button>
            <button type="button" onClick={() => onNavigate('/signup')} className="block text-[#9b9ba8] hover:text-white transition cursor-pointer">
              Create Shop
            </button>
            <button type="button" onClick={() => onNavigate('/track')} className="block text-[#9b9ba8] hover:text-white transition cursor-pointer">
              Track Job Status
            </button>
          </div>

          <div className="md:col-span-2 space-y-2.5 text-sm">
            <p className="font-semibold text-white mb-3">Legal &amp; DPDP</p>
            <button type="button" onClick={() => onNavigate('/privacy')} className="block text-[#9b9ba8] hover:text-white transition cursor-pointer">
              Privacy Policy
            </button>
            <button type="button" onClick={() => onNavigate('/terms')} className="block text-[#9b9ba8] hover:text-white transition cursor-pointer">
              Terms of Service
            </button>
            <button type="button" onClick={() => onNavigate('/refund')} className="block text-[#9b9ba8] hover:text-white transition cursor-pointer">
              Refund Policy
            </button>
          </div>

          {/* "Built By" credit card */}
          <div className="md:col-span-3 rw-glass rounded-2xl p-5 space-y-2.5 text-sm">
            <p className="font-semibold text-white">Built by Nayak Bishwajeet</p>
            <p className="text-xs text-[#9b9ba8] leading-relaxed">
              Full-stack &amp; Android developer. Building simple tools for Indian repair shops.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-medium">
              <a
                href="https://github.com/bishwajeetnayak09-afk/REPAIRWALA"
                target="_blank"
                rel="noopener noreferrer"
                className="text-violet-300 hover:text-violet-200 underline underline-offset-4"
              >
                GitHub Repo
              </a>
            </div>
          </div>
        </div>

        <div className="border-t border-white/[0.06]">
          <div className="mx-auto max-w-7xl px-5 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#7d7d8c]">
            <span>© 2026 RepairWala. All rights reserved.</span>
            <span>Made in India</span>
          </div>
        </div>
      </footer>

      {showProModal && (
        <ProPricingModal
          shop={activeShop}
          onRefreshShop={onRefreshShop}
          onPlanSynced={onPlanSynced}
          onNavigate={onNavigate}
          onClose={() => setShowProModal(false)}
        />
      )}
    </div>
  );
};
