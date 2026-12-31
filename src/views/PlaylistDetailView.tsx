import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Playlist, Song } from '../api/subsonic';
import { CoverArt } from '../components/CoverArt';
import { Icon } from '../components/Icon';
import { TrackList } from '../components/TrackList';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { formatTotalDuration, pluralizeRu } from '../utils/format';

interface PlaylistDetailViewProps {
  playlistId: string;
}

export const PlaylistDetailView: React.FC<PlaylistDetailViewProps> = ({ playlistId }) => {
  const {
    client,
    playlistsVersion,
    isPlaylistPinned,
    togglePinPlaylist,
    markPlaylistPlayed,
    refreshPlaylists,
    deletePlaylist,
    navigate,
    goBack,
    pushToast,
  } = useApp();
  const { playTracks, addToQueue } = usePlayer();
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);

  const loadPlaylist = useCallback(
    async (signal?: AbortSignal) => {
      if (!client) return;
      setLoading(true);
      setError(null);
      try {
        const res = await client.getPlaylist(playlistId, signal);
        if (!signal?.aborted) setPlaylist(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить плейлист');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [client, playlistId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadPlaylist(controller.signal);
    return () => controller.abort();
  }, [loadPlaylist, playlistsVersion]);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (confirmDeleteOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [confirmDeleteOpen]);

  const handleRemoveTrack = async (index: number, song: Song) => {
    if (!client || !playlist) return;
    try {
      await client.updatePlaylist(playlist.id, { songIndexesToRemove: [index] });
      await refreshPlaylists();
      await loadPlaylist();
      pushToast({ message: `Убрано из плейлиста: ${song.title}`, tone: 'default' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось убрать трек',
        tone: 'danger',
      });
    }
  };

  const handleDeletePlaylist = async () => {
    if (!playlist || deleting) return;
    setDeleting(true);
    try {
      await deletePlaylist(playlist.id);
      setConfirmDeleteOpen(false);
      navigate({ view: 'playlists' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось удалить плейлист',
        tone: 'danger',
      });
    } finally {
      setDeleting(false);
    }
  };

  if (loading && !playlist) {
    return (
      <div className="enter">
        <div className="detail-hero">
          <div className="skeleton detail-cover" />
          <div className="detail-info">
            <div className="skeleton" style={{ height: 28, width: 220 }} />
            <div className="skeleton" style={{ height: 16, width: 140 }} />
          </div>
        </div>
      </div>
    );
  }

  if (error || !playlist) {
    return (
      <div className="enter">
        <ViviState
          mood="annoyed"
          title="Не удалось открыть плейлист"
          description={error || 'Плейлист не найден'}
          action={
            <button type="button" className="btn-outline" onClick={goBack}>
              Назад
            </button>
          }
        />
      </div>
    );
  }

  const songs = playlist.entry ?? [];
  const pinned = isPlaylistPinned(playlist.id);

  return (
    <div className="enter">
      <div style={{ marginBottom: 14 }}>
        <button type="button" className="btn-ghost btn-sm" onClick={goBack}>
          <Icon name="arrow-left" size={15} />
          <span>Назад</span>
        </button>
      </div>

      <header className="detail-hero">
        <div className="detail-cover">
          <CoverArt
            coverArtId={playlist.coverArt}
            alt={playlist.name}
            size={480}
            priority="high"
            lazy={false}
            iconSize={40}
          />
        </div>
        <div className="detail-info">
          <h1 className="page-title">{playlist.name}</h1>
          {playlist.comment && <p className="meta">{playlist.comment}</p>}
          <div className="detail-meta-row">
            <span className="tnum">{pluralizeRu(songs.length, 'трек', 'трека', 'треков')}</span>
            {playlist.duration ? (
              <span className="tnum">{formatTotalDuration(playlist.duration)}</span>
            ) : null}
          </div>
          <div className="detail-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={songs.length === 0}
              onClick={() => {
                playTracks(songs, 0, false);
                markPlaylistPlayed(playlist.id);
              }}
            >
              <Icon name="play" size={16} />
              <span>Слушать</span>
            </button>
            <button
              type="button"
              className="btn-ghost icon-btn"
              aria-label="Перемешать"
              title="Перемешать"
              disabled={songs.length === 0}
              onClick={() => {
                playTracks(songs, 0, true);
                markPlaylistPlayed(playlist.id);
              }}
            >
              <Icon name="shuffle" size={18} />
            </button>
            <button
              type="button"
              className="btn-ghost icon-btn"
              aria-label="Добавить в очередь"
              title="В очередь"
              disabled={songs.length === 0}
              onClick={() => addToQueue(songs)}
            >
              <Icon name="plus" size={18} />
            </button>
            <button
              type="button"
              className={`btn-ghost icon-btn ${pinned ? 'player-toggle-active' : ''}`}
              aria-label={pinned ? 'Открепить плейлист' : 'Закрепить плейлист'}
              aria-pressed={pinned}
              title={pinned ? 'Открепить' : 'Закрепить'}
              onClick={() => togglePinPlaylist(playlist.id)}
            >
              <Icon name="pin" size={17} />
            </button>
            <button
              type="button"
              className="btn-ghost icon-btn"
              aria-label="Удалить плейлист"
              title="Удалить"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Icon name="trash" size={17} />
            </button>
          </div>
        </div>
      </header>

      {songs.length > 0 ? (
        <TrackList
          songs={songs}
          showCover
          showAlbum
          onTrackPlay={() => markPlaylistPlayed(playlist.id)}
          onRemoveTrack={(idx, song) => void handleRemoveTrack(idx, song)}
        />
      ) : (
        <ViviState
          mood="sleep"
          title="Плейлист пуст"
          description="Добавляйте треки из альбомов или поиска кнопкой списка в строке трека"
        />
      )}

      <dialog
        ref={deleteDialogRef}
        className="modal pl-modal"
        aria-labelledby="del-pl-title"
        onCancel={(e) => {
          e.preventDefault();
          if (!deleting) setConfirmDeleteOpen(false);
        }}
        onClick={(e) => {
          if (e.target === deleteDialogRef.current && !deleting) setConfirmDeleteOpen(false);
        }}
      >
        <div className="pl-modal-header">
          <h2 id="del-pl-title" className="h3">
            Удалить плейлист
          </h2>
          <button
            type="button"
            className="btn-ghost icon-btn btn-sm"
            aria-label="Закрыть"
            disabled={deleting}
            onClick={() => setConfirmDeleteOpen(false)}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="pl-modal-body">
          <p className="meta">
            Плейлист «{playlist.name}» будет удалён с сервера Navidrome. Сами треки останутся в библиотеке.
          </p>
          <div className="pl-modal-actions">
            <button
              type="button"
              className="btn-outline"
              disabled={deleting}
              onClick={() => setConfirmDeleteOpen(false)}
            >
              Отмена
            </button>
            <button
              type="button"
              className="btn btn-danger-solid"
              disabled={deleting}
              onClick={() => void handleDeletePlaylist()}
            >
              {deleting ? 'Удаление...' : 'Удалить'}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
};
