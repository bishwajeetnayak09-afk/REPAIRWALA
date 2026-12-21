import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

interface HoldToConfirmDeleteButtonProps {
  label: string;
  holdMs?: number;
  disabled?: boolean;
  onConfirm: () => void;
  onKeyboardConfirmRequest: () => void;
}

const RING_RADIUS = 13;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Press-and-hold (800ms) delete button with a visible circular progress ring.
 * Releasing early cancels safely. Keyboard users pressing Enter/Space open
 * the existing inline Confirm / Cancel flow.
 */
export const HoldToConfirmDeleteButton: React.FC<HoldToConfirmDeleteButtonProps> = ({
  label,
  holdMs = 800,
  disabled = false,
  onConfirm,
  onKeyboardConfirmRequest,
}) => {
  const [progress, setProgress] = useState(0);
  const holdingRef = useRef(false);
  const startTimeRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  const cancelHold = () => {
    holdingRef.current = false;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setProgress(0);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const tick = (now: number) => {
    if (!holdingRef.current) return;
    const elapsed = now - startTimeRef.current;
    const ratio = Math.min(1, elapsed / holdMs);
    setProgress(ratio);

    if (ratio >= 1) {
      holdingRef.current = false;
      rafRef.current = null;
      setProgress(0);
      onConfirm();
      return;
    }

    rafRef.current = window.requestAnimationFrame(tick);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    holdingRef.current = true;
    startTimeRef.current = performance.now();
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(tick);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      cancelHold();
      onKeyboardConfirmRequest();
    }
  };

  const dashOffset = RING_CIRCUMFERENCE * (1 - progress);
  const isHolding = progress > 0;

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`Hold to delete expense ${label}, or press Enter to confirm`}
      title="Hold 0.8s to delete (or press Enter)"
      onPointerDown={handlePointerDown}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(e) => {
        if (isHolding) e.preventDefault();
      }}
      onClick={(e) => {
        // Prevent short mouse/touch clicks from silently deleting; hold completes via rAF.
        e.preventDefault();
      }}
      onKeyDown={handleKeyDown}
      className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border select-none touch-none transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/80 ${
        isHolding
          ? 'border-rose-400/80 bg-rose-950/60 text-rose-200'
          : 'border-white/10 bg-white/[0.03] hover:bg-rose-950/40 hover:border-rose-500/35 text-[#9b9ba8] hover:text-rose-200'
      }`}
    >
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 m-auto -rotate-90 transition-opacity duration-150 ${
          isHolding ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <circle
          cx="16"
          cy="16"
          r={RING_RADIUS}
          fill="none"
          stroke="rgba(244, 63, 94, 0.22)"
          strokeWidth="2.5"
        />
        <circle
          cx="16"
          cy="16"
          r={RING_RADIUS}
          fill="none"
          stroke="#fb7185"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <Trash2 className="relative z-10 h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
};
