import React, { useEffect, useRef } from 'react';
import { useApp, type Route } from '../context/AppContext';
import { useSidecar } from '../context/SidecarContext';
import { Icon, type OatisIconName } from './Icon';

interface NavEntry {
  view: Exclude<Route['view'], 'album' | 'playlist' | 'artist' | 'settings'>;
  label: string;
  icon: OatisIconName;
  matchViews: Route['view'][];
}

const NAV_ITEMS: NavEntry[] = [
  { view: 'home', label: 'Главная', icon: 'home', matchViews: ['home'] },
  { view: 'albums', label: 'Альбомы', icon: 'grid', matchViews: ['albums', 'album'] },
  { view: 'playlists', label: 'Плейлисты', icon: 'list', matchViews: ['playlists'] },
  { view: 'artists', label: 'Артисты', icon: 'user', matchViews: ['artists', 'artist'] },
  { view: 'downloads', label: 'Загрузки', icon: 'download', matchViews: ['downloads'] },
  { view: 'editor', label: 'Редактор', icon: 'edit', matchViews: ['editor'] },
  { view: 'stats', label: 'Статистика', icon: 'chart', matchViews: ['stats'] },
];

const NavList: React.FC<{ onNavigate?: () => void }> = ({ onNavigate }) => {
  const { config, serverInfo, route, pinnedPlaylists, recentPlaylists, navigate } = useApp();
  const { sidecarAvailable, activeJobsCount } = useSidecar();

  const hostLabel = (() => {
    if (!config?.serverUrl) return null;
    try {
      return new URL(config.serverUrl).host;
    } catch {
      return config.serverUrl;
    }
  })();

  const handleNav = (view: Route['view']) => {
    if (view === 'search') navigate({ view: 'search' });
    else if (view === 'home') navigate({ view: 'home' });
    else if (view === 'albums') navigate({ view: 'albums' });
    else if (view === 'playlists') navigate({ view: 'playlists' });
    else if (view === 'artists') navigate({ view: 'artists' });
    else if (view === 'downloads') navigate({ view: 'downloads' });
    else if (view === 'editor') navigate({ view: 'editor' });
    else if (view === 'stats') navigate({ view: 'stats' });
    else if (view === 'settings') navigate({ view: 'settings' });
    onNavigate?.();
  };

  const openPlaylist = (id: string) => {
    navigate({ view: 'playlist', id });
    onNavigate?.();
  };

  const hasSidebarPlaylists = pinnedPlaylists.length > 0 || recentPlaylists.length > 0;

  return (
    <>
      <div className="app-sidebar-scroll">
        <nav className="app-nav-group" aria-label="Разделы библиотеки">
          {NAV_ITEMS.filter(
            (item) =>
              (item.view !== 'downloads' && item.view !== 'editor' && item.view !== 'stats') ||
              sidecarAvailable !== false,
          ).map(
            (item) => {
              const active = item.matchViews.includes(route.view);
              return (
                <button
                  key={item.view}
                  type="button"
                  className={`nav-item ${active ? 'on' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  disabled={!config}
                  onClick={() => handleNav(item.view)}
                >
                  <Icon name={item.icon} size={18} />
                  <span>{item.label}</span>
                  {item.view === 'downloads' && activeJobsCount > 0 && (
                    <span className="badge tnum nav-item-badge">{activeJobsCount}</span>
                  )}
                </button>
              );
            },
          )}
        </nav>

        {config && hasSidebarPlaylists && (
          <div className="sidebar-playlists">
            {pinnedPlaylists.length > 0 && (
              <section className="sidebar-playlist-section" aria-label="Закреплённые плейлисты">
                <div className="sidebar-section-label">Закреплённые</div>
                <div className="app-nav-group">
                  {pinnedPlaylists.map((pl) => {
                    const active = route.view === 'playlist' && route.id === pl.id;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        className={`nav-item sidebar-pl-item ${active ? 'on' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        title={pl.name}
                        onClick={() => openPlaylist(pl.id)}
                      >
                        <Icon name="pin" size={16} />
                        <span className="sidebar-pl-name">{pl.name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {recentPlaylists.length > 0 && (
              <section className="sidebar-playlist-section" aria-label="Недавние плейлисты">
                <div className="sidebar-section-label">Недавние</div>
                <div className="app-nav-group">
                  {recentPlaylists.map((pl) => {
                    const active = route.view === 'playlist' && route.id === pl.id;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        className={`nav-item sidebar-pl-item ${active ? 'on' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        title={pl.name}
                        onClick={() => openPlaylist(pl.id)}
                      >
                        <Icon name="clock" size={16} />
                        <span className="sidebar-pl-name">{pl.name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      <div className="app-sidebar-footer">
        <button
          type="button"
          className={`nav-item ${route.view === 'settings' ? 'on' : ''}`}
          aria-current={route.view === 'settings' ? 'page' : undefined}
          onClick={() => handleNav('settings')}
        >
          <Icon name="gear" size={18} />
          <span>Настройки</span>
        </button>

        {hostLabel && serverInfo && (
          <div className="app-server-pill" title={config?.serverUrl}>
            <span className={`status-dot ${serverInfo.ok ? 'ok' : 'danger'}`} />
            <span className="app-server-host">{hostLabel}</span>
          </div>
        )}
      </div>
    </>
  );
};

export const Sidebar: React.FC = () => (
  <aside className="app-sidebar">
    <NavList />
  </aside>
);

interface MobileNavDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({ open, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="app-drawer"
      aria-label="Меню навигации"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '12px 14px',
          borderBottom: '1px solid var(--line)',
        }}
      >
        <span className="app-brand-wordmark">myousic</span>
        <button
          type="button"
          className="btn-ghost icon-btn btn-sm"
          aria-label="Закрыть меню"
          autoFocus
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          flex: 1,
          minHeight: 0,
          padding: '12px 10px',
          overflow: 'hidden',
        }}
      >
        <NavList onNavigate={onClose} />
      </div>
    </dialog>
  );
};
