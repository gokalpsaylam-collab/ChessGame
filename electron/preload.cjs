// Tells the page it runs in the desktop app (src/ui/kit.ts isDesktopShell: the menu's exit button
// closes the window instead of telling a browser tab how to leave). Nothing else is exposed.
const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('electronAPI', { desktop: true });
