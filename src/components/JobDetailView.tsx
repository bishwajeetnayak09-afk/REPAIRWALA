import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  History,
  ImageOff,
  IndianRupee,
  Lock,
  MessageCircle,
  Printer,
  RefreshCw,
  ShieldAlert,
  Star,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import type {
  JobCard,
  JobExpense,
  JobHistoryEntry,
  JobStatus,
  ShopProfile,
} from '../types/domain';
import { JOB_STATUS_ORDER } from '../types/domain';
import {
  addJobExpense,
  deleteJobExpense,
  getJobPhotoSignedUrl,
  listJobExpenses,
  listJobHistory,
  listJobReview,
} from '../lib/repository';
import {
  buildWhatsAppUrl,
  calculateJobBilling,
  calculateJobProfit,
  CANCEL_REASON_MAX_LENGTH,
  canCancelJobStatus,
  canDeleteCustomerData,
  formatINR,
  formatIstDateTime,
  isConfirmDeletePhraseValid,
  isJobAnonymized,
  isJobLockedAfterDelivery,
  isJobOverdue,
  validateAdvanceWithinTotal,
  validateCancelReason,
  validateDeliveredPaymentAddition,
  validateJobExpenseInput,
} from '../utils/security';
import { PrintableBillModal } from './PrintableBillModal';
import { AsyncProgressButton, type ButtonProgressState } from './AsyncProgressButton';
import { HoldToConfirmDeleteButton } from './HoldToConfirmDeleteButton';

