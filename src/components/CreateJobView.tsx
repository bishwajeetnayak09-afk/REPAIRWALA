import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ShieldAlert, UploadCloud, X } from 'lucide-react';
import type { CreateJobInput, ItemCategory, JobCard, ShopProfile } from '../types/domain';
import {
  FREE_LIMIT_REACHED_MESSAGE,
  FREE_PLAN_JOB_LIMIT,
  ITEM_CATEGORIES,
} from '../types/domain';
import {
  calculateJobBilling,
  evaluateProOfferPricing,
  formatFreePlanUsage,
  formatINR,
  isProPlanActiveForQuota,
  MAX_UPLOAD_BYTES,
  validateUploadMetadata,
  verifyImageMagicBytes,
} from '../utils/security';
import { MAX_RAW_INPUT_PHOTO_BYTES } from '../utils/photo';
import { TiltCard } from './TiltCard';
import { AsyncProgressButton, type ButtonProgressState } from './AsyncProgressButton';

interface CreateJobViewProps {
  shop: ShopProfile;
  currentJobCount: number;
  monthlyJobCount: number | null;
  monthlyCountLoading?: boolean;
  nextJobCode: string;
  onCreateJobRow: (
    input: CreateJobInput,
  ) => Promise<{ ok: true; job: JobCard } | { ok: false; error: string; limitReached?: boolean }>;
  onUploadJobPhoto: (
    jobId: string,
    file: File,
  ) => Promise<{ ok: true; job: JobCard; signedUrl: string | null } | { ok: false; error: string }>;
  onComplete: () => void;
  onOpenProModal: () => void;
  onCancel: () => void;
}

