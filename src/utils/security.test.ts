import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anonymizeJobRecord,
  buildWhatsAppUrl,
  calculateJobBilling,
  calculateJobProfit,
  calculateMonthlyProfit,
  canCancelJobStatus,
  canDeleteCustomerData,
  canMutateJobUpdate,
  computeDashboardStats,
  countJobsInCalendarMonth,
  evaluateMonthlyJobLimit,
  evaluateProOfferPricing,
  evaluateRateLimit,
  evaluateTrackRateLimit,
  extractLast10Digits,
  filterKhataJobs,
  formatJobCode,
  generateRandomJobCode,
  getEffectiveJobBalance,
  hasSuccessfulPaymentRecord,
  isConfirmDeletePhraseValid,
  isJobAnonymized,
  isJobLockedAfterDelivery,
  isJobOverdue,
  formatFreePlanUsage,
  formatIstDateTime,
  getIstMonthBoundsIso,
  getIstTodayIso,
  isFreeJobLimitReachedError,
  isProPlanActive,
  isProPlanActiveForQuota,
  isProPlanExpired,
  isValidEmail,
  isValidIndianPhone,
  isValidJobCode,
  maskPhoneNumber,
  normalizePhone,
  recordFailedAttempt,
  recordTrackFailedAttempt,
  resolveTrackingBalance,
  sanitizeText,
  toIstDateIso,
  validateAdvanceWithinTotal,
  validateCancelReason,
  validateCreateJobInput,
  validateDeliveredPaymentAddition,
  validateJobExpenseInput,
  validateReviewInput,
  validateUploadMetadata,
  verifyImageMagicBytes,
} from './security';
import type { JobCard, RateLimitState } from '../types/domain';

test('billing recalculates balance authoritatively and blocks negative drift', () => {
  const estOnly = calculateJobBilling(1200, 400, null);
  assert.equal(estOnly.totalCost, 1200);
  assert.equal(estOnly.balanceAmount, 800);

  const finalized = calculateJobBilling(1200, 400, 1550);
  assert.equal(finalized.totalCost, 1550);
  assert.equal(finalized.balanceAmount, 1150);

  const overpaid = calculateJobBilling(1000, 1200, null);
  assert.equal(overpaid.balanceAmount, 0);
  assert.equal(overpaid.overpaidAmount, 200);

  const negativeAttempt = calculateJobBilling(-500, -100, null);
  assert.equal(negativeAttempt.totalCost, 0);
  assert.equal(negativeAttempt.advancePaid, 0);
  assert.equal(negativeAttempt.balanceAmount, 0);
});

test('phone validation strictly checks 10-digit Indian mobile numbers including +91, 91, and 0 prefixes', () => {
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePhone('919876543210'), '9876543210');
  assert.equal(normalizePhone('09876543210'), '9876543210');
  assert.equal(extractLast10Digits('+91 98765-43210'), '9876543210');
  assert.equal(extractLast10Digits('09876543210'), '9876543210');
  assert.equal(isValidIndianPhone('9876543210'), true);
  assert.equal(isValidIndianPhone('09876543210'), true);
  assert.equal(isValidIndianPhone('5876543210'), false);
  assert.equal(isValidIndianPhone('98765'), false);
  assert.equal(isValidIndianPhone('98765432101'), false);
});

test('email and job code validators enforce format', () => {
  assert.equal(isValidEmail('owner@repairwala.in'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.equal(isValidJobCode('JOB-1001'), true);
  assert.equal(isValidJobCode('job-1042'), true);
  assert.equal(isValidJobCode('1001'), false);
  assert.equal(formatJobCode(1001), 'JOB-1001');
  assert.equal(formatJobCode(5), 'JOB-1001');
});

test('sanitizeText strips angle brackets and control chars against XSS', () => {
  assert.equal(sanitizeText('  <script>alert(1)</script> Motor  '), 'scriptalert(1)/script Motor');
  assert.equal(sanitizeText('Line\u0000One'), 'LineOne');
});

test('validateCreateJobInput enforces DPDP consent, positive money, and phone', () => {
  const missingConsent = validateCreateJobInput({
    customerName: 'Ramesh',
    customerPhone: '9876543210',
    itemType: 'Motor',
    problem: 'Coil burnt',
    estimatedCost: 900,
    advancePaid: 200,
    deliveryDate: '2026-12-25',
    dpdpConsent: false,
  });
  assert.equal(missingConsent.ok, false);

  const negativeCost = validateCreateJobInput({
    customerName: 'Ramesh',
    customerPhone: '9876543210',
    itemType: 'Motor',
    problem: 'Coil burnt',
    estimatedCost: -100,
    advancePaid: 0,
    deliveryDate: '2026-12-25',
    dpdpConsent: true,
  });
  assert.equal(negativeCost.ok, false);

  const valid = validateCreateJobInput({
    customerName: 'Suresh Yadav',
    customerPhone: '+91 9876543210',
    itemType: 'Motor',
    itemModel: '1.5 HP Submersible',
    problem: 'Winding jal gayi hai',
    estimatedCost: 1400,
    advancePaid: 500,
    deliveryDate: '2026-12-25',
    dpdpConsent: true,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.sanitized.customerPhone, '9876543210');
    assert.equal(valid.sanitized.dpdpConsent, true);
  }
});

test('file upload rejects dangerous extensions, double extensions, and SVG', () => {
  assert.equal(
    validateUploadMetadata({ name: 'shell.php', type: 'image/jpeg', size: 1024 }).ok,
    false,
  );
  assert.equal(
    validateUploadMetadata({ name: 'xss.svg', type: 'image/svg+xml', size: 1024 }).ok,
    false,
  );
  assert.equal(
    validateUploadMetadata({ name: 'evil.php.jpg', type: 'image/jpeg', size: 1024 }).ok,
    false,
  );
  assert.equal(
    validateUploadMetadata({ name: 'payload.html', type: 'text/html', size: 1024 }).ok,
    false,
  );
  assert.equal(
    validateUploadMetadata({ name: 'huge.png', type: 'image/png', size: 5 * 1024 * 1024 }).ok,
    false,
  );

  const okUpload = validateUploadMetadata({ name: 'motor.jpg', type: 'image/jpeg', size: 50000 });
  assert.equal(okUpload.ok, true);
  if (okUpload.ok) {
    assert.notEqual(okUpload.safeFilename, 'motor.jpg');
    assert.equal(okUpload.safeFilename.endsWith('.jpg'), true);
  }
});

test('magic bytes verification detects spoofed JPEG/PNG/WEBP headers', () => {
  const realJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 4, 5, 6, 7]);
  const realPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const fakeScript = new TextEncoder().encode('<?php system($_GET["c"]); ?>');

  assert.equal(verifyImageMagicBytes(realJpeg, 'image/jpeg'), true);
  assert.equal(verifyImageMagicBytes(realPng, 'image/png'), true);
  assert.equal(verifyImageMagicBytes(fakeScript, 'image/jpeg'), false);
  assert.equal(verifyImageMagicBytes(fakeScript, 'image/png'), false);
});

