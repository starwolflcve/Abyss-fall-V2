'use strict';
// Version installable (Mac / Windows) : ouvre le jeu web dans sa propre fenêtre.
const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

const isMac = process.platform === 'darwin';
let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    title: 'Abyss Fall',
    backgroundColor: '#05070a',
    show: false,
    webPreferences: { devTools: !app.isPackaged },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });

  // le jeu est entièrement local : jamais d'autre page ni de nouvelle fenêtre
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // F11 : plein écran sous Windows (sur Mac, c'est dans le menu Présentation)
  win.webContents.on('before-input-event', (e, input) => {
    if (!isMac && input.type === 'keyDown' && input.key === 'F11' && !input.isAutoRepeat) {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });

  win.loadFile(path.join(__dirname, '..', 'index.html'));
}

function buildMenu() {
  if (!isMac) { Menu.setApplicationMenu(null); return; }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about', label: 'À propos d’Abyss Fall' },
        { type: 'separator' },
        { role: 'hide', label: 'Masquer Abyss Fall' },
        { role: 'hideOthers', label: 'Masquer les autres' },
        { type: 'separator' },
        { role: 'quit', label: 'Quitter Abyss Fall' },
      ],
    },
    { label: 'Présentation', submenu: [{ role: 'togglefullscreen', label: 'Plein écran' }] },
    { label: 'Fenêtre', submenu: [{ role: 'minimize', label: 'Réduire' }, { role: 'close', label: 'Fermer' }] },
  ]));
}

// une seule instance : deux fenêtres se disputeraient la même sauvegarde
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => { buildMenu(); createWindow(); });
  app.on('window-all-closed', () => app.quit());
}
