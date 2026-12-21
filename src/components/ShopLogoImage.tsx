import React, { useEffect, useState } from 'react';
import { getShopLogoPublicUrl } from '../lib/repository';

export type ShopLogoLoadStatus = 'none' | 'loading' | 'loaded' | 'error';

interface ShopLogoImageProps {
  logoPath: string | null | undefined;
  shopName: string;
  variant?: 'dark' | 'light';
  imgClassName?: string;
  containerClassName?: string;
  fallback?: React.ReactNode;
  onStatusChange?: (status: ShopLogoLoadStatus) => void;
  imgRef?: React.RefObject<HTMLImageElement | null>;
}

export const ShopLogoImage: React.FC<ShopLogoImageProps> = ({
  logoPath,
  shopName,
  variant = 'dark',
  imgClassName = 'h-10 max-w-[120px] w-auto object-contain',
  containerClassName = '',
  fallback = null,
  onStatusChange,
  imgRef,
}) => {
  const publicUrl = getShopLogoPublicUrl(logoPath);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const hasValidUrl = Boolean(publicUrl && failedUrl !== publicUrl);

  useEffect(() => {
    if (!publicUrl) {
      onStatusChange?.('none');
      return;
    }
    if (failedUrl === publicUrl) {
      onStatusChange?.('error');
      return;
    }
    onStatusChange?.('loading');
  }, [publicUrl, failedUrl, onStatusChange]);

  if (!hasValidUrl || !publicUrl) {
    return <>{fallback}</>;
  }

  const wrapperBase =
    variant === 'dark'
      ? 'inline-flex items-center justify-center rounded-xl bg-white/95 p-1 border border-white/15 shadow-sm shrink-0 overflow-hidden'
      : 'inline-flex items-center justify-center rounded-xl bg-neutral-50 p-1 border border-neutral-200 shrink-0 overflow-hidden';

  return (
    <span className={`${wrapperBase} ${containerClassName}`.trim()}>
      <img
        ref={imgRef}
        src={publicUrl}
        alt={shopName}
        decoding="async"
        onLoad={() => onStatusChange?.('loaded')}
        onError={() => {
          setFailedUrl(publicUrl);
          onStatusChange?.('error');
        }}
        className={imgClassName}
      />
    </span>
  );
};
