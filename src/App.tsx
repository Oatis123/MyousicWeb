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
import { AppProvider, useApp } from './context/AppContext';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { SidecarProvider } from './context/SidecarContext';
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
  const { queueOpen, lyricsOpen } = usePlayer();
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
  const [isMaximized, setIsMaximized] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  // Scroll workspace back to top on view change.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [route]);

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

  // Track Electron window maximized state for custom titlebar controls.
  useEffect(() => {
    const desktop = window.myousic;
    if (!desktop) return;
    let active = true;
    void desktop.window.isMaximized().then((value) => {
      if (active) setIsMaximized(value);
    });
    const unsubscribe = desktop.window.onMaximizedChange((value) => {
      setIsMaximized(value);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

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

  const desktop = window.myousic;
  const showDesktopSidebar = Boolean(config) && !sidebarCollapsed;
  const sidebarExpanded = isNarrow ? mobileNavOpen : !sidebarCollapsed;

  // Automatically switch to full-window ultra-compact mini-player when window is shrunk small.
  if (config && isUltraCompact) {
    return (
      <>
        <MiniPlayer />
        <NowPlayingStage suppressed />
        <ToastStack />
      </>
    );
  }

  return (
    <div className="app-root">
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

        {desktop && (
          <div className="window-controls" role="group" aria-label="Управление окном">
            <button
              type="button"
              className="win-btn"
              aria-label="Свернуть окно"
              title="Свернуть"
              onClick={() => void desktop.window.minimize()}
            >
              <Icon name="win-min" size={14} />
            </button>
            <button
              type="button"
              className="win-btn"
              aria-label={isMaximized ? 'Восстановить размер окна' : 'Развернуть окно'}
              title={isMaximized ? 'Восстановить' : 'Развернуть'}
              onClick={() => void desktop.window.toggleMaximize()}
            >
              <Icon name={isMaximized ? 'win-restore' : 'win-max'} size={14} />
            </button>
            <button
              type="button"
              className="win-btn win-btn-close"
              aria-label="Закрыть окно"
              title="Закрыть"
              onClick={() => void desktop.window.close()}
            >
              <Icon name="win-close" size={14} />
            </button>
          </div>
        )}
      </header>

      <div
        className={`app-body ${!config ? 'no-sidebar' : ''} ${
          config && sidebarCollapsed ? 'sidebar-collapsed' : ''
        } ${config && (queueOpen || lyricsOpen) ? 'has-queue' : ''}`}
      >
        {showDesktopSidebar && <Sidebar />}
        <main ref={mainRef} className="app-main">
          <div className="app-main-inner">{renderMainView()}</div>
        </main>
        {config && <QueuePanel />}
        {config && <LyricsPanel />}
      </div>

      {config && <PlayerBar />}

      {config && (
        <>
          <MobileNavDrawer open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
          <NowPlayingStage />
          <AddToPlaylistModal />
          <LyricsPickerModal />
          <ReplaceTrackModal />
        </>
      )}
      <ToastStack />
    </div>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <PlayerProvider>
      <SidecarProvider>
        <WorkspaceShell />
      </SidecarProvider>
    </PlayerProvider>
  </AppProvider>
);

export default App;
