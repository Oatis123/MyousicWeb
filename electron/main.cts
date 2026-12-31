import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  globalShortcut,
  ipcMain,
  nativeImage,
  nativeTheme,
  protocol,
  screen,
  session,
  shell,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { autoUpdater } from 'electron-updater';
import { MediaDiskCache, type SubsonicServerCredentials } from './cache.cjs';

type ThemeMode = 'auto' | 'carbon' | 'field';
type MediaCommand = 'play-pause' | 'next' | 'prev' | 'stop';

interface UpdaterState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';
  currentVersion: string;
  version?: string;
  percent?: number;
  error?: string;
}

interface DesktopServerConfig extends SubsonicServerCredentials {}

// Register privileged custom protocol for local disk-backed cover & track prefix cache.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'myousic-cache',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

interface DesktopPlaybackState {
  title: string | null;
  artist: string | null;
  isPlaying: boolean;
  hasTrack: boolean;
}

interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 820;
const MIN_WIDTH = 340;
const MIN_HEIGHT = 240;
const NORMAL_THRESHOLD_W = 560;
const NORMAL_THRESHOLD_H = 480;
const CARBON_BG = '#0B0B0C';
const FIELD_BG = '#E7EBEC';

const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let mediaCache: MediaDiskCache | null = null;
let isQuitting = false;
let minimizeToTray = true;
let activeTheme: ThemeMode = 'auto';
let lastNormalBounds: { width: number; height: number } = {
  width: DEFAULT_WIDTH,
  height: DEFAULT_HEIGHT,
};

let activeServerOrigin: string | null = null;
let activeAccessSecret = '';

let playbackState: DesktopPlaybackState = {
  title: null,
  artist: null,
  isPlaying: false,
  hasTrack: false,
};

let updaterState: UpdaterState = {
  status: 'idle',
  currentVersion: app.getVersion(),
};
let updateCheckInterval: NodeJS.Timeout | null = null;

// Enforce single app instance on Windows/desktop.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showAndFocusWindow();
  });
}

function getWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState(): WindowState {
  try {
    const raw = fs.readFileSync(getWindowStatePath(), 'utf-8');
    const parsed = JSON.parse(raw) as Partial<WindowState>;
    const width =
      typeof parsed.width === 'number' && parsed.width >= MIN_WIDTH ? parsed.width : DEFAULT_WIDTH;
    const height =
      typeof parsed.height === 'number' && parsed.height >= MIN_HEIGHT
        ? parsed.height
        : DEFAULT_HEIGHT;

    const state: WindowState = {
      width,
      height,
      isMaximized: Boolean(parsed.isMaximized),
    };

    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      const visible = screen.getAllDisplays().some((display) => {
        const area = display.workArea;
        return (
          parsed.x! < area.x + area.width - 80 &&
          parsed.x! + width > area.x + 80 &&
          parsed.y! < area.y + area.height - 80 &&
          parsed.y! + height > area.y + 80
        );
      });
      if (visible) {
        state.x = parsed.x;
        state.y = parsed.y;
      }
    }
    return state;
  } catch {
    return {
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      isMaximized: false,
    };
  }
}

function saveWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const state: WindowState = {
      x: bounds.x,
      y: bounds.y,
      width: Math.max(MIN_WIDTH, bounds.width),
      height: Math.max(MIN_HEIGHT, bounds.height),
      isMaximized,
    };
    fs.mkdirSync(path.dirname(getWindowStatePath()), { recursive: true });
    fs.writeFileSync(getWindowStatePath(), JSON.stringify(state), 'utf-8');
  } catch {
    // Ignore disk persistence errors.
  }
}

function resolveBackgroundColor(mode: ThemeMode): string {
  if (mode === 'carbon') return CARBON_BG;
  if (mode === 'field') return FIELD_BG;
  return nativeTheme.shouldUseDarkColors ? CARBON_BG : FIELD_BG;
}

function applyThemeToWindow(mode: ThemeMode): void {
  activeTheme = mode;
  nativeTheme.themeSource = mode === 'carbon' ? 'dark' : mode === 'field' ? 'light' : 'system';
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(resolveBackgroundColor(mode));
  }
}

function loadAssetImage(filename: string): Electron.NativeImage {
  const candidates = [
    path.join(__dirname, 'assets', filename),
    path.join(app.getAppPath(), 'build', filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const buffer = fs.readFileSync(candidate);
        const img = nativeImage.createFromBuffer(buffer);
        if (!img.isEmpty()) return img;
      } catch {
        // Try next candidate.
      }
    }
  }
  return nativeImage.createEmpty();
}

function parseOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    // Invalid URL.
  }
  return null;
}

