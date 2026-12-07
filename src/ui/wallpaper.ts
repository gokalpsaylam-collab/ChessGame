/**
 * Wallpaper motion: animated WebP / APNG wallpapers play while motion is allowed; otherwise (the
 * player paused background motion, turned animations off, or the device asks for reduced motion) a
 * still copy of the first frame is shown instead. A still picture file is used as it is.
 */
import { settings } from '../settings/SettingsManager';

const animatedCache = new Map<string, Promise<boolean>>();
const stillCache = new Map<string, Promise<string>>();

export function prefersReducedMotion(): boolean {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Background motion is on: the setting, the animations setting and the device preference all allow it. */
export function wallpaperMotion(): boolean {
  const s = settings.get();
  return s.backgroundMotion && s.animations && !prefersReducedMotion();
}

/** True for an animated WebP (VP8X animation flag) or an animated PNG (acTL chunk). */
export function isAnimatedBytes(b: Uint8Array): boolean {
  const str = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  if (b.length > 21 && str(0, 4) === 'RIFF' && str(8, 4) === 'WEBP') return str(12, 4) === 'VP8X' && (b[20] & 0x02) !== 0;
  if (b.length > 16 && b[0] === 0x89 && str(1, 3) === 'PNG') {
    for (let o = 8; o + 8 <= b.length; ) {
      const len = (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
      const type = str(o + 4, 4);
      if (type === 'acTL') return true;
      if (type === 'IDAT') return false;
      o += 12 + len;
    }
  }
  return false;
}

export function isAnimated(url: string): Promise<boolean> {
  let p = animatedCache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : new ArrayBuffer(0)))
      .then((buf) => isAnimatedBytes(new Uint8Array(buf, 0, Math.min(buf.byteLength, 1 << 16))))
      .catch(() => false);
    animatedCache.set(url, p);
  }
  return p;
}

/** A still image (first frame) of `url`, as an object URL. */
function stillOf(url: string): Promise<string> {
  let p = stillCache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => r.blob())
      .then((blob) => createImageBitmap(blob))
      .then(
        (bmp) =>
          new Promise<string>((res, rej) => {
            const c = document.createElement('canvas');
            c.width = bmp.width;
            c.height = bmp.height;
            c.getContext('2d')!.drawImage(bmp, 0, 0);
            bmp.close();
            c.toBlob((b) => (b ? res(URL.createObjectURL(b)) : rej(new Error('still'))), 'image/webp', 0.9);
          }),
      )
      .catch(() => url);
    stillCache.set(url, p);
  }
  return p;
}

/**
 * Shows `url` in `img`, playing or still by the current motion setting. Calling it again (when the
 * setting changes) switches between the two. Resolves with whether the picture moves at all.
 */
export async function showWallpaper(img: HTMLImageElement, url: string, motion = wallpaperMotion()): Promise<boolean> {
  img.dataset.wallpaper = url;
  const animated = await isAnimated(url);
  if (img.dataset.wallpaper !== url) return animated;
  const src = animated && !motion ? await stillOf(url) : url;
  if (img.dataset.wallpaper === url && img.getAttribute('src') !== src) img.src = src;
  img.dataset.motion = animated ? (motion ? 'playing' : 'paused') : 'still';
  return animated;
}
