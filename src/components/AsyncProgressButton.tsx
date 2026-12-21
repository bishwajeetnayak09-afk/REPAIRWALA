import React from 'react';
import { Check, Loader2 } from 'lucide-react';

export type ButtonProgressState = 'idle' | 'loading' | 'success';

interface AsyncProgressButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  state: ButtonProgressState;
  idleContent: React.ReactNode;
  loadingLabel: string;
  successLabel?: string;
}

/**
 * Primary async action button that keeps a stable width across idle / loading / success
 * states by stacking labels in a single CSS grid cell (zero layout jump).
 */
export const AsyncProgressButton: React.FC<AsyncProgressButtonProps> = ({
  state,
  idleContent,
  loadingLabel,
  successLabel = 'Saved!',
  disabled,
  className = '',
  type = 'button',
  ...rest
}) => {
  const isBusy = state === 'loading';
  const isSuccess = state === 'success';
  const effectiveDisabled = Boolean(disabled) || isBusy;

  return (
    <button
      {...rest}
      type={type}
      disabled={effectiveDisabled}
      aria-busy={isBusy || undefined}
      className={`inline-grid place-items-center rw-btn-progress ${className}`}
    >
      <span
        aria-hidden={state !== 'idle'}
        className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 transition-opacity duration-200 ${
          state === 'idle' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {idleContent}
      </span>
      <span
        aria-hidden={!isBusy}
        className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 transition-opacity duration-200 ${
          isBusy ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none shrink-0" aria-hidden="true" />
        <span>{loadingLabel}</span>
      </span>
      <span
        aria-hidden={!isSuccess}
        className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 transition-opacity duration-200 ${
          isSuccess ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{successLabel}</span>
      </span>
    </button>
  );
};
