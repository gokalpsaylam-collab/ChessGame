/**
 * The Settings screen: audio (volume, sound pack, voice lines) and play (legal moves, animations,
 * background motion, language). Every change is saved at once through the settings store.
 */
import { audio, SOUND_PACKS, type SoundPackId } from '../audio/AudioManager';
import { CIV_MUSIC_LEVELS, resolveTrack, shownTracks, trackOpen } from '../audio/music';
import { profiles } from '../profile/ProfileStore';
import { playerLevel } from '../profile/looks';
import { settings } from '../settings/SettingsManager';
import { applyLanguage, getLanguage, LANGUAGE_NAMES, t, type Lang } from '../i18n/i18n';
import { social } from '../online/social';
import { socialError } from './social';
import { icon, type IconName } from './icons';
import { h, esc } from './kit';
import { appBar, footBar, plate } from './window';
import { legalLinks } from './legal';
import { trackName } from './rewards';
import { canInstall, install, offlineStatus, onAppStateChange, runsInstalled } from '../pwa/register';

export interface SettingsHost {
  /** Draws the screen again (after the language changed) and returns it. */
  redraw(): HTMLElement | null;
  toast(message: string, tone?: 'ok' | 'warn'): void;
  /** Leaves the screen (back to the match in progress, else the menu). */
  back(): void;
}

