/* 卡牌工坊桌面版主进程。本地协议 + 无 Node 渲染进程。 */

const { app, BrowserWindow, Menu, dialog, protocol, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');

const SCHEME = 'cardforge';
const APP_ROOT = path.join(__dirname, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2',
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

app.setName('卡牌工坊');
app.setAppUserModelId('com.cardforge.app');

let mainWindow = null;

async function registerAppProtocol() {
  await protocol.handle(SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === '/' || pathname.endsWith('/')) pathname += 'index.html';

      const target = path.resolve(APP_ROOT, `.${pathname}`);
      if (target !== APP_ROOT && !target.startsWith(APP_ROOT + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }

      const data = await fs.readFile(target);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function setupDownloads() {
  session.defaultSession.on('will-download', (event, item) => {
    const defaultPath = path.join(app.getPath('downloads'), item.getFilename());
    const extension = path.extname(item.getFilename()).toLowerCase();
    const filter = extension === '.svg'
      ? { name: 'SVG 矢量图', extensions: ['svg'] }
      : extension === '.webp'
        ? { name: 'WebP 图片', extensions: ['webp'] }
        : (extension === '.jpg' || extension === '.jpeg')
          ? { name: 'JPEG 图片', extensions: ['jpg', 'jpeg'] }
          : { name: 'PNG 图片', extensions: ['png'] };
    const result = dialog.showSaveDialogSync(mainWindow, {
      title: '保存卡牌文件',
      defaultPath,
      filters: [filter],
    });

    if (!result) {
      item.cancel();
      return;
    }
    item.setSavePath(result);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 920,
    minWidth: 960,
    minHeight: 680,
    show: false,
    backgroundColor: '#070a10',
    title: '卡牌工坊',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadURL(`${SCHEME}://app/index.html`);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${SCHEME}://app/`)) event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    if (process.env.CARDFORGE_USER_DATA) {
      app.setPath('userData', process.env.CARDFORGE_USER_DATA);
    } else {
      app.setPath('userData', path.join(app.getPath('appData'), 'CardForge'));
    }

    await registerAppProtocol();
    Menu.setApplicationMenu(null);
    setupDownloads();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
