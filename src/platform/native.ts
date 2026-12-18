/**
 * Native shell (Capacitor: the iOS and Android apps). In a browser every helper here is a no-op.
 *
 * - Saved data: the game keeps its profile and settings in localStorage. iOS may clear a web view's
 *   storage when the device runs low on space, so in the app every write is mirrored to the native
 *   key-value store (Capacitor Preferences: UserDefaults on iOS, SharedPreferences on Android) and restored from it before the game starts.
 * - Online server: the app is served from capacitor://localhost (iOS) or
 *   https://localhost (Android), so the online service is reached at
 *   the game's own server (DEFAULT_ONLINE_SERVER), or another address given at build time in VITE_ONLINE_SERVER.
 *   Players never enter an address: every app, the web copy and the desktop game share the same server, so an
 *   account (e-mail) carries the rating, achievements and progress across all of them.
 */
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { App } from '@capacitor/app';

export const isNative = (): boolean => Capacitor.isNativePlatform();
export const isNativeIOS = (): boolean => isNative() && Capacitor.getPlatform() === 'ios';

/** Closes the Android app (the menu's exit button; iOS apps have none). False where it cannot. */
export function exitApp(): boolean {
  if (!isNative() || isNativeIOS()) return false;
  void App.exitApp().catch(() => {});
  return true;
}

/** Android's system Back key (Capacitor would otherwise step back through history or close the app). */
export function onAndroidBack(handler: () => void): void {
  if (!isNative() || Capacitor.getPlatform() !== 'android') return;
  void App.addListener('backButton', handler).catch(() => {});
}

/** The game's own server: every app and the static web copy use it unless the build names another. */
export const DEFAULT_ONLINE_SERVER = 'https://chesscivilization.com';

/** Origin of the online service for the apps and the static web copy (the web game beside its server uses its own origin). */
export function onlineBase(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return (env.VITE_ONLINE_SERVER?.trim() || DEFAULT_ONLINE_SERVER).replace(/\/+$/, '');
}

/** A static copy of the web game (e.g. GitHub Pages, built with VITE_STATIC=1): no game server beside the page.
 *  Online play then uses the game's server (onlineBase) like the apps do. */
export function staticSite(): boolean {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return env.VITE_STATIC === '1';
}

/** Address of the web game, used for invite links shared from the app (the game's server serves it). */
export function publicWebUrl(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return env.VITE_PUBLIC_URL?.trim() || DEFAULT_ONLINE_SERVER + '/';
}

const ours = (key: string) => key.startsWith('chess-civilizations.') || key.startsWith('cc.');

/** Restores saved data the system dropped from localStorage, then mirrors every later change. */
export async function restoreNativeStorage(): Promise<void> {
  if (!isNative()) return;
  try {
    const { keys } = await Preferences.keys();
    for (const key of keys) {
      if (!ours(key) || localStorage.getItem(key) !== null) continue;
      const { value } = await Preferences.get({ key });
      if (value !== null) localStorage.setItem(key, value);
    }
    // keys written before the mirror existed (first run of a version that adds it)
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && ours(key) && !keys.includes(key)) void Preferences.set({ key, value: localStorage.getItem(key) ?? '' });
    }
  } catch {
    /* the game still runs on localStorage alone */
  }
  const proto = Storage.prototype;
  const set = proto.setItem;
  const remove = proto.removeItem;
  proto.setItem = function (this: Storage, key: string, value: string) {
    set.call(this, key, value);
    if (this === localStorage && ours(key)) void Preferences.set({ key, value: String(value) }).catch(() => {});
  };
  proto.removeItem = function (this: Storage, key: string) {
    remove.call(this, key);
    if (this === localStorage && ours(key)) void Preferences.remove({ key }).catch(() => {});
  };
}
