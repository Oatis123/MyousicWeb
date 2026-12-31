import React from 'react';
import type { Song } from '../api/subsonic';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { formatDuration } from '../utils/format';
import { CoverArt } from './CoverArt';
import { Icon } from './Icon';

interface TrackGridProps {
  songs: Song[];
}

export const TrackGrid: React.FC<TrackGridProps> = React.memo(({ songs }) => {
  const { navigate, openAddToPlaylist } = useApp();
  const { currentSong, isPlaying, playTracks, togglePlay } = usePlayer();

  return (
    <div className="album-grid" role="list">
      {songs.map((song, idx) => {
        const isActive = currentSong?.id === song.id;

        const handlePlay = () => {
          if (isActive) {
            togglePlay();
          } else {
            playTracks(songs, idx, false);
          }
        };

        return (
          <article
            key={`${song.id}-${idx}`}
            role="listitem"
            className={`album-tile track-tile ${isActive ? 'is-active' : ''}`}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('button, a')) return;
              handlePlay();
            }}
          >
            <div className="album-tile-cover-wrap">
              <CoverArt
                coverArtId={song.coverArt}
                alt={song.album || song.title}
                size={360}
                lazy
                iconSize={28}
              />
              <button
                type="button"
                className="album-tile-pin"
                aria-label={`Добавить в плейлист: ${song.title}`}
                title="Добавить в плейлист"
                onClick={(e) => {
                  e.stopPropagation();
                  openAddToPlaylist(song);
                }}
              >
                <Icon name="plus" size={14} />
              </button>
              <button
                type="button"
                className={`album-tile-play ${isActive ? 'is-active' : ''}`}
                aria-label={isActive && isPlaying ? `Пауза: ${song.title}` : `Слушать: ${song.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePlay();
                }}
              >
                <Icon name={isActive && isPlaying ? 'pause' : 'play'} size={16} />
              </button>
            </div>

            <button
              type="button"
              className={`album-tile-title ${isActive ? 'is-active' : ''}`}
              onClick={handlePlay}
            >
              {song.title}
            </button>

            <div className="album-tile-meta">
              {song.artistId ? (
                <button
                  type="button"
                  className="album-tile-artist"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate({ view: 'artist', id: song.artistId! });
                  }}
                >
                  {song.artist || 'Неизвестный артист'}
                </button>
              ) : (
                <span className="album-tile-artist">
                  {song.artist || 'Неизвестный артист'}
                </span>
              )}
              {song.duration ? <span className="tnum">{formatDuration(song.duration)}</span> : null}
            </div>
          </article>
        );
      })}
    </div>
  );
});

TrackGrid.displayName = 'TrackGrid';
