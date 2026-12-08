// Caderno de Desenho · aplicativo para Mac e Windows
// Janela do caderno + sobreposição transparente que permite desenhar sobre qualquer aplicativo.
const { app, BrowserWindow, screen, globalShortcut, ipcMain, Tray, Menu, nativeImage, protocol, net } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const BASE = 'app://caderno/index.html';
let overlay = null, notebook = null, tray = null, displayIdx = 0, mode = 'draw';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => openNotebook());

function displays() { return screen.getAllDisplays(); }

function openNotebook() {
  if (notebook && !notebook.isDestroyed()) { notebook.show(); notebook.focus(); return; }
  notebook = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600, backgroundColor: '#15171c', title: 'Caderno de Desenho',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  notebook.loadURL(BASE);
  notebook.on('closed', () => { notebook = null; if (!overlay || !overlay.isVisible()) app.quit(); });
}

function createOverlay() {
  const ds = displays();
  const near = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  displayIdx = Math.max(0, ds.findIndex(d => d.id === near.id));
  const b = ds[displayIdx].bounds;
  overlay = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    transparent: true, backgroundColor: '#00000000', frame: false, hasShadow: false, show: false,
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, enableLargerThanScreen: true, roundedCorners: false,
    title: 'Caderno de Desenho: sobreposição',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.loadURL(BASE + '?mode=overlay');
  overlay.once('ready-to-show', () => { overlay.setBounds(b); overlay.show(); overlay.focus(); });
  overlay.on('closed', () => { overlay = null; buildTray(); });
}

// Ao entrar no modo de desenhar na tela, a folha do caderno sai da frente: fica só a barra lateral.
function hideNotebook() { if (notebook && !notebook.isDestroyed() && notebook.isVisible()) notebook.hide(); }
function backToNotebook() {
  if (overlay) { send('save-now'); overlay.hide(); }
  openNotebook(); buildTray();
}
function quitApp() { if (overlay) send('save-now'); setTimeout(() => app.quit(), 350); }
function showOverlay(drawMode = true) {
  hideNotebook();
  if (!overlay) createOverlay();
  else { overlay.showInactive(); overlay.setAlwaysOnTop(true, 'screen-saver'); }
  if (drawMode) send('draw');
  buildTray();
}
function send(cmd) {
  if (!overlay) return;
  const go = () => overlay && overlay.webContents.send('command', cmd);
  if (overlay.webContents.isLoading()) overlay.webContents.once('did-finish-load', go); else go();
}
function setMode(m) {
  mode = m; if (!overlay) return;
  if (m === 'interact') { overlay.setIgnoreMouseEvents(true, { forward: true }); overlay.blur(); }
  else { overlay.setIgnoreMouseEvents(false); overlay.focus(); }
  buildTray();
}
function moveToDisplay(i) {
  const ds = displays(); if (!overlay || !ds.length) return;
  displayIdx = ((i % ds.length) + ds.length) % ds.length;
  overlay.setBounds(ds[displayIdx].bounds); buildTray();
}

function trayIcon() {
  const f = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png';
  const img = nativeImage.createFromPath(path.join(__dirname, f));
  if (process.platform === 'darwin') img.setTemplateImage(true);
  return img;
}
function buildTray() {
  if (!tray) { tray = new Tray(trayIcon()); tray.setToolTip('Caderno de Desenho'); tray.on('click', () => { if (process.platform !== 'darwin') openNotebook(); }); }
  const ds = displays();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Desenhar sobre a tela', accelerator: 'Control+Alt+D', click: () => { showOverlay(true); } },
    { label: 'Usar o aplicativo por baixo', enabled: !!overlay, click: () => send('interact-mode') },
    { label: 'Ocultar ou mostrar a sobreposição', accelerator: 'Control+Alt+H', enabled: !!overlay, click: toggleVisible },
    { label: 'Apagar todos os traços', accelerator: 'Control+Alt+C', enabled: !!overlay, click: () => send('clear') },
    { type: 'separator' },
    { label: 'Tela da sobreposição', enabled: !!overlay && ds.length > 1, submenu: ds.map((d, i) => ({
      label: `Tela ${i + 1} (${d.size.width} × ${d.size.height})${d.id === screen.getPrimaryDisplay().id ? ', principal' : ''}`,
      type: 'radio', checked: i === displayIdx, click: () => moveToDisplay(i) })) },
    { type: 'separator' },
    { label: 'Voltar ao caderno', click: backToNotebook },
    { label: 'Sair do Caderno de Desenho', click: quitApp }
  ]));
}
function toggleVisible() {
  if (!overlay) { showOverlay(true); return; }
  if (overlay.isVisible()) overlay.hide(); else { overlay.showInactive(); overlay.setAlwaysOnTop(true, 'screen-saver'); }
}

ipcMain.on('set-mode', (_e, m) => setMode(m));
ipcMain.on('set-ignore', (_e, v) => { if (overlay && mode === 'interact') overlay.setIgnoreMouseEvents(!!v, { forward: true }); });
ipcMain.on('next-display', () => moveToDisplay(displayIdx + 1));
ipcMain.on('hide-overlay', () => overlay && overlay.hide());
ipcMain.on('quit-overlay', () => overlay && overlay.close());
ipcMain.on('quit-app', quitApp);
ipcMain.on('open-notebook', backToNotebook);
ipcMain.on('start-overlay', () => showOverlay(true));

app.whenReady().then(() => {
  protocol.handle('app', req => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname); if (p === '/' || !p) p = '/index.html';
    const file = path.normalize(path.join(ROOT, p));
    if (!file.startsWith(ROOT)) return new Response('Acesso negado', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const keys = {
    'Control+Alt+D': () => { if (!overlay || !overlay.isVisible()) showOverlay(true); else send('toggle'); },
    'Control+Alt+H': toggleVisible,
    'Control+Alt+C': () => send('clear'),
    'Control+Alt+Z': () => send('undo'),
    'Control+Alt+B': () => { showOverlay(false); send('tool:pen'); },
    'Control+Alt+E': () => { showOverlay(false); send('tool:eraser'); },
    'Control+Alt+P': () => { showOverlay(false); send('tool:laser'); },
    'Control+Alt+M': () => { showOverlay(false); send('tool:hl'); }
  };
  for (const [k, fn] of Object.entries(keys)) { try { globalShortcut.register(k, fn); } catch (e) {} }
  screen.on('display-removed', () => moveToDisplay(0));
  screen.on('display-added', buildTray);
  buildTray();
  openNotebook();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { app.quit(); });
app.on('activate', () => { if (!overlay || !overlay.isVisible()) openNotebook(); });
