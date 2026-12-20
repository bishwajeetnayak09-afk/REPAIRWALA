import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  MessageCircle,
  Printer,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { JobCard, JobStatus, ShopProfile } from '../types/domain';
import { JOB_STATUS_ORDER } from '../types/domain';
import { buildWhatsAppUrl, calculateJobBilling, formatINR } from '../utils/security';
import { PrintableBillModal } from './PrintableBillModal';

interface JobDetailViewProps {
  shop: ShopProfile;
  job: JobCard;
  onBack: () => void;
  onUpdate: (
    jobId: string,
    updates: { status?: JobStatus; finalCost?: number | null; advancePaid?: number; notes?: string },
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onDelete: (jobId: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export const JobDetailView: React.FC<JobDetailViewProps> = ({
  shop,
  job,
  onBack,
  onUpdate,
  onDelete,
}) => {
  const [status, setStatus] = useState<JobStatus>(job.status);
  const [finalCost, setFinalCost] = useState<string>(
    job.finalCost !== null ? String(job.finalCost) : String(job.estimatedCost),
  );
  const [advancePaid, setAdvancePaid] = useState<string>(String(job.advancePaid));
  const [notes, setNotes] = useState<string>(job.notes);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showBillModal, setShowBillModal] = useState(false);

  // Keep form synced whenever user opens a different job card
  useEffect(() => {
    setStatus(job.status);
    setFinalCost(job.finalCost !== null ? String(job.finalCost) : String(job.estimatedCost));
    setAdvancePaid(String(job.advancePaid));
    setNotes(job.notes);
    setFeedback(null);
    setConfirmDelete(false);
    setShowBillModal(false);
  }, [job.id]);

  // Authoritative client display calculation (backend/repo recalculates again on save!)
  const liveBilling = calculateJobBilling(
    job.estimatedCost,
    Number(advancePaid) || 0,
    finalCost === '' ? null : Number(finalCost),
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    const res = await onUpdate(job.id, {
      status,
      finalCost: finalCost === '' ? null : Number(finalCost),
      advancePaid: Number(advancePaid || 0),
      notes,
    });
    setSaving(false);
    if (res.ok) {
      setFeedback({ type: 'ok', text: 'Job card update ho gaya. Balance auto-recalculated hai.' });
    } else {
      setFeedback({ type: 'err', text: res.error });
    }
  };

  const handleMarkPaid = async () => {
    const settledAmount = liveBilling.totalCost;
    setAdvancePaid(String(settledAmount));
    setStatus('Delivered');
    setSaving(true);
    const res = await onUpdate(job.id, {
      status: 'Delivered',
      finalCost: settledAmount,
      advancePaid: settledAmount,
      notes,
    });
    setSaving(false);
    if (res.ok) {
      setFeedback({ type: 'ok', text: 'Full payment received aur job Delivered mark ho gaya.' });
    } else {
      setFeedback({ type: 'err', text: res.error });
    }
  };

  const handleDeleteConfirm = async () => {
    const res = await onDelete(job.id);
    if (!res.ok) {
      setFeedback({ type: 'err', text: res.error });
    }
  };

  const effectiveShopName = shop.shopName?.trim() || 'Apni Dukaan Ka Naam';

  const activeJobSnapshot: JobCard = {
    ...job,
    status,
    finalCost: finalCost === '' ? null : Number(finalCost),
    advancePaid: Number(advancePaid || 0),
    balanceAmount: liveBilling.balanceAmount,
    notes,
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
          <a
            href={whatsappStatusUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 min-h-[42px] rounded-full bg-emerald-600/90 hover:bg-emerald-500 px-4 text-xs sm:text-sm font-semibold text-white transition whitespace-nowrap"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            <span>WhatsApp Update</span>
          </a>
          <button
            type="button"
            onClick={() => setShowBillModal(true)}
            className="inline-flex items-center gap-2 min-h-[42px] rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] px-4 text-xs sm:text-sm font-medium text-white transition cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Print Bill PDF</span>
          </button>
        </div>
      </div>

      {/* Printable Invoice / Bill Sheet */}
      <div className="rw-glass rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <p className="font-mono text-xs text-violet-300">{job.jobCode}</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
              {job.customerName}
            </h1>
            <p className="font-mono text-sm text-[#a9a9b8] mt-1">+91 {job.customerPhone}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs text-[#9b9ba8]">{effectiveShopName}</p>
            {shop.phone?.trim() && (
              <p className="font-mono text-xs text-[#8f8fa0] mt-0.5">+91 {shop.phone.trim()}</p>
            )}
            {shop.address && <p className="text-xs text-[#7d7d8c] mt-0.5">{shop.address}</p>}
            {job.deliveryDate && (
              <p className="font-mono text-xs text-[#9b9ba8] mt-1">Delivery: {job.deliveryDate}</p>
            )}
          </div>
        </div>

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
            {job.photoDataUrl && (
              <div className="pt-1">
                <p className="text-xs text-[#9b9ba8] mb-2">Attached Item Photo</p>
                <img
                  src={job.photoDataUrl}
                  alt={`${job.itemType} photo for ${job.jobCode}`}
                  className="max-h-56 rounded-2xl border border-white/10 object-cover"
                />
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
            <div className="flex items-center justify-between border-t border-white/10 pt-3">
              <span className="text-sm font-medium text-white">Baki Paisa</span>
              <span className="font-mono text-xl font-bold text-violet-200 tabular-nums">
                {formatINR(liveBilling.balanceAmount)}
              </span>
            </div>
          </div>
        </div>

        <p className="hidden print-only text-xs text-neutral-600 border-t border-neutral-300 pt-4">
          Thank you for trusting {effectiveShopName}. Track your repair status online with Job ID{' '}
          {job.jobCode} and your registered phone number.
        </p>
      </div>

      {/* Edit & Status Control Panel (hidden when printing) */}
      <form onSubmit={handleSave} className="no-print rw-glass rounded-3xl p-6 sm:p-8 space-y-5">
        <h2 className="font-display text-lg font-semibold text-white">
          Status &amp; Payment Update
        </h2>

        <div>
          <span className="block text-xs font-medium text-[#b4b4c0] mb-2">Repair Status</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {JOB_STATUS_ORDER.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={`min-h-[44px] rounded-2xl border text-xs sm:text-sm font-medium transition cursor-pointer ${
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
              value={finalCost}
              onChange={(e) => setFinalCost(e.target.value)}
              className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white focus:border-violet-400 focus:outline-none tabular-nums"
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
              value={advancePaid}
              onChange={(e) => setAdvancePaid(e.target.value)}
              className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 font-mono text-sm text-white focus:border-violet-400 focus:outline-none tabular-nums"
            />
          </div>
        </div>

        <div>
          <label htmlFor="detail-notes" className="block text-xs font-medium text-[#b4b4c0] mb-1.5">
            Notes
          </label>
          <input
            id="detail-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full min-h-[46px] rounded-2xl border border-white/15 bg-black/50 px-4 text-sm text-white focus:border-violet-400 focus:outline-none"
          />
        </div>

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

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[46px] rounded-2xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-6 text-sm font-semibold text-white transition cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Updating...' : 'Changes Save Karo'}
          </button>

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
        </div>
      </form>

      {/* DPDP Customer Data Erasure Control */}
      <div className="no-print rw-glass rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4 border-rose-500/20">
        <div>
          <h3 className="text-sm font-semibold text-white">DPDP Act: Delete Customer Data</h3>
          <p className="text-xs text-[#9b9ba8] mt-1">
            Customer request par is job card ka naam, phone aur photo permanently delete karein.
          </p>
        </div>

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-2 min-h-[42px] rounded-full border border-rose-500/35 bg-rose-950/30 hover:bg-rose-900/45 px-4 text-xs font-semibold text-rose-200 transition cursor-pointer"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Delete Customer Data</span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDeleteConfirm}
              className="min-h-[42px] rounded-full bg-rose-600 hover:bg-rose-500 px-4 text-xs font-semibold text-white transition cursor-pointer"
            >
              Confirm Permanent Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="min-h-[42px] rounded-full border border-white/15 px-4 text-xs text-[#b4b4c0] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {showBillModal && (
        <PrintableBillModal
          shop={shop}
          job={activeJobSnapshot}
          onClose={() => setShowBillModal(false)}
        />
      )}
    </div>
  );
};
