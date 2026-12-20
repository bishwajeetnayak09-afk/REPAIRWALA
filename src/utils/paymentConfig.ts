export type PaymentProviderMode = 'none' | 'razorpay' | 'dodo';

export interface PaymentClientConfig {
  provider: PaymentProviderMode;
  razorpayKeyId: string;
  razorpayEnabled: boolean;
  dodoEnabled: boolean;
  noticeText: string;
}

export function resolvePaymentConfig(env: {
  VITE_PAYMENT_PROVIDER?: string;
  VITE_RAZORPAY_KEY_ID?: string;
}): PaymentClientConfig {
  const rawProvider = (env.VITE_PAYMENT_PROVIDER ?? '').trim().toLowerCase();
  const provider: PaymentProviderMode =
    rawProvider === 'razorpay' || rawProvider === 'dodo' ? rawProvider : 'none';
  const razorpayKeyId = (env.VITE_RAZORPAY_KEY_ID ?? '').trim();

  const razorpayEnabled = provider === 'razorpay' && razorpayKeyId.length > 0;
  const dodoEnabled = provider === 'dodo';

  const noticeText =
    razorpayEnabled || dodoEnabled
      ? 'Pro upgrade (₹49 pehle month, phir ₹99/month) sirf server-side webhook verification ke baad activate hota hai.'
      : 'Payment jald aa raha hai';

  return {
    provider,
    razorpayKeyId,
    razorpayEnabled,
    dodoEnabled,
    noticeText,
  };
}
