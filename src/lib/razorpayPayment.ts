import { getSupabaseClient, SUPABASE_ENV_MISSING_MESSAGE } from './supabase';

// Exact Edge Function name required by the server deployment (no extra spaces)
const PAYMENT_FN = "razorpay" + "-payment";
const CHECKOUT_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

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
      reject(new Error('Payment checkout script load nahi ho payi. Internet check karke dobara try karein.'));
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
 * 3. On payment handler callback, calls Edge Function `verify_payment`.
 * 4. Returns ok: true ONLY when verifyData.success === true.
 * Never sets shop.plan = 'pro' in frontend code.
 */
export async function startProUpgradeCheckout(params: {
  onPhaseChange: (phase: PaymentPhase) => void;
  prefillName?: string;
  prefillEmail?: string;
  prefillPhone?: string;
}): Promise<ProCheckoutResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return { ok: false, error: SUPABASE_ENV_MISSING_MESSAGE };
  }

  params.onPhaseChange('creating_order');

  let orderData: CreateOrderResponse | null = null;
  try {
    const { data, error } = await supabase.functions.invoke<CreateOrderResponse>(PAYMENT_FN, {
      body: { action: 'create_order' },
    });

    if (error) {
      return {
        ok: false,
        error: error.message || 'Payment order banne me problem aayi. Account Free plan pe hai.',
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
        error: 'Server response incomplete hai (order details missing). Account Free plan pe hai.',
      };
    }

    orderData = data;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      error: `Network error: ${msg}. Order nahi bana, account Free plan pe hai.`,
    };
  }

  params.onPhaseChange('loading_checkout');

  try {
    await loadRazorpayCheckoutScript();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Checkout script load fail hui.';
    return { ok: false, error: `${msg} Account abhi Free plan pe hai.` };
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
        description: 'Pro plan - 30 days',
        prefill: {
          name: params.prefillName || undefined,
          email: params.prefillEmail || undefined,
          contact: params.prefillPhone || undefined,
        },
        theme: { color: '#7c3aed' },
        modal: {
          ondismiss: () => {
            settle({
              ok: false,
              cancelled: true,
              error: 'Payment cancel ho gaya. Aapka account abhi Free plan pe hai.',
            });
          },
        },
        handler: async (response) => {
          params.onPhaseChange('verifying');
          try {
            const { data: verifyData, error: verifyError } =
              await supabase.functions.invoke<VerifyPaymentResponse>(PAYMENT_FN, {
                body: {
                  action: 'verify_payment',
                  order_id: response['razorpay_order_id'],
                  payment_id: response['razorpay_payment_id'],
                  signature: response['razorpay_signature'],
                },
              });

            if (verifyError) {
              settle({
                ok: false,
                error:
                  verifyError.message ||
                  'Payment verification server error. Account Free plan pe hai.',
              });
              return;
            }

            if (!verifyData || verifyData.success !== true) {
              settle({
                ok: false,
                error:
                  verifyData?.error ||
                  'Payment verify nahi ho paya. Aapka account Free plan pe hai.',
              });
              return;
            }

            const rawExpiry = verifyData.plan_expires_at ?? verifyData.expires_at ?? null;
            settle({
              ok: true,
              expiresAt: typeof rawExpiry === 'string' ? rawExpiry : null,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Network error';
            settle({
              ok: false,
              error: `Verification network error: ${msg}. Account Free plan pe hai.`,
            });
          }
        },
      });

      rzp.on('payment.failed', (failRes) => {
        const desc = failRes?.error?.description || 'Payment fail ho gaya.';
        settle({
          ok: false,
          error: `${desc} Aapka account abhi Free plan pe hai.`,
        });
      });

      rzp.open();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Checkout open nahi ho paya.';
      settle({
        ok: false,
        error: `${msg} Account abhi Free plan pe hai.`,
      });
    }
  });
}