function setupNetworkHooks(): void {
  const webRequest = session.defaultSession.webRequest;

  // Inject Cloudflare WAF access secret header on all requests to the configured Subsonic origin.
  webRequest.onBeforeSendHeaders((details, callback) => {
    if (activeServerOrigin && activeAccessSecret) {
      try {
        if (new URL(details.url).origin === activeServerOrigin) {
          const requestHeaders = { ...details.requestHeaders };
          requestHeaders['X-Music-Key'] = activeAccessSecret;
          callback({ requestHeaders });
          return;
        }
      } catch {
        // Ignore malformed URLs.
      }
    }
    callback({ requestHeaders: details.requestHeaders });
  });

  // Normalize CORS headers for the configured Subsonic origin so Web Audio AnalyserNode works unrestricted.
  webRequest.onHeadersReceived((details, callback) => {
    if (activeServerOrigin) {
      try {
        if (new URL(details.url).origin === activeServerOrigin) {
          const headers: Record<string, string | string[]> = {};
          for (const [key, value] of Object.entries(details.responseHeaders ?? {})) {
            const lower = key.toLowerCase();
            if (
              lower === 'access-control-allow-origin' ||
              lower === 'access-control-allow-headers' ||
              lower === 'access-control-allow-methods' ||
              lower === 'access-control-expose-headers' ||
              lower === 'access-control-allow-credentials'
            ) {
              continue;
            }
            headers[key] = value;
          }

          headers['Access-Control-Allow-Origin'] = ['*'];
          headers['Access-Control-Allow-Methods'] = ['GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS'];
          headers['Access-Control-Allow-Headers'] = ['*'];
          headers['Access-Control-Expose-Headers'] = [
            'Content-Length, Content-Range, Accept-Ranges, Content-Type',
          ];

          if (details.method === 'OPTIONS') {
            callback({
              responseHeaders: headers,
              statusLine: 'HTTP/1.1 204 No Content',
            });
            return;
          }

          callback({ responseHeaders: headers });
          return;
        }
      } catch {
        // Ignore malformed URLs.
      }
    }
    callback({ responseHeaders: details.responseHeaders });
  });
}

function showAndFocusWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
}

function sendMediaCommand(command: MediaCommand): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('media:command', command);
}

