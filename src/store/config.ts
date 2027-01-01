import type { WaveMode } from '../api/sidecar';
import { normalizeServerUrl, type StreamQuality, type SubsonicConfig } from '../api/subsonic';

export type ThemeMode = 'auto' | 'carbon' | 'field';

const CONFIG_STORAGE_KEY = 'myousic_config_v1';
const THEME_STORAGE_KEY = 'myousic_theme_v1';
const VOLUME_STORAGE_KEY = 'myousic_volume_v1';
const TRAY_STORAGE_KEY = 'myousic_minimize_to_tray_v1';
const PINNED_PLAYLISTS_KEY = 'myousic_pinned_playlists_v1';
const RECENT_PLAYLISTS_KEY = 'myousic_recent_playlists_v1';
const SIDEBAR_COLLAPSED_KEY = 'myousic_sidebar_collapsed_v1';
const WAVE_MODE_KEY = 'myousic_wave_mode_v1';
const WAVE_RECENT_HOURS_KEY = 'myousic_wave_recent_hours_v1';

export const DEFAULT_SERVER_URL = '';

export function getDefaultConfig(): SubsonicConfig {
  return {
    serverUrl: DEFAULT_SERVER_URL,
    accessSecret: '',
    username: '',
    password: '',
    streamQuality: 'raw',
  };
}

export function loadConfig(): SubsonicConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SubsonicConfig>;
    if (!parsed.serverUrl || !parsed.username || !parsed.password) {
      return null;
    }
    const streamQuality: StreamQuality =
      parsed.streamQuality === 'opus128' ? 'opus128' : 'raw';
    return {
      serverUrl: normalizeServerUrl(parsed.serverUrl),
      accessSecret: typeof parsed.accessSecret === 'string' ? parsed.accessSecret.trim() : '',
      username: parsed.username.trim(),
      password: parsed.password,
      streamQuality,
    };
  } catch {
    return null;
  }
}

export function saveConfig(config: SubsonicConfig): SubsonicConfig {
  const normalized: SubsonicConfig = {
    serverUrl: normalizeServerUrl(config.serverUrl),
    accessSecret: config.accessSecret.trim(),
    username: config.username.trim(),
    password: config.password,
    streamQuality: config.streamQuality === 'opus128' ? 'opus128' : 'raw',
  };
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Storage quota or restricted mode: keep running in memory.
  }
  return normalized;
}

export function clearConfig(): void {
  try {
    localStorage.removeItem(CONFIG_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

export function loadTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'carbon' || stored === 'field' || stored === 'auto') {
      return stored;
    }
  } catch {
    // Ignore storage access errors.
  }
  return 'auto';
}

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.setAttribute('data-theme', mode);
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = mode === 'carbon' ? 'dark' : mode === 'field' ? 'light' : 'dark light';
  }
  try {
    if (mode === 'auto') {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    }
  } catch {
    // Ignore storage access errors.
  }
  void window.myousic?.theme.set(mode);
}

export function loadVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw != null) {
      const val = Number(raw);
      if (Number.isFinite(val) && val >= 0 && val <= 1) return val;
    }
  } catch {
    // Ignore storage access errors.
  }
  return 0.85;
}

export function saveVolume(volume: number): void {
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, String(Math.max(0, Math.min(1, volume))));
  } catch {
    // Ignore storage access errors.
  }
}

export function loadMinimizeToTray(): boolean {
  try {
    const raw = localStorage.getItem(TRAY_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // Ignore storage access errors.
  }
  return true;
}

export function saveMinimizeToTray(enabled: boolean): void {
  try {
    localStorage.setItem(TRAY_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage access errors.
  }
  void window.myousic?.settings.setMinimizeToTray(enabled);
}

function loadStringList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

function saveStringList(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Ignore storage access errors.
  }
}

export function loadPinnedPlaylists(): string[] {
  return loadStringList(PINNED_PLAYLISTS_KEY);
}

export function savePinnedPlaylists(ids: string[]): void {
  saveStringList(PINNED_PLAYLISTS_KEY, ids);
}

export function loadRecentPlaylists(): string[] {
  return loadStringList(RECENT_PLAYLISTS_KEY);
}

export function saveRecentPlaylists(ids: string[]): void {
  saveStringList(RECENT_PLAYLISTS_KEY, ids);
}

export function loadSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSidebarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage access errors.
  }
}

const VALID_WAVE_MODES = new Set<WaveMode>([
  'balanced',
  'pure_random',
  'favorites',
  'unheard',
  'forgotten',
]);

export function loadWaveMode(): WaveMode {
  try {
    const raw = localStorage.getItem(WAVE_MODE_KEY) as WaveMode | null;
    if (raw && VALID_WAVE_MODES.has(raw)) return raw;
  } catch {
    // Ignore storage access errors.
  }
  return 'balanced';
}

export function saveWaveMode(mode: WaveMode): void {
  try {
    localStorage.setItem(WAVE_MODE_KEY, mode);
  } catch {
    // Ignore storage access errors.
  }
}

export function loadWaveRecentHours(): number {
  try {
    const raw = localStorage.getItem(WAVE_RECENT_HOURS_KEY);
    if (raw != null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 720) {
        return Math.round(parsed);
      }
    }
  } catch {
    // Ignore storage access errors.
  }
  return 6;
}

export function saveWaveRecentHours(hours: number): void {
  try {
    const clamped = Math.max(0, Math.min(720, Math.round(hours)));
    localStorage.setItem(WAVE_RECENT_HOURS_KEY, String(clamped));
  } catch {
    // Ignore storage access errors.
  }
}

let lastSyncedDesktopConfigKey: string | null = null;

export function getDesktopConfigKey(config: SubsonicConfig | null): string {
  if (!config || !config.serverUrl) return '';
  return `${config.serverUrl}\n${config.accessSecret}\n${config.username}\n${config.password}`;
}

export function isDesktopConfigSynced(config: SubsonicConfig | null): boolean {
  if (!window.myousic?.isDesktop) return true;
  return lastSyncedDesktopConfigKey === getDesktopConfigKey(config);
}

export async function syncDesktopServerConfig(config: SubsonicConfig | null): Promise<void> {
  if (!window.myousic?.isDesktop) return;
  const key = getDesktopConfigKey(config);
  try {
    await window.myousic.network.setServerConfig(
      config && config.serverUrl
        ? {
            serverUrl: config.serverUrl,
            accessSecret: config.accessSecret,
            username: config.username,
            password: config.password,
          }
        : null,
    );
    lastSyncedDesktopConfigKey = key;
  } catch {
    // Keep going even if IPC fails.
  }
}
