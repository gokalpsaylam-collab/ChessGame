/**
 * The installable web app: registers dist/sw.js (built from src/pwa/sw-template.js), asks it to fetch the rest of
 * the game for offline play, keeps the browser's install prompt for the Settings screen and reports how much of
 * the game is ready offline. Nothing happens in development, in the iOS app (its files are already on the device)
 * or where service workers are not allowed (for example inside a sandboxed frame).
 */
import { isNative } from '../platform/native';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface OfflineStatus {
  /** Files of this build in the offline cache, and how many there are. */
  have: number;
  total: number;
}

let installEvent: InstallPrompt | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

/** Called when the install prompt or the offline state changes (the Settings screen redraws its row). */
export function onAppStateChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** The game runs as an installed app (standalone window) or the iOS app. */
export function runsInstalled(): boolean {
  if (isNative()) return true;
  try {
    return installed || matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

/** The browser offers to install the game now (Chrome, Edge, Android). */
export const canInstall = (): boolean => installEvent !== null && !runsInstalled();

/** Shows the browser's install dialog; true when the player accepted. */
export async function install(): Promise<boolean> {
  const ev = installEvent;
  if (!ev) return false;
  installEvent = null;
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  changed();
  return outcome === 'accepted';
}

/** How much of this build is cached for offline play, or null without a service worker. */
export async function offlineStatus(): Promise<OfflineStatus | null> {
  const sw = navigator.serviceWorker?.controller;
  if (!sw) return null;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 3000);
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type !== 'cache-status') return;
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('message', onMsg);
      resolve({ have: e.data.have, total: e.data.total });
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    sw.postMessage('cache-status');
  });
}

const saveData = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

export function registerApp(): void {
  // the phone and desktop apps carry their files with them: no service worker, no install prompt
  if (!import.meta.env.PROD || isNative() || /Electron/i.test(navigator.userAgent) || !('serviceWorker' in navigator)) return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallPrompt;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    installEvent = null;
    changed();
  });
  const start = async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      await navigator.serviceWorker.ready;
      if (!saveData()) (navigator.serviceWorker.controller ?? reg.active)?.postMessage('fill');
      navigator.serviceWorker.addEventListener('controllerchange', changed);
      changed();
    } catch {
      // not allowed here (sandboxed frame, private mode in some browsers): the game works as a plain page
    }
  };
  if (document.readyState === 'complete') void start();
  else window.addEventListener('load', () => void start(), { once: true });
}
