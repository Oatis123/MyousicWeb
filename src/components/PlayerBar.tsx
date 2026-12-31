import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { formatDuration, getTrackQualityParts } from '../utils/format';
import { CoverArt } from './CoverArt';
import { Icon } from './Icon';

export const PlayerBar: React.FC = () => {
  const { config, navigate, openAddToPlaylist } = useApp();
  const { sidecarAvailable } = useSidecar();
  const {
    queue,
    currentSong,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeat,
    queueOpen,
    lyricsOpen,
    audioError,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    toggleQueue,
    toggleLyrics,
    setNowPlayingOpen,
  } = usePlayer();

  const [draggingTime, setDraggingTime] = useState<number | null>(null);

  const effectiveTime = draggingTime ?? currentTime;
  const maxDuration = duration > 0 ? duration : currentSong?.duration ?? 0;
  const progressPct = maxDuration > 0 ? Math.min(100, (effectiveTime / maxDuration) * 100) : 0;
  const volumePct = muted ? 0 : Math.round(volume * 100);

  const quality = useMemo(() => {
    if (!currentSong) return null;
    return getTrackQualityParts(currentSong, config?.streamQuality ?? 'raw');
  }, [currentSong, config?.streamQuality]);

  const repeatLabel =
    repeat === 'one'
      ? 'Повтор: текущий трек'
      : repeat === 'all'
        ? 'Повтор: вся очередь'
        : 'Повтор выключен';

  const sliderStyle = {
    '--slider-progress': `${progressPct}%`,
  } as React.CSSProperties;

  const volumeStyle = {
    '--slider-progress': `${volumePct}%`,
  } as React.CSSProperties;

  return (
    <footer className="player-dock" aria-label="Аудиоплеер">
      <div className="player-grid">
        {/* Track info */}
        <div className="player-track">
          <button
            type="button"
            className="player-cover-btn"
            disabled={!currentSong}
            aria-label={currentSong ? `Развернуть трек ${currentSong.title}` : 'Обложка трека'}
            title="Развернуть на весь экран (F)"
            onClick={() => {
              if (currentSong) setNowPlayingOpen(true);
            }}
          >
            <CoverArt
              coverArtId={currentSong?.coverArt}
              alt={currentSong?.title || 'Трек не выбран'}
              size={128}
              lazy={false}
              iconSize={20}
            />
          </button>

          <div className="player-track-meta">
            {currentSong ? (
              <button
                type="button"
                className="player-track-title-btn"
                title="Развернуть на весь экран (F)"
                onClick={() => setNowPlayingOpen(true)}
              >
                {currentSong.title}
              </button>
            ) : (
              <div className="player-track-title">Ничего не играет</div>
            )}
            {audioError ? (
              <div className="meta" style={{ fontSize: 12, color: 'var(--danger)' }}>
                {audioError}
              </div>
            ) : currentSong ? (
              currentSong.artistId ? (
                <button
                  type="button"
                  className="player-track-artist"
                  onClick={() => navigate({ view: 'artist', id: currentSong.artistId! })}
                >
                  {currentSong.artist || 'Неизвестный артист'}
                </button>
              ) : (
                <span className="player-track-artist">
                  {currentSong.artist || 'Неизвестный артист'}
                </span>
              )
            ) : (
              <span className="meta player-idle-hint">
                Выберите трек в библиотеке
              </span>
            )}
          </div>

          {currentSong && (
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm player-track-add-btn"
              aria-label="Добавить трек в плейлист"
              title="Добавить в плейлист"
              onClick={() => openAddToPlaylist(currentSong)}
            >
              <Icon name="plus" size={16} />
            </button>
          )}
        </div>

        {/* Transport controls (centered symmetrically in the player dock) */}
        <div className="player-controls">
          <button
            type="button"
            className={`btn-ghost icon-btn btn-sm ${shuffle ? 'player-toggle-active' : ''}`}
            aria-label="Перемешать очередь"
            aria-pressed={shuffle}
            title="Перемешать"
            disabled={queue.length === 0}
            onClick={toggleShuffle}
          >
            <Icon name="shuffle" size={16} />
          </button>

          <button
            type="button"
            className="btn-ghost icon-btn btn-sm"
            aria-label="Предыдущий трек"
            title="Предыдущий (Shift+←)"
            disabled={!currentSong}
            onClick={prev}
          >
            <Icon name="prev" size={17} />
          </button>

          <button
            type="button"
            className="btn icon-btn player-play-btn"
            aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
            title="Воспроизвести / Пауза (Space)"
            disabled={!currentSong}
            onClick={togglePlay}
          >
            {isBuffering ? (
              <span className="spinner" style={{ width: 16, height: 16 }} aria-hidden="true" />
            ) : (
              <Icon name={isPlaying ? 'pause' : 'play'} size={18} />
            )}
          </button>

          <button
            type="button"
            className="btn-ghost icon-btn btn-sm"
            aria-label="Следующий трек"
            title="Следующий (Shift+→)"
            disabled={!currentSong}
            onClick={next}
          >
            <Icon name="next" size={17} />
          </button>

          <button
            type="button"
            className={`btn-ghost icon-btn btn-sm ${repeat !== 'off' ? 'player-toggle-active' : ''}`}
            aria-label={repeatLabel}
            aria-pressed={repeat !== 'off'}
            title={repeatLabel}
            disabled={queue.length === 0}
            onClick={cycleRepeat}
          >
            <Icon name={repeat === 'one' ? 'repeat-one' : 'repeat'} size={16} />
          </button>
        </div>

        {/* Scrubbing timeline */}
        <div className="player-timeline">
          <span className="player-time tnum">{formatDuration(effectiveTime)}</span>
          <div
            className={`range-wrap ${!currentSong || maxDuration <= 0 ? 'is-disabled' : ''}`}
            style={sliderStyle}
          >
            <div className="range-track" aria-hidden="true">
              <div className="range-fill" />
            </div>
            <input
              type="range"
              className="range-slider"
              aria-label="Позиция воспроизведения"
              aria-valuetext={`${formatDuration(effectiveTime)} из ${formatDuration(maxDuration)}`}
              min={0}
              max={maxDuration || 100}
              step={0.5}
              value={Math.min(effectiveTime, maxDuration || 100)}
              disabled={!currentSong || maxDuration <= 0}
              onInput={(e) => {
                setDraggingTime(Number((e.target as HTMLInputElement).value));
              }}
              onChange={(e) => {
                const val = Number(e.target.value);
                setDraggingTime(null);
                seek(val);
              }}
              onMouseUp={(e) => {
                if (draggingTime !== null) {
                  seek(Number((e.target as HTMLInputElement).value));
                  setDraggingTime(null);
                }
              }}
              onTouchEnd={(e) => {
                if (draggingTime !== null) {
                  seek(Number((e.target as HTMLInputElement).value));
                  setDraggingTime(null);
                }
              }}
            />
          </div>
          <span className="player-time end tnum">{formatDuration(maxDuration)}</span>
        </div>

        {/* Right group: Volume + Quality OLED + Queue + Fullscreen */}
        <div className="player-right">
          <div className="player-volume">
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label={muted ? 'Включить звук' : 'Выключить звук'}
              title="Звук (M)"
              onClick={toggleMute}
            >
              <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={16} />
            </button>
            <div className="range-wrap" style={volumeStyle}>
              <div className="range-track" aria-hidden="true">
                <div className="range-fill" />
              </div>
              <input
                type="range"
                className="range-slider"
                aria-label="Громкость"
                aria-valuetext={`${volumePct}%`}
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
              />
            </div>
          </div>

          <div className="player-utilities">
            {quality && (
              <div
                className="quality-oled quality-oled-desktop"
                title={
                  quality.isTranscoded
                    ? 'Стриминг с перекодированием в Opus 128k'
                    : 'Оригинальный файл (format=raw)'
                }
              >
                <span
                  className={`quality-oled-seg ${
                    quality.isTranscoded ? 'quality-oled-transcode' : 'quality-oled-codec'
                  }`}
                >
                  {quality.codec}
                </span>
                {quality.bitrate && (
                  <span className="quality-oled-seg tnum">{quality.bitrate}</span>
                )}
                {quality.sampleRate && (
                  <span className="quality-oled-seg tnum">{quality.sampleRate}</span>
                )}
              </div>
            )}

            {sidecarAvailable !== false && (
              <button
                type="button"
                className={`btn-ghost icon-btn btn-sm ${lyricsOpen ? 'player-toggle-active' : ''}`}
                aria-label="Текст песни"
                aria-pressed={lyricsOpen}
                title="Текст песни (L)"
                disabled={!currentSong}
                onClick={toggleLyrics}
              >
                <Icon name="note" size={16} />
              </button>
            )}

            <button
              type="button"
              className={`btn-ghost icon-btn btn-sm ${queueOpen ? 'player-toggle-active' : ''}`}
              aria-label="Очередь воспроизведения"
              aria-pressed={queueOpen}
              title="Очередь (Q)"
              onClick={toggleQueue}
            >
              <Icon name="list" size={16} />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
