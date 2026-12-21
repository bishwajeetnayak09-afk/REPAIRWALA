import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  IndianRupee,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MessageCircle,
  Plus,
  Search,
  Settings,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AppRoute,
  CreateJobInput,
  JobCard,
  JobStatus,
  PlanTier,
  ShopProfile,
} from '../types/domain';
import {
  FREE_LIMIT_REACHED_MESSAGE,
  FREE_PLAN_JOB_LIMIT,
  JOB_STATUS_ORDER,
} from '../types/domain';
import {
  buildWhatsAppUrl,
  calculateJobBilling,
  calculateMonthlyProfit,
  computeDashboardStats,
  evaluateProOfferPricing,
  filterKhataJobs,
  formatFreePlanUsage,
  formatINR,
  formatPlanExpiryDate,
  getIstMonthBoundsIso,
  getIstTodayIso,
  isJobAnonymized,
  isJobOverdue,
  isProPlanActiveForQuota,
  isProPlanExpired,
} from '../utils/security';
import { computeNextJobNo, listJobExpensesForJobs } from '../lib/repository';
import { TiltCard } from './TiltCard';
import { CreateJobView } from './CreateJobView';
import { JobDetailView } from './JobDetailView';
import { SettingsView } from './SettingsView';
import { ProPricingModal } from './ProPricingModal';
import { ShopLogoImage } from './ShopLogoImage';
import { LogoMark } from './LogoMark';

