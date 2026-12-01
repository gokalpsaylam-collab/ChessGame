/** Entry point – wires the managers together. */
import './styles.css';
import { GameManager } from './game/GameManager';
import { UIManager } from './ui/UIManager';
import { AmbientBackdrop } from './ui/ambient';
import { audio } from './audio/AudioManager';
import { settings } from './settings/SettingsManager';
import { setLanguage, t } from './i18n/i18n';

async function boot(): Promise<void> {
  // The interface ships in English; the i18n layer stays in place for future languages.
  setLanguage('en');
  document.title = t('app.title');

  const backdrop = new AmbientBackdrop();
  backdrop.setEnabled(settings.get().animations);
  settings.onChange((s) => backdrop.setEnabled(s.animations));

  const game = new GameManager();
  game.preloadAI(); // load Stockfish in the background while menus are shown

  await Promise.all([UIManager.preloadAssets(), audio.init(), document.fonts?.ready]);

  const ui = new UIManager(document.getElementById('app')!, game);
  ui.start();
  document.body.classList.add('booted');

  // Exposed for automated tests / debugging only.
  (window as unknown as { __chess: unknown }).__chess = { game };
}

void boot();
