/**
 * The opening film – plays full screen over the game while it loads, once per launch.
 *
 * - Sound: the iOS and Android apps (Capacitor) and the Windows app (Electron) allow a video with sound to
 *   start by itself. A browser does not before the first tap, so there the film starts muted with a
 *   gold "Sound on" button (a tap anywhere on the film turns the sound on too). With sound the button turns it off.
 * - "Skip" (or Esc / Enter / Space) ends it at once; the end of the film fades into the game.
 * - In a browser a new visitor sees the entry screen first; the film plays on the way into the game (`introWanted`).
 * - Not shown: when "Opening film" is off in Settings, again in the same browser session (a reload),
 *   when the page opens on an invite or watch link (a friend is waiting), when the film cannot be
 *   loaded (offline before it was ever fetched), or under automated tests (`navigator.webdriver`)
 *   unless the address has `?intro`. A film that has not started after 6 s is given up.
 * The file is not stored by the service worker: an offline launch simply opens the game.
 */
import { settings, sfxLevel } from '../settings/SettingsManager';
import { t } from '../i18n/i18n';
import { profiles } from '../profile/ProfileStore';
import { icon } from './icons';
import { inApp } from './legal';

export const INTRO_SRC = (import.meta.env?.BASE_URL ?? './') + 'assets/intro/intro.mp4';
const SEEN = 'chess-civilizations.intro.seen';
const START_TIMEOUT_MS = 6000;
const FADE_MS = 600;

/**
 * Whether the opening film should play now. In a browser a new visitor first sees the entry screen, which says what the
 * game is and what is sold (the payment provider's review saw only the film); the film then plays when the visitor goes
 * on into the game (`entered`). Everyone else gets it at launch.
 */
export function introWanted(entered = false): boolean {
  const forced = !entered && new URLSearchParams(location.search).has('intro');
  if (!forced && !entered && !inApp() && !profiles.isOnboarded()) return false;
  if (!forced && navigator.webdriver) return false;
  if (!settings.get().introVideo) return false;
  if (/^#(join|watch)=/.test(location.hash)) return false;
  try {
    if (!forced && sessionStorage.getItem(SEEN)) return false;
  } catch {
    /* no session storage: play it */
  }
  return true;
}

/**
 * The light of the film around it: the film leaves most of an upright phone empty. Behind it, about 15 times a second, the
 * picture is drawn small and mirrored at its own edges until the window is full, then spread soft (.intro-glow), so light
 * and colour run on where the film ends. Returns what ends it.
 */
function glow(canvas: HTMLCanvasElement, video: HTMLVideoElement): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const draw = () => {
    if (!video.videoWidth || video.readyState < 2 || document.hidden) return;
    const film = video.videoWidth / video.videoHeight, win = window.innerWidth / Math.max(1, window.innerHeight);
    if (Math.abs(win - film) < 0.03) return void (canvas.hidden = true); // the film fills the window: nothing to fill
    const upright = win < film, long = Math.round(Math.min(160, 64 * Math.max(win, 1 / win)));
    const w = win < 1 ? 64 : long, hgt = win < 1 ? long : 64;
    if (canvas.width !== w || canvas.height !== hgt) Object.assign(canvas, { width: w, height: hgt });
    const fw = upright ? w : hgt * film, fh = upright ? w / film : hgt;
    const reach = Math.ceil(((upright ? hgt / fh : w / fw) - 1) / 2);
    try {
      for (let k = -reach; k <= reach; k++) {
        const turn = k % 2 ? -1 : 1;
        ctx.setTransform(upright ? 1 : turn, 0, 0, upright ? turn : 1, w / 2 + (upright ? 0 : k * fw), hgt / 2 + (upright ? k * fh : 0));
        ctx.drawImage(video, -fw / 2, -fh / 2, fw, fh);
      }
      canvas.hidden = false;
    } catch {
      /* no picture to read: the film stays on black */
    }
  };
  const timer = setInterval(draw, 66);
  return () => clearInterval(timer);
}

/** Plays the opening film over the page; resolves when it has ended, was skipped or could not play. */
export function playIntro(): Promise<void> {
  return new Promise((resolve) => {
    try {
      sessionStorage.setItem(SEEN, '1');
    } catch {
      /* fine: it may play again on a reload */
    }
    const root = document.createElement('div');
    root.className = 'intro';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', t('intro.label'));
    root.innerHTML = `
      <canvas class="intro-glow" width="64" height="64" aria-hidden="true" hidden></canvas>
      <video class="intro-video" playsinline webkit-playsinline preload="auto" disablepictureinpicture></video>
      <div class="intro-bar">
        <button type="button" class="plate intro-btn" data-intro="sound"></button>
        <button type="button" class="plate intro-btn" data-intro="skip"><span>${t('intro.skip')}</span>${icon('next')}</button>
      </div>`;
    const video = root.querySelector('video')!;
    const soundBtn = root.querySelector<HTMLButtonElement>('[data-intro="sound"]')!;
    const volume = sfxLevel(settings.get());
    let finished = false;
    const stopGlow = glow(root.querySelector('canvas')!, video);
    // one button for both ways: gold while there is no sound (what most players want then), stone once it plays
    const showSound = () => {
      soundBtn.hidden = volume <= 0; // effects are off in Settings: there is nothing to turn on
      soundBtn.classList.toggle('gold', video.muted);
      soundBtn.innerHTML = `${icon(video.muted ? 'sound' : 'mute')}<span>${t(video.muted ? 'intro.soundOn' : 'intro.soundOff')}</span>`;
    };

    const finish = (fade: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(stall);
      document.removeEventListener('keydown', onKey, true);
      root.classList.add('is-leaving');
      setTimeout(
        () => {
          stopGlow();
          video.pause();
          video.removeAttribute('src');
          video.load();
          root.remove();
        },
        fade ? FADE_MS : 0,
      );
      resolve();
    };
    const unmute = () => {
      if (volume <= 0) return;
      video.muted = false;
      video.volume = volume;
      showSound();
      void video.play().catch(() => {});
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        finish(true);
      }
    };

    root.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-intro]')?.dataset.intro;
      if (act === 'skip') return finish(true);
      if (video.muted) return unmute();
      if (act === 'sound') {
        video.muted = true;
        showSound();
      }
    });
    document.addEventListener('keydown', onKey, true);
    video.addEventListener('ended', () => finish(true));
    video.addEventListener('error', () => finish(false));
    // a film that does not start (slow network, blocked) must not hold the game
    const stall = setTimeout(() => video.currentTime === 0 && finish(false), START_TIMEOUT_MS);

    video.src = INTRO_SRC;
    video.volume = Math.max(0, Math.min(1, volume));
    video.muted = volume <= 0;
    showSound();
    document.body.append(root);
    // with sound where the platform allows it; otherwise muted, with the "Sound on" button
    video.play().catch(() => {
      if (finished) return;
      video.muted = true;
      showSound();
      void video.play().catch(() => finish(false));
    });
  });
}
