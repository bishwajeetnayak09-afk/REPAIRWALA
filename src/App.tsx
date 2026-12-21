import { useCallback, useEffect, useState } from 'react';
import type {
  AppRoute,
  AuthUser,
  CreateJobInput,
  JobCard,
  JobStatus,
  PlanTier,
  ShopProfile,
} from './types/domain';
import {
  clearLegacyDummyStorage,
  createJobCard,
  deleteJobCard,
  getAuthUser,
  getShopByOwnerId,
  listShopJobs,
  logoutShop,
  recordDeliveredJobPayment,
  subscribeToAuthChanges,
  updateJobDetails,
} from './lib/repository';
import { isSupabaseConfigured, SUPABASE_ENV_MISSING_MESSAGE } from './lib/supabase';
import { LandingPage } from './components/LandingPage';
import { AuthPage } from './components/AuthPage';
import { ResetPasswordPage } from './components/ResetPasswordPage';
import { ShopSetupView } from './components/ShopSetupView';
import { TrackingPage } from './components/TrackingPage';
import { LegalPage } from './components/LegalPages';
import { DashboardShell } from './components/DashboardShell';
import { OfflineIndicator } from './components/PWAControls';

const VALID_ROUTES: readonly AppRoute[] = [
  '/',
  '/track',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/privacy',
  '/terms',
  '/refund',
  '/dashboard',
  '/dashboard/jobs',
  '/dashboard/new',
  '/dashboard/khata',
  '/dashboard/settings',
];

function parseRouteFromPathname(pathname: string): AppRoute {
  if (VALID_ROUTES.includes(pathname as AppRoute)) {
    return pathname as AppRoute;
  }
  return '/';
}

