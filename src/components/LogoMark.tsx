import React, { useId } from 'react';

interface LogoMarkProps {
  size?: number;
  className?: string;
}

/**
 * RepairWala inline SVG brand mark: violet-to-blue rounded square (rx ~28%)
 * with a bold white R whose lower leg carries an integrated lightning-bolt cut.
 */
export const LogoMark: React.FC<LogoMarkProps> = ({ size = 32, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `rw-logo-grad-${uid}`;
  const maskId = `rw-logo-mask-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label="RepairWala"
      className={className}
    >
      <title>RepairWala</title>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="50%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#2563EB" />
        </linearGradient>
        <mask id={maskId}>
          <rect width="64" height="64" fill="#FFFFFF" />
          {/* Bowl inner cutout */}
          <path
            d="M26 21.5H33.6C37.2 21.5 39.2 22.8 39.2 25.1C39.2 27.4 37.2 28.8 33.6 28.8H26V21.5Z"
            fill="#000000"
          />
          {/* Integrated lightning-bolt cut across the R leg */}
          <path
            d="M35.4 33.2L31.4 42.2H36.6L33.2 51.8L41.8 40.2H36.2L39.6 33.2H35.4Z"
            fill="#000000"
          />
        </mask>
      </defs>

      <rect width="64" height="64" rx="18" fill={`url(#${gradId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="17.25"
        stroke="#FFFFFF"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
      <path
        d="M17 13H34.5C43 13 48.2 17.7 48.2 24.9C48.2 30.2 44.8 34.1 39.6 35.6L48.6 51H38.4L30.8 36.8H26V51H17V13Z"
        fill="#FFFFFF"
        mask={`url(#${maskId})`}
      />
    </svg>
  );
};