export function settingsScreen(host: SettingsHost): HTMLElement {
  const s = settings.get();
  const el = h('section');
  const slider = (key: 'musicVolume' | 'sfxVolume', ic: IconName, label: string, hint: string) => {
    const v = Math.round(s[key] * 100);
    return `<label class="setting">${icon(ic)}<span class="setting-text"><span class="setting-label">${esc(label)}</span><span class="setting-hint">${esc(hint)}</span></span>
      <span class="slider-wrap"><input type="range" class="slider" min="0" max="100" value="${v}" data-key="${key}" style="--val:${v}%"><output>${v}</output></span></label>`;
  };
  const toggle = (key: 'showLegalMoves' | 'animations' | 'voiceLines' | 'backgroundMotion' | 'opponentPhrases' | 'introVideo', ic: IconName, label: string, hint: string) =>
    `<label class="setting">${icon(ic)}<span class="setting-text"><span class="setting-label">${esc(label)}</span><span class="setting-hint">${esc(hint)}</span></span>
      <input type="checkbox" class="toggle" ${s[key] ? 'checked' : ''} data-key="${key}"></label>`;
  el.classList.add('w-screen', 'w-fit', 'settings-screen');
  el.innerHTML = `
    ${appBar(t('win.settings.section'))}
    <div class="w-window st-window">
      <div class="w-body tx">
        <section class="px tx-sound settings-group">
          <h4 class="px-title">${esc(t('settings.audio'))}</h4>
          ${slider('musicVolume', 'sound', t('settings.music'), '')}
          <div class="setting setting-track" role="group" aria-labelledby="track-label">${icon('music')}<span class="setting-text"><span class="setting-label" id="track-label">${esc(t('settings.track'))}</span><span class="setting-hint">${esc(t('settings.trackHint', { a: CIV_MUSIC_LEVELS[0], b: CIV_MUSIC_LEVELS[1] }))}</span></span>
            <div class="tx-track">
              <button class="track-step" data-track="-1" aria-label="${esc(t('settings.trackPrev'))}" title="${esc(t('settings.trackPrev'))}">${icon('back')}</button>
              <p class="track-name" role="status" aria-live="polite" data-role="track"></p>
              <button class="track-step" data-track="1" aria-label="${esc(t('settings.trackNext'))}" title="${esc(t('settings.trackNext'))}">${icon('next')}</button>
            </div>
          </div>
          ${slider('sfxVolume', 'sound', t('settings.sfx'), s.soundOn ? '' : t('settings.soundOff'))}
          <div class="setting setting-packs" role="group" aria-labelledby="pack-label">${icon('pawn')}<span class="setting-text"><span class="setting-label" id="pack-label">${esc(t('settings.soundPack'))}</span><span class="setting-hint">${esc(t('settings.soundPackHint'))}</span></span>
            <div class="tx-packs" role="radiogroup" aria-labelledby="pack-label">${SOUND_PACKS.map(
              (p) => `<button class="plate pack-opt ${s.soundPack === p ? 'selected gold' : ''}" role="radio" aria-checked="${s.soundPack === p}" data-pack="${p}" title="${esc(t(`sound.${p}.desc`))}">
                <span class="pack-play" aria-hidden="true">${icon('play')}</span><span class="pack-name">${esc(t(`sound.${p}`))}</span></button>`,
            ).join('')}</div>
          </div>
          ${toggle('voiceLines', 'swords', t('settings.voiceLines'), t('settings.voiceHint'))}
          ${toggle('opponentPhrases', 'chat', t('settings.phrases'), t('settings.phrasesHint'))}
        </section>
        <section class="px tx-play settings-group">
          <h4 class="px-title">${esc(t('settings.gameplay'))}</h4>
          ${toggle('showLegalMoves', 'eye', t('settings.legalMoves'), t('settings.legalHint'))}
          ${toggle('animations', 'sparkle', t('settings.animations'), t('settings.animHint'))}
          ${toggle('introVideo', 'play', t('settings.intro'), t('settings.introHint'))}
          ${toggle('backgroundMotion', 'image', t('settings.bgMotion'), t('settings.bgMotionHint'))}
          ${social.state === 'ready' ? `<label class="setting">${icon('users')}<span class="setting-text"><span class="setting-label">${esc(t('settings.hideStatus'))}</span><span class="setting-hint">${esc(t('settings.hideStatusHint'))}</span></span>
      <input type="checkbox" class="toggle" ${social.status === 'offline' ? 'checked' : ''} data-role="hide-status"></label>` : ''}
        </section>
        <section class="px tx-lang settings-group">
          <div class="setting setting-lang" role="group" aria-labelledby="lang-label">${icon('globe')}<span class="setting-text"><span class="setting-label" id="lang-label">${esc(t('settings.language'))}</span></span>
            <div class="tx-langs" role="radiogroup" aria-labelledby="lang-label">${(['en', 'tr'] as const).map(
              (l) => `<button class="plate pack-opt lang-opt ${s.language === l ? 'selected gold' : ''}" role="radio" aria-checked="${s.language === l}" data-lang="${l}" lang="${l}">
                <span class="pack-name">${esc(LANGUAGE_NAMES[l])}</span></button>`,
            ).join('')}</div>
          </div>
        </section>
        <section class="px tx-app settings-group">
          <div class="setting setting-app" data-role="app-row">${icon('install')}<span class="setting-text"><span class="setting-label">${esc(t('settings.app'))}</span><span class="setting-hint" data-role="app-state">${esc(t('settings.appHint'))}</span><span class="setting-hint app-offline" data-role="app-offline"></span></span>
            <button class="plate setting-btn" data-act="install" hidden><span>${esc(t('settings.install'))}</span></button></div>
        </section>
        ${legalLinks()}
      </div>
      ${footBar(`<b>${esc(t('win.settings.status'))}</b><span>${esc(t('win.settings.statusNote'))}</span>`, plate(t('common.back'), { act: 'back', icon: 'back', gold: true }))}
    </div>
    <p class="w-tagline">${esc(t('pw.tagline'))}</p>`;
  // the music picker steps through the shared tracks and the civilization's own; a locked one is shown, not chosen
  const { civ, progress } = profiles.get();
  const level = playerLevel(progress);
  const tracks = shownTracks(civ);
  let at = tracks.indexOf(resolveTrack(s.menuMusic, civ, level));
  const paintTrack = () => {
    const x = tracks[at];
    const open = trackOpen(x, civ, level);
    const box = el.querySelector<HTMLElement>('[data-role="track"]')!;
    box.classList.toggle('is-locked', !open);
    box.innerHTML = `<b>${open ? '' : icon('lock')}${esc(trackName(x))}</b><span>${open ? `${at + 1} / ${tracks.length}` : esc(t('settings.trackLevel', { n: x.level! }))}</span>`;
  };
  paintTrack();
  el.querySelectorAll<HTMLElement>('[data-track]').forEach((b) =>
    b.addEventListener('click', () => {
      at = (at + Number(b.dataset.track) + tracks.length) % tracks.length;
      if (trackOpen(tracks[at], civ, level)) settings.update({ menuMusic: tracks[at].key });
      paintTrack();
    }),
  );
  el.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    const key = input.dataset.key;
    if (key === 'musicVolume' || key === 'sfxVolume') {
      // turning a volume up also ends the menu's "Sound off"
      settings.update({ [key]: Number(input.value) / 100, ...(input.value === '0' ? {} : { soundOn: true }) });
      if (settings.get().soundOn) el.querySelector('[data-key="sfxVolume"]')!.closest('.setting')!.querySelector('.setting-hint')!.textContent = '';
      input.style.setProperty('--val', `${input.value}%`);
      input.nextElementSibling!.textContent = input.value;
    }
  });
  el.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const key = input.dataset.key;
    if (key === 'showLegalMoves' || key === 'animations' || key === 'voiceLines' || key === 'backgroundMotion' || key === 'opponentPhrases' || key === 'introVideo') settings.update({ [key]: input.checked });
    if (key === 'sfxVolume') audio.play('move');
    if (input.dataset.role === 'hide-status') {
      void social.setStatus(input.checked ? 'offline' : 'online').then((error) => {
        input.checked = social.status === 'offline';
        if (error) host.toast(socialError(error), 'warn');
      });
    }
  });
  el.addEventListener('click', (e) => {
    const lb = (e.target as HTMLElement).closest<HTMLElement>('[data-lang]');
    if (lb) {
      const lang = lb.dataset.lang as Lang;
      if (lang === getLanguage()) return;
      const top = lb.getBoundingClientRect().top;
      settings.update({ language: lang });
      applyLanguage(lang);
      const now = host.redraw()?.querySelector<HTMLElement>(`[data-lang="${lang}"]`);
      now?.focus({ preventScroll: true });
      // the other language breaks its lines elsewhere: the button stays under the finger all the same
      const body = now?.closest<HTMLElement>('.w-body');
      if (body) body.scrollTop += now!.getBoundingClientRect().top - top;
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pack]');
    if (!b) return;
    const pack = b.dataset.pack as SoundPackId;
    settings.update({ soundPack: pack });
    el.querySelectorAll<HTMLElement>('.pack-opt').forEach((o) => {
      o.classList.toggle('selected', o === b);
      o.classList.toggle('gold', o === b);
      o.setAttribute('aria-checked', String(o === b));
    });
    audio.preview(pack);
  });
  el.querySelectorAll('[data-act="back"],[data-act="close"]').forEach((b) => b.addEventListener('click', () => host.back()));

  // the installable app: an install button where the browser offers one, and how much is ready offline
  const appState = el.querySelector<HTMLElement>('[data-role="app-state"]')!;
  const appOffline = el.querySelector<HTMLElement>('[data-role="app-offline"]')!;
  const installBtn = el.querySelector<HTMLButtonElement>('[data-act="install"]')!;
  const paintApp = async () => {
    installBtn.hidden = !canInstall();
    const st = await offlineStatus();
    if (!el.isConnected) return;
    appState.textContent = runsInstalled() ? t('settings.appInstalled') : t('settings.appHint');
    appOffline.textContent = !st ? '' : st.have >= st.total ? t('settings.offlineReady') : t('settings.offlineProgress', { n: st.have, total: st.total });
  };
  installBtn.addEventListener('click', () => void install().then(paintApp));
  void paintApp();
  const stop = onAppStateChange(() => (el.isConnected ? void paintApp() : stop()));
  return el;
}