test('rate limiter locks out after 5 failed attempts and unlocks after cooldown', () => {
  let state = { attempts: 0, lockedUntil: null as number | null };
  const t0 = 1_000_000;

  for (let i = 0; i < 4; i++) {
    state = recordFailedAttempt(state, t0 + i * 100);
    assert.equal(evaluateRateLimit(state, t0 + i * 100).allowed, true);
  }

  state = recordFailedAttempt(state, t0 + 500);
  const locked = evaluateRateLimit(state, t0 + 600);
  assert.equal(locked.allowed, false);
  assert.equal(locked.attemptsLeft, 0);
  assert.ok(locked.remainingLockMs > 0);

  const unlocked = evaluateRateLimit(state, t0 + 500 + 5 * 60 * 1000 + 1);
  assert.equal(unlocked.allowed, true);
  assert.equal(unlocked.attemptsLeft, 5);
});

test('dashboard stats & WhatsApp builder handle zero and populated states accurately', () => {
  const emptyStats = computeDashboardStats([], '2026-12-20');
  assert.equal(emptyStats.totalJobs, 0);
  assert.equal(emptyStats.totalBakiPaisa, 0);

  const sampleJob: JobCard = {
    id: '1',
    shopId: 'shop-1',
    jobCode: 'JOB-1001',
    customerName: 'Vikram Singh',
    customerPhone: '9876543210',
    itemType: 'Motor',
    itemModel: 'Crompton 1HP',
    problem: 'Bearing noise',
    photoPath: null,
    estimatedCost: 1000,
    advancePaid: 300,
    finalCost: 1200,
    balanceAmount: 99999, // intentionally tampered to verify recalculation!
    status: 'Ready',
    deliveryDate: '2026-12-21',
    dpdpConsent: true,
    dpdpConsentAt: '2026-12-20T05:00:00.000Z',
    customerDataDeletedAt: null,
    notes: '',
    delivered_at: null,
    cancelled_at: null,
    cancel_reason: null,
    createdAt: '2026-12-20T05:00:00.000Z',
    updatedAt: '2026-12-20T06:00:00.000Z',
  };

  const stats = computeDashboardStats([sampleJob], '2026-12-20');
  assert.equal(stats.todayCount, 1);
  assert.equal(stats.readyCount, 1);
  assert.equal(stats.totalBakiPaisa, 900);

  const waUrl = buildWhatsAppUrl(sampleJob, 'Shree Balaji Motors', 'status');
  assert.ok(waUrl.startsWith('https://wa.me/919876543210?text='));
  assert.ok(decodeURIComponent(waUrl).includes('900'));
  assert.ok(!decodeURIComponent(waUrl).includes('99999'));
});

