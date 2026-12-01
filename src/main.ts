/** Entry point – wires the managers together. */
import './styles.css';
import { GameManager } from './game/GameManager';
import { UIManager } from './ui/UIManager';
import { audio } from './audio/AudioManager';
import { settings } from './settings/SettingsManager';
import { setLanguage, t } from './i18n/i18n';

async function boot(): Promise<void> {
  setLanguage(settings.get().language);
  document.title = t('app.title');

  const game = new GameManager();
  game.preloadAI(); // load Stockfish in the background while menus are shown

  await Promise.all([UIManager.preloadAssets(), audio.init()]);

  const ui = new UIManager(document.getElementById('app')!, game);
  ui.start();

  // Exposed for automated tests / debugging only.
  (window as unknown as { __chess: unknown }).__chess = { game };
}

void boot();
