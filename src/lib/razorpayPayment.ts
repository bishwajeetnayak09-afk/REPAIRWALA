import { getSupabaseClient, SUPABASE_ENV_MISSING_MESSAGE } from './supabase';
import type { PlanTier } from '../types/domain';
import { hasSuccessfulPaymentRecord } from '../utils/security';

// Exact Edge Function name required by the server deployment (no extra spaces)
const PAYMENT_FN = "razorpay" + "-payment";
const CHECKOUT_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
const ORDER_TIMEOUT_MS = 20_000;
const VERIFY_TIMEOUT_MS = 20_000;
const REFETCH_TIMEOUT_MS = 8_000;

export const VERIFY_TIMEOUT_MESSAGE =
  'Payment ho gaya ho toh page refresh karke check karein, dobara payment mat karein';

export type PaymentPhase = 'idle' | 'creating_order' | 'loading_checkout' | 'verifying';

export type ProCheckoutResult =
  | { ok: true; expiresAt: string | null }
  | { ok: false; cancelled?: boolean; error: string };

interface CreateOrderResponse {
  order_id?: string;
  amount?: number;
  currency?: string;
  key_id?: string;
  error?: string;
}

interface VerifyPaymentResponse {
  success?: boolean;
  plan_expires_at?: string | null;
  expires_at?: string | null;
  error?: string;
}

let scriptLoadPromise: Promise<void> | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, ms);

    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Checks public.payments for at least one genuine successful payment row for this shop.
 * Never infers payment history from plan, plan_expires_at, or welcome_code_used.
 */
export async function fetchShopHasSuccessfulPayment(shopId: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !shopId) return false;

  try {
    const { data, error } = await withTimeout(
      Promise.resolve(supabase.from('payments').select('*').eq('shop_id', shopId)),
      REFETCH_TIMEOUT_MS,
      'Payment history check timeout',
    );
    if (error || !data) return false;
    return hasSuccessfulPaymentRecord(data);
  } catch {
    return false;
  }
}

/**
 * Fetches strictly (plan, plan_expires_at, welcome_code_used) from public.shops
 * plus whether a successful payment row exists in public.payments.
 */
export async function refetchShopPlanStatus(shopId: string): Promise<{
  plan: PlanTier;
  planExpiresAt: string | null;
  welcomeCodeUsed: boolean;
  hasSuccessfulPayment: boolean;
} | null> {
  const supabase = getSupabaseClient();
  if (!supabase || !shopId) return null;

  try {
    const [shopRes, hasSuccessfulPayment] = await Promise.all([
      withTimeout(
        Promise.resolve(
          supabase
            .from('shops')
            .select('plan, plan_expires_at, welcome_code_used')
            .eq('id', shopId)
            .maybeSingle(),
        ),
        REFETCH_TIMEOUT_MS,
        'Plan refetch timeout',
      ),
      fetchShopHasSuccessfulPayment(shopId),
    ]);
    if (shopRes.error || !shopRes.data) return null;
    const plan: PlanTier =
      typeof shopRes.data.plan === 'string' &&
      shopRes.data.plan.trim().toLowerCase() === 'pro'
        ? 'pro'
        : 'free';
    const planExpiresAt =
      typeof shopRes.data.plan_expires_at === 'string' ? shopRes.data.plan_expires_at : null;
    const welcomeCodeUsed = Boolean(shopRes.data.welcome_code_used);
    return { plan, planExpiresAt, welcomeCodeUsed, hasSuccessfulPayment };
  } catch {
    return null;
  }
}

/**
 * Loads the Razorpay checkout script strictly once per page lifetime.
 * Resets the cached promise on error so the user can safely retry later.
 */
