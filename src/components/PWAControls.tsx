import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-full border border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12] hover:border-violet-400/50 transition-all cursor-pointer ${
          compact ? 'px-4 py-2 text-xs font-medium min-h-[40px]' : 'px-5 py-2.5 text-sm font-medium min-h-[44px]'
        } ${className}`}
      >
        <Download className="w-4 h-4 text-violet-300" aria-hidden="true" />
        <span>{isIOS ? 'Add to Home Screen' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="rw-glass w-full max-w-md rounded-3xl p-6 text-left">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-600/20 border border-violet-500/30">
                  <Smartphone className="h-5 w-5 text-violet-300" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="pwa-guide-title" className="text-base font-semibold text-white">
                    RepairWala Phone Pe Install Karein
                  </h3>
                  <p className="text-xs text-[#9b9ba8] mt-0.5">
                    Bina Play Store ke direct home screen app
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10 text-[#9b9ba8] hover:text-white transition cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-3 text-sm text-[#d4d4dc] leading-relaxed">
              {isIOS ? (
                <>
                  <p>1. Safari ke niche <strong className="text-white">Share</strong> icon pe tap karein.</p>
                  <p>2. Scroll karke <strong className="text-white">Add to Home Screen</strong> chunein.</p>
                  <p>3. Top-right pe <strong className="text-white">Add</strong> dabate hi app icon aa jayega.</p>
                </>
              ) : (
                <>
                  <p>1. Chrome me top-right <strong className="text-white">3 dots menu</strong> kholein.</p>
                  <p>2. <strong className="text-white">Install app</strong> ya <strong className="text-white">Add to Home screen</strong> pe tap karein.</p>
                  <p>3. RepairWala ab full-screen Android app ki tarah khulega.</p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-2xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition cursor-pointer"
            >
              Samajh Gaya
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-950/90 backdrop-blur-md px-4 py-2 text-xs font-medium text-amber-100 shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="whitespace-nowrap">Offline mode — saved data local device pe safe hai.</span>
    </div>
  );
};
