import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './components/Icon';
import { LyricsPanel } from './components/LyricsPanel';
import { LyricsPickerModal } from './components/LyricsPickerModal';
import { MiniPlayer } from './components/MiniPlayer';
import { MobileNavDrawer, Sidebar } from './components/Navigation';
import { NowPlayingStage } from './components/NowPlayingStage';
import { PlayerBar } from './components/PlayerBar';
import { AddToPlaylistModal } from './components/PlaylistModals';
import { QueuePanel } from './components/QueuePanel';
import { ReplaceTrackModal } from './components/ReplaceTrackModal';
import { ToastStack } from './components/ToastStack';
import { WindowControls } from './components/WindowControls';
import { AppProvider, useApp } from './context/AppContext';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { SidecarProvider } from './context/SidecarContext';
import { WaveProvider } from './context/WaveContext';
import { loadSidebarCollapsed, saveSidebarCollapsed } from './store/config';
import { AlbumDetailView } from './views/AlbumDetailView';
import { AlbumsView } from './views/AlbumsView';
import { ArtistDetailView } from './views/ArtistDetailView';
import { ArtistsView } from './views/ArtistsView';
import { HomeView } from './views/HomeView';
import { PlaylistDetailView } from './views/PlaylistDetailView';
import { PlaylistsView } from './views/PlaylistsView';
import { SearchView } from './views/SearchView';
import { SettingsView } from './views/SettingsView';
import { SidecarView } from './views/SidecarView';
import { StatsView } from './views/StatsView';
import { TrackEditorView } from './views/TrackEditorView';

