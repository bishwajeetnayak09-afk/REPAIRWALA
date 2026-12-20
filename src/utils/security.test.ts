import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppUrl,
  calculateJobBilling,
  computeDashboardStats,
  evaluateRateLimit,
  formatJobCode,
  isValidEmail,
  isValidIndianPhone,
  isValidJobCode,
  normalizePhone,
  recordFailedAttempt,
  sanitizeText,
  validateCreateJobInput,
  validateUploadMetadata,
  verifyImageMagicBytes,
} from './security';
import type { JobCard } from '../types/domain';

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

test('phone validation strictly checks 10-digit Indian mobile numbers', () => {
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(isValidIndianPhone('9876543210'), true);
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
    photoDataUrl: null,
    photoFilename: null,
    estimatedCost: 1000,
    advancePaid: 300,
    finalCost: 1200,
    balanceAmount: 99999, // intentionally tampered to verify recalculation!
    status: 'Ready',
    deliveryDate: '2026-12-21',
    dpdpConsent: true,
    dpdpConsentAt: '2026-12-20T05:00:00.000Z',
    notes: '',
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
