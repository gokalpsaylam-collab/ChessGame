/** The game: wires the managers together (loaded by main.ts once saved data is in place). */
import { onAndroidBack } from './platform/native';
import { GameManager } from './game/GameManager';
import { UIManager } from './ui/UIManager';
import { ThroneHall } from './ui/hall';
import { audio } from './audio/AudioManager';
import { voice } from './audio/voice';
import { settings } from './settings/SettingsManager';
import { applyLanguage } from './i18n/i18n';
import { profiles } from './profile/ProfileStore';
import { cloud } from './online/cloudSync';
import { introWanted, playIntro } from './ui/intro';
import { holdFirstText } from './ui/firstText';

async function boot(): Promise<void> {
  // the saved choice, else the browser's language (Turkish or English), else English – set before the first paint
  applyLanguage(settings.get().language);
  // the opening film covers the screen while the game loads underneath it
  if (introWanted()) void playIntro();

  // … and a new visitor on the web reads the page's own introduction first
  const gameReady = holdFirstText();

  const hall = new ThroneHall();
  // The hall sits behind every screen; the main menu draws its own hall over it, so there it pauses.
  const syncMotion = () => hall.setEnabled(settings.get().animations);
  syncMotion();
  settings.onChange(syncMotion);
  // The hall follows the main-menu theme chosen in the profile.
  hall.setTheme(profiles.get().menuThemeId);
  profiles.onChange((p) => hall.setTheme(p.menuThemeId));
  settings.onChange(() => hall.refreshMotion());

  const game = new GameManager();
  // The engine (Kale) starts in its Web Worker when a computer-opponent mode (training / local match) is opened.

  audio.init();
  await Promise.all([UIManager.preloadAssets(), document.fonts?.ready]);

  // the signed-in account's progress follows it from device to device
  cloud.start();
  const ui = new UIManager(document.getElementById('app')!, game);
  ui.onScreen = (id) => {
    audio.music.setMatch(id === 'game');
    hall.setMode(id === 'menu' || id === 'welcome' ? 'covered' : 'dim');
    syncMotion();
  };
  ui.start();
  gameReady();
  onAndroidBack(() => void ui.handleBack());
  document.body.classList.add('booted');

  // Exposed for automated tests / debugging only.
  (window as unknown as { __chess: unknown }).__chess = { game, audio, voice, back: () => void ui.handleBack() };
}

void boot();