interface DashboardShellProps {
  route: AppRoute;
  shop: ShopProfile;
  shopId: string;
  jobs: JobCard[];
  monthlyJobCount: number | null;
  monthlyCountLoading: boolean;
  onNavigate: (route: AppRoute) => void;
  onCreateJob: (
    input: CreateJobInput,
  ) => Promise<{ ok: true; job: JobCard } | { ok: false; error: string; limitReached?: boolean }>;
  onUploadJobPhoto: (
    jobId: string,
    file: File,
  ) => Promise<{ ok: true; job: JobCard; signedUrl: string | null } | { ok: false; error: string }>;
  onReplaceJobPhoto: (
    jobId: string,
    file: File,
  ) => Promise<
    | { ok: true; job: JobCard; signedUrl: string | null; warning?: string }
    | { ok: false; error: string }
  >;
  onDeleteJobPhoto: (
    jobId: string,
  ) => Promise<{ ok: true; job: JobCard } | { ok: false; error: string }>;
  onUpdateJob: (
    jobId: string,
    updates: {
      status?: JobStatus;
      finalCost?: number | null;
      advancePaid?: number;
      deliveryDate?: string | null;
      notes?: string;
    },
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onAddDeliveredPayment: (
    jobId: string,
    addAmount: number,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onCancelJob: (
    jobId: string,
    reason: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onDeleteJob: (
    jobId: string,
    confirmPhrase: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onRefreshShop: () => Promise<ShopProfile | null>;
  onPlanSynced: (
    plan: PlanTier,
    planExpiresAt: string | null,
    welcomeCodeUsed?: boolean,
    hasSuccessfulPayment?: boolean,
  ) => void;
  onShopUpdated: (shop: ShopProfile) => void;
  onJobsCleared: () => void;
  onLogout: () => void;
}

type StatusFilter = 'All' | JobStatus;

export const DashboardShell: React.FC<DashboardShellProps> = ({
  route,
  shop,
  shopId,
  jobs,
  monthlyJobCount,
  monthlyCountLoading,
  onNavigate,
  onCreateJob,
  onUploadJobPhoto,
  onReplaceJobPhoto,
  onDeleteJobPhoto,
  onUpdateJob,
  onAddDeliveredPayment,
  onCancelJob,
  onDeleteJob,
  onRefreshShop,
  onPlanSynced,
  onShopUpdated,
  onJobsCleared,
  onLogout,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [showProModal, setShowProModal] = useState(false);
  const [limitNoticeOpen, setLimitNoticeOpen] = useState(false);
  const [monthlyProfit, setMonthlyProfit] = useState<number | null>(null);
  const [monthlyProfitLoading, setMonthlyProfitLoading] = useState(true);
  const [monthlyProfitError, setMonthlyProfitError] = useState(false);
  const profitReqIdRef = useRef(0);
  const tabContainerRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Partial<Record<StatusFilter, HTMLButtonElement | null>>>({});
  const hasMeasuredTabsRef = useRef(false);
  const prevStatusFilterRef = useRef<StatusFilter>(statusFilter);
  const [tabPill, setTabPill] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    ready: boolean;
    animate: boolean;
  }>({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    ready: false,
    animate: false,
  });

  useLayoutEffect(() => {
    const isJobsView = route === '/dashboard/jobs' && !selectedJobId;
    if (!isJobsView) {
      hasMeasuredTabsRef.current = false;
      prevStatusFilterRef.current = statusFilter;
      setTabPill((prev) => (prev.ready || prev.animate ? { ...prev, ready: false, animate: false } : prev));
      return;
    }

    const container = tabContainerRef.current;
    const activeBtn = tabRefs.current[statusFilter];
    if (!container || !activeBtn) return;

    const measure = (shouldAnimate: boolean) => {
      const containerRect = container.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      const left = btnRect.left - containerRect.left - container.clientLeft + container.scrollLeft;
      const top = btnRect.top - containerRect.top - container.clientTop + container.scrollTop;
      setTabPill({
        left,
        top,
        width: btnRect.width,
        height: btnRect.height,
        ready: true,
        animate: shouldAnimate,
      });
    };

    const isTabSwitch =
      hasMeasuredTabsRef.current && prevStatusFilterRef.current !== statusFilter;
    measure(isTabSwitch);
    hasMeasuredTabsRef.current = true;
    prevStatusFilterRef.current = statusFilter;

    const handleResize = () => measure(false);
    window.addEventListener('resize', handleResize);

    let lastContainerSize = `${container.clientWidth}x${container.clientHeight}`;
    let lastBtnSize = `${activeBtn.offsetWidth}x${activeBtn.offsetHeight}`;
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        const nextContainerSize = `${container.clientWidth}x${container.clientHeight}`;
        const nextBtnSize = `${activeBtn.offsetWidth}x${activeBtn.offsetHeight}`;
        if (nextContainerSize === lastContainerSize && nextBtnSize === lastBtnSize) {
          return;
        }
        lastContainerSize = nextContainerSize;
        lastBtnSize = nextBtnSize;
        measure(false);
      });
      resizeObserver.observe(container);
      resizeObserver.observe(activeBtn);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
    };
  }, [route, selectedJobId, statusFilter]);

  useEffect(() => {
    const reqId = profitReqIdRef.current + 1;
    profitReqIdRef.current = reqId;
    let active = true;

    const { startIso, endIso } = getIstMonthBoundsIso();
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    const deliveredIds = jobs
      .filter((job) => {
        if (job.status !== 'Delivered' || !job.delivered_at) return false;
        const ms = Date.parse(job.delivered_at);
        return !Number.isNaN(ms) && ms >= startMs && ms < endMs;
      })
      .map((job) => job.id);

    setMonthlyProfitLoading(true);
    setMonthlyProfitError(false);

    listJobExpensesForJobs(deliveredIds, shopId)
      .then((res) => {
        if (!active || profitReqIdRef.current !== reqId) return;
        setMonthlyProfitLoading(false);
        if (!res.ok) {
          setMonthlyProfit(null);
          setMonthlyProfitError(true);
          return;
        }
        const summary = calculateMonthlyProfit(jobs, res.data, startIso, endIso);
        setMonthlyProfit(summary.profit);
      })
      .catch(() => {
        if (!active || profitReqIdRef.current !== reqId) return;
        setMonthlyProfitLoading(false);
        setMonthlyProfit(null);
        setMonthlyProfitError(true);
      });

    return () => {
      active = false;
    };
  }, [shopId, jobs, selectedJobId, route]);

  const todayIso = getIstTodayIso();
  const stats = useMemo(() => computeDashboardStats(jobs, todayIso), [jobs, todayIso]);

  const quotaProActive = isProPlanActiveForQuota(shop.plan, shop.planExpiresAt);
  const quotaProExpired = !quotaProActive && isProPlanExpired(shop.plan, shop.planExpiresAt);
  const quotaExpiryLabel = quotaProActive ? formatPlanExpiryDate(shop.planExpiresAt) : '';
  const freeUsage = useMemo(
    () =>
      !quotaProActive && monthlyJobCount !== null
        ? formatFreePlanUsage(monthlyJobCount, FREE_PLAN_JOB_LIMIT)
        : null,
    [quotaProActive, monthlyJobCount],
  );
  const confirmedLimitReached = Boolean(freeUsage?.limitReached);

  const proPricing = useMemo(
    () => evaluateProOfferPricing(shop.hasSuccessfulPayment),
    [shop.hasSuccessfulPayment],
  );

  const selectedJob = useMemo(
    () => (selectedJobId ? jobs.find((j) => j.id === selectedJobId) ?? null : null),
    [jobs, selectedJobId],
  );

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return jobs.filter((job) => {
      if (statusFilter !== 'All' && job.status !== statusFilter) return false;
      if (!q) return true;
      return (
        job.customerName.toLowerCase().includes(q) ||
        job.customerPhone.includes(q) ||
        (qDigits.length >= 3 && job.customerPhone.includes(qDigits)) ||
        job.jobCode.toLowerCase().includes(q) ||
        job.itemType.toLowerCase().includes(q) ||
        (isJobAnonymized(job) && 'customer data deleted'.includes(q))
      );
    });
  }, [jobs, searchQuery, statusFilter]);

  const khataJobs = useMemo(() => filterKhataJobs(jobs), [jobs]);

  const handleOpenJob = (jobId: string) => {
    setLimitNoticeOpen(false);
    setSelectedJobId(jobId);
  };

  const handleNavClick = (target: AppRoute) => {
    if (target === '/dashboard/new') {
      if (confirmedLimitReached) {
        setSelectedJobId(null);
        setLimitNoticeOpen(true);
        return;
      }
    }
    setLimitNoticeOpen(false);
    setSelectedJobId(null);
    onNavigate(target);
  };

  const displayShopName = shop.shopName?.trim() || 'Apni Dukaan Ka Naam';

  const navItems: { route: AppRoute; label: string; icon: React.FC<{ className?: string }> }[] = [
    { route: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { route: '/dashboard/jobs', label: 'Jobs', icon: ListChecks },
    { route: '/dashboard/new', label: 'Naya Kaam', icon: Plus },
    { route: '/dashboard/khata', label: 'Khata', icon: IndianRupee },
    { route: '/dashboard/settings', label: 'Dukaan Settings', icon: Settings },
  ];

  const renderStatusText = (status: JobStatus) => {
    if (status === 'Ready') return 'Kaam Ready Hai';
    return status;
  };

  const renderStatusColor = (status: JobStatus) => {
    if (status === 'Ready') return 'text-emerald-300';
    if (status === 'Repairing') return 'text-blue-300';
    if (status === 'Delivered') return 'text-[#9b9ba8]';
    if (status === 'Cancelled') return 'text-rose-300';
    return 'text-amber-300';
  };

  return (
    <div className="min-h-screen bg-[#050507] text-[#F5F5F7] flex flex-col lg:flex-row">
      {/* Grain texture */}
      <div className="pointer-events-none fixed inset-0 rw-grain opacity-[0.14] z-0" aria-hidden="true" />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-0 right-0 h-[28rem] w-[36rem] rounded-full bg-violet-700/15 blur-[140px] z-0"
      />

      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-white/[0.08] bg-[#060609]/90 backdrop-blur-xl z-30 p-5 justify-between">
        <div>
          <button
            type="button"
            onClick={() => handleNavClick('/dashboard')}
            className="font-display text-xl font-extrabold tracking-tight text-white cursor-pointer"
          >
            RepairWala
          </button>
          <div className="mt-2 flex items-center gap-2 min-w-0">
            <ShopLogoImage
              logoPath={shop.logoPath}
              shopName={displayShopName}
              variant="dark"
              imgClassName="h-7 max-w-[72px] w-auto object-contain"
              containerClassName="rounded-lg p-0.5"
            />
            <p className="text-xs text-[#8f8fa0] truncate">{displayShopName}</p>
          </div>

          <nav aria-label="Dashboard navigation" className="mt-8 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = !selectedJob && route === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => handleNavClick(item.route)}
                  className={`w-full flex items-center gap-3 min-h-[44px] rounded-2xl px-4 text-sm font-medium transition cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-violet-600/30 to-blue-600/20 text-white border border-violet-500/30'
                      : 'text-[#a1a1b0] hover:text-white hover:bg-white/[0.05] border border-transparent'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-white/[0.08] pt-4">
          <div className="text-xs text-[#8f8fa0] space-y-1">
            <p className="text-white font-medium truncate">{shop.ownerName}</p>
            <div className="min-h-[18px]">
              {quotaProActive ? (
                <p className="font-mono text-emerald-300">Pro · Unlimited job cards</p>
              ) : freeUsage ? (
                <p
                  className={`font-mono tabular-nums ${
                    freeUsage.isWarning ? 'text-amber-300' : 'text-[#b4b4c0]'
                  }`}
                >
                  {freeUsage.text}
                </p>
              ) : monthlyCountLoading ? (
                <p className="font-mono text-[#7d7d8c]">Checking monthly usage...</p>
              ) : null}
            </div>
            {quotaProExpired && (
              <p className="text-[11px] text-amber-300">Pro expired · Free plan active</p>
            )}
          </div>
          {quotaProActive ? (
            <div className="w-full rounded-xl border border-emerald-500/35 bg-emerald-950/35 px-3 py-2 text-[11px] font-medium text-emerald-200">
              {quotaExpiryLabel ? `Pro active till ${quotaExpiryLabel}` : 'Pro active · Unlimited'}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowProModal(true)}
              className="w-full min-h-[38px] rounded-xl bg-gradient-to-r from-violet-600/85 to-blue-600/85 hover:from-violet-500 hover:to-blue-500 px-3 text-xs font-semibold text-white transition cursor-pointer"
            >
              {proPricing.isRenewal ? 'Renew Pro ₹99' : 'Pro lo · ₹49 1st mo'}
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2 min-h-[40px] rounded-xl border border-white/10 hover:bg-white/10 px-3 text-xs font-medium text-[#b4b4c0] hover:text-white transition cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Compact Sticky Top Bar (52px) */}
      <header className="no-print lg:hidden sticky top-0 z-30 h-[52px] border-b border-white/[0.08] bg-[#050507]/85 backdrop-blur-xl px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <ShopLogoImage
            logoPath={shop.logoPath}
            shopName={displayShopName}
            variant="dark"
            imgClassName="h-6 max-w-[64px] w-auto object-contain"
            containerClassName="rounded-lg p-0.5"
          />
          <span className="font-display text-base font-extrabold text-white truncate">
            {displayShopName}
          </span>
        </div>
        <button
          type="button"
          onClick={() => handleNavClick('/dashboard/new')}
          className="inline-flex items-center gap-1 rounded-full bg-violet-600 hover:bg-violet-500 px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add</span>
        </button>
      </header>

      {/* Main Content Canvas */}
      <main className="relative z-10 flex-1 lg:pl-64 px-4 sm:px-8 py-6 sm:py-8 pb-24 lg:pb-12">
        <div className="mx-auto max-w-6xl">
          {limitNoticeOpen && confirmedLimitReached && (
            <div
              role="alert"
              className="mb-6 rounded-2xl border border-amber-400/40 bg-amber-950/35 p-4 text-sm text-amber-100 flex flex-wrap items-center justify-between gap-3"
            >
              <span>{FREE_LIMIT_REACHED_MESSAGE}</span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowProModal(true)}
                  className="min-h-[40px] rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-4 text-xs sm:text-sm font-semibold text-white whitespace-nowrap cursor-pointer"
                >
                  {proPricing.buttonLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setLimitNoticeOpen(false)}
                  className="min-h-[40px] rounded-xl border border-amber-300/30 px-3 text-xs text-amber-100 hover:bg-amber-900/40 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          )}

          <div
            key={selectedJob ? `job-${selectedJob.id}` : route}
            className="rw-view-enter"
          >
          {selectedJob ? (
            <JobDetailView
              shop={shop}
              job={selectedJob}
              onBack={() => setSelectedJobId(null)}
              onUpdate={onUpdateJob}
              onReplacePhoto={onReplaceJobPhoto}
              onDeletePhoto={onDeleteJobPhoto}
              onAddDeliveredPayment={onAddDeliveredPayment}
              onCancel={onCancelJob}
              onDelete={onDeleteJob}
            />
          ) : route === '/dashboard/new' ? (
            <CreateJobView
              shop={shop}
              currentJobCount={jobs.length}
              monthlyJobCount={monthlyJobCount}
              monthlyCountLoading={monthlyCountLoading}
              nextJobCode={computeNextJobNo(jobs)}
              onCreateJobRow={onCreateJob}
              onUploadJobPhoto={onUploadJobPhoto}
              onComplete={() => onNavigate('/dashboard/jobs')}
              onOpenProModal={() => setShowProModal(true)}
              onCancel={() => handleNavClick('/dashboard')}
            />
          ) : route === '/dashboard/settings' ? (
            <SettingsView
              shop={shop}
              jobs={jobs}
              monthlyJobCount={monthlyJobCount}
              onOpenProModal={() => setShowProModal(true)}
              onRefreshShop={onRefreshShop}
              onPlanSynced={onPlanSynced}
              onShopUpdated={onShopUpdated}
              onJobsCleared={onJobsCleared}
              onLogout={onLogout}
            />
          ) : route === '/dashboard/khata' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-mono text-violet-300">KHATA LEDGER</p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
                    Sabka Baki Paisa Ek Jagah
                  </h1>
                </div>
                <div className="text-right">
                  <p className="text-xs text-[#9b9ba8]">Total Baki Paisa</p>
                  <p className="font-mono text-3xl font-bold text-white tabular-nums">
                    {formatINR(stats.totalBakiPaisa)}
                  </p>
                </div>
              </div>

              {khataJobs.length === 0 ? (
                <div className="rw-glass rounded-3xl p-10 text-center space-y-4">
                  <IndianRupee className="h-9 w-9 text-[#5e5e6e] mx-auto" aria-hidden="true" />
                  <h2 className="font-display text-xl font-semibold text-white">
                    {jobs.length === 0 ? 'Abhi koi kaam nahi hai' : 'Koi baki paisa nahi hai'}
                  </h2>
                  <p className="text-sm text-[#9b9ba8]">
                    {jobs.length === 0
                      ? 'Pehla job card banate hi baki hisab yahan apne aap dikhega.'
                      : 'Saare customers ka payment clear ho chuka hai.'}
                  </p>
                  {jobs.length === 0 && (
                    <button
                      type="button"
                      onClick={() => handleNavClick('/dashboard/new')}
                      className="inline-flex items-center gap-2 min-h-[46px] rounded-full bg-gradient-to-r from-violet-600 to-blue-600 px-6 text-sm font-semibold text-white cursor-pointer"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Pehla Kaam Add Karo</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="rw-glass rounded-3xl overflow-hidden divide-y divide-white/[0.07]">
                  {khataJobs.map(({ job, billing }) => {
                    const anonymized = isJobAnonymized(job);
                    const overdue = isJobOverdue(job, todayIso);
                    const waKhataUrl = buildWhatsAppUrl(job, displayShopName, 'khata');
                    return (
                      <div
                        key={job.id}
                        className={`p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-white/[0.03] transition ${
                          overdue ? 'bg-rose-950/15 border-l-2 border-l-rose-400' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenJob(job.id)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-mono text-xs text-violet-300">{job.jobCode}</p>
                            {overdue && (
                              <span className="rounded-full border border-rose-400/45 bg-rose-950/45 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-200">
                                Overdue
                              </span>
                            )}
                          </div>
                          <p className="text-base font-semibold text-white truncate">
                            {anonymized ? 'Customer data deleted' : job.customerName}
                          </p>
                          <p className="text-xs text-[#9b9ba8] mt-0.5 font-mono">
                            {anonymized
                              ? `Customer data deleted · ${job.itemType}`
                              : `+91 ${job.customerPhone} · ${job.itemType}`}
                          </p>
                        </button>

                        <div className="flex items-center gap-4">
                          <div className="text-right">
                            <p className="text-[11px] text-[#9b9ba8]">Baki Paisa</p>
                            <p className="font-mono text-lg font-bold text-amber-300 tabular-nums">
                              {formatINR(billing.balanceAmount)}
                            </p>
                          </div>
                          {!anonymized && waKhataUrl && (
                            <a
                              href={waKhataUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Send WhatsApp payment reminder to ${job.customerName}`}
                              className="inline-flex items-center justify-center min-h-[42px] min-w-[42px] rounded-full bg-emerald-600/85 hover:bg-emerald-500 text-white transition"
                            >
                              <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : route === '/dashboard/jobs' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    Saare Job Cards
                  </h1>
                  <p className="text-sm text-[#9b9ba8] mt-1 font-mono tabular-nums">
                    Total {jobs.length} jobs
                    {freeUsage ? (
                      <span className={freeUsage.isWarning ? ' text-amber-300' : ' text-[#b4b4c0]'}>
                        {' '}· {freeUsage.text}
                      </span>
                    ) : null}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleNavClick('/dashboard/new')}
                  className="inline-flex items-center gap-2 min-h-[44px] rounded-full bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-5 text-sm font-semibold text-white transition cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Naya Kaam Add Karo</span>
                </button>
              </div>

              {/* Search + Status Filter Tabs */}
              <div className="flex flex-col md:flex-row gap-3">
                <div className="relative flex-1 rw-search-wrap">
                  <Search
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7d7d8c]"
                    aria-hidden="true"
                  />
                  <label htmlFor="jobs-search" className="sr-only">
                    Search jobs
                  </label>
                  <input
                    id="jobs-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Naam, phone number ya Job ID search karo..."
                    className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 pl-11 pr-10 text-sm text-white placeholder:text-[#6e6e7d] transition-colors focus:border-violet-400 focus:ring-2 focus:ring-violet-500/25 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-xl text-[#9b9ba8] hover:text-white hover:bg-white/10 transition cursor-pointer"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div
                  ref={tabContainerRef}
                  className="relative flex items-center gap-1 overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.03] p-1"
                  role="tablist"
                  aria-label="Filter jobs by status"
                >
                  {tabPill.ready && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-0 top-0 rounded-xl bg-white ${
                        tabPill.animate ? 'rw-tab-pill' : ''
                      }`}
                      style={{
                        transform: `translateX(${tabPill.left}px) translateY(${tabPill.top}px)`,
                        width: `${tabPill.width}px`,
                        height: `${tabPill.height}px`,
                      }}
                    />
                  )}
                  {(['All', ...JOB_STATUS_ORDER, 'Cancelled'] as StatusFilter[]).map((tab) => (
                    <button
                      key={tab}
                      ref={(el) => {
                        tabRefs.current[tab] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={statusFilter === tab}
                      onClick={() => setStatusFilter(tab)}
                      className={`relative z-10 min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition cursor-pointer ${
                        statusFilter === tab
                          ? 'bg-transparent text-[#050507]'
                          : 'text-[#a1a1b0] hover:text-white'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              {filteredJobs.length === 0 ? (
                <div className="rw-glass rounded-3xl p-10 text-center space-y-4">
                  <Wrench className="h-9 w-9 text-[#5e5e6e] mx-auto" aria-hidden="true" />
                  <h2 className="font-display text-xl font-semibold text-white">
                    {jobs.length === 0 ? 'Abhi koi kaam nahi hai' : 'Search se koi job match nahi hua'}
                  </h2>
                  {jobs.length === 0 && (
                    <button
                      type="button"
                      onClick={() => handleNavClick('/dashboard/new')}
                      className="inline-flex items-center gap-2 min-h-[46px] rounded-full bg-gradient-to-r from-violet-600 to-blue-600 px-6 text-sm font-semibold text-white cursor-pointer"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Pehla Kaam Add Karo</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="rw-glass rounded-3xl overflow-hidden divide-y divide-white/[0.07]">
                  {filteredJobs.map((job) => {
                    const anonymized = isJobAnonymized(job);
                    const overdue = isJobOverdue(job, todayIso);
                    const billing = calculateJobBilling(
                      job.estimatedCost,
                      job.advancePaid,
                      job.finalCost,
                      job.status,
                    );
                    return (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => handleOpenJob(job.id)}
                        className={`w-full p-4 sm:p-5 flex items-center justify-between gap-4 text-left hover:bg-white/[0.04] transition cursor-pointer ${
                          overdue ? 'bg-rose-950/15 border-l-2 border-l-rose-400' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                            <span className="font-mono text-violet-300">{job.jobCode}</span>
                            <span className="text-[#5e5e6c]" aria-hidden="true">·</span>
                            <span className={renderStatusColor(job.status)}>
                              {renderStatusText(job.status)}
                            </span>
                            <span className="text-[#5e5e6c]" aria-hidden="true">·</span>
                            <span className="text-[#9b9ba8]">{job.itemType}</span>
                            {overdue && (
                              <span className="rounded-full border border-rose-400/45 bg-rose-950/45 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-200">
                                Overdue
                              </span>
                            )}
                          </div>
                          <p className="text-base font-semibold text-white truncate mt-1">
                            {anonymized ? 'Customer data deleted' : job.customerName}
                          </p>
                          <p className="text-xs text-[#9b9ba8] truncate mt-0.5">
                            {anonymized
                              ? `Customer data deleted · ${job.problem}`
                              : `+91 ${job.customerPhone} · ${job.problem}`}
                          </p>
                          {job.deliveryDate && (
                            <p
                              className={`text-[11px] font-mono mt-1 ${
                                overdue ? 'text-rose-300 font-semibold' : 'text-[#7d7d8c]'
                              }`}
                            >
                              Delivery: {job.deliveryDate}
                              {overdue ? ' (Overdue)' : ''}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <p className="text-[11px] text-[#9b9ba8]">Baki Paisa</p>
                            <p className="font-mono text-sm sm:text-base font-semibold text-white tabular-nums">
                              {formatINR(billing.balanceAmount)}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 text-[#6e6e7d]" aria-hidden="true" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* === OVERVIEW DASHBOARD === */
            <div className="space-y-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs text-[#9b9ba8]">Welcome back, {shop.ownerName}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-3">
                    <ShopLogoImage
                      logoPath={shop.logoPath}
                      shopName={displayShopName}
                      variant="dark"
                      imgClassName="h-10 sm:h-11 max-w-[130px] w-auto object-contain"
                    />
                    <div>
                      <h1 className="font-display text-2xl sm:text-4xl font-bold text-white">
                        {displayShopName}
                      </h1>
                      {shop.logoPath && (
                        <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-[#8f8fa0]">
                          <LogoMark size={14} className="shrink-0" />
                          <span>Powered by RepairWala</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 min-h-[20px]">
                    {quotaProActive ? (
                      <p className="font-mono text-xs sm:text-sm text-emerald-300">
                        Unlimited job cards
                      </p>
                    ) : freeUsage ? (
                      <p
                        className={`font-mono text-xs sm:text-sm tabular-nums ${
                          freeUsage.isWarning ? 'text-amber-300 font-semibold' : 'text-[#b4b4c0]'
                        }`}
                      >
                        {freeUsage.text}
                        {quotaProExpired && <span className="text-amber-300"> · Pro expired</span>}
                      </p>
                    ) : monthlyCountLoading ? (
                      <p className="font-mono text-xs sm:text-sm text-[#7d7d8c]">
                        Checking monthly usage...
                      </p>
                    ) : quotaProExpired ? (
                      <p className="font-mono text-xs sm:text-sm text-amber-300">
                        Pro expired · Free plan active
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {quotaProActive ? (
                    <>
                      <div className="inline-flex items-center justify-center min-h-[42px] sm:min-h-[46px] rounded-full border border-emerald-500/40 bg-emerald-950/35 px-4 sm:px-5 text-xs sm:text-sm font-semibold text-emerald-200 whitespace-nowrap">
                        {quotaExpiryLabel
                          ? `Pro active till ${quotaExpiryLabel}`
                          : 'Pro active · Unlimited'}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowProModal(true)}
                        className="inline-flex items-center justify-center min-h-[38px] sm:min-h-[42px] rounded-full border border-violet-400/45 bg-violet-600/20 hover:bg-violet-600/35 px-3.5 sm:px-4 text-xs font-semibold text-violet-100 transition cursor-pointer whitespace-nowrap"
                      >
                        {proPricing.buttonLabel}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowProModal(true)}
                      className="inline-flex items-center justify-center min-h-[46px] rounded-full border border-violet-400/40 bg-violet-600/15 hover:bg-violet-600/30 px-5 text-sm font-semibold text-violet-100 transition cursor-pointer whitespace-nowrap"
                    >
                      {proPricing.buttonLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleNavClick('/dashboard/new')}
                    className="inline-flex items-center gap-2 min-h-[46px] rounded-full bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-6 text-sm font-semibold text-white shadow-[0_12px_32px_-8px_rgba(124,58,237,0.6)] transition cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Naya Kaam Add Karo</span>
                  </button>
                </div>
              </div>

              {/* 5 KPI Floating Glass Cards (Zero Dummy Data: starts 0, 0, 0, ₹0, ₹0) */}
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
                <TiltCard maxTilt={4} className="p-5 sm:p-6">
                  <p className="text-xs sm:text-sm text-[#9b9ba8]">Aaj Ke Kaam</p>
                  <p className="font-mono text-3xl sm:text-4xl font-bold text-white mt-3 tabular-nums">
                    {stats.todayCount}
                  </p>
                </TiltCard>
                <TiltCard maxTilt={4} className="p-5 sm:p-6">
                  <p className="text-xs sm:text-sm text-[#9b9ba8]">Pending</p>
                  <p className="font-mono text-3xl sm:text-4xl font-bold text-amber-300 mt-3 tabular-nums">
                    {stats.pendingCount}
                  </p>
                </TiltCard>
                <TiltCard maxTilt={4} className="p-5 sm:p-6">
                  <p className="text-xs sm:text-sm text-[#9b9ba8]">Kaam Ready Hai</p>
                  <p className="font-mono text-3xl sm:text-4xl font-bold text-emerald-300 mt-3 tabular-nums">
                    {stats.readyCount}
                  </p>
                </TiltCard>
                <TiltCard maxTilt={4} className="p-5 sm:p-6">
                  <p className="text-xs sm:text-sm text-[#9b9ba8]">Total Baki Paisa</p>
                  <p className="font-mono text-2xl sm:text-3xl font-bold text-violet-200 mt-3 tabular-nums">
                    {formatINR(stats.totalBakiPaisa)}
                  </p>
                </TiltCard>
                <TiltCard maxTilt={4} className="p-5 sm:p-6 col-span-2 md:col-span-1">
                  <p className="text-xs sm:text-sm text-[#9b9ba8]">Is Mahine Ka Profit</p>
                  <p
                    className={`font-mono text-2xl sm:text-3xl font-bold mt-3 tabular-nums ${
                      monthlyProfitLoading || monthlyProfitError
                        ? 'text-[#9b9ba8]'
                        : monthlyProfit !== null && monthlyProfit < 0
                        ? 'text-rose-300'
                        : 'text-white'
                    }`}
                  >
                    {monthlyProfitLoading
                      ? '...'
                      : monthlyProfitError || monthlyProfit === null
                      ? '—'
                      : formatINR(monthlyProfit)}
                  </p>
                </TiltCard>
              </div>

              {/* Empty State OR Recent Job Cards */}
              {jobs.length === 0 ? (
                <div className="rw-glass rounded-3xl p-10 sm:p-16 text-center space-y-4">
                  <div className="h-14 w-14 rounded-2xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center mx-auto">
                    <Wrench className="h-6 w-6 text-violet-300" aria-hidden="true" />
                  </div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Abhi koi kaam nahi hai
                  </h2>
                  <p className="text-sm sm:text-base text-[#9b9ba8] max-w-md mx-auto">
                    Dashboard bilkul fresh aur empty hai (0 jobs, ₹0). Pehla repair job card
                    banayein — unique random Job ID (jaise{' '}
                    <span className="font-mono text-white">JOB-8X4K2P</span>) apne aap banega.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleNavClick('/dashboard/new')}
                    className="mt-2 inline-flex items-center gap-2 min-h-[48px] rounded-full bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-7 text-sm font-semibold text-white transition cursor-pointer"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Pehla Kaam Add Karo</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-semibold text-white">
                      Recent Job Cards
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleNavClick('/dashboard/jobs')}
                      className="text-xs sm:text-sm text-violet-300 hover:text-violet-200 cursor-pointer"
                    >
                      View all ({jobs.length})
                    </button>
                  </div>
                  <div className="rw-glass rounded-3xl overflow-hidden divide-y divide-white/[0.07]">
                    {jobs.slice(0, 5).map((job) => {
                      const overdue = isJobOverdue(job, todayIso);
                      const billing = calculateJobBilling(
                        job.estimatedCost,
                        job.advancePaid,
                        job.finalCost,
                        job.status,
                      );
                      return (
                        <button
                          key={job.id}
                          type="button"
                          onClick={() => handleOpenJob(job.id)}
                          className={`w-full p-4 sm:p-5 flex items-center justify-between gap-4 text-left hover:bg-white/[0.04] transition cursor-pointer ${
                            overdue ? 'bg-rose-950/15 border-l-2 border-l-rose-400' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-mono text-violet-300 flex flex-wrap items-center gap-1.5">
                              <span>{job.jobCode}</span>
                              <span className="text-[#5e5e6c]">·</span>
                              <span className={renderStatusColor(job.status)}>
                                {renderStatusText(job.status)}
                              </span>
                              {overdue && (
                                <span className="rounded-full border border-rose-400/45 bg-rose-950/45 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-200">
                                  Overdue
                                </span>
                              )}
                            </p>
                            <p className="text-base font-semibold text-white truncate mt-0.5">
                              {isJobAnonymized(job) ? 'Customer data deleted' : job.customerName}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-sm sm:text-base font-semibold text-white tabular-nums">
                              {formatINR(billing.balanceAmount)}
                            </p>
                            <p className="text-[11px] text-[#8f8fa0]">Baki Paisa</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
          </div>
        </div>
      </main>

      {/* Mobile Fixed Bottom Tab Bar (64px — keeps total sticky height <= 14% of 844px!) */}
      <nav
        aria-label="Mobile dashboard tabs"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe border-t border-white/[0.08] bg-[#060609]/92 backdrop-blur-xl grid grid-cols-5 items-center"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = !selectedJob && route === item.route;
          return (
            <button
              key={item.route}
              type="button"
              onClick={() => handleNavClick(item.route)}
              className={`flex flex-col items-center justify-center h-full min-h-[44px] transition cursor-pointer ${
                active ? 'text-violet-300' : 'text-[#8f8fa0]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="text-[10px] font-medium mt-1 whitespace-nowrap">
                {item.route === '/dashboard/settings' ? 'Settings' : item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {showProModal && (
        <ProPricingModal
          shop={shop}
          monthlyJobCount={monthlyJobCount ?? undefined}
          onRefreshShop={onRefreshShop}
          onPlanSynced={onPlanSynced}
          onNavigate={onNavigate}
          onClose={() => setShowProModal(false)}
        />
      )}
    </div>
  );
};
