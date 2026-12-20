// Supabase Edge Function Template: Verified Payment Webhook (Razorpay / Dodo Payments)
// Deploy with: supabase functions deploy payment-webhook --no-verify-jwt
// NEVER expose RAZORPAY_WEBHOOK_SECRET, DODO_PAYMENTS_WEBHOOK_SECRET, or SUPABASE_SERVICE_ROLE_KEY in frontend!

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const PRO_PRICE_PAISE = 29900; // Rs 299.00 — strictly verified server-side, never trusted from client

async function verifyHmacSha256(body: string, signature: string, secret: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  const computedHex = Array.from(new Uint8Array(signed))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  // Constant-time comparison
  if (computedHex.length !== signature.length) return false;
  let mismatch = 0;
  for (let i = 0; i < computedHex.length; i++) {
    mismatch |= computedHex.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return mismatch === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  const rawBody = await req.text();
  const razorpaySig = req.headers.get('x-razorpay-signature');
  const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? '';

  if (!razorpaySig || !webhookSecret) {
    return new Response(JSON.stringify({ error: 'Missing webhook signature configuration' }), { status: 401 });
  }

  const isValid = await verifyHmacSha256(rawBody, razorpaySig, webhookSecret);
  if (!isValid) {
    return new Response(JSON.stringify({ error: 'Invalid HMAC signature' }), { status: 401 });
  }

  const event = JSON.parse(rawBody);
  if (event.event !== 'payment.captured') {
    return new Response(JSON.stringify({ ignored: true }), { status: 200 });
  }

  const payment = event.payload?.payment?.entity;
  const shopId: string | undefined = payment?.notes?.shop_id;
  const idempotencyKey: string | undefined = payment?.notes?.idempotency_key ?? payment?.id;
  const amountPaise: number = Number(payment?.amount ?? 0);

  if (!shopId || !payment?.id || !idempotencyKey || amountPaise !== PRO_PRICE_PAISE) {
    return new Response(JSON.stringify({ error: 'Invalid payment payload or tampered amount' }), { status: 400 });
  }

  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );

  // Idempotent insert: duplicate webhook retries safely no-op on unique constraint
  const { error: insertErr } = await supabaseAdmin.from('payment_events').insert({
    shop_id: shopId,
    provider: 'razorpay',
    idempotency_key: idempotencyKey,
    provider_payment_id: payment.id,
    provider_order_id: payment.order_id ?? 'direct',
    amount_paise: amountPaise,
    currency: 'INR',
    status: 'verified',
    webhook_verified_at: new Date().toISOString(),
  });

  if (insertErr) {
    // 23505 = unique_violation -> already processed idempotently
    if ((insertErr as { code?: string }).code === '23505') {
      return new Response(JSON.stringify({ status: 'already_processed' }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'Database write failed' }), { status: 500 });
  }

  const validUntil = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await supabaseAdmin
    .from('shops')
    .update({ plan: 'pro', plan_valid_until: validUntil, updated_at: new Date().toISOString() })
    .eq('id', shopId);

  return new Response(JSON.stringify({ status: 'verified_and_upgraded' }), { status: 200 });
});