export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Payment checkout sirf browser me khul sakta hai.'));
  }

  if (window.Razorpay) {
    return Promise.resolve();
  }

  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${CHECKOUT_SCRIPT_SRC}"]`,
    );

    const handleLoad = () => {
      if (window.Razorpay) {
        resolve();
      } else {
        scriptLoadPromise = null;
        reject(new Error('Payment checkout load hua par initialize nahi ho paya.'));
      }
    };

    const handleError = () => {
      scriptLoadPromise = null;
      existing?.remove();
      reject(
        new Error('Payment checkout script load nahi ho payi. Internet check karke dobara try karein.'),
      );
    };

    if (existing) {
      existing.addEventListener('load', handleLoad, { once: true });
      existing.addEventListener('error', handleError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = CHECKOUT_SCRIPT_SRC;
    script.async = true;
    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

/**
 * Runs the server-verified Pro upgrade flow:
 * 1. Calls Edge Function `create_order` (server decides amount & returns public key_id).
 * 2. Loads checkout script once and opens checkout modal.
 * 3. On payment handler callback, calls Edge Function `verify_payment` with a 20s timeout.
 * 4. Returns ok: true ONLY when verifyData.success === true.
 * Never sets shop.plan = 'pro' in frontend code.
 */
export async function startProUpgradeCheckout(params: {
  onPhaseChange: (phase: PaymentPhase) => void;
  prefillName?: string;
  prefillEmail?: string;
  prefillPhone?: string;
  isActivePro?: boolean;
  isRenewal?: boolean;
}): Promise<ProCheckoutResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };
  }

  params.onPhaseChange('creating_order');

  const unchangedNote = params.isActivePro
    ? 'Aapka current Pro plan aur expiry unchanged hai.'
    : 'Account abhi Free plan pe hai.';

  let orderData: CreateOrderResponse | null = null;
  try {
    const { data, error } = await withTimeout(
      supabase.functions.invoke<CreateOrderResponse>(PAYMENT_FN, {
        body: { action: 'create_order' },
      }),
      ORDER_TIMEOUT_MS,
      'Order request timeout ho gaya. Dobara try karein.',
    );

    if (error) {
      return {
        ok: false,
        error: error.message || `Payment order banne me problem aayi. ${unchangedNote}`,
      };
    }

    if (!data || data.error) {
      return {
        ok: false,
        error: data?.error || 'Server ne order create nahi kiya. Dobara try karein.',
      };
    }

    if (!data.order_id || !data.amount || !data.currency || !data.key_id) {
      return {
        ok: false,
        error: `Server response incomplete hai (order details missing). ${unchangedNote}`,
      };
    }

    orderData = data;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      error: `Network error: ${msg}. Order nahi bana. ${unchangedNote}`,
    };
  }

  params.onPhaseChange('loading_checkout');

  try {
    await loadRazorpayCheckoutScript();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Checkout script load fail hui.';
    return { ok: false, error: `${msg} ${unchangedNote}` };
  }

  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    return {
      ok: false,
      error: 'Checkout SDK unavailable hai. Page reload karke dobara try karein.',
    };
  }

  return new Promise<ProCheckoutResult>((resolve) => {
    let settled = false;
    let handlerStarted = false;

    const settle = (result: ProCheckoutResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    try {
      const rzp = new RazorpayCtor({
        key: orderData!.key_id!,
        amount: orderData!.amount!,
        currency: orderData!.currency!,
        order_id: orderData!.order_id!,
        name: 'RepairWala',
        description: params.isRenewal
          ? 'Pro plan renewal - 30 days'
          : 'Pro plan - 30 days',
        prefill: {
          name: params.prefillName || undefined,
          email: params.prefillEmail || undefined,
          contact: params.prefillPhone || undefined,
        },
        theme: { color: '#7c3aed' },
        modal: {
          ondismiss: () => {
            // Ignore dismiss if checkout already fired the payment success handler
            if (handlerStarted) return;
            settle({
              ok: false,
              cancelled: true,
              error: `Payment cancel ho gaya. ${unchangedNote}`,
            });
          },
        },
        handler: async (response) => {
          handlerStarted = true;
          params.onPhaseChange('verifying');
          try {
            const { data: verifyData, error: verifyError } = await withTimeout(
              supabase.functions.invoke<VerifyPaymentResponse>(PAYMENT_FN, {
                body: {
                  action: 'verify_payment',
                  order_id: response['razorpay_order_id'],
                  payment_id: response['razorpay_payment_id'],
                  signature: response['razorpay_signature'],
                },
              }),
              VERIFY_TIMEOUT_MS,
              VERIFY_TIMEOUT_MESSAGE,
            );

            if (verifyError || !verifyData || verifyData.success !== true) {
              settle({
                ok: false,
                error: VERIFY_TIMEOUT_MESSAGE,
              });
              return;
            }

            const rawExpiry = verifyData.plan_expires_at ?? verifyData.expires_at ?? null;
            settle({
              ok: true,
              expiresAt: typeof rawExpiry === 'string' ? rawExpiry : null,
            });
          } catch {
            settle({
              ok: false,
              error: VERIFY_TIMEOUT_MESSAGE,
            });
          }
        },
      });

      rzp.on('payment.failed', (failRes) => {
        if (handlerStarted) return;
        const desc = failRes?.error?.description || 'Payment fail ho gaya.';
        settle({
          ok: false,
          error: `${desc} ${unchangedNote}`,
        });
      });

      rzp.open();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Checkout open nahi ho paya.';
      settle({
        ok: false,
        error: `${msg} ${unchangedNote}`,
      });
    }
  });
}
