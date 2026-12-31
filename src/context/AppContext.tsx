import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  SubsonicClient,
  type PingResult,
  type Playlist,
  type Song,
  type StreamQuality,
  type SubsonicConfig,
} from '../api/subsonic';
import {
  applyTheme,
  clearConfig,
  isDesktopConfigSynced,
  loadConfig,
  loadMinimizeToTray,
  loadPinnedPlaylists,
  loadRecentPlaylists,
  loadTheme,
  saveConfig,
  saveMinimizeToTray,
  savePinnedPlaylists,
  saveRecentPlaylists,
  syncDesktopServerConfig,
  type ThemeMode,
} from '../store/config';

export type Route =
  | { view: 'home' }
  | { view: 'albums' }
  | { view: 'album'; id: string }
  | { view: 'playlists' }
  | { view: 'playlist'; id: string }
  | { view: 'artists' }
  | { view: 'artist'; id: string }
  | { view: 'search'; query?: string }
  | { view: 'downloads' }
  | { view: 'editor' }
  | { view: 'stats' }
  | { view: 'settings' };

export interface ToastItem {
  id: string;
  message: string;
  tone: 'default' | 'ok' | 'warn' | 'danger';
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface AppContextValue {
  config: SubsonicConfig | null;
  client: SubsonicClient | null;
  networkReady: boolean;
  serverInfo: PingResult | null;
  theme: ThemeMode;
  minimizeToTray: boolean;
  route: Route;
  toasts: ToastItem[];
  playlists: Playlist[];
  playlistsLoading: boolean;
  playlistsVersion: number;
  coverVersion: number;
  bumpCoverVersion: () => void;
  pinnedPlaylistIds: string[];
  pinnedPlaylists: Playlist[];
  recentPlaylists: Playlist[];
  addToPlaylistSongs: Song[] | null;
  isPlaylistPinned: (playlistId: string) => boolean;
  togglePinPlaylist: (playlistId: string) => void;
  markPlaylistPlayed: (playlistId: string) => void;
  refreshPlaylists: () => Promise<void>;
  createPlaylist: (name: string, options?: { comment?: string; songIds?: string[] }) => Promise<Playlist | null>;
  addSongsToPlaylist: (playlistId: string, songs: Song[]) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  openAddToPlaylist: (songs: Song | Song[]) => void;
  closeAddToPlaylist: () => void;
  setTheme: (mode: ThemeMode) => void;
  setMinimizeToTray: (enabled: boolean) => void;
  updateConfig: (next: SubsonicConfig, pingResult?: PingResult | null) => void;
  updateStreamQuality: (quality: StreamQuality) => void;
  resetConfig: () => void;
  navigate: (next: Route) => void;
  goBack: () => void;
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const MAX_RECENT_PLAYLISTS_STORED = 24;
const MAX_RECENT_PLAYLISTS_SHOWN = 3;

function parseHashRoute(hasConfig: boolean): Route {
  if (!hasConfig) return { view: 'settings' };
  const raw = window.location.hash.replace(/^#\/?/, '');
  if (!raw) return { view: 'home' };
  const [segment, ...rest] = raw.split('/');
  const param = decodeURIComponent(rest.join('/'));
  switch (segment) {
    case 'albums':
      return { view: 'albums' };
    case 'album':
      return param ? { view: 'album', id: param } : { view: 'albums' };
    case 'playlists':
      return { view: 'playlists' };
    case 'playlist':
      return param ? { view: 'playlist', id: param } : { view: 'playlists' };
    case 'artists':
      return { view: 'artists' };
    case 'artist':
      return param ? { view: 'artist', id: param } : { view: 'artists' };
    case 'search':
      return { view: 'search', query: param || undefined };
    case 'downloads':
      return { view: 'downloads' };
    case 'editor':
      return { view: 'editor' };
    case 'stats':
      return { view: 'stats' };
    case 'settings':
      return { view: 'settings' };
    default:
      return { view: 'home' };
  }
}

function routeToHash(route: Route): string {
  switch (route.view) {
    case 'home':
      return '#/home';
    case 'albums':
      return '#/albums';
    case 'album':
      return `#/album/${encodeURIComponent(route.id)}`;
    case 'playlists':
      return '#/playlists';
    case 'playlist':
      return `#/playlist/${encodeURIComponent(route.id)}`;
    case 'artists':
      return '#/artists';
    case 'artist':
      return `#/artist/${encodeURIComponent(route.id)}`;
    case 'search':
      return route.query ? `#/search/${encodeURIComponent(route.query)}` : '#/search';
    case 'downloads':
      return '#/downloads';
    case 'editor':
      return '#/editor';
    case 'stats':
      return '#/stats';
    case 'settings':
      return '#/settings';
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<SubsonicConfig | null>(() => loadConfig());
  const [networkReady, setNetworkReady] = useState<boolean>(() =>
    isDesktopConfigSynced(loadConfig()),
  );
  const [theme, setThemeState] = useState<ThemeMode>(() => loadTheme());
  const [minimizeToTray, setMinimizeToTrayState] = useState<boolean>(() => loadMinimizeToTray());
  const [serverInfo, setServerInfo] = useState<PingResult | null>(null);
  const [route, setRoute] = useState<Route>(() => parseHashRoute(Boolean(loadConfig())));
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [playlistsVersion, setPlaylistsVersion] = useState(0);
  const [coverVersion, setCoverVersion] = useState(0);
  const bumpCoverVersion = useCallback(() => {
    setCoverVersion((v) => v + 1);
  }, []);
  const [pinnedPlaylistIds, setPinnedPlaylistIds] = useState<string[]>(() => loadPinnedPlaylists());
  const [recentPlaylistIds, setRecentPlaylistIds] = useState<string[]>(() => loadRecentPlaylists());
  const [addToPlaylistSongs, setAddToPlaylistSongs] = useState<Song[] | null>(null);
  const toastTimers = useRef<Map<string, number>>(new Map());

  const client = useMemo(
    () => (config && networkReady ? new SubsonicClient(config) : null),
    [config, networkReady],
  );

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimers.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const duration = toast.durationMs ?? 2000;
      setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
      if (duration > 0) {
        const timer = window.setTimeout(() => {
          dismissToast(id);
        }, duration);
        toastTimers.current.set(id, timer);
      }
    },
    [dismissToast],
  );

  // Sync theme with DOM & Electron nativeTheme.
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Sync minimize-to-tray preference with Electron main process.
  useEffect(() => {
    void window.myousic?.settings.setMinimizeToTray(minimizeToTray);
  }, [minimizeToTray]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    applyTheme(mode);
  }, []);

  const setMinimizeToTray = useCallback((enabled: boolean) => {
    setMinimizeToTrayState(enabled);
    saveMinimizeToTray(enabled);
  }, []);

  // Sync route with hash history.
  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(Boolean(config)));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [config]);

  const navigate = useCallback((next: Route) => {
    const targetHash = routeToHash(next);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    setRoute(next);
  }, []);

  const goBack = useCallback(() => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      navigate({ view: 'home' });
    }
  }, [navigate]);

  const refreshPlaylists = useCallback(async () => {
    if (!client) {
      setPlaylists([]);
      return;
    }
    setPlaylistsLoading(true);
    try {
      const list = await client.getPlaylists();
      setPlaylists(list);
      setPlaylistsVersion((v) => v + 1);
    } catch {
      // Keep previous list on transient failure.
    } finally {
      setPlaylistsLoading(false);
    }
  }, [client]);

  // Sync Electron CORS/WAF & cache credentials first, then verify server & preload playlists.
  useEffect(() => {
    if (!config) {
      void syncDesktopServerConfig(null);
      setNetworkReady(true);
      setServerInfo(null);
      setPlaylists([]);
      return;
    }

    const controller = new AbortController();

    const syncAndBootstrap = async () => {
      if (!isDesktopConfigSynced(config)) {
        setNetworkReady(false);
        await syncDesktopServerConfig(config);
      }
      if (controller.signal.aborted) return;
      setNetworkReady(true);

      const apiClient = new SubsonicClient(config);

      apiClient
        .ping(controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) setServerInfo(res);
        })
        .catch(() => {});

      setPlaylistsLoading(true);
      apiClient
        .getPlaylists(controller.signal)
        .then((list) => {
          if (!controller.signal.aborted) {
            setPlaylists(list);
            setPlaylistsVersion((v) => v + 1);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) setPlaylistsLoading(false);
        });
    };

    void syncAndBootstrap();

    return () => controller.abort();
  }, [config]);

  const isPlaylistPinned = useCallback(
    (playlistId: string) => pinnedPlaylistIds.includes(playlistId),
    [pinnedPlaylistIds],
  );

  const togglePinPlaylist = useCallback((playlistId: string) => {
    setPinnedPlaylistIds((prev) => {
      const next = prev.includes(playlistId)
        ? prev.filter((id) => id !== playlistId)
        : [...prev, playlistId];
      savePinnedPlaylists(next);
      return next;
    });
  }, []);

  const markPlaylistPlayed = useCallback((playlistId: string) => {
    if (!playlistId) return;
    setRecentPlaylistIds((prev) => {
      const next = [playlistId, ...prev.filter((id) => id !== playlistId)].slice(
        0,
        MAX_RECENT_PLAYLISTS_STORED,
      );
      saveRecentPlaylists(next);
      return next;
    });
  }, []);

  const playlistsById = useMemo(() => {
    const map = new Map<string, Playlist>();
    for (const pl of playlists) {
      map.set(pl.id, pl);
    }
    return map;
  }, [playlists]);

  const pinnedPlaylists = useMemo(() => {
    const result: Playlist[] = [];
    for (const id of pinnedPlaylistIds) {
      const pl = playlistsById.get(id);
      if (pl) result.push(pl);
    }
    return result;
  }, [pinnedPlaylistIds, playlistsById]);

  // Recent playlists are counted strictly separately from pinned playlists (up to 3 shown).
  const recentPlaylists = useMemo(() => {
    const pinnedSet = new Set(pinnedPlaylistIds);
    const result: Playlist[] = [];
    for (const id of recentPlaylistIds) {
      if (pinnedSet.has(id)) continue;
      const pl = playlistsById.get(id);
      if (pl) result.push(pl);
      if (result.length >= MAX_RECENT_PLAYLISTS_SHOWN) break;
    }
    return result;
  }, [pinnedPlaylistIds, recentPlaylistIds, playlistsById]);

  const createPlaylist = useCallback(
    async (
      name: string,
      options?: { comment?: string; songIds?: string[] },
    ): Promise<Playlist | null> => {
      if (!client) return null;
      const created = await client.createPlaylist(name, options?.songIds);
      if (created && options?.comment?.trim()) {
        await client.updatePlaylist(created.id, { comment: options.comment.trim() });
      }
      await refreshPlaylists();
      pushToast({ message: `Плейлист создан: ${name.trim()}`, tone: 'ok' });
      return created;
    },
    [client, pushToast, refreshPlaylists],
  );

  const addSongsToPlaylist = useCallback(
    async (playlistId: string, songs: Song[]) => {
      if (!client || songs.length === 0) return;
      await client.updatePlaylist(playlistId, {
        songIdsToAdd: songs.map((s) => s.id),
      });
      await refreshPlaylists();
      const targetName = playlistsById.get(playlistId)?.name;
      pushToast({
        message:
          songs.length === 1
            ? targetName
              ? `Добавлено в «${targetName}»`
              : `Добавлено в плейлист: ${songs[0].title}`
            : targetName
              ? `Добавлено треков (${songs.length}) в «${targetName}»`
              : `Добавлено треков: ${songs.length}`,
        tone: 'ok',
      });
    },
    [client, playlistsById, pushToast, refreshPlaylists],
  );

  const deletePlaylist = useCallback(
    async (playlistId: string) => {
      if (!client) return;
      const targetName = playlistsById.get(playlistId)?.name;
      await client.deletePlaylist(playlistId);
      setPinnedPlaylistIds((prev) => {
        const next = prev.filter((id) => id !== playlistId);
        savePinnedPlaylists(next);
        return next;
      });
      setRecentPlaylistIds((prev) => {
        const next = prev.filter((id) => id !== playlistId);
        saveRecentPlaylists(next);
        return next;
      });
      await refreshPlaylists();
      pushToast({
        message: targetName ? `Плейлист удалён: ${targetName}` : 'Плейлист удалён',
        tone: 'default',
      });
    },
    [client, playlistsById, pushToast, refreshPlaylists],
  );

  const openAddToPlaylist = useCallback((songs: Song | Song[]) => {
    const list = Array.isArray(songs) ? songs : [songs];
    if (list.length > 0) setAddToPlaylistSongs(list);
  }, []);

  const closeAddToPlaylist = useCallback(() => {
    setAddToPlaylistSongs(null);
  }, []);

  const updateConfig = useCallback(
    (next: SubsonicConfig, pingResult?: PingResult | null) => {
      const saved = saveConfig(next);
      if (!isDesktopConfigSynced(saved)) {
        setNetworkReady(false);
      }
      setConfig(saved);
      void syncDesktopServerConfig(saved).then(() => {
        setNetworkReady(true);
      });
      if (pingResult !== undefined) {
        setServerInfo(pingResult);
      }
    },
    [],
  );

  const updateStreamQuality = useCallback((quality: StreamQuality) => {
    setConfig((prev) => {
      if (!prev) return prev;
      return saveConfig({ ...prev, streamQuality: quality });
    });
  }, []);

  const resetConfig = useCallback(() => {
    clearConfig();
    void syncDesktopServerConfig(null);
    setConfig(null);
    setServerInfo(null);
    setPlaylists([]);
    navigate({ view: 'settings' });
  }, [navigate]);

  const value = useMemo<AppContextValue>(
    () => ({
      config,
      client,
      networkReady,
      serverInfo,
      theme,
      minimizeToTray,
      route,
      toasts,
      playlists,
      playlistsLoading,
      playlistsVersion,
      coverVersion,
      bumpCoverVersion,
      pinnedPlaylistIds,
      pinnedPlaylists,
      recentPlaylists,
      addToPlaylistSongs,
      isPlaylistPinned,
      togglePinPlaylist,
      markPlaylistPlayed,
      refreshPlaylists,
      createPlaylist,
      addSongsToPlaylist,
      deletePlaylist,
      openAddToPlaylist,
      closeAddToPlaylist,
      setTheme,
      setMinimizeToTray,
      updateConfig,
      updateStreamQuality,
      resetConfig,
      navigate,
      goBack,
      pushToast,
      dismissToast,
    }),
    [
      config,
      client,
      networkReady,
      serverInfo,
      theme,
      minimizeToTray,
      route,
      toasts,
      playlists,
      playlistsLoading,
      playlistsVersion,
      coverVersion,
      bumpCoverVersion,
      pinnedPlaylistIds,
      pinnedPlaylists,
      recentPlaylists,
      addToPlaylistSongs,
      isPlaylistPinned,
      togglePinPlaylist,
      markPlaylistPlayed,
      refreshPlaylists,
      createPlaylist,
      addSongsToPlaylist,
      deletePlaylist,
      openAddToPlaylist,
      closeAddToPlaylist,
      setTheme,
      setMinimizeToTray,
      updateConfig,
      updateStreamQuality,
      resetConfig,
      navigate,
      goBack,
      pushToast,
      dismissToast,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
