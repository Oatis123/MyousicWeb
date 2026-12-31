import React from 'react';
import type { Album } from '../api/subsonic';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { CoverArt } from './CoverArt';
import { Icon } from './Icon';

interface AlbumGridProps {
  albums: Album[];
  highlightFirst?: boolean;
}

export const AlbumGrid: React.FC<AlbumGridProps> = React.memo(({ albums, highlightFirst = false }) => {
  const { client, navigate, pushToast } = useApp();
  const { playTracks } = usePlayer();

  const handleQuickPlay = async (event: React.MouseEvent, album: Album) => {
    event.stopPropagation();
    if (!client) return;
    try {
      const full = await client.getAlbum(album.id);
      if (full.song && full.song.length > 0) {
        playTracks(full.song, 0, false);
      } else {
        pushToast({ message: 'В альбоме нет треков', tone: 'warn' });
      }
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось загрузить альбом',
        tone: 'danger',
      });
    }
  };

  return (
    <div className="album-grid">
      {albums.map((album, idx) => (
        <article key={album.id} className="album-tile">
          <div
            className="album-tile-cover-wrap"
            onClick={() => navigate({ view: 'album', id: album.id })}
          >
            <CoverArt
              coverArtId={album.coverArt}
              alt={album.name || album.title || 'Альбом'}
              size={360}
              priority={highlightFirst && idx < 2 ? 'high' : 'normal'}
              lazy={!(highlightFirst && idx < 4)}
              iconSize={28}
            />
            <button
              type="button"
              className="album-tile-play"
              aria-label={`Слушать альбом ${album.name}`}
              onClick={(e) => void handleQuickPlay(e, album)}
            >
              <Icon name="play" size={16} />
            </button>
          </div>

          <button
            type="button"
            className="album-tile-title"
            onClick={() => navigate({ view: 'album', id: album.id })}
          >
            {album.name || album.title}
          </button>

          <div className="album-tile-meta">
            {album.artistId ? (
              <button
                type="button"
                className="album-tile-artist"
                onClick={() => navigate({ view: 'artist', id: album.artistId! })}
              >
                {album.artist || 'Неизвестный артист'}
              </button>
            ) : (
              <span className="album-tile-artist">{album.artist || 'Неизвестный артист'}</span>
            )}
            {album.year ? <span className="tnum">{album.year}</span> : null}
          </div>
        </article>
      ))}
    </div>
  );
});

AlbumGrid.displayName = 'AlbumGrid';
