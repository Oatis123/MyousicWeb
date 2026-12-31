import type { ThemeMode } from '../store/config';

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

export interface MyousicDesktopAPI {
  readonly isDesktop: true;
  readonly platform: string;
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<void>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    restoreNormalSize: () => Promise<void>;
    onMaximizedChange: (callback: (maximized: boolean) => void) => () => void;
    onVisibilityChange: (callback: (visible: boolean) => void) => () => void;
  };
  theme: {
    set: (mode: ThemeMode) => Promise<void>;
  };
  network: {
    setServerConfig: (config: DesktopServerConfig | null) => Promise<void>;
  };
  cache: {
    preloadTrack: (payload: { songId: string; quality: string; bitRate?: number }) => Promise<void>;
    invalidateTrack: (songId: string) => Promise<void>;
    invalidateCover: (ids?: string[]) => Promise<void>;
    getStats: () => Promise<DesktopCacheStats>;
    clear: () => Promise<DesktopCacheStats>;
  };
  settings: {
    setMinimizeToTray: (enabled: boolean) => Promise<void>;
  };
  updater: {
    getState: () => Promise<DesktopUpdaterState>;
    checkForUpdates: () => Promise<DesktopUpdaterState>;
    installNow: () => Promise<void>;
    onStatus: (callback: (state: DesktopUpdaterState) => void) => () => void;
  };
  playback: {
    updateState: (state: DesktopPlaybackState) => Promise<void>;
    onMediaCommand: (callback: (command: MediaCommand) => void) => () => void;
  };
}

declare global {
  interface Window {
    myousic?: MyousicDesktopAPI;
  }
}