test('monthly job counter and free/pro plan limit evaluator work per calendar month', () => {
  const ref = new Date(2026, 11, 20, 12, 0, 0); // Dec 2026 local
  const jobs = [
    { createdAt: new Date(2026, 10, 30, 23, 59, 0).toISOString() }, // Nov 2026 - excluded
    { createdAt: new Date(2025, 11, 15, 10, 0, 0).toISOString() }, // Dec 2025 - excluded
    { createdAt: new Date(2026, 11, 1, 0, 5, 0).toISOString() }, // Dec 2026 - included
    { createdAt: new Date(2026, 11, 20, 8, 30, 0).toISOString() }, // Dec 2026 - included
    { createdAt: 'not-a-date' }, // invalid - safely ignored
  ];

  assert.equal(countJobsInCalendarMonth(jobs, ref), 2);

  const freeOk = evaluateMonthlyJobLimit('free', 12, 50);
  assert.equal(freeOk.allowed, true);
  assert.equal(freeOk.limitReached, false);
  assert.equal(freeOk.remaining, 38);
  assert.equal(freeOk.usageLabel, 'Free plan: 12/50 jobs this month');

  const freeBlocked = evaluateMonthlyJobLimit('free', 50, 50);
  assert.equal(freeBlocked.allowed, false);
  assert.equal(freeBlocked.limitReached, true);
  assert.equal(freeBlocked.remaining, 0);
  assert.equal(freeBlocked.usageLabel, 'Free plan: 50/50 jobs this month');

  const futureExpiry = new Date(ref.getTime() + 15 * 24 * 60 * 60 * 1000).toISOString();
  const pastExpiry = new Date(ref.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();

  assert.equal(isProPlanActive('pro', futureExpiry, ref.getTime()), true);
  assert.equal(isProPlanActive('pro', pastExpiry, ref.getTime()), false);
  assert.equal(isProPlanActive('pro', null, ref.getTime()), false);
  assert.equal(isProPlanActive('free', futureExpiry, ref.getTime()), false);
  assert.equal(isProPlanExpired('pro', pastExpiry, ref.getTime()), true);
  assert.equal(isProPlanExpired('pro', null, ref.getTime()), true);
  assert.equal(isProPlanExpired('free', pastExpiry, ref.getTime()), true);
  assert.equal(isProPlanExpired('free', null, ref.getTime()), false);

  const proUnlimited = evaluateMonthlyJobLimit('pro', 120, 50, futureExpiry, ref.getTime());
  assert.equal(proUnlimited.isPro, true);
  assert.equal(proUnlimited.allowed, true);
  assert.equal(proUnlimited.limitReached, false);
  assert.equal(proUnlimited.usageLabel, 'Pro plan: Unlimited');
  assert.ok(proUnlimited.expiryLabel.length > 0);

  // Expired Pro MUST be treated as Free everywhere
  const proExpired = evaluateMonthlyJobLimit('pro', 50, 50, pastExpiry, ref.getTime());
  assert.equal(proExpired.isPro, false);
  assert.equal(proExpired.isExpiredPro, true);
  assert.equal(proExpired.allowed, false);
  assert.equal(proExpired.limitReached, true);
  assert.equal(proExpired.usageLabel, 'Free plan: 50/50 jobs this month');

  // Pro without plan_expires_at MUST be treated as Free
  const proNoDate = evaluateMonthlyJobLimit('pro', 50, 50, null, ref.getTime());
  assert.equal(proNoDate.isPro, false);
  assert.equal(proNoDate.allowed, false);

  // Unknown/null defaults to free
  const defaultFree = evaluateMonthlyJobLimit(undefined, 50, 50, null, ref.getTime());
  assert.equal(defaultFree.isPro, false);
  assert.equal(defaultFree.allowed, false);
});

test('IST month bounds, quota Active Pro check, usage formatting, and FREE_JOB_LIMIT_REACHED matcher', () => {
  // 2026-12-31T18:00:00Z is 2026-12-31 23:30:00 IST -> still December 2026 IST
  const decLateIst = getIstMonthBoundsIso(Date.parse('2026-12-31T18:00:00.000Z'));
  assert.equal(decLateIst.istYear, 2026);
  assert.equal(decLateIst.istMonth, 11);
  assert.equal(decLateIst.startIso, '2026-11-30T18:30:00.000Z');
  assert.equal(decLateIst.endIso, '2026-12-31T18:30:00.000Z');

  // 2026-12-31T18:30:00Z is 2027-01-01 00:00:00 IST -> January 2027 IST
  const janStartIst = getIstMonthBoundsIso(Date.parse('2026-12-31T18:30:00.000Z'));
  assert.equal(janStartIst.istYear, 2027);
  assert.equal(janStartIst.istMonth, 0);
  assert.equal(janStartIst.startIso, '2026-12-31T18:30:00.000Z');
  assert.equal(janStartIst.endIso, '2027-01-31T18:30:00.000Z');

  // Backend-aligned quota Pro check: plan='pro' AND (plan_expires_at is null OR future)
  const nowMs = Date.parse('2026-12-21T04:00:00.000Z');
  assert.equal(isProPlanActiveForQuota('pro', null, nowMs), true);
  assert.equal(isProPlanActiveForQuota('pro', '2027-01-01T00:00:00.000Z', nowMs), true);
  assert.equal(isProPlanActiveForQuota('pro', '2026-12-01T00:00:00.000Z', nowMs), false);
  assert.equal(isProPlanActiveForQuota('free', '2027-01-01T00:00:00.000Z', nowMs), false);
  assert.equal(isProPlanActiveForQuota('free', null, nowMs), false);

  // Usage formatter: exact text, warning >= 45, non-negative remaining
  const u12 = formatFreePlanUsage(12, 50);
  assert.equal(u12.text, '12 of 50 job cards used this month, 38 left');
  assert.equal(u12.isWarning, false);
  assert.equal(u12.limitReached, false);

  const u45 = formatFreePlanUsage(45, 50);
  assert.equal(u45.isWarning, true);
  assert.equal(u45.limitReached, false);
  assert.equal(u45.remaining, 5);

  const u50 = formatFreePlanUsage(50, 50);
  assert.equal(u50.isWarning, true);
  assert.equal(u50.limitReached, true);
  assert.equal(u50.remaining, 0);

  const u55 = formatFreePlanUsage(55, 50);
  assert.equal(u55.remaining, 0);
  assert.equal(u55.text, '55 of 50 job cards used this month, 0 left');

  // FREE_JOB_LIMIT_REACHED error matcher
  assert.equal(isFreeJobLimitReachedError('FREE_JOB_LIMIT_REACHED'), true);
  assert.equal(isFreeJobLimitReachedError('ERROR: free_job_limit_reached for shop'), true);
  assert.equal(isFreeJobLimitReachedError('network timeout'), false);
  assert.equal(isFreeJobLimitReachedError(null), false);
});

test('Pro offer pricing (Rs 49 vs Rs 99) depends strictly on successful payment records', () => {
  // No payments (including WELCOME code active or expired shops) -> Rs 49 Upgrade
  assert.equal(hasSuccessfulPaymentRecord([]), false);
  assert.equal(
    hasSuccessfulPaymentRecord([
      { status: 'created', amount_paise: 4900 },
      { status: 'failed', amount_paise: 4900 },
      { status: 'pending', amount_paise: 4900 },
      { status: 'paid', amount_paise: 0, provider: 'welcome_code' },
    ]),
    false,
  );

  const unpaidPricing = evaluateProOfferPricing(false);
  assert.equal(unpaidPricing.hasPaidBefore, false);
  assert.equal(unpaidPricing.isRenewal, false);
  assert.equal(unpaidPricing.priceInr, 49);
  assert.equal(unpaidPricing.buttonLabel, 'Upgrade to Pro - Rs 49');

  // At least one verified/paid/captured Razorpay payment -> Rs 99 Renew
  assert.equal(
    hasSuccessfulPaymentRecord([
      { status: 'failed', amount_paise: 4900 },
      { status: 'paid', amount_paise: 4900, provider: 'razorpay' },
    ]),
    true,
  );
  assert.equal(
    hasSuccessfulPaymentRecord([{ status: 'verified', amount: 49 }]),
    true,
  );
  assert.equal(
    hasSuccessfulPaymentRecord([{ razorpay_payment_id: 'pay_123', amount_paise: 4900 }]),
    true,
  );

  const paidPricing = evaluateProOfferPricing(true);
  assert.equal(paidPricing.hasPaidBefore, true);
  assert.equal(paidPricing.isRenewal, true);
  assert.equal(paidPricing.priceInr, 99);
  assert.equal(paidPricing.buttonLabel, 'Renew Pro ₹99');
});

test('Delivered job lock and DPDP customer-data anonymisation preserve proof safely', () => {
  assert.equal(isJobLockedAfterDelivery('Pending'), false);
  assert.equal(isJobLockedAfterDelivery('Repairing'), false);
  assert.equal(isJobLockedAfterDelivery('Ready'), false);
  assert.equal(isJobLockedAfterDelivery('Delivered'), true);
  assert.equal(canMutateJobUpdate('Ready').ok, true);
  assert.equal(canMutateJobUpdate('Ready', '2026-12-20T12:00:00.000Z').ok, false);
  assert.equal(canMutateJobUpdate('Delivered').ok, false);

  assert.equal(isConfirmDeletePhraseValid(''), false);
  assert.equal(isConfirmDeletePhraseValid('delete'), false);
  assert.equal(isConfirmDeletePhraseValid('DEL'), false);
  assert.equal(isConfirmDeletePhraseValid('DELETE'), true);
  assert.equal(isConfirmDeletePhraseValid('  DELETE  '), true);

  const deliveredJob: JobCard = {
    id: 'job-99',
    shopId: 'shop-1',
    jobCode: 'JOB-1099',
    customerName: 'Mahesh Kumar',
    customerPhone: '9876543210',
    itemType: 'Mobile',
    itemModel: 'Redmi Note 12',
    problem: 'Display cracked',
    photoPath: 'shop-1/job-99/abc.jpg',
    estimatedCost: 2200,
    advancePaid: 2200,
    finalCost: 2200,
    balanceAmount: 0,
    status: 'Delivered',
    deliveryDate: '2026-12-20',
    dpdpConsent: true,
    dpdpConsentAt: '2026-12-19T08:00:00.000Z',
    customerDataDeletedAt: null,
    notes: 'Original screen fitted',
    delivered_at: null,
    cancelled_at: null,
    cancel_reason: null,
    createdAt: '2026-12-19T08:00:00.000Z',
    updatedAt: '2026-12-20T09:00:00.000Z',
  };

  assert.equal(isJobAnonymized(deliveredJob), false);
  const deletedAt = '2026-12-20T12:00:00.000Z';
  const anonymised = anonymizeJobRecord(deliveredJob, deletedAt);

  assert.equal(isJobAnonymized(anonymised), true);
  assert.equal(anonymised.customerDataDeletedAt, deletedAt);
  assert.equal(anonymised.customerName, '');
  assert.equal(anonymised.customerPhone, '');
  assert.equal(anonymised.photoPath, null);

  // Proof fields remain intact
  assert.equal(anonymised.jobCode, 'JOB-1099');
  assert.equal(anonymised.shopId, 'shop-1');
  assert.equal(anonymised.itemType, 'Mobile');
  assert.equal(anonymised.itemModel, 'Redmi Note 12');
  assert.equal(anonymised.problem, 'Display cracked');
  assert.equal(anonymised.status, 'Delivered');
  assert.equal(anonymised.finalCost, 2200);
  assert.equal(anonymised.advancePaid, 2200);
  assert.equal(buildWhatsAppUrl(anonymised, 'Test Shop', 'status'), '');

  // Dashboard totals & counts still include anonymised jobs
  const anonymisedStats = computeDashboardStats([anonymised], '2026-12-19');
  assert.equal(anonymisedStats.totalJobs, 1);
  assert.equal(anonymisedStats.deliveredCount, 1);
  assert.equal(anonymisedStats.totalRevenueCollected, 2200);

  // Customer data deletion only allowed for Delivered or Cancelled
  assert.equal(canDeleteCustomerData('Pending').ok, false);
  assert.equal(canDeleteCustomerData('Repairing').ok, false);
  assert.equal(canDeleteCustomerData('Ready').ok, false);
  assert.equal(canDeleteCustomerData('Delivered').ok, true);
  assert.equal(canDeleteCustomerData('Cancelled').ok, true);
  assert.equal(canDeleteCustomerData('Delivered', deletedAt).ok, false);

  // Delivered pending balance payment rules: increase only, never > finalCost, blocked after anonymisation
  assert.equal(
    validateDeliveredPaymentAddition({
      currentStatus: 'Delivered',
      customerDataDeletedAt: null,
      estimatedCost: 1000,
      finalCost: 1200,
      currentPaid: 500,
      addAmount: 400,
    }).ok,
    true,
  );
  const partialRes = validateDeliveredPaymentAddition({
    currentStatus: 'Delivered',
    customerDataDeletedAt: null,
    estimatedCost: 1000,
    finalCost: 1200,
    currentPaid: 500,
    addAmount: 700,
  });
  assert.equal(partialRes.ok, true);
  if (partialRes.ok) {
    assert.equal(partialRes.nextPaid, 1200);
    assert.equal(partialRes.remainingBalance, 0);
  }
  // Overpayment (> final_amount) rejected
  assert.equal(
    validateDeliveredPaymentAddition({
      currentStatus: 'Delivered',
      customerDataDeletedAt: null,
      estimatedCost: 1000,
      finalCost: 1200,
      currentPaid: 500,
      addAmount: 800,
    }).ok,
    false,
  );
  // Zero / negative rejected (never decrease)
  assert.equal(
    validateDeliveredPaymentAddition({
      currentStatus: 'Delivered',
      customerDataDeletedAt: null,
      estimatedCost: 1000,
      finalCost: 1200,
      currentPaid: 500,
      addAmount: -100,
    }).ok,
    false,
  );
  assert.equal(
    validateDeliveredPaymentAddition({
      currentStatus: 'Delivered',
      customerDataDeletedAt: null,
      estimatedCost: 1000,
      finalCost: 1200,
      currentPaid: 500,
      addAmount: 0,
    }).ok,
    false,
  );
  // Blocked after anonymisation
  assert.equal(
    validateDeliveredPaymentAddition({
      currentStatus: 'Delivered',
      customerDataDeletedAt: deletedAt,
      estimatedCost: 1000,
      finalCost: 1200,
      currentPaid: 500,
      addAmount: 100,
    }).ok,
    false,
  );
});

test('Phase 1 random Job IDs exclude 0/O/1/I, stay non-sequential, and keep legacy IDs valid', () => {
  const id1 = generateRandomJobCode();
  const id2 = generateRandomJobCode();

  assert.notEqual(id1, id2);
  assert.match(id1, /^JOB-[2-9A-HJ-NP-Z]{6}$/);
  assert.match(id2, /^JOB-[2-9A-HJ-NP-Z]{6}$/);
  assert.equal(isValidJobCode(id1), true);
  assert.equal(isValidJobCode(id2), true);

  // Batch check: none contain confusing 0, O, 1, or I
  const seen = new Set<string>();
  for (let i = 0; i < 100; i += 1) {
    const code = generateRandomJobCode();
    assert.equal(/[01OI]/.test(code.slice(4)), false);
    assert.equal(isValidJobCode(code), true);
    seen.add(code);
  }
  assert.ok(seen.size >= 99);

  // Legacy sequential IDs remain valid for existing jobs
  assert.equal(isValidJobCode('JOB-1001'), true);
  assert.equal(isValidJobCode('job-1042'), true);
  assert.equal(isValidJobCode('JOB-00123O'), false);
  assert.equal(isValidJobCode('JOB-1I0O23'), false);
});

test('Phase 1 phone masking, advance cap, overdue detection, Khata filter, and WhatsApp message', () => {
  assert.equal(maskPhoneNumber('9876543210'), '******3210');
  assert.equal(maskPhoneNumber('+91 98765-43210'), '******3210');

  // Create rejects advance > estimated cost
  const overAdvance = validateCreateJobInput({
    customerName: 'Amit Sharma',
    customerPhone: '9876543210',
    itemType: 'Motor',
    problem: 'Coil burnt',
    estimatedCost: 500,
    advancePaid: 600,
    deliveryDate: '2026-12-25',
    dpdpConsent: true,
  });
  assert.equal(overAdvance.ok, false);

  // Update cap validation rejects advance > finalCost
  assert.equal(
    validateAdvanceWithinTotal({ estimatedCost: 1000, finalCost: 800, advancePaid: 900 }).ok,
    false,
  );
  assert.equal(
    validateAdvanceWithinTotal({ estimatedCost: 1000, finalCost: 800, advancePaid: 800 }).ok,
    true,
  );

  // Overdue check
  assert.equal(
    isJobOverdue({ deliveryDate: '2026-12-19', status: 'Pending', customerDataDeletedAt: null }, '2026-12-21'),
    true,
  );
  assert.equal(
    isJobOverdue({ deliveryDate: '2026-12-19', status: 'Delivered', customerDataDeletedAt: null }, '2026-12-21'),
    false,
  );
  assert.equal(
    isJobOverdue({ deliveryDate: '2026-12-21', status: 'Ready', customerDataDeletedAt: null }, '2026-12-21'),
    false,
  );
  assert.equal(
    isJobOverdue(
      { deliveryDate: '2026-12-19', status: 'Pending', customerDataDeletedAt: '2026-12-20T00:00:00Z' },
      '2026-12-21',
    ),
    false,
  );

  // Khata excludes zero balance jobs
  const baseJob: JobCard = {
    id: 'j1',
    shopId: 's1',
    jobCode: 'JOB-8X4K2P',
    customerName: 'Sunil Verma',
    customerPhone: '9876543210',
    itemType: 'Bike',
    itemModel: 'Splendor',
    problem: 'Clutch plate',
    photoPath: null,
    estimatedCost: 1000,
    advancePaid: 400,
    finalCost: 1000,
    balanceAmount: 600,
    status: 'Ready',
    deliveryDate: '2026-12-20',
    dpdpConsent: true,
    dpdpConsentAt: '2026-12-19T00:00:00Z',
    customerDataDeletedAt: null,
    notes: '',
    delivered_at: null,
    cancelled_at: null,
    cancel_reason: null,
    createdAt: '2026-12-19T00:00:00Z',
    updatedAt: '2026-12-19T00:00:00Z',
  };
  const paidJob: JobCard = {
    ...baseJob,
    id: 'j2',
    jobCode: 'JOB-9K3M7Q',
    advancePaid: 1000,
    balanceAmount: 0,
  };
  const khata = filterKhataJobs([baseJob, paidJob]);
  assert.equal(khata.length, 1);
  assert.equal(khata[0].job.jobCode, 'JOB-8X4K2P');

  const waText = decodeURIComponent(buildWhatsAppUrl(baseJob, 'Verma Garage', 'status'));
  assert.ok(waText.includes('Sunil Verma'));
  assert.ok(waText.includes('JOB-8X4K2P'));
  assert.ok(waText.includes('Ready'));
  assert.ok(waText.includes('ready'));
  assert.ok(waText.includes('600'));
});

test('Phase 1 tracking rate limiter blocks after 10 wrong attempts in 15 minutes and unlocks after 15 minutes', () => {
  let state: RateLimitState = { attempts: 0, lockedUntil: null, attemptTimestamps: [] };
  const t0 = 10_000_000;

  for (let i = 0; i < 9; i += 1) {
    state = recordTrackFailedAttempt(state, t0 + i * 1000);
    const res = evaluateTrackRateLimit(state, t0 + i * 1000);
    assert.equal(res.allowed, true);
    assert.equal(res.attemptsLeft, 9 - i);
  }

  // 10th wrong attempt triggers 15-minute block
  state = recordTrackFailedAttempt(state, t0 + 10_000);
  const blocked = evaluateTrackRateLimit(state, t0 + 11_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.attemptsLeft, 0);
  assert.ok(blocked.remainingLockMs > 14 * 60 * 1000);

  // Still blocked at 14 min
  assert.equal(evaluateTrackRateLimit(state, t0 + 10_000 + 14 * 60 * 1000).allowed, false);

  // Unlocked after 15 min
  const unlocked = evaluateTrackRateLimit(state, t0 + 10_000 + 15 * 60 * 1000 + 1);
  assert.equal(unlocked.allowed, true);
  assert.equal(unlocked.attemptsLeft, 10);
});

test('Phase 3 Step 3 cancel eligibility, reason validation, and IST timestamp formatting', () => {
  assert.equal(canCancelJobStatus('Pending'), true);
  assert.equal(canCancelJobStatus('Repairing'), true);
  assert.equal(canCancelJobStatus('Ready'), true);
  assert.equal(canCancelJobStatus('  ready  '), true);
  assert.equal(canCancelJobStatus('REPAIRING'), true);
  assert.equal(canCancelJobStatus('Delivered'), false);
  assert.equal(canCancelJobStatus('Cancelled'), false);
  assert.equal(canCancelJobStatus('Received'), false);
  assert.equal(canCancelJobStatus(''), false);
  assert.equal(canCancelJobStatus('   '), false);
  assert.equal(canCancelJobStatus(null), false);
  assert.equal(canCancelJobStatus(undefined), false);

  assert.equal(validateCancelReason('').ok, false);
  assert.equal(validateCancelReason('   ').ok, false);
  assert.equal(validateCancelReason('ab').ok, false);
  assert.equal(validateCancelReason('  ab  ').ok, false);
  assert.equal(validateCancelReason('a'.repeat(501)).ok, false);

  const okShort = validateCancelReason('  xyz  ');
  assert.equal(okShort.ok, true);
  if (okShort.ok) assert.equal(okShort.value, 'xyz');

  const okMax = validateCancelReason('a'.repeat(500));
  assert.equal(okMax.ok, true);

  // 2026-12-20T18:45:00.000Z = 21 Dec 2026, 12:15 am IST (UTC+5:30)
  const ist = formatIstDateTime('2026-12-20T18:45:00.000Z');
  assert.ok(ist.includes('21'));
  assert.ok(ist.includes('Dec'));
  assert.ok(ist.includes('2026'));
  assert.ok(ist.includes('12:15'));
  assert.equal(formatIstDateTime(null), '');
  assert.equal(formatIstDateTime('not-a-date'), '');
});

test('Phase 3 Step 3 excludes Cancelled jobs from totalBakiPaisa and filterKhataJobs without changing other KPIs', () => {
  const activeJob: JobCard = {
    id: 'j-active',
    shopId: 's1',
    jobCode: 'JOB-8X4K2P',
    customerName: 'Amit',
    customerPhone: '9876543210',
    itemType: 'Mobile',
    itemModel: '',
    problem: 'Screen',
    photoPath: null,
    estimatedCost: 1000,
    advancePaid: 200,
    finalCost: 1000,
    balanceAmount: 800,
    status: 'Pending',
    deliveryDate: '2026-12-22',
    dpdpConsent: true,
    dpdpConsentAt: '2026-12-21T00:00:00Z',
    customerDataDeletedAt: null,
    notes: '',
    delivered_at: null,
    cancelled_at: null,
    cancel_reason: null,
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T00:00:00Z',
  };
  const cancelledJob: JobCard = {
    ...activeJob,
    id: 'j-cancelled',
    jobCode: 'JOB-7M9N3Q',
    estimatedCost: 2000,
    advancePaid: 500,
    finalCost: 2000,
    balanceAmount: 1500,
    status: 'Cancelled',
    cancelled_at: '2026-12-21T02:00:00Z',
    cancel_reason: 'Customer changed mind',
  };

  const stats = computeDashboardStats([activeJob, cancelledJob], '2026-12-21');
  assert.equal(stats.totalBakiPaisa, 800);
  assert.equal(stats.totalJobs, 2);
  assert.equal(stats.todayCount, 2);
  assert.equal(stats.totalRevenueCollected, 700);

  const khata = filterKhataJobs([activeJob, cancelledJob]);
  assert.equal(khata.length, 1);
  assert.equal(khata[0].job.id, 'j-active');
});

test('Phase 3 Profit calculateJobProfit and validateJobExpenseInput cover final, estimate fallback, negative profit, empty, and validation', () => {
  // Final amount case
  const finalCase = calculateJobProfit(1500, 1000, [{ amount: 400 }, { amount: 250 }]);
  assert.deepEqual(finalCase, {
    base: 1500,
    totalExpense: 650,
    profit: 850,
    isEstimate: false,
  });

  // Estimate fallback (null and 0)
  const estNullCase = calculateJobProfit(null, 1200, [{ amount: 300 }]);
  assert.deepEqual(estNullCase, {
    base: 1200,
    totalExpense: 300,
    profit: 900,
    isEstimate: true,
  });
  const estZeroFinalCase = calculateJobProfit(0, 800, [{ amount: 200 }]);
  assert.deepEqual(estZeroFinalCase, {
    base: 800,
    totalExpense: 200,
    profit: 600,
    isEstimate: true,
  });

  // Negative profit (not clamped)
  const lossCase = calculateJobProfit(500, 500, [{ amount: 350 }, { amount: 400 }]);
  assert.deepEqual(lossCase, {
    base: 500,
    totalExpense: 750,
    profit: -250,
    isEstimate: false,
  });

  // Empty expenses + null/undefined amounts count as 0
  const emptyCase = calculateJobProfit(1000, 1000, []);
  assert.deepEqual(emptyCase, {
    base: 1000,
    totalExpense: 0,
    profit: 1000,
    isEstimate: false,
  });
  const nullExpenseAmounts = calculateJobProfit(900, 900, [
    { amount: null },
    { amount: undefined },
    { amount: 150 },
  ]);
  assert.deepEqual(nullExpenseAmounts, {
    base: 900,
    totalExpense: 150,
    profit: 750,
    isEstimate: false,
  });

  // Validation before Supabase insert
  assert.equal(validateJobExpenseInput('', 100).ok, false);
  assert.equal(validateJobExpenseInput('   ', 100).ok, false);
  assert.equal(validateJobExpenseInput('a'.repeat(101), 100).ok, false);
  assert.equal(validateJobExpenseInput('Screen', 0).ok, false);
  assert.equal(validateJobExpenseInput('Screen', -50).ok, false);
  assert.equal(validateJobExpenseInput('Screen', 1_000_001).ok, false);
  const validExp = validateJobExpenseInput('  Bearing  ', '250.5');
  assert.equal(validExp.ok, true);
  if (validExp.ok) {
    assert.equal(validExp.label, 'Bearing');
    assert.equal(validExp.amount, 250.5);
  }
});

test('Phase 3 Profit step 2 calculateMonthlyProfit filters IST month Delivered jobs, ignores unrelated expenses, allows negative profit', () => {
  // Dec 2026 in Asia/Kolkata (UTC+5:30):
  // start = 2026-11-30T18:30:00.000Z, end = 2026-12-31T18:30:00.000Z
  const { startIso, endIso } = getIstMonthBoundsIso(Date.parse('2026-12-15T06:00:00.000Z'));

  const jobs = [
    // Delivered right at start of IST Dec month -> INCLUDED
    { id: 'in-1', status: 'Delivered' as const, delivered_at: '2026-11-30T18:30:00.000Z', finalCost: 1500 },
    // Delivered mid-month with null finalCost -> INCLUDED (counts as 0)
    { id: 'in-2', status: 'Delivered' as const, delivered_at: '2026-12-10T10:00:00.000Z', finalCost: null },
    // Delivered 1ms before IST month start (last month in IST) -> EXCLUDED
    { id: 'prev-mo', status: 'Delivered' as const, delivered_at: '2026-11-30T18:29:59.999Z', finalCost: 5000 },
    // Cancelled inside month -> EXCLUDED
    { id: 'cancel-1', status: 'Cancelled' as const, delivered_at: '2026-12-12T10:00:00.000Z', finalCost: 3000 },
    // Non-Delivered inside month -> EXCLUDED
    { id: 'ready-1', status: 'Ready' as const, delivered_at: '2026-12-12T10:00:00.000Z', finalCost: 2000 },
    // Null delivered_at -> EXCLUDED
    { id: 'null-dt', status: 'Delivered' as const, delivered_at: null, finalCost: 1000 },
    // Invalid delivered_at -> EXCLUDED
    { id: 'bad-dt', status: 'Delivered' as const, delivered_at: 'not-a-timestamp', finalCost: 1000 },
  ];

  const expenses = [
    { job_id: 'in-1', amount: 400 },
    { job_id: 'in-1', amount: 100 },
    { job_id: 'prev-mo', amount: 999 }, // ignored
    { job_id: 'cancel-1', amount: 888 }, // ignored
    { job_id: 'unknown', amount: 777 }, // ignored
  ];

  const res = calculateMonthlyProfit(jobs, expenses, startIso, endIso);
  assert.deepEqual(res, {
    profit: 1000,
    deliveredCount: 2,
    totalFinal: 1500,
    totalExpense: 500,
  });

  // Negative profit (unclamped)
  const loss = calculateMonthlyProfit(
    [{ id: 'loss-1', status: 'Delivered', delivered_at: '2026-12-05T05:00:00.000Z', finalCost: 300 }],
    [{ job_id: 'loss-1', amount: 550 }],
    startIso,
    endIso,
  );
  assert.deepEqual(loss, {
    profit: -250,
    deliveredCount: 1,
    totalFinal: 300,
    totalExpense: 550,
  });

  // No expenses
  const noExp = calculateMonthlyProfit(
    [{ id: 'ok-1', status: 'Delivered', delivered_at: '2026-12-05T05:00:00.000Z', finalCost: 800 }],
    [],
    startIso,
    endIso,
  );
  assert.deepEqual(noExp, {
    profit: 800,
    deliveredCount: 1,
    totalFinal: 800,
    totalExpense: 0,
  });
});

test('Phase 3 Review Box validateReviewInput enforces integer rating 1-5 and optional text <= 500 trimmed chars', () => {
  for (const r of [1, 2, 3, 4, 5]) {
    assert.equal(validateReviewInput(r, '').ok, true);
    assert.equal(validateReviewInput(r, null).ok, true);
    assert.equal(validateReviewInput(r, undefined).ok, true);
    assert.equal(validateReviewInput(r, 'Bahut badhiya service!').ok, true);
  }
  assert.equal(validateReviewInput(5, `  ${'a'.repeat(500)}  `).ok, true);

  assert.equal(validateReviewInput(0, 'ok').ok, false);
  assert.equal(validateReviewInput(6, 'ok').ok, false);
  assert.equal(validateReviewInput(-1, 'ok').ok, false);
  assert.equal(validateReviewInput(3.5, 'ok').ok, false);
  assert.equal(validateReviewInput(null, 'ok').ok, false);
  assert.equal(validateReviewInput(undefined, 'ok').ok, false);
  assert.equal(validateReviewInput('5', 'ok').ok, false);

  assert.equal(validateReviewInput(4, 'a'.repeat(501)).ok, false);
});

test('Phase 4 todayCount respects Asia/Kolkata (IST) midnight boundary and WhatsApp khata URL handles phone/tracking/privacy', () => {
  // 2026-12-20T18:30:00.000Z === 2026-12-21 00:00:00 IST
  assert.equal(getIstTodayIso(Date.parse('2026-12-20T18:29:59.999Z')), '2026-12-20');
  assert.equal(getIstTodayIso(Date.parse('2026-12-20T18:30:00.000Z')), '2026-12-21');
  assert.equal(toIstDateIso('2026-12-20T20:00:00.000Z'), '2026-12-21');
  assert.equal(toIstDateIso('invalid-iso'), '');

  const lateUtcJob: JobCard = {
    id: 'j-ist-1',
    shopId: 's1',
    jobCode: 'JOB-8X4K2P',
    customerName: 'Raju',
    customerPhone: '09876543210',
    itemType: 'Motor',
    itemModel: '1HP',
    problem: 'Rewinding',
    photoPath: null,
    estimatedCost: 1200,
    advancePaid: 400,
    finalCost: 1200,
    balanceAmount: 800,
    status: 'Ready',
    deliveryDate: '2026-12-22',
    dpdpConsent: true,
    dpdpConsentAt: '2026-12-20T20:00:00.000Z',
    customerDataDeletedAt: null,
    notes: '',
    delivered_at: null,
    cancelled_at: null,
    cancel_reason: 'Private shop note never shared',
    createdAt: '2026-12-20T20:00:00.000Z', // 01:30 AM IST on 2026-12-21
    updatedAt: '2026-12-20T20:00:00.000Z',
  };

  assert.equal(computeDashboardStats([lateUtcJob], '2026-12-20').todayCount, 0);
  assert.equal(computeDashboardStats([lateUtcJob], '2026-12-21').todayCount, 1);

  const prevWindow = (globalThis as { window?: { location: { origin: string } } }).window;
  (globalThis as { window?: { location: { origin: string } } }).window = {
    location: { origin: 'https://repairwala.bishwajeetnayak09.workers.dev' },
  };
  try {
    const khataUrl = buildWhatsAppUrl(lateUtcJob, 'Balaji Motors', 'khata');
    assert.ok(khataUrl.startsWith('https://wa.me/919876543210?text='));
    const decoded = decodeURIComponent(khataUrl);
    assert.ok(decoded.includes('https://repairwala.bishwajeetnayak09.workers.dev/track?id=JOB-8X4K2P'));
    assert.ok(decoded.includes('800'));
    assert.equal(decoded.includes('Private shop note'), false);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('effective balance helper returns 0 for Cancelled jobs, exact balance for active statuses, and 0 when overpaid', () => {
  // Cancelled with unpaid estimate or finalCost always returns 0
  assert.equal(
    getEffectiveJobBalance({
      estimatedCost: 1500,
      advancePaid: 200,
      finalCost: null,
      status: 'Cancelled',
    }),
    0,
  );
  assert.equal(
    getEffectiveJobBalance({
      estimatedCost: 1500,
      advancePaid: 300,
      finalCost: 2000,
      status: '  cancelled  ',
    }),
    0,
  );

  // calculateJobBilling preserves historical totalCost and advancePaid while zeroing balanceAmount for Cancelled
  const cancelledBilling = calculateJobBilling(1500, 300, 2000, 'Cancelled');
  assert.equal(cancelledBilling.totalCost, 2000);
  assert.equal(cancelledBilling.advancePaid, 300);
  assert.equal(cancelledBilling.balanceAmount, 0);

  // Pending / Repairing / Ready / Delivered unpaid return exact balance
  assert.equal(
    getEffectiveJobBalance({ estimatedCost: 1200, advancePaid: 400, finalCost: null, status: 'Pending' }),
    800,
  );
  assert.equal(
    getEffectiveJobBalance({ estimatedCost: 1200, advancePaid: 400, finalCost: 1500, status: 'Repairing' }),
    1100,
  );
  assert.equal(
    getEffectiveJobBalance({ estimatedCost: 1000, advancePaid: 250, finalCost: 1000, status: 'Ready' }),
    750,
  );
  assert.equal(
    getEffectiveJobBalance({ estimatedCost: 1000, advancePaid: 600, finalCost: 1000, status: 'Delivered' }),
    400,
  );

  // Overpaid returns 0
  assert.equal(
    getEffectiveJobBalance({ estimatedCost: 1000, advancePaid: 1250, finalCost: 1000, status: 'Delivered' }),
    0,
  );
  assert.equal(
    calculateJobBilling(1000, 1250, 1000, 'Delivered').balanceAmount,
    0,
  );

  // Tracking balance forces 0 for Cancelled even if stale server balance is returned
  assert.equal(
    resolveTrackingBalance({
      status: 'Cancelled',
      serverBalance: 1500,
      estimatedCost: 2000,
      advancePaid: 500,
      finalCost: 2000,
    }),
    0,
  );
  assert.equal(
    resolveTrackingBalance({
      status: 'Ready',
      serverBalance: 750,
      estimatedCost: 1000,
      advancePaid: 250,
      finalCost: 1000,
    }),
    750,
  );
  assert.equal(
    resolveTrackingBalance({
      status: 'Pending',
      serverBalance: null,
      estimatedCost: 1000,
      advancePaid: 250,
      finalCost: null,
    }),
    750,
  );

  // WhatsApp message for Cancelled job never asks for or shows a payable balance
  const cancelledJob: JobCard = {
    id: 'j-cancel-wa',
    shopId: 's1',
    jobCode: 'JOB-5T6Y7U',
    customerName: 'Suresh',
    customerPhone: '9876543210',
    itemType: 'Mobile',
    itemModel: 'Vivo',
    problem: 'Water damage',
    photoPath: null,
    estimatedCost: 2000,
    advancePaid: 500,
    finalCost: 2000,
    balanceAmount: 0,
    status: 'Cancelled',
    deliveryDate: '2026-12-22',
    dpdpConsent: true,
    dpdpConsentAt: '2026-12-21T00:00:00Z',
    customerDataDeletedAt: null,
    notes: '',
    delivered_at: null,
    cancelled_at: '2026-12-21T05:00:00Z',
    cancel_reason: 'Customer declined estimate',
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T05:00:00Z',
  };

  for (const mode of ['status', 'khata'] as const) {
    const waText = decodeURIComponent(buildWhatsAppUrl(cancelledJob, 'Sharma Telecom', mode));
    assert.ok(waText.includes('Status: Cancelled'));
    assert.equal(waText.includes('Baki Paisa'), false);
    assert.equal(waText.includes('Full Paid'), false);
    assert.equal(waText.includes('payment clear'), false);
    assert.equal(waText.includes('1,500'), false);
    assert.equal(waText.includes('1500'), false);
    assert.equal(waText.includes('Customer declined estimate'), false);
  }
});


