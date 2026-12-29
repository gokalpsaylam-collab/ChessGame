/** Entry point: fonts and styles, then (in the iOS app) the saved data, then the game. */
// Spectral is bundled with the game (works offline and in the iOS app; no font requests to third parties)
import '@fontsource/spectral/latin-400.css';
import '@fontsource/spectral/latin-ext-400.css';
import '@fontsource/spectral/latin-400-italic.css';
import '@fontsource/spectral/latin-ext-400-italic.css';
import '@fontsource/spectral/latin-500.css';
import '@fontsource/spectral/latin-ext-500.css';
import '@fontsource/spectral/latin-500-italic.css';
import '@fontsource/spectral/latin-ext-500-italic.css';
import '@fontsource/spectral/latin-600.css';
import '@fontsource/spectral/latin-ext-600.css';
import '@fontsource/spectral/latin-700.css';
import '@fontsource/spectral/latin-ext-700.css';
import '@fontsource/spectral/latin-800.css';
import '@fontsource/spectral/latin-ext-800.css';
import './styles.css';
import './match.css';
import './frames.css';
import './social.css';
import './menu-dock.css';
import './profile-screens.css';
import './fit.css';
import { restoreNativeStorage } from './platform/native';
import { registerApp } from './pwa/register';

// The settings and profile stores read localStorage as soon as their modules load,
// so the game is imported only after the app's saved data has been put back.
void restoreNativeStorage().then(() => import('./app'));
// the installable web app: offline play after the first visit (production builds in a browser only)
registerApp();
