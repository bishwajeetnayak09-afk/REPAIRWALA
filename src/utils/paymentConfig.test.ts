import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePaymentConfig } from './paymentConfig';

test('defaults provider to none and disables Razorpay with coming-soon notice', () => {
  const cfg = resolvePaymentConfig({});
  assert.equal(cfg.provider, 'none');
  assert.equal(cfg.razorpayEnabled, false);
  assert.equal(cfg.dodoEnabled, false);
  assert.equal(cfg.noticeText, 'Payment jald aa raha hai');
});

test('disables Razorpay when provider is razorpay but key is empty', () => {
  const cfg = resolvePaymentConfig({
    VITE_PAYMENT_PROVIDER: 'razorpay',
    VITE_RAZORPAY_KEY_ID: '   ',
  });
  assert.equal(cfg.provider, 'razorpay');
  assert.equal(cfg.razorpayEnabled, false);
  assert.equal(cfg.noticeText, 'Payment jald aa raha hai');
});

test('enables Razorpay only when provider is razorpay and public key is set', () => {
  const cfg = resolvePaymentConfig({
    VITE_PAYMENT_PROVIDER: 'razorpay',
    VITE_RAZORPAY_KEY_ID: 'public_key_placeholder',
  });
  assert.equal(cfg.razorpayEnabled, true);
  assert.equal(cfg.dodoEnabled, false);
});