function isProtectedRoute(route: AppRoute): boolean {
  return route.startsWith('/dashboard');
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parseRouteFromPathname(window.location.pathname) : '/',
  );
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [shop, setShop] = useState<ShopProfile | null>(null);
  const [jobs, setJobs] = useState<JobCard[]>([]);
  const [needsShopSetup, setNeedsShopSetup] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const navigate = useCallback((target: AppRoute) => {
    setRoute(target);
    if (typeof window !== 'undefined' && window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const hydrateUserShop = useCallback(async (user: AuthUser | null) => {
    setLoadError(null);
    if (!user) {
      setAuthUser(null);
      setShop(null);
      setJobs([]);
      setNeedsShopSetup(false);
      return;
    }

    setAuthUser(user);
    const shopRes = await getShopByOwnerId(user);
    if (!shopRes.ok) {
      setShop(null);
      setJobs([]);
      setNeedsShopSetup(false);
      setLoadError(shopRes.error);
      return;
    }

    if (!shopRes.shop) {
      setShop(null);
      setJobs([]);
      setNeedsShopSetup(true);
      return;
    }

    setShop(shopRes.shop);
    setNeedsShopSetup(false);
    const jobsRes = await listShopJobs(shopRes.shop.id);
    if (jobsRes.ok) {
      setJobs(jobsRes.jobs);
    } else {
      setJobs([]);
      setLoadError(jobsRes.error);
    }
  }, []);

  // Boot: clear legacy dummy/local fallback keys + check real Supabase session
  useEffect(() => {
    clearLegacyDummyStorage();
    let mounted = true;

    (async () => {
      if (!isSupabaseConfigured) {
        if (mounted) setAuthReady(true);
        return;
      }
      const user = await getAuthUser();
      if (!mounted) return;
      await hydrateUserShop(user);
      if (mounted) setAuthReady(true);
    })();

    const unsubscribe = subscribeToAuthChanges((nextUser, event) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        navigate('/reset-password');
        return;
      }
      if (!nextUser) {
        setAuthUser(null);
        setShop(null);
        setJobs([]);
        setNeedsShopSetup(false);
        setLoadError(null);
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [hydrateUserShop, navigate]);

  // Sync browser back/forward history
  useEffect(() => {
    const onPop = () => {
      setRoute(parseRouteFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Auth protection guard on every protected route
  useEffect(() => {
    if (!authReady) return;
    if (isProtectedRoute(route) && !authUser && isSupabaseConfigured) {
      navigate('/login');
    }
  }, [authReady, route, authUser, navigate]);

  const handleAuthenticated = async (user: AuthUser) => {
    setAuthReady(false);
    await hydrateUserShop(user);
    setAuthReady(true);
    navigate('/dashboard');
  };

  const handleShopSetupComplete = async (createdShop: ShopProfile) => {
    setShop(createdShop);
    setNeedsShopSetup(false);
    setLoadError(null);
    const jobsRes = await listShopJobs(createdShop.id);
    setJobs(jobsRes.ok ? jobsRes.jobs : []);
    navigate('/dashboard');
  };

  const handleCreateJob = async (
    input: CreateJobInput,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!shop) return { ok: false, error: 'Login session expire ho gaya hai.' };
    const res = await createJobCard(shop, input);
    if (!res.ok) return res;
    setJobs((prev) => [res.job, ...prev]);
    setShop((prev) => (prev ? { ...prev, nextJobNumber: res.nextJobNumber } : prev));
    return { ok: true };
  };

  const handleUpdateJob = async (
    jobId: string,
    updates: {
      status?: JobStatus;
      finalCost?: number | null;
      advancePaid?: number;
      deliveryDate?: string | null;
      notes?: string;
    },
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!shop) return { ok: false, error: 'Login session expire ho gaya hai.' };
    const res = await updateJobDetails(shop.id, jobId, updates);
    if (!res.ok) return res;
    setJobs((prev) => prev.map((j) => (j.id === res.job.id ? res.job : j)));
    return { ok: true };
  };

  const handleAddDeliveredPayment = async (
    jobId: string,
    addAmount: number,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!shop) return { ok: false, error: 'Login session expire ho gaya hai.' };
    const res = await recordDeliveredJobPayment(shop.id, jobId, addAmount);
    if (!res.ok) return res;
    setJobs((prev) => prev.map((j) => (j.id === res.job.id ? res.job : j)));
    return { ok: true };
  };

  const handleDeleteJob = async (
    jobId: string,
    confirmPhrase: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!shop) return { ok: false, error: 'Login session expire ho gaya hai.' };
    const res = await deleteJobCard(shop.id, jobId, confirmPhrase);
    if (!res.ok) return res;
    setJobs((prev) => prev.map((j) => (j.id === res.job.id ? res.job : j)));
    return { ok: true };
  };

  const handleRefreshShop = useCallback(async (): Promise<ShopProfile | null> => {
    if (!authUser) return null;
    const shopRes = await getShopByOwnerId(authUser);
    if (shopRes.ok && shopRes.shop) {
      setShop(shopRes.shop);
      return shopRes.shop;
    }
    return null;
  }, [authUser]);

  const handlePlanSynced = useCallback(
    (
      plan: PlanTier,
      planExpiresAt: string | null,
      welcomeCodeUsed?: boolean,
      hasSuccessfulPayment?: boolean,
    ) => {
      setShop((prev) =>
        prev
          ? {
              ...prev,
              plan,
              planExpiresAt,
              planValidUntil: planExpiresAt,
              ...(typeof welcomeCodeUsed === 'boolean' ? { welcomeCodeUsed } : {}),
              ...(typeof hasSuccessfulPayment === 'boolean' ? { hasSuccessfulPayment } : {}),
            }
          : prev,
      );
    },
    [],
  );

  const handleLogout = async () => {
    await logoutShop();
    setAuthUser(null);
    setShop(null);
    setJobs([]);
    setNeedsShopSetup(false);
    setLoadError(null);
    navigate('/');
  };

  // Show clear missing-env message when trying to access protected dashboard without env vars
  if (isProtectedRoute(route) && !isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-[#050507] text-[#F5F5F7] flex items-center justify-center p-6">
        <div className="rw-glass rounded-3xl p-8 max-w-md text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-white">Supabase Setup Required</h1>
          <p className="text-sm text-[#b4b4c0] leading-relaxed">{SUPABASE_ENV_MISSING_MESSAGE}</p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="min-h-[44px] rounded-full bg-white text-[#050507] px-6 text-sm font-semibold cursor-pointer"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  // Prevent flashing protected content before session check finishes
  if (isProtectedRoute(route) && !authReady) {
    return (
      <div className="min-h-screen bg-[#050507] flex items-center justify-center text-sm text-[#9b9ba8]">
        Checking secure session...
      </div>
    );
  }

  // First login with no row in public.shops -> mandatory Shop Setup Form
  if (isProtectedRoute(route) && authUser && needsShopSetup) {
    return (
      <ShopSetupView
        user={authUser}
        onComplete={handleShopSetupComplete}
        onLogout={handleLogout}
      />
    );
  }

  // Surface real Supabase load error cleanly instead of crashing or showing fake data
  if (isProtectedRoute(route) && authUser && loadError && !shop) {
    return (
      <div className="min-h-screen bg-[#050507] text-[#F5F5F7] flex items-center justify-center p-6">
        <div className="rw-glass rounded-3xl p-8 max-w-md text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-white">Supabase Data Error</h1>
          <p className="text-sm text-rose-200 leading-relaxed">{loadError}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => hydrateUserShop(authUser)}
              className="min-h-[44px] rounded-full bg-gradient-to-r from-violet-600 to-blue-600 px-6 text-sm font-semibold text-white cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[44px] rounded-full border border-white/15 px-6 text-sm font-medium text-[#d4d4dc] cursor-pointer"
            >
              Logout
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <OfflineIndicator />

      {route === '/track' ? (
        <TrackingPage onNavigate={navigate} />
      ) : route === '/privacy' || route === '/terms' || route === '/refund' ? (
        <LegalPage page={route.slice(1) as 'privacy' | 'terms' | 'refund'} onNavigate={navigate} />
      ) : route === '/reset-password' ? (
        <ResetPasswordPage
          onNavigate={navigate}
          onPasswordUpdated={(msg) => {
            setLoginNotice(msg);
            navigate('/login');
          }}
        />
      ) : route === '/login' || route === '/signup' || route === '/forgot-password' ? (
        <AuthPage
          mode={
            route === '/login' ? 'login' : route === '/forgot-password' ? 'forgot' : 'signup'
          }
          externalNotice={loginNotice}
          onClearExternalNotice={() => setLoginNotice(null)}
          onNavigate={navigate}
          onAuthenticated={handleAuthenticated}
        />
      ) : isProtectedRoute(route) && shop ? (
        <DashboardShell
          route={route}
          shop={shop}
          jobs={jobs}
          onNavigate={navigate}
          onCreateJob={handleCreateJob}
          onUpdateJob={handleUpdateJob}
          onAddDeliveredPayment={handleAddDeliveredPayment}
          onDeleteJob={handleDeleteJob}
          onRefreshShop={handleRefreshShop}
          onPlanSynced={handlePlanSynced}
          onShopUpdated={setShop}
          onJobsCleared={() => setJobs([])}
          onLogout={handleLogout}
        />
      ) : (
        <LandingPage
          isAuthenticated={Boolean(authUser)}
          activeShop={shop}
          onRefreshShop={handleRefreshShop}
          onPlanSynced={handlePlanSynced}
          onNavigate={navigate}
        />
      )}
    </>
  );
}
