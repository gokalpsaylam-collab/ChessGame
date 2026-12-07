/** Entry point – wires the managers together. */
import './styles.css';
import { GameManager } from './game/GameManager';
import { UIManager } from './ui/UIManager';
import { AmbientBackdrop } from './ui/ambient';
import { ThroneHall } from './ui/hall';
import { audio } from './audio/AudioManager';
import { voice } from './audio/voice';
import { settings } from './settings/SettingsManager';
import { applyLanguage } from './i18n/i18n';
import { profiles } from './profile/ProfileStore';

async function boot(): Promise<void> {
  // English unless the player picked another language in Settings.
  applyLanguage(settings.get().language);

  const backdrop = new AmbientBackdrop();
  const hall = new ThroneHall(); // prepended last → sits behind the ember canvas
  // Embers and camera motion run on the main menu only; gameplay screens stay calm and cheap.
  let onMenu = true;
  const syncMotion = () => {
    const anim = settings.get().animations;
    backdrop.setEnabled(anim && onMenu);
    hall.setEnabled(anim);
  };
  syncMotion();
  settings.onChange(syncMotion);
  // The hall follows the main-menu theme chosen in the profile.
  hall.setTheme(profiles.get().menuThemeId);
  profiles.onChange((p) => hall.setTheme(p.menuThemeId));
  settings.onChange(() => hall.refreshMotion());

  const game = new GameManager();
  // Stockfish loads in its Web Worker when a computer-opponent mode (training / local match) is opened.

  await Promise.all([UIManager.preloadAssets(), audio.init(), document.fonts?.ready]);

  const ui = new UIManager(document.getElementById('app')!, game);
  ui.onScreen = (id) => {
    onMenu = id === 'menu';
    hall.setMode(onMenu ? 'menu' : 'dim');
    syncMotion();
  };
  ui.start();
  document.body.classList.add('booted');

  // Exposed for automated tests / debugging only.
  (window as unknown as { __chess: unknown }).__chess = { game, audio, voice };
}

void boot();
