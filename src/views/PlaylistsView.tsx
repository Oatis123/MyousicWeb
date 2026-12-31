import React, { useEffect, useState } from 'react';
import type { Playlist } from '../api/subsonic';
import { CoverArt } from '../components/CoverArt';
import { Icon } from '../components/Icon';
import { CreatePlaylistModal } from '../components/PlaylistModals';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { formatTotalDuration, pluralizeRu } from '../utils/format';

export const PlaylistsView: React.FC = () => {
  const {
    client,
    playlists,
    playlistsLoading,
    refreshPlaylists,
    isPlaylistPinned,
    togglePinPlaylist,
    markPlaylistPlayed,
    navigate,
    pushToast,
  } = useApp();
  const { playTracks } = usePlayer();
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    void refreshPlaylists();
  }, [refreshPlaylists]);

  const handleQuickPlay = async (event: React.MouseEvent, playlist: Playlist) => {
    event.stopPropagation();
    if (!client) return;
    try {
      const full = await client.getPlaylist(playlist.id);
      if (full.entry && full.entry.length > 0) {
        playTracks(full.entry, 0, false);
        markPlaylistPlayed(playlist.id);
      } else {
        pushToast({ message: 'В плейлисте нет треков', tone: 'warn' });
      }
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось загрузить плейлист',
        tone: 'danger',
      });
    }
  };

  if (playlistsLoading && playlists.length === 0) {
    return (
      <div className="enter">
        <div className="section-header">
          <h1 className="page-title">Плейлисты</h1>
        </div>
        <div className="album-grid">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="album-tile">
              <div className="skeleton" style={{ aspectRatio: '1 / 1', marginBottom: 10 }} />
              <div className="skeleton" style={{ height: 14, width: '70%' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="enter">
      <div className="section-header">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <h1 className="page-title">Плейлисты</h1>
          {playlists.length > 0 && <span className="meta tnum">{playlists.length}</span>}
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setCreateOpen(true)}
        >
          <Icon name="plus" size={15} />
          <span>Создать плейлист</span>
        </button>
      </div>

      {playlists.length === 0 ? (
        <ViviState
          mood="sleep"
          title="Плейлистов пока нет"
          description="Создайте первый плейлист и добавляйте туда треки из библиотеки"
          action={
            <button
              type="button"
              className="btn-outline"
              onClick={() => setCreateOpen(true)}
            >
              Создать плейлист
            </button>
          }
        />
      ) : (
        <div className="album-grid">
          {playlists.map((pl, idx) => {
            const pinned = isPlaylistPinned(pl.id);
            return (
              <article key={pl.id} className="album-tile">
                <div
                  className="album-tile-cover-wrap"
                  onClick={() => navigate({ view: 'playlist', id: pl.id })}
                >
                  <CoverArt
                    coverArtId={pl.coverArt}
                    alt={pl.name}
                    size={360}
                    priority={idx < 2 ? 'high' : 'normal'}
                    lazy={idx >= 4}
                    iconSize={28}
                  />
                  <button
                    type="button"
                    className={`album-tile-pin ${pinned ? 'is-pinned' : ''}`}
                    aria-label={pinned ? `Открепить ${pl.name}` : `Закрепить ${pl.name}`}
                    aria-pressed={pinned}
                    title={pinned ? 'Открепить из боковой панели' : 'Закрепить в боковой панели'}
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePinPlaylist(pl.id);
                    }}
                  >
                    <Icon name="pin" size={14} />
                  </button>
                  <button
                    type="button"
                    className="album-tile-play"
                    aria-label={`Слушать плейлист ${pl.name}`}
                    onClick={(e) => void handleQuickPlay(e, pl)}
                  >
                    <Icon name="play" size={16} />
                  </button>
                </div>
                <button
                  type="button"
                  className="album-tile-title"
                  onClick={() => navigate({ view: 'playlist', id: pl.id })}
                >
                  {pl.name}
                </button>
                <div className="album-tile-meta">
                  <span className="tnum">
                    {pluralizeRu(pl.songCount ?? 0, 'трек', 'трека', 'треков')}
                  </span>
                  {pl.duration ? <span className="tnum">{formatTotalDuration(pl.duration)}</span> : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <CreatePlaylistModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(id) => navigate({ view: 'playlist', id })}
      />
    </div>
  );
};
