import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const SW_RELOAD_GUARD_KEY = 'rw-sw-reloaded';
const SW_UPDATE_INTERVAL_MS = 60 * 60 * 1000;

let appRendered = false;
createRoot(document.getElementById('root')!).render(<App />);
appRendered = true;

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;

  const safeClearReloadGuard = (): void => {
    try {
      window.sessionStorage.removeItem(SW_RELOAD_GUARD_KEY);
    } catch {
      // Ignore storage access errors
    }
  };

  const safeHasReloaded = (): boolean => {
    try {
      return window.sessionStorage.getItem(SW_RELOAD_GUARD_KEY) === '1';
    } catch {
      return false;
    }
  };

  const safeMarkReloaded = (): void => {
    try {
      window.sessionStorage.setItem(SW_RELOAD_GUARD_KEY, '1');
    } catch {
      // Ignore storage access errors
    }
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading || safeHasReloaded()) {
      return;
    }
    reloading = true;
    safeMarkReloaded();
    window.location.reload();
  });

  window.addEventListener('load', () => {
    if (appRendered) {
      safeClearReloadGuard();
    }

    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        const triggerUpdate = (): void => {
          registration.update().catch(() => {
            // Silently ignore update check failures
          });
        };

        triggerUpdate();
        window.setInterval(triggerUpdate, SW_UPDATE_INTERVAL_MS);
      })
      .catch(() => {
        // Silently ignore registration failures so the app never breaks due to SW
      });
  });
}