function updateTrayUI(): void {
  if (!tray) return;

  const trackLabel =
    playbackState.hasTrack && playbackState.title
      ? playbackState.artist
        ? `${playbackState.artist} — ${playbackState.title}`
        : playbackState.title
      : 'Ничего не играет';

  const shortTrack = trackLabel.length > 46 ? `${trackLabel.slice(0, 45)}…` : trackLabel;
  tray.setToolTip(playbackState.hasTrack ? `myousic — ${shortTrack}` : 'myousic');

  const menu = Menu.buildFromTemplate([
    {
      label: shortTrack,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: playbackState.isPlaying ? 'Пауза' : 'Воспроизвести',
      enabled: playbackState.hasTrack,
      click: () => sendMediaCommand('play-pause'),
    },
    {
      label: 'Следующий трек',
      enabled: playbackState.hasTrack,
      click: () => sendMediaCommand('next'),
    },
    {
      label: 'Предыдущий трек',
      enabled: playbackState.hasTrack,
      click: () => sendMediaCommand('prev'),
    },
    { type: 'separator' },
    {
      label: 'Открыть myousic',
      click: () => showAndFocusWindow(),
    },
    {
      label: 'Выход',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function setupTray(): void {
  if (tray) return;
  const icon = loadAssetImage('tray.png');
  tray = new Tray(icon);
  tray.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()) {
      mainWindow.focus();
    } else {
      showAndFocusWindow();
    }
  });
  tray.on('double-click', () => showAndFocusWindow());
  updateTrayUI();
}

function registerMediaShortcuts(): void {
  const bindings: Array<[string, MediaCommand]> = [
    ['MediaPlayPause', 'play-pause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev'],
    ['MediaStop', 'stop'],
  ];

  for (const [accelerator, command] of bindings) {
    try {
      globalShortcut.register(accelerator, () => {
        sendMediaCommand(command);
      });
    } catch {
      // Shortcut may already be claimed by another application.
    }
  }
}

function createMainWindow(): void {
  const state = loadWindowState();
  if (state.width >= NORMAL_THRESHOLD_W && state.height >= NORMAL_THRESHOLD_H) {
    lastNormalBounds = { width: state.width, height: state.height };
  }
  const windowIcon = loadAssetImage('icon.png');

  mainWindow = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    show: false,
    title: 'myousic',
    icon: windowIcon.isEmpty() ? undefined : windowIcon,
    backgroundColor: resolveBackgroundColor(activeTheme),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.setMenu(null);

  if (state.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  const emitMaximized = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('window:maximized-changed', mainWindow.isMaximized());
  };

  const emitVisibility = (visible: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('window:visibility-changed', visible);
  };

  mainWindow.on('hide', () => emitVisibility(false));
  mainWindow.on('minimize', () => emitVisibility(false));
  mainWindow.on('show', () => emitVisibility(true));
  mainWindow.on('restore', () => emitVisibility(true));

  mainWindow.on('maximize', () => {
    emitMaximized();
    if (mainWindow) saveWindowState(mainWindow);
  });
  mainWindow.on('unmaximize', () => {
    emitMaximized();
    if (mainWindow) saveWindowState(mainWindow);
  });
  mainWindow.on('resize', () => {
    if (mainWindow && !mainWindow.isMaximized()) {
      const b = mainWindow.getBounds();
      if (b.width >= NORMAL_THRESHOLD_W && b.height >= NORMAL_THRESHOLD_H) {
        lastNormalBounds = { width: b.width, height: b.height };
      }
      saveWindowState(mainWindow);
    }
  });
  mainWindow.on('move', () => {
    if (mainWindow && !mainWindow.isMaximized()) saveWindowState(mainWindow);
  });

  mainWindow.on('close', (event) => {
    if (mainWindow) saveWindowState(mainWindow);
    if (!isQuitting && minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Open external links safely in the user's default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore invalid URL.
    }
    return { action: 'deny' };
  });

  if (DEV_SERVER_URL) {
    void mainWindow.loadURL(DEV_SERVER_URL);
  } else {
    const indexHtml = path.join(app.getAppPath(), 'dist', 'index.html');
    void mainWindow.loadFile(indexHtml);
  }
}

function setupIpc(): void {
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });

  ipcMain.handle('window:close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('window:is-maximized', () => {
    return mainWindow?.isMaximized() ?? false;
  });

  ipcMain.handle('window:restore-normal-size', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    const current = mainWindow.getBounds();
    const display = screen.getDisplayMatching(current);
    const workArea = display.workArea;
    const targetW = Math.min(Math.max(lastNormalBounds.width, 980), workArea.width);
    const targetH = Math.min(Math.max(lastNormalBounds.height, 680), workArea.height);
    const x = Math.max(
      workArea.x,
      Math.min(current.x, workArea.x + workArea.width - targetW),
    );
    const y = Math.max(
      workArea.y,
      Math.min(current.y, workArea.y + workArea.height - targetH),
    );
    mainWindow.setBounds({ x, y, width: targetW, height: targetH }, true);
    saveWindowState(mainWindow);
  });

  ipcMain.handle('theme:set', (_event, mode: ThemeMode) => {
    if (mode === 'auto' || mode === 'carbon' || mode === 'field') {
      applyThemeToWindow(mode);
    }
  });

  ipcMain.handle('network:set-server-config', (_event, config: DesktopServerConfig | null) => {
    if (!config || !config.serverUrl) {
      activeServerOrigin = null;
      activeAccessSecret = '';
      mediaCache?.setCredentials(null);
      return;
    }
    activeServerOrigin = parseOrigin(config.serverUrl);
    activeAccessSecret = typeof config.accessSecret === 'string' ? config.accessSecret.trim() : '';
    mediaCache?.setCredentials(config);
  });

  ipcMain.handle(
    'cache:preload-track',
    (_event, payload: { songId: string; quality: string; bitRate?: number }) => {
      if (!mediaCache || !payload?.songId) return;
      void mediaCache.preloadTrackPrefix(
        payload.songId,
        payload.quality || 'raw',
        payload.bitRate,
      );
    },
  );

  ipcMain.handle('cache:get-stats', () => {
    return (
      mediaCache?.getStats() ?? {
        coversBytes: 0,
        coversCount: 0,
        tracksBytes: 0,
        tracksCount: 0,
        totalBytes: 0,
        limitBytes: 2 * 1024 * 1024 * 1024,
      }
    );
  });

  ipcMain.handle('cache:clear', () => {
    return (
      mediaCache?.clearAll() ?? {
        coversBytes: 0,
        coversCount: 0,
        tracksBytes: 0,
        tracksCount: 0,
        totalBytes: 0,
        limitBytes: 2 * 1024 * 1024 * 1024,
      }
    );
  });

  ipcMain.handle('cache:invalidate-track', (_event, songId: string) => {
    if (!mediaCache || !songId) return;
    mediaCache.invalidateTrack(songId);
  });

  ipcMain.handle('cache:invalidate-cover', (_event, ids?: string[]) => {
    if (!mediaCache) return;
    mediaCache.invalidateCovers(Array.isArray(ids) ? ids : undefined);
  });

  ipcMain.handle('settings:set-minimize-to-tray', (_event, enabled: boolean) => {
    minimizeToTray = Boolean(enabled);
  });

  ipcMain.handle('updater:get-state', () => {
    return updaterState;
  });

  ipcMain.handle('updater:check', async () => {
    if (!app.isPackaged) {
      broadcastUpdaterState({
        status: 'not-available',
        currentVersion: app.getVersion(),
      });
      return updaterState;
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      broadcastUpdaterState({
        status: 'error',
        currentVersion: app.getVersion(),
        error: err instanceof Error ? err.message : 'Не удалось проверить обновления',
      });
    }
    return updaterState;
  });

  ipcMain.handle('updater:install', () => {
    if (updaterState.status === 'downloaded') {
      isQuitting = true;
      autoUpdater.quitAndInstall(false, true);
    }
  });

  ipcMain.handle('playback:update-state', (_event, nextState: DesktopPlaybackState) => {
    playbackState = {
      title: nextState?.title ?? null,
      artist: nextState?.artist ?? null,
      isPlaying: Boolean(nextState?.isPlaying),
      hasTrack: Boolean(nextState?.hasTrack),
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      const title =
        playbackState.hasTrack && playbackState.title
          ? playbackState.artist
            ? `${playbackState.title} — ${playbackState.artist} · myousic`
            : `${playbackState.title} · myousic`
          : 'myousic';
      mainWindow.setTitle(title);
    }
    updateTrayUI();
  });
}

