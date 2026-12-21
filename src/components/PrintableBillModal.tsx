import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import type { JobCard, ShopProfile } from '../types/domain';
import { calculateJobBilling, formatINR, isJobAnonymized } from '../utils/security';
import { LogoMark } from './LogoMark';
import { ShopLogoImage, type ShopLogoLoadStatus } from './ShopLogoImage';

function getShopInitials(shopName: string): string {
  const words = shopName
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ''))
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return 'RW';
}

interface PrintableBillModalProps {
  shop: ShopProfile;
  job: JobCard;
  onClose: () => void;
}

function formatBillDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const PrintableBillModal: React.FC<PrintableBillModalProps> = ({
  shop,
  job,
  onClose,
}) => {
  // Always recalculate billing from source fields (never hardcode or trust stored balance)
  const billing = calculateJobBilling(job.estimatedCost, job.advancePaid, job.finalCost, job.status);
  const anonymized = isJobAnonymized(job);

  const shopNameDisplay = shop.shopName?.trim() || 'Apni Dukaan Ka Naam';
  const shopPhoneDisplay = shop.phone?.trim() ? `+91 ${shop.phone.trim()}` : '';
  const shopAddressDisplay = shop.address?.trim() || '';
  const shopInitials = getShopInitials(shopNameDisplay);
  const [logoStatus, setLogoStatus] = useState<ShopLogoLoadStatus>(
    shop.logoPath ? 'loading' : 'none',
  );
  const [preparingPrint, setPreparingPrint] = useState(false);
  const logoImgRef = useRef<HTMLImageElement | null>(null);

  const handleLogoStatusChange = useCallback((next: ShopLogoLoadStatus) => {
    setLogoStatus(next);
  }, []);

  useEffect(() => {
    document.body.classList.add('rw-bill-modal-open');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.classList.remove('rw-bill-modal-open');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const handlePrint = async () => {
    if (preparingPrint) return;
    const img = logoImgRef.current;
    if (img && !img.complete) {
      setPreparingPrint(true);
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        const done = () => {
          window.clearTimeout(timer);
          resolve();
        };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      });
      setPreparingPrint(false);
    } else if (img && typeof img.decode === 'function') {
      await img.decode().catch(() => {});
    }
    window.print();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      id="rw-bill-portal"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bill-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl my-auto flex flex-col gap-4">
        {/* Modal Actions (never printed) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#0b0b12]/95 px-4 py-3 shadow-2xl">
          <p className="text-xs sm:text-sm font-medium text-[#d4d4dc]">
            Bill Preview · <span className="font-mono text-violet-300">{job.jobCode}</span>
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={preparingPrint || logoStatus === 'loading'}
              onClick={handlePrint}
              className="inline-flex items-center gap-2 min-h-[40px] rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 px-4 text-xs sm:text-sm font-semibold text-white transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>
                {logoStatus === 'loading' || preparingPrint
                  ? 'Logo load ho raha hai...'
                  : 'Print / Save PDF'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 px-4 text-xs sm:text-sm font-medium text-white transition cursor-pointer whitespace-nowrap"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Band Karo</span>
            </button>
          </div>
        </div>

        {/* Pure White / Crisp Black Printable Bill Sheet */}
        <div className="rw-printable-bill-sheet rounded-2xl bg-white text-black p-6 sm:p-9 shadow-2xl border border-neutral-200">
          {/* Dual-Logo Shop + RepairWala Header */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b-2 border-black pb-5">
            <div className="flex items-start gap-3.5">
              <ShopLogoImage
                logoPath={shop.logoPath}
                shopName={shopNameDisplay}
                variant="light"
                imgRef={logoImgRef}
                onStatusChange={handleLogoStatusChange}
                imgClassName="h-12 max-w-[140px] w-auto object-contain"
                fallback={
                  <div
                    aria-hidden="true"
                    className="h-12 w-12 rounded-xl border-2 border-neutral-900 bg-neutral-100 text-neutral-950 font-display font-black text-base tracking-tight flex items-center justify-center shrink-0 select-none"
                  >
                    {shopInitials}
                  </div>
                }
              />
              <div>
                <h2
                  id="bill-modal-title"
                  className="font-display text-2xl sm:text-3xl font-black tracking-tight text-black"
                >
                  {shopNameDisplay}
                </h2>
                {shopAddressDisplay && (
                  <p className="text-xs sm:text-sm text-neutral-700 mt-1 max-w-sm">
                    {shopAddressDisplay}
                  </p>
                )}
                {shopPhoneDisplay && (
                  <p className="font-mono text-xs sm:text-sm text-neutral-800 mt-1">
                    Phone: {shopPhoneDisplay}
                  </p>
                )}
              </div>
            </div>

            <div className="sm:text-right space-y-1">
              <div className="inline-flex sm:justify-end items-center gap-1.5 rounded-md border border-neutral-300 bg-neutral-50 px-2 py-0.5 mb-1">
                <LogoMark size={16} className="shrink-0" />
                <span className="text-[11px] font-semibold tracking-tight text-neutral-800">
                  Powered by RepairWala
                </span>
              </div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                Repair Job Bill
              </p>
              <p className="font-mono text-lg font-bold text-black">{job.jobCode}</p>
              <p className="text-xs text-neutral-700">
                Date: <span className="font-mono">{formatBillDate(job.createdAt)}</span>
              </p>
              <p className="text-xs font-semibold text-black">
                Status: {job.status}
              </p>
            </div>
          </div>

          {/* Customer & Item Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-5 border-b border-neutral-300">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-1.5">
                Customer Details
              </p>
              <p className="text-base font-bold text-black">
                {anonymized ? 'Customer data deleted' : job.customerName}
              </p>
              {anonymized ? (
                <p className="text-xs text-neutral-600 mt-0.5">
                  Personal data erased under DPDP Act
                </p>
              ) : (
                <p className="font-mono text-sm text-neutral-800 mt-0.5">
                  +91 {job.customerPhone}
                </p>
              )}
              {job.deliveryDate && (
                <p className="text-xs text-neutral-600 mt-1.5">
                  Delivery Date: <span className="font-mono">{job.deliveryDate}</span>
                </p>
              )}
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-1.5">
                Repair Item
              </p>
              <p className="text-base font-bold text-black">
                {job.itemType}
                {job.itemModel ? ` · ${job.itemModel}` : ''}
              </p>
              <p className="text-sm text-neutral-800 mt-1 leading-relaxed">
                {job.problem}
              </p>
            </div>
          </div>

          {/* Amount Breakdown Table */}
          <div className="py-5">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-neutral-400 text-left text-xs uppercase tracking-wider text-neutral-600">
                  <th className="py-2 font-semibold">Vivran (Description)</th>
                  <th className="py-2 text-right font-semibold">Rashi (Amount)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                <tr>
                  <td className="py-3 text-black">
                    {job.itemType}
                    {job.itemModel ? ` (${job.itemModel})` : ''} —{' '}
                    {job.finalCost !== null ? 'Final Cost' : 'Final Cost (Est.)'}
                  </td>
                  <td className="py-3 text-right font-mono font-semibold text-black tabular-nums">
                    {formatINR(billing.totalCost)}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 text-neutral-700">Advance Paid (Jama)</td>
                  <td className="py-3 text-right font-mono text-neutral-900 tabular-nums">
                    − {formatINR(billing.advancePaid)}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-black">
                  <td className="pt-4 text-base font-bold text-black">
                    Balance Amount (Baki Paisa)
                  </td>
                  <td className="pt-4 text-right font-mono text-2xl font-black text-black tabular-nums">
                    {formatINR(billing.balanceAmount)}
                  </td>
                </tr>
                {billing.overpaidAmount > 0 && (
                  <tr>
                    <td className="pt-1 text-xs text-neutral-600">Extra Jama (Refundable)</td>
                    <td className="pt-1 text-right font-mono text-xs text-neutral-700 tabular-nums">
                      {formatINR(billing.overpaidAmount)}
                    </td>
                  </tr>
                )}
              </tfoot>
            </table>
          </div>

          {/* Required Bill Footer */}
          <div className="border-t border-dashed border-neutral-400 pt-5 text-center space-y-1">
            <p className="text-sm font-bold text-black">
              Dhanyavaad! Dobara seva ka mauka dein
            </p>
            <p className="text-[11px] text-neutral-500">
              {anonymized
                ? `Anonymised job record retained · Job ID ${job.jobCode}`
                : `Live status check karein: Job ID ${job.jobCode} + registered phone number`}
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
