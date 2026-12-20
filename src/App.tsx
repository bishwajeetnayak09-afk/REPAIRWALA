import { useCallback, useEffect, useState } from 'react';
import type {
  AppRoute,
  CreateJobInput,
  JobCard,
  JobStatus,
  ShopProfile,
} from './types/domain';
import {
  clearLegacyDummyStorage,
  createJobCard,
  deleteJobCard,
  getActiveSessionShop,
  listShopJobs,
  logoutShop,
  updateJobDetails,
} from './lib/repository';
import { LandingPage } from './components/LandingPage';
import { AuthPage } from './components/AuthPage';
import { TrackingPage } from './components/TrackingPage';
import { LegalPage } from './components/LegalPages';
import { DashboardShell } from './components/DashboardShell';
import { OfflineIndicator } from './components/PWAControls';

const VALID_ROUTES: readonly AppRoute[] = [
  '/',
  '/track',
  '/login',
  '/signup',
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
  const [shop, setShop] = useState<ShopProfile | null>(null);
  const [jobs, setJobs] = useState<JobCard[]>([]);
  const [authReady, setAuthReady] = useState(false);

  const navigate = useCallback((target: AppRoute) => {
    setRoute(target);
    if (typeof window !== 'undefined' && window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Boot: clear legacy dummy keys + verify real active session
  useEffect(() => {
    clearLegacyDummyStorage();
    let mounted = true;
    (async () => {
      const activeShop = await getActiveSessionShop();
      if (!mounted) return;
      if (activeShop && (activeShop.role === 'owner' || activeShop.role === 'staff')) {
        setShop(activeShop);
        const shopJobs = await listShopJobs(activeShop.id);
        if (mounted) setJobs(shopJobs);
      } else {
        setShop(null);
        setJobs([]);
      }
      setAuthReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Sync browser back/forward history
  useEffect(() => {
    const onPop = () => {
      setRoute(parseRouteFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Auth + Role protection guard on every protected route
  useEffect(() => {
    if (!authReady) return;
    if (isProtectedRoute(route) && (!shop || (shop.role !== 'owner' && shop.role !== 'staff'))) {
      navigate('/login');
    }
  }, [authReady, route, shop, navigate]);

  const handleAuthSuccess = async (authenticatedShop: ShopProfile) => {
    setShop(authenticatedShop);
    const shopJobs = await listShopJobs(authenticatedShop.id);
    setJobs(shopJobs);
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
    updates: { status?: JobStatus; finalCost?: number | null; advancePaid?: number; notes?: string },
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!shop) return { ok: false, error: 'Login session expire ho gaya hai.' };
    const res = await updateJobDetails(shop.id, jobId, updates);
    if (!res.ok) return res;
    setJobs((prev) => prev.map((j) => (j.id === res.job.id ? res.job : j)));
    return { ok: true };
  };

  const handleDeleteJob = async (
    jobId: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    if (!shop) return { ok: false, error: 'Login session expire ho gaya hai.' };
    const res = await deleteJobCard(shop.id, jobId);
    if (!res.ok) return res;
    setJobs((prev) => prev.filter((j) => j.id !== jobId));
    return { ok: true };
  };

  const handleLogout = async () => {
    await logoutShop();
    setShop(null);
    setJobs([]);
    navigate('/');
  };

  // Prevent flashing protected content before session check finishes
  if (isProtectedRoute(route) && !authReady) {
    return (
      <div className="min-h-screen bg-[#050507] flex items-center justify-center text-sm text-[#9b9ba8]">
        Checking secure session...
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
      ) : route === '/login' || route === '/signup' ? (
        <AuthPage mode={route === '/login' ? 'login' : 'signup'} onNavigate={navigate} onSuccess={handleAuthSuccess} />
      ) : isProtectedRoute(route) && shop ? (
        <DashboardShell
          route={route}
          shop={shop}
          jobs={jobs}
          onNavigate={navigate}
          onCreateJob={handleCreateJob}
          onUpdateJob={handleUpdateJob}
          onDeleteJob={handleDeleteJob}
          onShopUpdated={setShop}
          onJobsCleared={() => setJobs([])}
          onLogout={handleLogout}
        />
      ) : (
        <LandingPage isAuthenticated={Boolean(shop)} onNavigate={navigate} />
      )}
    </>
  );
}