function setupCacheProtocol(): void {
  mediaCache = new MediaDiskCache(app.getPath('userData'));

  protocol.handle('myousic-cache', async (request) => {
    if (!mediaCache) {
      return new Response(null, { status: 503 });
    }
    try {
      const parsed = new URL(request.url);
      const id = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      if (parsed.hostname === 'cover') {
        const size = Number(parsed.searchParams.get('size') || '400');
        return await mediaCache.handleCoverRequest(id, Number.isFinite(size) ? size : 400);
      }
      if (parsed.hostname === 'stream') {
        const quality = parsed.searchParams.get('quality') || 'raw';
        const brRaw = parsed.searchParams.get('br');
        const br = brRaw ? Number(brRaw) : undefined;
        return await mediaCache.handleStreamRequest(
          request,
          id,
          quality,
          br && Number.isFinite(br) ? br : undefined,
        );
      }
    } catch {
      // Malformed cache URL.
    }
    return new Response(null, { status: 404 });
  });
}

function broadcastUpdaterState(next: UpdaterState): void {
  updaterState = next;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', next);
  }
}

function setupAutoUpdater(): void {
  updaterState = { status: 'idle', currentVersion: app.getVersion() };
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    broadcastUpdaterState({
      status: 'checking',
      currentVersion: app.getVersion(),
    });
  });

  autoUpdater.on('update-available', (info) => {
    broadcastUpdaterState({
      status: 'available',
      currentVersion: app.getVersion(),
      version: info.version,
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    broadcastUpdaterState({
      status: 'not-available',
      currentVersion: app.getVersion(),
      version: info.version,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    broadcastUpdaterState({
      status: 'downloading',
      currentVersion: app.getVersion(),
      version: updaterState.version,
      percent: Math.round(progress.percent),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    broadcastUpdaterState({
      status: 'downloaded',
      currentVersion: app.getVersion(),
      version: info.version,
      percent: 100,
    });
  });

  autoUpdater.on('error', (err) => {
    broadcastUpdaterState({
      status: 'error',
      currentVersion: app.getVersion(),
      error: err instanceof Error ? err.message : 'Ошибка обновления',
    });
  });

  // Check shortly after launch, then every 6 hours while running.
  setTimeout(() => {
    void autoUpdater.checkForUpdates().catch(() => {});
  }, 5000);

  updateCheckInterval = setInterval(() => {
    void autoUpdater.checkForUpdates().catch(() => {});
  }, 6 * 60 * 60 * 1000);
}

app.setAppUserModelId('tech.oatis.myousic');

app.whenReady().then(() => {
  setupCacheProtocol();
  setupNetworkHooks();
  setupIpc();
  setupTray();
  registerMediaShortcuts();
  createMainWindow();
  setupAutoUpdater();

  nativeTheme.on('updated', () => {
    if (activeTheme === 'auto' && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(resolveBackgroundColor('auto'));
    }
  });

  app.on('activate', () => {
    showAndFocusWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  if (updateCheckInterval) {
    clearInterval(updateCheckInterval);
    updateCheckInterval = null;
  }
  globalShortcut.unregisterAll();
  tray?.destroy();
  tray = null;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && (!minimizeToTray || isQuitting)) {
    app.quit();
  }
});