interface JobDetailViewProps {
  shop: ShopProfile;
  job: JobCard;
  onBack: () => void;
  onUpdate: (
    jobId: string,
    updates: {
      status?: JobStatus;
      finalCost?: number | null;
      advancePaid?: number;
      deliveryDate?: string | null;
      notes?: string;
    },
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onReplacePhoto: (
    jobId: string,
    file: File,
  ) => Promise<
    | { ok: true; job: JobCard; signedUrl: string | null; warning?: string }
    | { ok: false; error: string }
  >;
  onDeletePhoto: (
    jobId: string,
  ) => Promise<{ ok: true; job: JobCard } | { ok: false; error: string }>;
  onAddDeliveredPayment: (
    jobId: string,
    addAmount: number,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onCancel: (
    jobId: string,
    reason: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onDelete: (
    jobId: string,
    confirmPhrase: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export const JobDetailView: React.FC<JobDetailViewProps> = ({
  shop,
  job,
  onBack,
  onUpdate,
  onReplacePhoto,
  onDeletePhoto,
  onAddDeliveredPayment,
  onCancel,
  onDelete,
}) => {
  const [status, setStatus] = useState<JobStatus>(job.status);
  const [finalCost, setFinalCost] = useState<string>(
    job.finalCost !== null ? String(job.finalCost) : String(job.estimatedCost),
  );
  const [advancePaid, setAdvancePaid] = useState<string>(String(job.advancePaid));
  const [deliveryDate, setDeliveryDate] = useState<string>(
    /^\d{4}-\d{2}-\d{2}$/.test(job.deliveryDate) ? job.deliveryDate : '',
  );
  const [notes, setNotes] = useState<string>(job.notes);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeliveredMode, setConfirmDeliveredMode] = useState<'save' | 'paid' | null>(null);
  const [addPaymentInput, setAddPaymentInput] = useState('');
  const [addingPayment, setAddingPayment] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingData, setDeletingData] = useState(false);
  const [showBillModal, setShowBillModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancellingJob, setCancellingJob] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<JobHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [expenses, setExpenses] = useState<JobExpense[]>([]);
  const [expensesLoading, setExpensesLoading] = useState(false);
  const [expensesError, setExpensesError] = useState<string | null>(null);
  const [expenseLabel, setExpenseLabel] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseFormError, setExpenseFormError] = useState<string | null>(null);
  const [addingExpense, setAddingExpense] = useState(false);
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);
  const [customerReview, setCustomerReview] = useState<{
    rating: number;
    review_text: string | null;
    created_at: string;
  } | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewFetchError, setReviewFetchError] = useState<string | null>(null);
  const [saveBtnState, setSaveBtnState] = useState<ButtonProgressState>('idle');
  const [expenseBtnState, setExpenseBtnState] = useState<ButtonProgressState>('idle');
  const [signedPhotoUrl, setSignedPhotoUrl] = useState<string | null>(null);
  const [photoLoading, setPhotoLoading] = useState<boolean>(Boolean(job.photoPath));
  const [photoLoadError, setPhotoLoadError] = useState<string | null>(null);
  const [photoActionBusy, setPhotoActionBusy] = useState<'uploading' | 'deleting' | null>(null);
  const [photoActionError, setPhotoActionError] = useState<string | null>(null);
  const [photoActionNotice, setPhotoActionNotice] = useState<string | null>(null);
  const [confirmPhotoDelete, setConfirmPhotoDelete] = useState(false);
  const saveResetTimerRef = useRef<number | null>(null);
  const expenseResetTimerRef = useRef<number | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const photoRetryAttemptedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (saveResetTimerRef.current !== null) window.clearTimeout(saveResetTimerRef.current);
      if (expenseResetTimerRef.current !== null) window.clearTimeout(expenseResetTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    photoRetryAttemptedRef.current = false;
    setPhotoLoadError(null);
    setConfirmPhotoDelete(false);

    if (job.customerDataDeletedAt || !job.photoPath) {
      setSignedPhotoUrl(null);
      setPhotoLoading(false);
      return;
    }

    setPhotoLoading(true);
    getJobPhotoSignedUrl(job.photoPath)
      .then((res) => {
        if (!active) return;
        setPhotoLoading(false);
        if (res.ok) {
          setSignedPhotoUrl(res.signedUrl);
          setPhotoLoadError(null);
        } else {
          setSignedPhotoUrl(null);
          setPhotoLoadError(res.error);
        }
      })
      .catch(() => {
        if (!active) return;
        setPhotoLoading(false);
        setSignedPhotoUrl(null);
        setPhotoLoadError('Photo load nahi ho paya.');
      });

    return () => {
      active = false;
    };
  }, [job.id, job.photoPath, job.customerDataDeletedAt]);

  // Keep form synced whenever user opens a different job card or job status/fields update
  useEffect(() => {
    setStatus(job.status);
    setFinalCost(job.finalCost !== null ? String(job.finalCost) : String(job.estimatedCost));
    setAdvancePaid(String(job.advancePaid));
    setDeliveryDate(/^\d{4}-\d{2}-\d{2}$/.test(job.deliveryDate) ? job.deliveryDate : '');
    setNotes(job.notes);
    setConfirmDeliveredMode(null);
  }, [
    job.id,
    job.status,
    job.finalCost,
    job.estimatedCost,
    job.advancePaid,
    job.deliveryDate,
    job.notes,
  ]);

  useEffect(() => {
    setFeedback(null);
    setConfirmDeliveredMode(null);
    setAddPaymentInput('');
    setAddingPayment(false);
    setConfirmDelete(false);
    setDeleteConfirmText('');
    setDeletingData(false);
    setShowBillModal(false);
    setShowCancelModal(false);
    setCancelReason('');
    setCancelError(null);
    setCancellingJob(false);
  }, [job.id]);

  useEffect(() => {
    if (!showCancelModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cancellingJob) {
        setShowCancelModal(false);
        setCancelError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCancelModal, cancellingJob]);

  useEffect(() => {
    let active = true;
    setHistoryLoading(true);
    setHistoryError(null);

    listJobHistory(job.id, shop.id).then((res) => {
      if (!active) return;
      setHistoryLoading(false);
      if (res.ok) {
        setHistoryEntries(res.data);
      } else {
        setHistoryEntries([]);
        setHistoryError(res.error);
      }
    });

    return () => {
      active = false;
    };
  }, [job.id, shop.id, job.updatedAt]);

  useEffect(() => {
    let active = true;
    setExpensesLoading(true);
    setExpensesError(null);
    setExpenseLabel('');
    setExpenseAmount('');
    setExpenseFormError(null);
    setConfirmDeleteExpenseId(null);
    setDeletingExpenseId(null);

    listJobExpenses(job.id, shop.id).then((res) => {
      if (!active) return;
      setExpensesLoading(false);
      if (res.ok) {
        setExpenses(res.data);
      } else {
        setExpenses([]);
        setExpensesError(res.error);
      }
    });

    return () => {
      active = false;
    };
  }, [job.id, shop.id]);

  useEffect(() => {
    if (job.status !== 'Delivered') {
      setCustomerReview(null);
      setReviewLoading(false);
      setReviewFetchError(null);
      return;
    }

    let active = true;
    setReviewLoading(true);
    setReviewFetchError(null);

    listJobReview(job.id, shop.id).then((res) => {
      if (!active) return;
      setReviewLoading(false);
      if (res.ok) {
        setCustomerReview(res.data);
      } else {
        setCustomerReview(null);
        setReviewFetchError(res.error);
      }
    });

    return () => {
      active = false;
    };
  }, [job.id, shop.id, job.status]);

  const formatHistoryLabel = (entry: JobHistoryEntry): string => {
    switch (entry.event_type) {
      case 'created':
        return 'Job bana';
      case 'status_changed':
        return `Status: ${entry.old_status ?? '—'} → ${entry.new_status ?? '—'}`;
      case 'payment_updated':
        return `Payment: ${formatINR(entry.old_paid_amount ?? 0)} → ${formatINR(
          entry.new_paid_amount ?? 0,
        )}`;
      case 'amount_updated':
        return `Amount badla: ${formatINR(entry.old_final_amount ?? 0)} → ${formatINR(
          entry.new_final_amount ?? 0,
        )}`;
      case 'details_updated':
        return 'Details update hue';
      case 'customer_data_deleted':
        return 'Customer data delete hua';
      default:
        return 'Details update hue';
    }
  };

  const isDeliveredLocked = isJobLockedAfterDelivery(job.status);
  const isCancelledLocked = job.status === 'Cancelled';
  const isAnonymized = isJobAnonymized(job);
  const isReadOnlyLocked = isDeliveredLocked || isCancelledLocked || isAnonymized;
  const canEditExpenses = !isCancelledLocked && !isAnonymized;
  const profitSummary = calculateJobProfit(job.finalCost, job.estimatedCost, expenses);
  const canCancel = canCancelJobStatus(job.status) && !isAnonymized;
  const deliveredAtLabel = formatIstDateTime(job.delivered_at);
  const cancelledAtLabel = formatIstDateTime(job.cancelled_at);
  const deleteEligibility = canDeleteCustomerData(job.status, job.customerDataDeletedAt);
  const deletedDateLabel = job.customerDataDeletedAt
    ? new Date(job.customerDataDeletedAt).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '';

  // Authoritative client display calculation (backend/repo recalculates again on save!)
  const effectiveStatus = isReadOnlyLocked ? job.status : status;
  const liveBilling = calculateJobBilling(
    job.estimatedCost,
    Number(advancePaid) || 0,
    finalCost === '' ? null : Number(finalCost),
    effectiveStatus,
  );

  const overdue = isJobOverdue(job);
  const isMarkingDelivered = !isReadOnlyLocked && status === 'Delivered';
  const hasPendingBalance = liveBilling.balanceAmount > 0;

  const commitSave = async () => {
    setFeedback(null);
    const parsedFinal = finalCost === '' ? null : Number(finalCost);
    const parsedPaid = Number(advancePaid || 0);
    const capCheck = validateAdvanceWithinTotal({
      estimatedCost: job.estimatedCost,
      finalCost: parsedFinal,
      advancePaid: parsedPaid,
    });
    if (!capCheck.ok) {
      setFeedback({ type: 'err', text: capCheck.error });
      return;
    }

    setSaving(true);
    setSaveBtnState('loading');
    const res = await onUpdate(job.id, {
      status,
      finalCost: parsedFinal,
      advancePaid: parsedPaid,
      deliveryDate: deliveryDate.trim() === '' ? null : deliveryDate.trim(),
      notes,
    });
    setSaving(false);
    setConfirmDeliveredMode(null);
    if (res.ok) {
      setFeedback({ type: 'ok', text: 'Job card update ho gaya. Balance auto-recalculated hai.' });
      setSaveBtnState('success');
      if (saveResetTimerRef.current !== null) window.clearTimeout(saveResetTimerRef.current);
      saveResetTimerRef.current = window.setTimeout(() => {
        setSaveBtnState('idle');
        saveResetTimerRef.current = null;
      }, 1200);
    } else {
      setSaveBtnState('idle');
      setFeedback({ type: 'err', text: res.error });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlyLocked) {
      setFeedback({
        type: 'err',
        text: isAnonymized
          ? 'Customer data delete hone ke baad job record read-only hai — edit nahi ki ja sakti.'
          : isCancelledLocked
          ? 'Ye job cancelled hai, edit nahi ho sakta.'
          : 'Delivered job lock hai — sirf baki payment add ki ja sakti hai.',
      });
      return;
    }
    const parsedFinal = finalCost === '' ? null : Number(finalCost);
    const parsedPaid = Number(advancePaid || 0);
    const capCheck = validateAdvanceWithinTotal({
      estimatedCost: job.estimatedCost,
      finalCost: parsedFinal,
      advancePaid: parsedPaid,
    });
    if (!capCheck.ok) {
      setFeedback({ type: 'err', text: capCheck.error });
      return;
    }
    if (isMarkingDelivered && confirmDeliveredMode !== 'save') {
      setFeedback(null);
      setConfirmDeliveredMode('save');
      return;
    }
    await commitSave();
  };

  const commitMarkPaid = async () => {
    if (isReadOnlyLocked) return;
    const settledAmount = liveBilling.totalCost;
    setAdvancePaid(String(settledAmount));
    setStatus('Delivered');
    setConfirmDeliveredMode(null);
    setSaving(true);
    const res = await onUpdate(job.id, {
      status: 'Delivered',
      finalCost: settledAmount,
      advancePaid: settledAmount,
      deliveryDate: deliveryDate.trim() === '' ? null : deliveryDate.trim(),
      notes,
    });
    setSaving(false);
    if (res.ok) {
      setFeedback({ type: 'ok', text: 'Full payment received aur job Delivered mark ho gaya.' });
    } else {
      setFeedback({ type: 'err', text: res.error });
    }
  };

  const handleMarkPaid = async () => {
    if (isReadOnlyLocked) {
      setFeedback({
        type: 'err',
        text: isAnonymized
          ? 'Customer data delete hone ke baad job record read-only hai — edit nahi ki ja sakti.'
          : isCancelledLocked
          ? 'Ye job cancelled hai, edit nahi ho sakta.'
          : 'Delivered job lock hai — sirf baki payment add ki ja sakti hai.',
      });
      return;
    }
    setFeedback(null);
    setConfirmDeliveredMode('paid');
  };

  const handleAddDeliveredPayment = async () => {
    if (!isDeliveredLocked || isAnonymized) return;
    setFeedback(null);
    const check = validateDeliveredPaymentAddition({
      currentStatus: job.status,
      customerDataDeletedAt: job.customerDataDeletedAt,
      estimatedCost: job.estimatedCost,
      finalCost: job.finalCost,
      currentPaid: job.advancePaid,
      addAmount: addPaymentInput,
    });
    if (!check.ok) {
      setFeedback({ type: 'err', text: check.error });
      return;
    }
    setAddingPayment(true);
    const res = await onAddDeliveredPayment(job.id, Number(addPaymentInput));
    setAddingPayment(false);
    if (res.ok) {
      setAddPaymentInput('');
      setFeedback({
        type: 'ok',
        text:
          check.remainingBalance === 0
            ? 'Payment recorded — full balance clear ho gaya.'
            : `Payment recorded — baki balance ${formatINR(check.remainingBalance)}.`,
      });
    } else {
      setFeedback({ type: 'err', text: res.error });
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteEligibility.ok) {
      setFeedback({ type: 'err', text: deleteEligibility.error });
      return;
    }
    if (!isConfirmDeletePhraseValid(deleteConfirmText)) {
      setFeedback({ type: 'err', text: 'Customer data delete karne ke liye DELETE type karein.' });
      return;
    }
    setFeedback(null);
    setDeletingData(true);
    const res = await onDelete(job.id, deleteConfirmText);
    setDeletingData(false);
    if (res.ok) {
      setConfirmDelete(false);
      setDeleteConfirmText('');
      setFeedback({
        type: 'ok',
        text: 'Customer data deleted. Anonymised job record proof ke liye safe rakha gaya hai.',
      });
    } else {
      setFeedback({ type: 'err', text: res.error });
    }
  };

  const handleConfirmCancelJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setCancelError(null);
    const check = validateCancelReason(cancelReason);
    if (!check.ok) {
      setCancelError(check.error);
      return;
    }
    setCancellingJob(true);
    const res = await onCancel(job.id, check.value);
    setCancellingJob(false);
    if (res.ok) {
      setShowCancelModal(false);
      setCancelReason('');
      setCancelError(null);
      setFeedback({ type: 'ok', text: 'Job card cancel ho gaya.' });
    } else {
      setCancelError(res.error);
    }
  };

  const refreshExpensesFromServer = async () => {
    const res = await listJobExpenses(job.id, shop.id);
    if (res.ok) {
      setExpenses(res.data);
      setExpensesError(null);
    } else {
      setExpensesError(res.error);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditExpenses) return;
    setExpenseFormError(null);
    const check = validateJobExpenseInput(expenseLabel, expenseAmount);
    if (!check.ok) {
      setExpenseFormError(check.error);
      return;
    }
    setAddingExpense(true);
    setExpenseBtnState('loading');
    const res = await addJobExpense(job.id, shop.id, check.label, check.amount);
    setAddingExpense(false);
    if (!res.ok) {
      setExpenseBtnState('idle');
      setExpenseFormError(res.error);
      return;
    }
    setExpenseLabel('');
    setExpenseAmount('');
    setExpenseBtnState('success');
    if (expenseResetTimerRef.current !== null) window.clearTimeout(expenseResetTimerRef.current);
    expenseResetTimerRef.current = window.setTimeout(() => {
      setExpenseBtnState('idle');
      expenseResetTimerRef.current = null;
    }, 1100);
    await refreshExpensesFromServer();
  };

  const handleConfirmDeleteExpense = async (expenseId: string) => {
    if (!canEditExpenses) return;
    setExpenseFormError(null);
    setDeletingExpenseId(expenseId);
    const res = await deleteJobExpense(expenseId, shop.id);
    setDeletingExpenseId(null);
    if (!res.ok) {
      setExpenseFormError(res.error);
      return;
    }
    setConfirmDeleteExpenseId(null);
    await refreshExpensesFromServer();
  };

  const effectiveShopName = shop.shopName?.trim() || 'Apni Dukaan Ka Naam';

  const activeJobSnapshot: JobCard = {
    ...job,
    status: isReadOnlyLocked ? job.status : status,
    finalCost: isReadOnlyLocked ? job.finalCost : finalCost === '' ? null : Number(finalCost),
    advancePaid: isReadOnlyLocked ? job.advancePaid : Number(advancePaid || 0),
    balanceAmount: isReadOnlyLocked ? job.balanceAmount : liveBilling.balanceAmount,
    notes: isReadOnlyLocked ? job.notes : notes,
  };

  const whatsappStatusUrl = buildWhatsAppUrl(activeJobSnapshot, effectiveShopName, 'status');

  return (
    <div className="max-w-4xl space-y-6">
      {/* Action Header (hidden when printing Bill PDF) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-[#b4b4c0] hover:text-white transition min-h-[40px] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Jobs</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isAnonymized && whatsappStatusUrl && (
            <a
              href={whatsappStatusUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 min-h-[42px] rounded-full bg-emerald-600/90 hover:bg-emerald-500 px-4 text-xs sm:text-sm font-semibold text-white transition whitespace-nowrap"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>WhatsApp Update</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => setShowBillModal(true)}
            className="inline-flex items-center gap-2 min-h-[42px] rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] px-4 text-xs sm:text-sm font-medium text-white transition cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Generate Bill</span>
          </button>
        </div>
      </div>

      {/* Printable Invoice / Bill Sheet */}
      <div
        className={`rw-glass rounded-3xl p-6 sm:p-8 space-y-6 ${
          overdue ? 'border border-rose-500/45 shadow-[0_0_24px_-8px_rgba(244,63,94,0.35)]' : ''
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-xs text-violet-300">{job.jobCode}</p>
              {job.serialNo ? (
                <span className="font-mono text-[11px] text-[#8f8fa0]">
                  · Ref #{job.serialNo}
                </span>
              ) : null}
              {overdue && (
                <span className="rounded-full border border-rose-400/45 bg-rose-950/45 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-200">
                  Overdue
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
              {isAnonymized ? 'Customer data deleted' : job.customerName}
            </h1>
            {isAnonymized ? (
              <p className="font-mono text-xs text-amber-200/90 mt-1">
                {deletedDateLabel
                  ? `Personal data removed on ${deletedDateLabel}`
                  : 'Personal data removed'}
              </p>
            ) : (
              <p className="font-mono text-sm text-[#a9a9b8] mt-1">+91 {job.customerPhone}</p>
            )}
          </div>
          <div className="sm:text-right">
            <p className="text-xs text-[#9b9ba8]">{effectiveShopName}</p>
            {shop.phone?.trim() && (
              <p className="font-mono text-xs text-[#8f8fa0] mt-0.5">+91 {shop.phone.trim()}</p>
            )}
            {shop.address && <p className="text-xs text-[#7d7d8c] mt-0.5">{shop.address}</p>}
            {job.deliveryDate && (
              <p
                className={`font-mono text-xs mt-1 ${
                  overdue ? 'text-rose-300 font-semibold' : 'text-[#9b9ba8]'
                }`}
              >
                Delivery: {job.deliveryDate}
                {overdue ? ' (Overdue)' : ''}
              </p>
            )}
            {deliveredAtLabel && (
              <p className="font-mono text-xs text-emerald-300 mt-1">
                Delivered on {deliveredAtLabel} (IST)
              </p>
            )}
          </div>
        </div>

        {cancelledAtLabel && (
          <div
            role="status"
            className="no-print rounded-2xl border border-rose-500/35 bg-rose-950/25 p-4 text-xs sm:text-sm space-y-1"
          >
            <p className="font-mono text-rose-200 font-semibold">
              Cancelled on {cancelledAtLabel} (IST)
            </p>
            {job.cancel_reason && (
              <p className="text-rose-100/90 leading-relaxed">{job.cancel_reason}</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-7 space-y-4">
            <div>
              <p className="text-xs text-[#9b9ba8]">Item &amp; Model</p>
              <p className="text-base font-medium text-white mt-0.5">
                {job.itemType}
                {job.itemModel ? ` · ${job.itemModel}` : ''}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#9b9ba8]">Reported Problem</p>
              <p className="text-sm text-[#d4d4dc] mt-0.5 leading-relaxed">{job.problem}</p>
            </div>
            {!isAnonymized && (job.photoPath || !isReadOnlyLocked) && (
              <div className="pt-1 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#9b9ba8]">Attached Item Photo</p>
                  {!isReadOnlyLocked && (
                    <div className="no-print flex flex-wrap items-center gap-2">
                      <input
                        ref={photoInputRef}
                        type="file"
                        disabled={photoActionBusy !== null}
                        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setPhotoActionError(null);
                          setPhotoActionNotice(null);
                          setConfirmPhotoDelete(false);
                          setPhotoActionBusy('uploading');
                          const res = await onReplacePhoto(job.id, file);
                          setPhotoActionBusy(null);
                          if (!res.ok) {
                            setPhotoActionError(res.error);
                            return;
                          }
                          if (res.signedUrl) {
                            setSignedPhotoUrl(res.signedUrl);
                            setPhotoLoadError(null);
                            photoRetryAttemptedRef.current = false;
                          }
                          setPhotoActionNotice(res.warning ?? 'Photo save ho gaya.');
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={photoActionBusy !== null}
                        onClick={() => photoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 min-h-[34px] rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] px-3 text-xs font-medium text-[#d4d4dc] transition cursor-pointer disabled:opacity-50"
                      >
                        {job.photoPath ? (
                          <Camera className="h-3.5 w-3.5 text-violet-300" aria-hidden="true" />
                        ) : (
                          <UploadCloud className="h-3.5 w-3.5 text-violet-300" aria-hidden="true" />
                        )}
                        <span>
                          {photoActionBusy === 'uploading'
                            ? 'Uploading photo...'
                            : job.photoPath
                            ? 'Photo Change Karein'
                            : 'Photo Upload Karein'}
                        </span>
                      </button>

                      {job.photoPath && !confirmPhotoDelete && (
                        <button
                          type="button"
                          disabled={photoActionBusy !== null}
                          onClick={() => {
                            setPhotoActionError(null);
                            setPhotoActionNotice(null);
                            setConfirmPhotoDelete(true);
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[34px] rounded-xl border border-rose-500/30 bg-rose-950/25 hover:bg-rose-950/45 px-3 text-xs font-medium text-rose-200 transition cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Photo Hatayein</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {!isReadOnlyLocked && confirmPhotoDelete && job.photoPath && (
                  <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-950/30 px-3 py-2 text-xs text-rose-100">
                    <span>Pakka ye photo delete karna hai?</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={photoActionBusy !== null}
                        onClick={async () => {
                          setPhotoActionError(null);
                          setPhotoActionNotice(null);
                          setPhotoActionBusy('deleting');
                          const res = await onDeletePhoto(job.id);
                          setPhotoActionBusy(null);
                          if (!res.ok) {
                            setPhotoActionError(res.error);
                            return;
                          }
                          setConfirmPhotoDelete(false);
                          setSignedPhotoUrl(null);
                          setPhotoLoadError(null);
                          setPhotoActionNotice('Photo delete ho gaya.');
                        }}
                        className="min-h-[30px] rounded-lg bg-rose-600 hover:bg-rose-500 px-3 font-semibold text-white cursor-pointer disabled:opacity-50"
                      >
                        {photoActionBusy === 'deleting' ? 'Deleting...' : 'Haan, Delete'}
                      </button>
                      <button
                        type="button"
                        disabled={photoActionBusy !== null}
                        onClick={() => setConfirmPhotoDelete(false)}
                        className="min-h-[30px] rounded-lg border border-white/15 px-2.5 text-[#d4d4dc] hover:bg-white/10 cursor-pointer disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {job.photoPath ? (
                  photoLoading ? (
                    <div className="h-44 w-full max-w-xs rounded-2xl border border-white/10 bg-white/[0.03] flex items-center justify-center text-xs text-[#9b9ba8]">
                      Photo load ho raha hai...
                    </div>
                  ) : photoLoadError || !signedPhotoUrl ? (
                    <div className="rounded-2xl border border-white/10 bg-black/40 p-4 flex items-center justify-between gap-3 max-w-sm">
                      <div className="flex items-center gap-2.5 text-xs text-[#9b9ba8]">
                        <ImageOff className="h-4 w-4 text-[#7d7d8c] shrink-0" aria-hidden="true" />
                        <span>{photoLoadError || 'Photo load nahi ho paya.'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!job.photoPath) return;
                          setPhotoLoading(true);
                          setPhotoLoadError(null);
                          const res = await getJobPhotoSignedUrl(job.photoPath, {
                            forceRefresh: true,
                          });
                          setPhotoLoading(false);
                          if (res.ok) {
                            setSignedPhotoUrl(res.signedUrl);
                          } else {
                            setSignedPhotoUrl(null);
                            setPhotoLoadError(res.error);
                          }
                        }}
                        className="no-print inline-flex items-center gap-1 min-h-[32px] rounded-lg border border-white/15 px-2.5 text-xs text-[#d4d4dc] hover:bg-white/10 cursor-pointer shrink-0"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    </div>
                  ) : (
                    <img
                      src={signedPhotoUrl}
                      alt={`${job.itemType} photo for ${job.jobCode}`}
                      onError={async () => {
                        if (!photoRetryAttemptedRef.current && job.photoPath) {
                          photoRetryAttemptedRef.current = true;
                          setPhotoLoading(true);
                          const refreshed = await getJobPhotoSignedUrl(job.photoPath, {
                            forceRefresh: true,
                          });
                          setPhotoLoading(false);
                          if (refreshed.ok && refreshed.signedUrl !== signedPhotoUrl) {
                            setSignedPhotoUrl(refreshed.signedUrl);
                            setPhotoLoadError(null);
                            return;
                          }
                        }
                        setSignedPhotoUrl(null);
                        setPhotoLoadError('Photo load nahi ho paya.');
                      }}
                      className="max-h-56 rounded-2xl border border-white/10 object-cover"
                    />
                  )
                ) : (
                  <p className="text-xs text-[#7d7d8c]">Abhi koi photo attach nahi hai.</p>
                )}

                {photoActionError && (
                  <p role="alert" className="no-print text-xs text-rose-300 flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{photoActionError}</span>
                  </p>
                )}
                {photoActionNotice && (
                  <p role="status" className="no-print text-xs text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{photoActionNotice}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="md:col-span-5 rounded-2xl border border-white/10 bg-black/35 p-5 space-y-3 h-fit">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9b9ba8]">Status</span>
              <span className="font-semibold text-white">
                {status === 'Ready' ? 'Kaam Ready Hai' : status}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9b9ba8]">Estimated</span>
              <span className="font-mono text-[#d4d4dc] tabular-nums">
                {formatINR(job.estimatedCost)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9b9ba8]">Final Bill</span>
              <span className="font-mono text-white font-medium tabular-nums">
                {formatINR(liveBilling.totalCost)}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9b9ba8]">Advance / Paid</span>
              <span className="font-mono text-emerald-300 tabular-nums">
                {formatINR(liveBilling.advancePaid)}
              </span>
            </div>
            {!isCancelledLocked && (
              <div className="flex items-center justify-between border-t border-white/10 pt-3">
                <span className="text-sm font-medium text-white">Baki Paisa</span>
                <span className="font-mono text-xl font-bold text-violet-200 tabular-nums">
                  {formatINR(liveBilling.balanceAmount)}
                </span>
              </div>
            )}
          </div>
        </div>

        <p className="hidden print-only text-xs text-neutral-600 border-t border-neutral-300 pt-4">
          Thank you for trusting {effectiveShopName}. Track your repair status online with Job ID{' '}
          {job.jobCode}
          {isAnonymized ? '.' : ' and your registered phone number.'}
        </p>
      </div>

      {/* Edit & Status Control Panel (hidden when printing) */}
      <form onSubmit={handleSave} className="no-print rw-glass rounded-3xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-white">
            Status &amp; Payment Update
          </h2>
          {isReadOnlyLocked && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-950/35 px-3 py-1 text-xs font-semibold text-amber-200">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isAnonymized
                  ? 'Read-Only · Locked'
                  : isCancelledLocked
                  ? 'Cancelled · Locked'
                  : 'Delivered · Locked'}
              </span>
            </span>
          )}
        </div>

        {isReadOnlyLocked && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-amber-400/35 bg-amber-950/25 p-3.5 text-xs sm:text-sm text-amber-100"
          >
            <Lock className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" aria-hidden="true" />
            <span>
              {isAnonymized
                ? 'Customer data delete hone ke baad poora job record read-only hai. Koi bhi field ab edit nahi ki ja sakti.'
                : isCancelledLocked
                ? 'Ye job cancelled hai, edit nahi ho sakta.'
                : job.balanceAmount > 0
                ? 'Job Delivered ho chuka hai. Status, final cost aur repair details locked hain — sirf baki pending payment niche Add Payment se record ki ja sakti hai.'
                : 'Job Delivered ho chuka hai aur full payment clear hai. Ab koi bhi field edit nahi ki ja sakti.'}
            </span>
          </div>
        )}

        <div>
          <span className="block text-xs font-medium text-[#b4b4c0] mb-2">Repair Status</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {JOB_STATUS_ORDER.map((s) => (
              <button
                key={s}
                type="button"
                disabled={isReadOnlyLocked}
                onClick={() => {
                  setStatus(s);
                  setConfirmDeliveredMode(null);
                }}
                className={`min-h-[44px] rounded-2xl border text-xs sm:text-sm font-medium transition ${
                  isReadOnlyLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                } ${
                  status === s
                    ? 'border-violet-400 bg-violet-600/25 text-white'
                    : 'border-white/10 bg-white/[0.03] text-[#a1a1b0] hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {s === 'Ready' ? 'Ready (Taiyar)' : s}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="detail-final" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
              Final Cost (₹)
            </label>
            <input
              id="detail-final"
              type="number"
              min="0"
              step="1"
              disabled={isReadOnlyLocked}
              value={finalCost}
              onChange={(e) => {
                setFinalCost(e.target.value);
                setConfirmDeliveredMode(null);
              }}
              className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white focus:border-violet-400 focus:outline-none tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>
          <div>
            <label htmlFor="detail-adv" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
              Total Jama / Advance Paid (₹)
            </label>
            <input
              id="detail-adv"
              type="number"
              min="0"
              step="1"
              disabled={isReadOnlyLocked}
              value={advancePaid}
              onChange={(e) => {
                setAdvancePaid(e.target.value);
                setConfirmDeliveredMode(null);
              }}
              className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white focus:border-violet-400 focus:outline-none tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="detail-delivery-date"
            className="block text-xs font-medium text-[#b4b4c0] mb-1.5"
          >
            Delivery Date
          </label>
          <input
            id="detail-delivery-date"
            type="date"
            disabled={isReadOnlyLocked}
            value={deliveryDate}
            onChange={(e) => setDeliveryDate(e.target.value)}
            className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white focus:border-violet-400 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>

        <div>
          <label htmlFor="detail-notes" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
            Notes
          </label>
          <input
            id="detail-notes"
            type="text"
            disabled={isReadOnlyLocked}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white focus:border-violet-400 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>

        {/* Add Payment option ONLY for Delivered jobs with pending balance (not anonymised) */}
        {isDeliveredLocked && !isAnonymized && job.balanceAmount > 0 && (
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs sm:text-sm font-semibold text-emerald-200">
                Add Payment (Remaining Balance: {formatINR(job.balanceAmount)})
              </p>
              <button
                type="button"
                onClick={() => setAddPaymentInput(String(job.balanceAmount))}
                className="text-xs font-mono text-emerald-300 hover:text-emerald-200 underline cursor-pointer"
              >
                Fill full {formatINR(job.balanceAmount)}
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <label htmlFor="delivered-add-payment" className="sr-only">
                Add remaining payment amount
              </label>
              <input
                id="delivered-add-payment"
                type="number"
                min="1"
                max={job.balanceAmount}
                step="1"
                value={addPaymentInput}
                onChange={(e) => setAddPaymentInput(e.target.value)}
                placeholder={`Amount (max ₹${job.balanceAmount})`}
                className="flex-1 min-h-[44px] rounded-2xl border border-emerald-400/35 bg-black/50 px-4 font-mono text-sm text-white focus:border-emerald-400 focus:outline-none tabular-nums"
              />
              <button
                type="button"
                disabled={addingPayment}
                onClick={handleAddDeliveredPayment}
                className="min-h-[44px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 px-5 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {addingPayment ? 'Saving...' : 'Add Payment'}
              </button>
            </div>
          </div>
        )}

        {/* Always confirm before marking a job Delivered (with extra warning if balance is pending) */}
        {(isMarkingDelivered || confirmDeliveredMode !== null) && !isReadOnlyLocked && (
          <div
            role="alert"
            className="rounded-2xl border border-amber-400/40 bg-amber-950/30 p-3.5 text-xs sm:text-sm text-amber-100 space-y-2.5"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" aria-hidden="true" />
              <span>
                {confirmDeliveredMode === 'paid' ? (
                  <>
                    Confirm karein: Full payment{' '}
                    <strong className="font-mono text-white">
                      {formatINR(liveBilling.totalCost)}
                    </strong>{' '}
                    receive karke job ko <strong>Delivered</strong> mark karein? Iske baad status aur
                    amounts lock ho jayenge.
                  </>
                ) : hasPendingBalance ? (
                  <>
                    Warning: Is job par abhi{' '}
                    <strong className="font-mono text-white">
                      {formatINR(liveBilling.balanceAmount)}
                    </strong>{' '}
                    baki paisa pending hai. Delivered mark hone par status aur final cost lock ho
                    jayenge (baad me sirf remaining payment add ki ja sakegi).
                  </>
                ) : (
                  <>
                    Confirm karein: Job ko <strong>Delivered</strong> mark karein? Delivered mark
                    hone par status, final cost aur repair details lock ho jayenge.
                  </>
                )}
              </span>
            </div>
            {confirmDeliveredMode !== null && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={confirmDeliveredMode === 'paid' ? commitMarkPaid : commitSave}
                  className="min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 px-4 text-xs font-semibold text-black transition cursor-pointer disabled:opacity-50"
                >
                  {saving
                    ? 'Saving...'
                    : confirmDeliveredMode === 'paid'
                    ? 'Yes, Full Paid & Deliver'
                    : hasPendingBalance
                    ? 'Yes, Mark Delivered (Balance Pending)'
                    : 'Yes, Mark Delivered'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmDeliveredMode(null)}
                  className="min-h-[40px] rounded-xl border border-white/15 px-4 text-xs text-[#d4d4dc] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-2xl border p-3.5 text-sm ${
              feedback.type === 'ok'
                ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-200'
                : 'border-rose-500/35 bg-rose-950/35 text-rose-200'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {!isReadOnlyLocked && (
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <AsyncProgressButton
              type="submit"
              state={saveBtnState}
              disabled={saving}
              loadingLabel="Updating..."
              successLabel="Saved!"
              idleContent={<span>Changes Save Karo</span>}
              className="min-h-[46px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-6 text-sm font-semibold text-white cursor-pointer disabled:opacity-50"
            />

            {liveBilling.balanceAmount > 0 && (
              <button
                type="button"
                onClick={handleMarkPaid}
                disabled={saving}
                className="min-h-[46px] rounded-2xl border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/35 px-5 text-sm font-medium text-emerald-200 transition cursor-pointer"
              >
                Full Paid &amp; Delivered
              </button>
            )}

            {canCancel && (
              <button
                type="button"
                onClick={() => {
                  setCancelReason('');
                  setCancelError(null);
                  setShowCancelModal(true);
                }}
                disabled={saving || cancellingJob}
                className="inline-flex items-center gap-1.5 min-h-[46px] rounded-2xl border border-rose-500/35 bg-rose-950/30 hover:bg-rose-900/45 px-5 text-sm font-medium text-rose-200 transition cursor-pointer disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" aria-hidden="true" />
                <span>Cancel Job</span>
              </button>
            )}
          </div>
        )}
      </form>

      {/* DPDP Customer Data Erasure Control (only allowed when Delivered or Cancelled) */}
      <div className="no-print rw-glass rounded-3xl p-6 space-y-4 border-rose-500/20">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-white">DPDP Act: Delete Customer Data</h3>
            <p className="text-xs text-[#9b9ba8] mt-1">
              {isAnonymized
                ? 'Customer ka naam, phone aur photo permanently remove ho chuka hai. Anonymised job record proof ke liye safe hai.'
                : deleteEligibility.ok
                ? 'Customer request par sirf naam, phone aur photo permanently delete karein (Job ID, device, status aur bill record proof ke liye safe rahega).'
                : 'Customer data sirf Delivered ya Cancelled job par hi delete kiya ja sakta hai.'}
            </p>
          </div>

          {isAnonymized ? (
            <span className="inline-flex items-center gap-2 min-h-[40px] rounded-full border border-amber-400/35 bg-amber-950/35 px-4 text-xs font-semibold text-amber-200">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>
                Customer data deleted{deletedDateLabel ? ` (${deletedDateLabel})` : ''}
              </span>
            </span>
          ) : !deleteEligibility.ok ? (
            <button
              type="button"
              disabled
              className="inline-flex items-center gap-2 min-h-[42px] rounded-full border border-white/10 bg-white/[0.03] px-4 text-xs font-semibold text-[#7d7d8c] opacity-60 cursor-not-allowed"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Delete Customer Data</span>
            </button>
          ) : !confirmDelete ? (
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(true);
                setDeleteConfirmText('');
              }}
              className="inline-flex items-center gap-2 min-h-[42px] rounded-full border border-rose-500/35 bg-rose-950/30 hover:bg-rose-900/45 px-4 text-xs font-semibold text-rose-200 transition cursor-pointer"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Delete Customer Data</span>
            </button>
          ) : null}
        </div>

        {!isAnonymized && deleteEligibility.ok && confirmDelete && (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-950/25 p-4 space-y-3">
            <p className="text-xs text-rose-100 leading-relaxed">
              Confirm karne ke liye niche <strong className="font-mono text-white">DELETE</strong>{' '}
              type karein. Sirf customer naam, phone aur photo delete honge; {job.jobCode} ka job
              proof record bana rahega.
            </p>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <label htmlFor="dpdp-delete-confirm-input" className="sr-only">
                Type DELETE to confirm deleting customer data
              </label>
              <input
                id="dpdp-delete-confirm-input"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="Type DELETE"
                autoComplete="off"
                className="min-h-[42px] flex-1 rounded-2xl border border-rose-400/40 bg-black/50 px-4 font-mono text-xs sm:text-sm text-white placeholder:text-[#6e6e7d] focus:border-rose-400 focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!isConfirmDeletePhraseValid(deleteConfirmText) || deletingData}
                  onClick={handleDeleteConfirm}
                  className="min-h-[42px] rounded-full bg-rose-600 hover:bg-rose-500 px-4 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {deletingData ? 'Deleting...' : 'Confirm Permanent Delete'}
                </button>
                <button
                  type="button"
                  disabled={deletingData}
                  onClick={() => {
                    setConfirmDelete(false);
                    setDeleteConfirmText('');
                  }}
                  className="min-h-[42px] rounded-full border border-white/15 px-4 text-xs text-[#b4b4c0] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Owner-Only Customer Review (Delivered jobs only, above Kharcha aur Profit) */}
      {job.status === 'Delivered' && (
        <section
          aria-labelledby="customer-review-heading"
          className="no-print rw-glass rounded-3xl p-6 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
            <h3 id="customer-review-heading" className="text-sm font-semibold text-white">
              Customer Review
            </h3>
          </div>

          {reviewLoading ? (
            <p className="text-xs text-[#9b9ba8]">Review load ho raha hai...</p>
          ) : reviewFetchError ? (
            <p role="alert" className="text-xs text-rose-300">
              {reviewFetchError}
            </p>
          ) : !customerReview ? (
            <p className="text-xs text-[#9b9ba8]">Abhi review nahi aaya.</p>
          ) : (
            <div className="space-y-2">
              <div
                className="flex items-center gap-1"
                aria-label={`Rated ${customerReview.rating} out of 5 stars`}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    className={`h-4 w-4 ${
                      n <= customerReview.rating
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-[#5e5e6c]'
                    }`}
                    aria-hidden="true"
                  />
                ))}
                <span className="ml-1.5 font-mono text-xs text-[#b4b4c0]">
                  {customerReview.rating}/5
                </span>
              </div>
              {customerReview.review_text && (
                <p className="text-sm text-[#e4e4ec] leading-relaxed">
                  {customerReview.review_text}
                </p>
              )}
              {formatIstDateTime(customerReview.created_at) && (
                <p className="font-mono text-[11px] text-[#8f8fa0]">
                  {formatIstDateTime(customerReview.created_at)} (IST)
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Kharcha aur Profit (Owner-Only — never shown on customer tracking or printed bill) */}
      <section aria-labelledby="job-profit-heading" className="no-print rw-glass rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <IndianRupee className="h-4 w-4 text-violet-300 shrink-0" aria-hidden="true" />
          <h3 id="job-profit-heading" className="text-sm font-semibold text-white">
            Kharcha aur Profit
          </h3>
        </div>

        {/* Summary Lines */}
        <div className="rounded-2xl border border-white/10 bg-black/35 p-4 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#9b9ba8]">
              {profitSummary.isEstimate ? 'Andazi Amount' : 'Final Amount'}
            </span>
            <span className="font-mono text-white tabular-nums">
              {formatINR(profitSummary.base)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#9b9ba8]">Total Kharcha</span>
            <span className="font-mono text-[#d4d4dc] tabular-nums">
              {formatINR(profitSummary.totalExpense)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-2">
            <span className="font-medium text-white">Profit</span>
            <span
              className={`font-mono text-lg font-bold tabular-nums ${
                profitSummary.profit >= 0 ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {formatINR(profitSummary.profit)}
            </span>
          </div>
        </div>

        {/* Expense List */}
        {expensesLoading ? (
          <p className="text-xs text-[#9b9ba8]">Kharcha load ho raha hai...</p>
        ) : expensesError ? (
          <p role="alert" className="text-xs text-rose-300">
            {expensesError}
          </p>
        ) : expenses.length === 0 ? (
          <p className="text-xs text-[#9b9ba8]">Abhi koi kharcha add nahi hua hai.</p>
        ) : (
          <ul className="divide-y divide-white/[0.07] rounded-2xl border border-white/10 bg-black/25 overflow-hidden">
            {expenses.map((exp) => (
              <li
                key={exp.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <span className="text-sm text-[#e4e4ec] break-words min-w-0 flex-1">
                  {exp.label}
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-sm font-medium text-white tabular-nums">
                    {formatINR(exp.amount)}
                  </span>
                  {canEditExpenses &&
                    (confirmDeleteExpenseId === exp.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingExpenseId === exp.id}
                          onClick={() => handleConfirmDeleteExpense(exp.id)}
                          className="min-h-[34px] rounded-xl bg-rose-600 hover:bg-rose-500 px-2.5 text-[11px] font-semibold text-white transition cursor-pointer disabled:opacity-50"
                        >
                          {deletingExpenseId === exp.id ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingExpenseId === exp.id}
                          onClick={() => setConfirmDeleteExpenseId(null)}
                          className="min-h-[34px] rounded-xl border border-white/15 px-2.5 text-[11px] text-[#b4b4c0] hover:text-white cursor-pointer disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <HoldToConfirmDeleteButton
                        label={exp.label}
                        holdMs={800}
                        disabled={deletingExpenseId === exp.id}
                        onConfirm={() => {
                          setExpenseFormError(null);
                          void handleConfirmDeleteExpense(exp.id);
                        }}
                        onKeyboardConfirmRequest={() => {
                          setExpenseFormError(null);
                          setConfirmDeleteExpenseId(exp.id);
                        }}
                      />
                    ))}
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Add Expense Form (hidden for Cancelled and anonymised jobs; visible for Delivered) */}
        {canEditExpenses && (
          <form onSubmit={handleAddExpense} noValidate className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
                <label htmlFor="expense-label-input" className="sr-only">
                  Kharcha label
                </label>
                <input
                  id="expense-label-input"
                  type="text"
                  disabled={addingExpense}
                  value={expenseLabel}
                  onChange={(e) => {
                    setExpenseLabel(e.target.value);
                    if (expenseFormError) setExpenseFormError(null);
                  }}
                  placeholder="Kharcha ka naam (jaise: Screen, Coil, Bearing)"
                  className="w-full min-h-[44px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none disabled:opacity-60"
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="expense-amount-input" className="sr-only">
                  Kharcha amount (₹)
                </label>
                <input
                  id="expense-amount-input"
                  type="number"
                  step="any"
                  disabled={addingExpense}
                  value={expenseAmount}
                  onChange={(e) => {
                    setExpenseAmount(e.target.value);
                    if (expenseFormError) setExpenseFormError(null);
                  }}
                  placeholder="Amount (₹)"
                  className="w-full min-h-[44px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white placeholder:text-[#6e6e7d] focus:border-violet-400 focus:outline-none tabular-nums disabled:opacity-60"
                />
              </div>
              <div className="sm:col-span-3">
                <AsyncProgressButton
                  type="submit"
                  state={expenseBtnState}
                  disabled={addingExpense}
                  loadingLabel="Adding..."
                  successLabel="Added!"
                  idleContent={<span>Kharcha Add Karo</span>}
                  className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-4 text-xs sm:text-sm font-semibold text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
                />
              </div>
            </div>

            {expenseFormError && (
              <p role="alert" className="flex items-center gap-2 text-xs text-rose-300">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{expenseFormError}</span>
              </p>
            )}
          </form>
        )}
      </section>

      {/* Job History Timeline (Owner Read-Only — shown for Delivered, Cancelled, and anonymised jobs too) */}
      <section aria-labelledby="job-history-heading" className="no-print rw-glass rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-violet-300 shrink-0" aria-hidden="true" />
          <h3 id="job-history-heading" className="text-sm font-semibold text-white">
            Job History
          </h3>
        </div>

        {historyLoading ? (
          <p className="text-xs text-[#9b9ba8]">History load ho rahi hai...</p>
        ) : historyError ? (
          <p role="alert" className="text-xs text-rose-300">
            {historyError}
          </p>
        ) : historyEntries.length === 0 ? (
          <p className="text-xs text-[#9b9ba8]">Abhi koi history nahi hai.</p>
        ) : (
          <ol className="relative border-l border-white/10 ml-2 space-y-4">
            {historyEntries.map((entry) => {
              const istTime = formatIstDateTime(entry.created_at);
              return (
                <li key={entry.id} className="pl-5 relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-violet-400 ring-4 ring-[#0b0b12]"
                  />
                  <p className="text-sm font-medium text-white leading-snug">
                    {formatHistoryLabel(entry)}
                  </p>
                  {istTime && (
                    <p className="font-mono text-[11px] text-[#8f8fa0] mt-0.5">
                      {istTime} (IST)
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {showBillModal && (
        <PrintableBillModal
          shop={shop}
          job={activeJobSnapshot}
          onClose={() => setShowBillModal(false)}
        />
      )}

      {showCancelModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-job-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget && !cancellingJob) {
                setShowCancelModal(false);
                setCancelError(null);
              }
            }}
          >
            <form
              onSubmit={handleConfirmCancelJob}
              className="w-full max-w-md rounded-3xl border border-white/15 bg-[#0b0b12]/95 p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="cancel-job-modal-title"
                    className="font-display text-xl font-bold text-white"
                  >
                    Cancel Job Card
                  </h2>
                  <p className="font-mono text-xs text-violet-300 mt-1">{job.jobCode}</p>
                </div>
                <button
                  type="button"
                  aria-label="Close cancel modal"
                  disabled={cancellingJob}
                  onClick={() => {
                    setShowCancelModal(false);
                    setCancelError(null);
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/10 text-[#b4b4c0] hover:text-white transition cursor-pointer disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <p className="text-xs sm:text-sm text-[#b4b4c0] leading-relaxed">
                Confirm karne se pehle cancel reason likhna zaroori hai (3–500 characters).
              </p>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="cancel-job-reason"
                    className="text-xs font-medium text-[#d4d4dc]"
                  >
                    Cancel Reason *
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      cancelReason.trim().length > CANCEL_REASON_MAX_LENGTH
                        ? 'text-rose-300'
                        : 'text-[#8f8fa0]'
                    }`}
                  >
                    {cancelReason.trim().length}/{CANCEL_REASON_MAX_LENGTH}
                  </span>
                </div>
                <textarea
                  id="cancel-job-reason"
                  rows={4}
                  autoFocus
                  disabled={cancellingJob}
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    if (cancelError) setCancelError(null);
                  }}
                  placeholder="Jaise: Customer ne repair cancel kar diya, part unavailable..."
                  className="w-full rounded-2xl border border-white/15 bg-black/50 p-3.5 text-sm text-white placeholder:text-[#6e6e7d] focus:border-rose-400 focus:outline-none disabled:opacity-60"
                />
              </div>

              {cancelError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-2xl border border-rose-500/35 bg-rose-950/35 p-3 text-xs sm:text-sm text-rose-200"
                >
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{cancelError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={cancellingJob}
                  onClick={() => {
                    setShowCancelModal(false);
                    setCancelError(null);
                  }}
                  className="min-h-[42px] rounded-2xl border border-white/15 px-4 text-xs sm:text-sm text-[#d4d4dc] hover:text-white hover:bg-white/[0.06] transition cursor-pointer disabled:opacity-50"
                >
                  Wapas Jao
                </button>
                <button
                  type="submit"
                  disabled={cancellingJob}
                  className="min-h-[42px] rounded-2xl bg-rose-600 hover:bg-rose-500 px-5 text-xs sm:text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
                >
                  {cancellingJob ? 'Cancelling...' : 'Confirm Cancel'}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}
    </div>
  );
};

