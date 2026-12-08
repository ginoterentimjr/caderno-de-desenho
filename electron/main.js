// Caderno de Desenho · aplicativo para Mac e Windows
// Janela do caderno + sobreposição transparente que permite desenhar sobre qualquer aplicativo.
const { app, BrowserWindow, screen, globalShortcut, ipcMain, Tray, Menu, nativeImage, protocol, net, shell, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const BASE = 'app://caderno/index.html';
// A interface vem da página publicada: cada melhoria chega sozinha, sem reinstalar.
// Sem internet, usa a última cópia baixada; na primeira vez sem rede, a cópia que veio no instalador.
const REMOTE = 'https://ginoterentimjr.github.io/caderno-de-desenho';
const RELEASES_API = 'https://api.github.com/repos/ginoterentimjr/caderno-de-desenho/releases/latest';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.txt': 'text/plain' };
const mime = f => MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
let webVersion = null;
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

// Atualizar: recarrega a interface publicada e confere se há um instalador novo (mudança no próprio aplicativo).
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function latestInstaller() {
  try {
    const r = await net.fetch(RELEASES_API, { headers: { 'User-Agent': 'caderno-de-desenho' } }); if (!r.ok) return null;
    const j = await r.json(), tag = String(j.tag_name || '').replace(/^v/, '');
    const prefs = process.platform === 'darwin' ? [/\.pkg$/, /\.dmg$/] : [/win-x64\.exe$/];
    let asset = null; for (const want of prefs) { asset = asset || (j.assets || []).find(a => want.test(a.name)); }
    return { version: tag, url: asset ? asset.browser_download_url : j.html_url, page: j.html_url };
  } catch (e) { return null; }
}
// Só pede reinstalação quando o próprio aplicativo (a parte instalada) mudou: o instalador novo traz a marca "app" nas notas.
async function checkInstaller(silent) {
  const info = await latestInstaller();
  const current = app.getVersion();
  if (!info || !newer(info.version, current)) return { current, latest: info && info.version, web: webVersion, needsInstall: false };
  return { current, latest: info.version, web: webVersion, needsInstall: true, url: info.url };
}
ipcMain.handle('check-update', () => checkInstaller(false));
ipcMain.on('reload-all', () => { for (const w of [notebook, overlay]) if (w && !w.isDestroyed()) w.webContents.reloadIgnoringCache(); });
ipcMain.on('download-installer', async (_e, url) => { if (/^https:\/\/github\.com\/ginoterentimjr\/caderno-de-desenho\//.test(url)) shell.openExternal(url); });
ipcMain.handle('app-version', () => app.getVersion());
// Baixa o instalador pelo próprio aplicativo e o abre: o macOS não marca o arquivo como vindo da internet,
// então o instalador abre sem a trava de desenvolvedor não identificado. O instalador fecha o app e instala a versão limpa.
const OK_URL = /^https:\/\/github\.com\/ginoterentimjr\/caderno-de-desenho\/releases\/download\//;
ipcMain.handle('install-update', (e, url) => installFromUrl(url, e.sender));
async function installFromUrl(url, sender) {
  if (!OK_URL.test(url)) return { ok: false, error: 'endereço inválido' };
  const reply = (pct) => { try { if (sender && !sender.isDestroyed()) sender.send('update-progress', pct); } catch (_) {} };
  try {
    const r = await net.fetch(url, { headers: { 'User-Agent': 'caderno-de-desenho' } });
    if (!r.ok || !r.body) return { ok: false, error: `HTTP ${r.status}` };
    const total = Number(r.headers.get('content-length')) || 0, chunks = []; let got = 0, last = -1;
    const reader = r.body.getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(Buffer.from(value)); got += value.length;
      const pct = total ? Math.floor(got / total * 100) : -1; if (pct !== last) { last = pct; reply(pct); } }
    const file = path.join(app.getPath('downloads'), decodeURIComponent(url.split('/').pop()));
    fs.writeFileSync(file, Buffer.concat(chunks));
    const err = await shell.openPath(file);
    if (err) return { ok: false, error: err };
    setTimeout(() => app.quit(), 2500);
    return { ok: true, file };
  } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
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
  const CACHE = path.join(app.getPath('userData'), 'interface');
  protocol.handle('app', async req => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname); if (p === '/' || !p) p = '/index.html';
    const rel = path.normalize(p).replace(/^[\\/]+/, '');
    const local = path.join(ROOT, rel), cached = path.join(CACHE, rel);
    if (rel.startsWith('..') || !local.startsWith(ROOT) || !cached.startsWith(CACHE)) return new Response('Acesso negado', { status: 403 });
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), rel.endsWith('.html') ? 3000 : 6000);
      const r = await net.fetch(`${REMOTE}/${rel.split(path.sep).join('/')}?t=${Date.now()}`, { signal: ctl.signal, bypassCustomProtocolHandlers: true });
      clearTimeout(t);
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        fs.mkdirSync(path.dirname(cached), { recursive: true }); fs.writeFileSync(cached, buf);
        if (rel === 'index.html') { const m = buf.toString('utf8').match(/const VERSION = '([^']+)'/); if (m) webVersion = m[1]; }
        return new Response(buf, { headers: { 'content-type': mime(rel) } });
      }
    } catch (e) { /* sem rede: segue para a cópia guardada */ }
    const file = fs.existsSync(cached) ? cached : local;
    try { return new Response(fs.readFileSync(file), { headers: { 'content-type': mime(rel) } }); }
    catch (e) { return new Response('Arquivo não encontrado', { status: 404 }); }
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
  // Aviso, uma vez por versão, quando houver instalador novo do próprio aplicativo
  setTimeout(async () => {
    const r = await checkInstaller(true); if (!r.needsInstall) return;
    const { response } = await dialog.showMessageBox({ type: 'info', buttons: ['Instalar agora', 'Depois'], defaultId: 0,
      message: `Há uma versão nova do Caderno de Desenho (${r.latest}).`,
      detail: 'O instalador é baixado e aberto pelo próprio aplicativo: ele fecha o Caderno de Desenho, remove a versão anterior e instala a nova. Cadernos e preferências ficam preservados.' });
    if (response === 0) {
      const res = await installFromUrl(r.url, notebook && !notebook.isDestroyed() ? notebook.webContents : null);
      if (!res.ok) shell.openExternal(r.url);
    }
  }, 5000);
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { app.quit(); });
app.on('activate', () => { if (!overlay || !overlay.isVisible()) openNotebook(); });
