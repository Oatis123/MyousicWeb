import React from 'react';
import type { Song } from '../api/subsonic';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { formatDuration } from '../utils/format';
import { CoverArt } from './CoverArt';
import { Icon } from './Icon';

interface TrackListProps {
  songs: Song[];
  showCover?: boolean;
  showAlbum?: boolean;
  showTrackNumber?: boolean;
  onTrackPlay?: (song: Song, index: number) => void;
  onRemoveTrack?: (index: number, song: Song) => void;
}

export const TrackList: React.FC<TrackListProps> = React.memo(({
  songs,
  showCover = true,
  showAlbum = true,
  showTrackNumber = false,
  onTrackPlay,
  onRemoveTrack,
}) => {
  const { navigate, openAddToPlaylist } = useApp();
  const { currentSong, isPlaying, playTracks, togglePlay, addToQueue, playNextInQueue } = usePlayer();
  const { sidecarAvailable, openReplaceModal } = useSidecar();

  return (
    <div className="track-list" role="list">
      {songs.map((song, idx) => {
        const isActive = currentSong?.id === song.id;
        const codecLabel = [
          song.suffix ? song.suffix.toUpperCase() : null,
          song.bitRate ? `${song.bitRate}k` : null,
        ]
          .filter(Boolean)
          .join(' ');

        const handlePlay = () => {
          if (isActive) {
            togglePlay();
          } else {
            playTracks(songs, idx, false);
            onTrackPlay?.(song, idx);
          }
        };

        return (
          <div
            key={`${song.id}-${idx}`}
            role="listitem"
            className={`track-row ${showAlbum ? '' : 'compact'} ${isActive ? 'is-active' : ''}`}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('button, a')) return;
              handlePlay();
            }}
          >
            <button
              type="button"
              className="track-row-num tnum"
              onClick={handlePlay}
              aria-label={isActive && isPlaying ? `Пауза: ${song.title}` : `Слушать: ${song.title}`}
            >
              <span className="track-num-default">
                {isActive && isPlaying ? (
                  <span className="voice-bars" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                ) : isActive ? (
                  <Icon name="play" size={14} />
                ) : (
                  <span>{showTrackNumber && song.track ? song.track : idx + 1}</span>
                )}
              </span>
              <span className="track-num-hover" aria-hidden="true">
                <Icon name={isActive && isPlaying ? 'pause' : 'play'} size={14} />
              </span>
            </button>

            <div className="track-row-main">
              {showCover && (
                <div className="track-row-thumb">
                  <CoverArt coverArtId={song.coverArt} alt={song.album || song.title} size={96} iconSize={16} />
                </div>
              )}
              <div className="track-row-text">
                <button type="button" className="track-row-title" onClick={handlePlay}>
                  {song.title}
                </button>
                <div className="track-row-sub">
                  {song.artistId ? (
                    <button
                      type="button"
                      className="track-link-btn"
                      onClick={() => navigate({ view: 'artist', id: song.artistId! })}
                    >
                      {song.artist || 'Неизвестный артист'}
                    </button>
                  ) : (
                    <span>{song.artist || 'Неизвестный артист'}</span>
                  )}
                </div>
              </div>
            </div>

            {showAlbum && (
              <div className="track-col-album" style={{ minWidth: 0 }}>
                {song.albumId ? (
                  <button
                    type="button"
                    className="track-link-btn"
                    style={{ fontSize: 13 }}
                    onClick={() => navigate({ view: 'album', id: song.albumId! })}
                  >
                    {song.album || ''}
                  </button>
                ) : (
                  <span className="meta" style={{ fontSize: 13 }}>{song.album || ''}</span>
                )}
              </div>
            )}

            <div className="track-col-format">
              {codecLabel && <span className="track-format-chip">{codecLabel}</span>}
            </div>

            <div className="track-col-queue" style={{ display: 'flex', gap: 2 }}>
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                title="Включить следующим"
                aria-label={`Включить следующим: ${song.title}`}
                onClick={() => playNextInQueue(song)}
              >
                <Icon name="arrow-up" size={14} />
              </button>
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                title="Добавить в очередь"
                aria-label={`Добавить в очередь: ${song.title}`}
                onClick={() => addToQueue(song)}
              >
                <Icon name="plus" size={14} />
              </button>
              {sidecarAvailable === true && (
                <button
                  type="button"
                  className="btn-ghost icon-btn btn-sm"
                  title="Заменить аудио на студийную версию"
                  aria-label={`Заменить аудио: ${song.title}`}
                  onClick={() =>
                    openReplaceModal({
                      id: song.id,
                      title: song.title,
                      artist: song.artist,
                      album: song.album,
                      duration: song.duration,
                      coverArt: song.coverArt,
                    })
                  }
                >
                  <Icon name="refresh" size={14} />
                </button>
              )}
            </div>

            {onRemoveTrack ? (
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                title="Убрать из плейлиста"
                aria-label={`Убрать из плейлиста: ${song.title}`}
                onClick={() => onRemoveTrack(idx, song)}
              >
                <Icon name="close" size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                title="Добавить в плейлист"
                aria-label={`Добавить в плейлист: ${song.title}`}
                onClick={() => openAddToPlaylist(song)}
              >
                <Icon name="list" size={15} />
              </button>
            )}

            <span className="meta tnum" style={{ fontSize: 13, minWidth: 42, textAlign: 'right' }}>
              {formatDuration(song.duration)}
            </span>
          </div>
        );
      })}
    </div>
  );
});

TrackList.displayName = 'TrackList';
