import { contextBridge, ipcRenderer } from 'electron';

export type ThemeMode = 'auto' | 'carbon' | 'field';
export type MediaCommand = 'play-pause' | 'next' | 'prev' | 'stop';

export interface DesktopServerConfig {
  serverUrl: string;
  accessSecret: string;
  username: string;
  password: string;
}

export interface DesktopPlaybackState {
  title: string | null;
  artist: string | null;
  isPlaying: boolean;
  hasTrack: boolean;
}

export interface DesktopCacheStats {
  coversBytes: number;
  coversCount: number;
  tracksBytes: number;
  tracksCount: number;
  totalBytes: number;
  limitBytes: number;
}

export interface DesktopUpdaterState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';
  currentVersion: string;
  version?: string;
  percent?: number;
  error?: string;
}

const api = {
  isDesktop: true as const,
  platform: process.platform,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize') as Promise<void>,
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize') as Promise<void>,
    close: () => ipcRenderer.invoke('window:close') as Promise<void>,
    isMaximized: () => ipcRenderer.invoke('window:is-maximized') as Promise<boolean>,
    restoreNormalSize: () => ipcRenderer.invoke('window:restore-normal-size') as Promise<void>,
    onMaximizedChange: (callback: (maximized: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => {
        callback(maximized);
      };
      ipcRenderer.on('window:maximized-changed', listener);
      return () => {
        ipcRenderer.removeListener('window:maximized-changed', listener);
      };
    },
    onVisibilityChange: (callback: (visible: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, visible: boolean) => {
        callback(visible);
      };
      ipcRenderer.on('window:visibility-changed', listener);
      return () => {
        ipcRenderer.removeListener('window:visibility-changed', listener);
      };
    },
  },
  theme: {
    set: (mode: ThemeMode) => ipcRenderer.invoke('theme:set', mode) as Promise<void>,
  },
  network: {
    setServerConfig: (config: DesktopServerConfig | null) =>
      ipcRenderer.invoke('network:set-server-config', config) as Promise<void>,
  },
  cache: {
    preloadTrack: (payload: { songId: string; quality: string; bitRate?: number }) =>
      ipcRenderer.invoke('cache:preload-track', payload) as Promise<void>,
    invalidateTrack: (songId: string) =>
      ipcRenderer.invoke('cache:invalidate-track', songId) as Promise<void>,
    invalidateCover: (ids?: string[]) =>
      ipcRenderer.invoke('cache:invalidate-cover', ids) as Promise<void>,
    getStats: () => ipcRenderer.invoke('cache:get-stats') as Promise<DesktopCacheStats>,
    clear: () => ipcRenderer.invoke('cache:clear') as Promise<DesktopCacheStats>,
  },
  settings: {
    setMinimizeToTray: (enabled: boolean) =>
      ipcRenderer.invoke('settings:set-minimize-to-tray', enabled) as Promise<void>,
  },
  updater: {
    getState: () => ipcRenderer.invoke('updater:get-state') as Promise<DesktopUpdaterState>,
    checkForUpdates: () => ipcRenderer.invoke('updater:check') as Promise<DesktopUpdaterState>,
    installNow: () => ipcRenderer.invoke('updater:install') as Promise<void>,
    onStatus: (callback: (state: DesktopUpdaterState) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: DesktopUpdaterState) => {
        callback(state);
      };
      ipcRenderer.on('updater:status', listener);
      return () => {
        ipcRenderer.removeListener('updater:status', listener);
      };
    },
  },
  playback: {
    updateState: (state: DesktopPlaybackState) =>
      ipcRenderer.invoke('playback:update-state', state) as Promise<void>,
    onMediaCommand: (callback: (command: MediaCommand) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, command: MediaCommand) => {
        callback(command);
      };
      ipcRenderer.on('media:command', listener);
      return () => {
        ipcRenderer.removeListener('media:command', listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld('myousic', api);