export const CreateJobView: React.FC<CreateJobViewProps> = ({
  shop,
  monthlyJobCount,
  monthlyCountLoading = false,
  onCreateJobRow,
  onUploadJobPhoto,
  onComplete,
  onOpenProModal,
  onCancel,
}) => {
  const defaultDelivery = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [itemType, setItemType] = useState<ItemCategory>('Motor');
  const [itemModel, setItemModel] = useState('');
  const [problem, setProblem] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [deliveryDate, setDeliveryDate] = useState(defaultDelivery);
  const [notes, setNotes] = useState('');
  const [dpdpConsent, setDpdpConsent] = useState(false);

  const [selectedPhotoFile, setSelectedPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formLimitHit, setFormLimitHit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState<'saving' | 'uploading' | null>(null);
  const [saveBtnState, setSaveBtnState] = useState<ButtonProgressState>('idle');
  const [createdJobForRetry, setCreatedJobForRetry] = useState<JobCard | null>(null);
  const createdJobRef = useRef<JobCard | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!selectedPhotoFile) {
      setPhotoPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(selectedPhotoFile);
    setPhotoPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedPhotoFile]);

  const billingPreview = calculateJobBilling(
    Number(estimatedCost) || 0,
    Number(advancePaid) || 0,
    null,
    'Pending',
  );

  const quotaProActive = isProPlanActiveForQuota(shop.plan, shop.planExpiresAt);
  const freeUsage =
    !quotaProActive && monthlyJobCount !== null
      ? formatFreePlanUsage(monthlyJobCount, FREE_PLAN_JOB_LIMIT)
      : null;
  // Block only when backend count confirms 50/50 (or backend returned FREE_JOB_LIMIT_REACHED).
  // If count is unknown/failed fetch (null), allow submission and let the backend decide.
  const limitReached = Boolean(freeUsage?.limitReached) || (!quotaProActive && formLimitHit);
  const proPricing = evaluateProOfferPricing(shop.hasSuccessfulPayment);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size <= 0) {
      setUploadError('Selected photo empty hai. Sahi photo chunein.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_RAW_INPUT_PHOTO_BYTES) {
      setUploadError('Photo file bahut badi hai (max 25 MB input). Chhoti photo select karein.');
      e.target.value = '';
      return;
    }

    const metaCheck = validateUploadMetadata({
      name: file.name,
      type: file.type,
      size: Math.min(file.size, MAX_UPLOAD_BYTES),
    });
    if (!metaCheck.ok) {
      setUploadError(metaCheck.error);
      e.target.value = '';
      return;
    }

    // Verify true magic bytes header so spoofed scripts (.php/.html/.svg renamed .jpg) are rejected
    const headerBuf = await file.slice(0, 16).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    if (!verifyImageMagicBytes(bytes, file.type)) {
      setUploadError(
        'Security check failed: File content valid JPG, PNG, ya WEBP image nahi hai.',
      );
      e.target.value = '';
      return;
    }

    setSelectedPhotoFile(file);
  };

  const clearSelectedPhoto = () => {
    setSelectedPhotoFile(null);
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    setUploadError(null);
    setFormLimitHit(false);
    setSaving(true);

    let targetJob = createdJobRef.current;

    // Step 1: Insert job row first to obtain job.id (never re-run if already created!)
    if (!targetJob) {
      setLoadingPhase('saving');
      setSaveBtnState('loading');
      const createRes = await onCreateJobRow({
        customerName,
        customerPhone,
        itemType,
        itemModel,
        problem,
        estimatedCost: Number(estimatedCost),
        advancePaid: Number(advancePaid || 0),
        deliveryDate,
        dpdpConsent,
        notes,
      });

      if (!createRes.ok) {
        setSaving(false);
        setLoadingPhase(null);
        setSaveBtnState('idle');
        setFormError(createRes.error);
        if (createRes.limitReached) {
          setFormLimitHit(true);
        }
        return;
      }

      targetJob = createRes.job;
      createdJobRef.current = targetJob;
      setCreatedJobForRetry(targetJob);
    }

    // Step 2: Upload & attach photo to shopId/jobId/uuid.ext if selected
    if (selectedPhotoFile) {
      setLoadingPhase('uploading');
      setSaveBtnState('loading');
      const photoRes = await onUploadJobPhoto(targetJob.id, selectedPhotoFile);
      if (!photoRes.ok) {
        setSaving(false);
        setLoadingPhase(null);
        setSaveBtnState('idle');
        setUploadError(photoRes.error);
        setFormError(
          `Job card (${targetJob.jobCode}) save ho chuka hai, lekin photo upload fail hua. Dobara retry karne par naya duplicate job nahi banega — sirf photo upload hoga.`,
        );
        return;
      }
    }

    setSaving(false);
    setLoadingPhase(null);
    setSaveBtnState('success');
    onComplete();
  };

  const jobFieldsLocked = saving || createdJobForRetry !== null;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-violet-300">
            {createdJobForRetry
              ? `Saved Job ID: ${createdJobForRetry.jobCode}`
              : 'Job ID: Auto-generated random (e.g. JOB-8X4K2P)'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            Naya Kaam Add Karo
          </h1>
          <div className="mt-1 min-h-[20px]">
            {quotaProActive ? null : freeUsage ? (
              <p
                className={`font-mono text-xs tabular-nums ${
                  freeUsage.isWarning ? 'text-amber-300 font-semibold' : 'text-[#9b9ba8]'
                }`}
              >
                {freeUsage.text}
              </p>
            ) : monthlyCountLoading ? (
              <p className="font-mono text-xs text-[#7d7d8c]">Checking monthly usage...</p>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={createdJobForRetry ? onComplete : onCancel}
          className="rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-[#b4b4c0] hover:text-white hover:bg-white/10 transition min-h-[40px] cursor-pointer"
        >
          {createdJobForRetry ? 'Jobs Par Jaayein' : 'Cancel'}
        </button>
      </div>

      {limitReached && !createdJobForRetry && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-400/40 bg-amber-950/35 p-4 text-sm text-amber-100 flex flex-wrap items-center justify-between gap-3"
        >
          <span>{FREE_LIMIT_REACHED_MESSAGE}</span>
          <button
            type="button"
            onClick={onOpenProModal}
            className="min-h-[40px] rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-4 text-xs sm:text-sm font-semibold text-white whitespace-nowrap cursor-pointer"
          >
            {proPricing.buttonLabel}
          </button>
        </div>
      )}

      {createdJobForRetry && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-500/35 bg-emerald-950/25 p-4 text-xs sm:text-sm text-emerald-100 flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            Job card <span className="font-mono font-semibold">{createdJobForRetry.jobCode}</span>{' '}
            save ho chuka hai. Sirf photo upload baki hai.
          </span>
          <button
            type="button"
            onClick={onComplete}
            className="min-h-[38px] rounded-xl border border-emerald-400/40 px-3.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-900/40 cursor-pointer whitespace-nowrap"
          >
            Bina Photo Jobs Par Jaayein
          </button>
        </div>
      )}

      <TiltCard maxTilt={1.5} className="p-6 sm:p-8">
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Customer Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="job-cust-name" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Customer Ka Naam *
              </label>
              <input
                id="job-cust-name"
                type="text"
                required
                disabled={jobFieldsLocked}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Ramesh Kumar"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label htmlFor="job-cust-phone" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                WhatsApp Number (10-digit) *
              </label>
              <input
                id="job-cust-phone"
                type="tel"
                inputMode="numeric"
                required
                disabled={jobFieldsLocked}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          {/* Item Category Selector */}
          <div>
            <span className="block text-xs font-medium text-[#b4b4c0] mb-2">Item Type *</span>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2" role="group" aria-label="Select item category">
              {ITEM_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  disabled={jobFieldsLocked}
                  onClick={() => setItemType(cat)}
                  className={`min-h-[44px] rounded-2xl border text-xs sm:text-sm font-medium transition cursor-pointer disabled:opacity-60 ${
                    itemType === cat
                      ? 'border-violet-400 bg-violet-600/25 text-white'
                      : 'border-white/10 bg-white/[0.03] text-[#a1a1b0] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="job-model" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Brand / Model (Optional)
              </label>
              <input
                id="job-model"
                type="text"
                disabled={jobFieldsLocked}
                value={itemModel}
                onChange={(e) => setItemModel(e.target.value)}
                placeholder="Jaise: Crompton 1HP / iPhone 13 / Splendor"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="job-delivery" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Delivery Date *
              </label>
              <input
                id="job-delivery"
                type="date"
                required
                disabled={jobFieldsLocked}
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white focus:border-violet-400 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label htmlFor="job-problem" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
              Problem / Kya Kharab Hai *
            </label>
            <textarea
              id="job-problem"
              required
              rows={3}
              disabled={jobFieldsLocked}
              value={problem}
              onChange={(e) => setProblem(e.target.value)}
              placeholder="Jaise: Motor coil jal gaya hai, bearing change karna hai..."
              className="w-full rounded-2xl border border-white/15 bg-black/50 p-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
            />
          </div>

          {/* Secure Photo Upload */}
          <div>
            <label htmlFor="job-photo" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
              Item Photo (Optional · sirf JPG, PNG, WEBP · auto-compress max 3MB)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                id="job-photo"
                type="file"
                disabled={saving}
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 min-h-[46px] rounded-2xl border border-dashed border-white/25 bg-white/[0.03] hover:bg-white/[0.08] px-5 text-sm text-[#d4d4dc] transition cursor-pointer disabled:opacity-50"
              >
                {photoPreviewUrl ? (
                  <Camera className="h-4 w-4 text-violet-300" aria-hidden="true" />
                ) : (
                  <UploadCloud className="h-4 w-4 text-violet-300" aria-hidden="true" />
                )}
                <span>{photoPreviewUrl ? 'Photo Change Karein' : 'Photo Upload Karein'}</span>
              </button>

              {selectedPhotoFile && photoPreviewUrl && (
                <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/40 p-2 pr-3">
                  <img
                    src={photoPreviewUrl}
                    alt="Selected repair item preview"
                    className="h-10 w-10 rounded-xl object-cover"
                  />
                  <span className="font-mono text-xs text-[#a1a1b0] max-w-[140px] truncate">
                    {selectedPhotoFile.name}
                  </span>
                  <button
                    type="button"
                    disabled={saving}
                    aria-label="Remove selected photo"
                    onClick={clearSelectedPhoto}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 text-[#9b9ba8] hover:text-white cursor-pointer disabled:opacity-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
            {uploadError && (
              <p role="alert" className="mt-2 text-xs text-rose-300 flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{uploadError}</span>
              </p>
            )}
          </div>

          {/* Pricing with Live Auto-Calculated Balance */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-white/10 pt-5">
            <div>
              <label htmlFor="job-est" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Estimated Cost (₹) *
              </label>
              <input
                id="job-est"
                type="number"
                min="0"
                step="1"
                required
                disabled={jobFieldsLocked}
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                placeholder="1200"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none tabular-nums disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="job-adv" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
                Advance Jama (₹)
              </label>
              <input
                id="job-adv"
                type="number"
                min="0"
                step="1"
                disabled={jobFieldsLocked}
                value={advancePaid}
                onChange={(e) => setAdvancePaid(e.target.value)}
                placeholder="300"
                className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none tabular-nums disabled:opacity-60"
              />
            </div>
            <div className="rounded-2xl border border-violet-500/30 bg-violet-950/25 px-4 py-2.5 flex flex-col justify-center">
              <span className="text-[11px] text-violet-200">Auto Baki Paisa</span>
              <span className="font-mono text-xl font-semibold text-white tabular-nums">
                {formatINR(billingPreview.balanceAmount)}
              </span>
            </div>
          </div>
          {billingPreview.overpaidAmount > 0 && (
            <p role="alert" className="text-xs text-rose-300 flex items-center gap-1.5 -mt-3">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Advance amount, estimated cost se zyada nahi ho sakta.</span>
            </p>
          )}

          <div>
            <label htmlFor="job-notes" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
              Internal Shop Notes (Optional)
            </label>
            <input
              id="job-notes"
              type="text"
              disabled={jobFieldsLocked}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Jaise: Charger saath nahi diya hai"
              className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
            />
          </div>

          {/* Mandatory DPDP Act Consent Checkbox */}
          <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.025] p-4 text-xs sm:text-sm text-[#d4d4dc] leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              disabled={jobFieldsLocked}
              checked={dpdpConsent}
              onChange={(e) => setDpdpConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-violet-500 shrink-0"
            />
            <span>
              Customer ne apna naam/number status update ke liye dene ki permission di hai.
            </span>
          </label>

          {formError && !limitReached && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-3.5 text-sm text-rose-200"
            >
              <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            {createdJobForRetry && !selectedPhotoFile ? (
              <button
                type="button"
                onClick={onComplete}
                className="flex-1 min-h-[48px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-6 text-sm font-semibold text-white cursor-pointer"
              >
                Jobs List Par Jaayein
              </button>
            ) : (
              <AsyncProgressButton
                type="submit"
                state={saveBtnState}
                disabled={saving || (limitReached && !createdJobForRetry)}
                loadingLabel={
                  loadingPhase === 'uploading' ? 'Uploading photo...' : 'Saving Job Card...'
                }
                successLabel="Job Card Saved!"
                idleContent={
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {createdJobForRetry ? 'Sirf Photo Upload Retry Karein' : 'Job Card Save Karo'}
                    </span>
                  </>
                }
                className="flex-1 min-h-[48px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-6 text-sm font-semibold text-white cursor-pointer disabled:opacity-50"
              />
            )}
          </div>
        </form>
      </TiltCard>
    </div>
  );
};
