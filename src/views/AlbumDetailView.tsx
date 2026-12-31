import React, { useEffect, useState } from 'react';
import type { Album } from '../api/subsonic';
import { CoverArt } from '../components/CoverArt';
import { Icon } from '../components/Icon';
import { TrackList } from '../components/TrackList';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { formatTotalDuration, pluralizeRu } from '../utils/format';

interface AlbumDetailViewProps {
  albumId: string;
}

export const AlbumDetailView: React.FC<AlbumDetailViewProps> = ({ albumId }) => {
  const { client, navigate, goBack, openAddToPlaylist } = useApp();
  const { playTracks, addToQueue } = usePlayer();
  const [album, setAlbum] = useState<Album | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    client
      .getAlbum(albumId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setAlbum(res);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить альбом');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, albumId]);

  if (loading) {
    return (
      <div className="enter">
        <div className="detail-hero">
          <div className="skeleton detail-cover" />
          <div className="detail-info">
            <div className="skeleton" style={{ height: 28, width: 260 }} />
            <div className="skeleton" style={{ height: 16, width: 160 }} />
          </div>
        </div>
      </div>
    );
  }

  if (error || !album) {
    return (
      <div className="enter">
        <ViviState
          mood="annoyed"
          title="Не удалось открыть альбом"
          description={error || 'Альбом не найден'}
          action={
            <button type="button" className="btn-outline" onClick={goBack}>
              Назад
            </button>
          }
        />
      </div>
    );
  }

  const songs = album.song ?? [];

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
            coverArtId={album.coverArt}
            alt={album.name}
            size={480}
            priority="high"
            lazy={false}
            iconSize={40}
          />
        </div>
        <div className="detail-info">
          <h1 className="page-title">{album.name}</h1>
          <div className="detail-meta-row">
            {album.artistId ? (
              <button
                type="button"
                className="track-link-btn"
                style={{ fontWeight: 500, color: 'var(--text)' }}
                onClick={() => navigate({ view: 'artist', id: album.artistId! })}
              >
                {album.artist}
              </button>
            ) : (
              <span>{album.artist}</span>
            )}
            {album.year ? <span className="tnum">{album.year}</span> : null}
            {album.genre ? <span>{album.genre}</span> : null}
            <span className="tnum">{pluralizeRu(songs.length, 'трек', 'трека', 'треков')}</span>
            {album.duration ? <span className="tnum">{formatTotalDuration(album.duration)}</span> : null}
          </div>

          <div className="detail-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={songs.length === 0}
              onClick={() => playTracks(songs, 0, false)}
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
              onClick={() => playTracks(songs, 0, true)}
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
              className="btn-ghost icon-btn"
              aria-label="Добавить в плейлист"
              title="В плейлист"
              disabled={songs.length === 0}
              onClick={() => openAddToPlaylist(songs)}
            >
              <Icon name="list" size={18} />
            </button>
          </div>
        </div>
      </header>

      {songs.length > 0 ? (
        <TrackList songs={songs} showCover={false} showAlbum={false} showTrackNumber />
      ) : (
        <ViviState mood="sleep" title="Треки отсутствуют" />
      )}
    </div>
  );
};