const WorkspaceShell: React.FC = () => {
  const { config, route, navigate, pushToast } = useApp();
  const { queueOpen, lyricsOpen, nowPlayingOpen } = usePlayer();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => loadSidebarCollapsed());
  const [isNarrow, setIsNarrow] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth <= 860,
  );
  const [isUltraCompact, setIsUltraCompact] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      window.innerWidth <= 520 &&
      window.innerHeight <= 440,
  );
  const [quickSearch, setQuickSearch] = useState('');
  const mainRef = useRef<HTMLElement | null>(null);
  const scrollPositionsRef = useRef<Map<string, number>>(new Map());
  const savedScrollBeforeOverlayRef = useRef<number | null>(null);
  const prevOverlayActiveRef = useRef(false);

  const routeKey =
    route.view === 'album' || route.view === 'playlist' || route.view === 'artist'
      ? `${route.view}:${route.id}`
      : route.view === 'search'
        ? `search:${route.query ?? ''}`
        : route.view;

  // Save current scroll position continuously per route, and restore on returning to list views.
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const isListRoute =
      route.view === 'home' ||
      route.view === 'albums' ||
      route.view === 'playlists' ||
      route.view === 'artists' ||
      route.view === 'downloads' ||
      route.view === 'editor' ||
      route.view === 'stats';
    const saved = isListRoute ? scrollPositionsRef.current.get(routeKey) : undefined;
    const targetTop = typeof saved === 'number' ? saved : 0;
    const rafId = window.requestAnimationFrame(() => {
      if (mainRef.current) {
        mainRef.current.scrollTop = targetTop;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [routeKey, route.view]);

  // Preserve exact <main> scroll position across fullscreen NowPlayingStage & MiniPlayer transitions.
  const overlayActive = Boolean(config) && (nowPlayingOpen || isUltraCompact);
  useEffect(() => {
    const wasActive = prevOverlayActiveRef.current;
    prevOverlayActiveRef.current = overlayActive;

    if (!wasActive && overlayActive) {
      if (mainRef.current) {
        savedScrollBeforeOverlayRef.current = mainRef.current.scrollTop;
        scrollPositionsRef.current.set(routeKey, mainRef.current.scrollTop);
      }
    } else if (wasActive && !overlayActive) {
      const target =
        savedScrollBeforeOverlayRef.current ?? scrollPositionsRef.current.get(routeKey) ?? 0;
      savedScrollBeforeOverlayRef.current = null;
      const restore = () => {
        if (mainRef.current) {
          mainRef.current.scrollTop = target;
        }
      };
      restore();
      const raf1 = window.requestAnimationFrame(() => {
        restore();
        window.requestAnimationFrame(restore);
      });
      return () => window.cancelAnimationFrame(raf1);
    }
  }, [overlayActive, routeKey]);

  // Track narrow & ultra-compact breakpoints automatically on window resize.
  useEffect(() => {
    const narrowMq = window.matchMedia('(max-width: 860px)');
    const compactMq = window.matchMedia('(max-width: 520px) and (max-height: 440px)');
    const syncViewport = () => {
      setIsNarrow(narrowMq.matches);
      setIsUltraCompact(compactMq.matches);
      if (!narrowMq.matches || compactMq.matches) {
        setMobileNavOpen(false);
      }
    };
    syncViewport();
    narrowMq.addEventListener('change', syncViewport);
    compactMq.addEventListener('change', syncViewport);
    return () => {
      narrowMq.removeEventListener('change', syncViewport);
      compactMq.removeEventListener('change', syncViewport);
    };
  }, []);

  const handleToggleSidebar = () => {
    if (isNarrow) {
      setMobileNavOpen((open) => !open);
    } else {
      setSidebarCollapsed((prev) => {
        const next = !prev;
        saveSidebarCollapsed(next);
        return next;
      });
    }
  };

  // Pause visual animations & canvas loops immediately when hidden/minimized to tray (audio keeps playing).
  useEffect(() => {
    const syncHidden = (hidden: boolean) => {
      if (hidden) {
        document.documentElement.dataset.windowHidden = 'true';
      } else {
        delete document.documentElement.dataset.windowHidden;
      }
    };
    const onDocVisibility = () => syncHidden(document.hidden);
    document.addEventListener('visibilitychange', onDocVisibility);
    const unsubWindow = window.myousic?.window.onVisibilityChange((visible) => {
      syncHidden(!visible);
    });
    return () => {
      document.removeEventListener('visibilitychange', onDocVisibility);
      unsubWindow?.();
      delete document.documentElement.dataset.windowHidden;
    };
  }, []);

  // Notify once when an Electron auto-update finishes downloading.
  const notifiedVersionRef = useRef<string | null>(null);
  useEffect(() => {
    const updaterApi = window.myousic?.updater;
    if (!updaterApi) return;
    return updaterApi.onStatus((state) => {
      if (state.status === 'downloaded' && state.version && notifiedVersionRef.current !== state.version) {
        notifiedVersionRef.current = state.version;
        pushToast({
          message: `Обновление v${state.version} готово к установке`,
          tone: 'ok',
          actionLabel: 'Обновить',
          durationMs: 12000,
          onAction: () => {
            void updaterApi.installNow();
          },
        });
      }
    });
  }, [pushToast]);

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!config) return;
    navigate({ view: 'search', query: quickSearch.trim() });
  };

  const renderMainView = () => {
    if (!config || route.view === 'settings') {
      return <SettingsView />;
    }
    switch (route.view) {
      case 'home':
        return <HomeView />;
      case 'albums':
        return <AlbumsView />;
      case 'album':
        return <AlbumDetailView albumId={route.id} />;
      case 'playlists':
        return <PlaylistsView />;
      case 'playlist':
        return <PlaylistDetailView playlistId={route.id} />;
      case 'artists':
        return <ArtistsView />;
      case 'artist':
        return <ArtistDetailView artistId={route.id} />;
      case 'search':
        return <SearchView initialQuery={route.query} />;
      case 'downloads':
        return <SidecarView />;
      case 'editor':
        return <TrackEditorView />;
      case 'stats':
        return <StatsView />;
    }
  };

  const showDesktopSidebar = Boolean(config) && !sidebarCollapsed;
  const sidebarExpanded = isNarrow ? mobileNavOpen : !sidebarCollapsed;
  const showMiniPlayer = Boolean(config) && isUltraCompact;

  return (
    <>
      {showMiniPlayer && <MiniPlayer />}

      <div className={`app-root ${showMiniPlayer ? 'is-hidden-for-mini' : ''}`}>
      <header className={`app-topbar ${showDesktopSidebar ? 'has-sidebar' : ''}`}>
        <div className="app-topbar-brand">
          {config && (
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label={sidebarExpanded ? 'Скрыть меню' : 'Показать меню'}
              aria-expanded={sidebarExpanded}
              title={sidebarExpanded ? 'Скрыть меню' : 'Показать меню'}
              onClick={handleToggleSidebar}
            >
              <Icon name="menu" size={18} />
            </button>
          )}
          <button
            type="button"
            className="app-brand"
            onClick={() => navigate(config ? { view: 'home' } : { view: 'settings' })}
          >
            <span className="app-brand-wordmark">myousic</span>
          </button>
        </div>

        <div className="app-topbar-main">
          {config ? (
            <form className="app-topbar-search" onSubmit={handleSearchSubmit}>
              <div className="field-wrap">
                <Icon name="search" size={16} />
                <input
                  className="field"
                  type="search"
                  placeholder="Поиск по библиотеке"
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                />
              </div>
            </form>
          ) : (
            <div />
          )}

          {config && (
            <div className="app-topbar-actions">
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm topbar-search-trigger"
                aria-label="Поиск"
                onClick={() => navigate({ view: 'search' })}
              >
                <Icon name="search" size={18} />
              </button>
            </div>
          )}
        </div>

        <WindowControls />
      </header>

      <div
        className={`app-body ${!config ? 'no-sidebar' : ''} ${
          config && sidebarCollapsed ? 'sidebar-collapsed' : ''
        } ${config && (queueOpen || lyricsOpen) ? 'has-queue' : ''}`}
      >
        {showDesktopSidebar && <Sidebar />}
        <main
          ref={mainRef}
          className="app-main"
          onScroll={(e) => {
            if (!overlayActive) {
              scrollPositionsRef.current.set(routeKey, e.currentTarget.scrollTop);
            }
          }}
        >
          <div className="app-main-inner">{renderMainView()}</div>
        </main>
        {config && <QueuePanel />}
        {config && <LyricsPanel />}
      </div>

      {config && <PlayerBar />}

      {config && (
        <>
          <MobileNavDrawer open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
          <NowPlayingStage suppressed={showMiniPlayer} />
          <AddToPlaylistModal />
          <LyricsPickerModal />
          <ReplaceTrackModal />
        </>
      )}
      </div>
      <ToastStack />
    </>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <PlayerProvider>
      <SidecarProvider>
        <WaveProvider>
          <WorkspaceShell />
        </WaveProvider>
      </SidecarProvider>
    </PlayerProvider>
  </AppProvider>
);

export default App;
