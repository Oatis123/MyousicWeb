import React from 'react';
import { usePlayer } from '../context/PlayerContext';
import { CoverArt } from './CoverArt';
import { Icon } from './Icon';
import { TrackTimeline } from './TrackTimeline';

export const MiniPlayer: React.FC = () => {
  const {
    queue,
    currentSong,
    isPlaying,
    isBuffering,
    volume,
    muted,
    shuffle,
    repeat,
    togglePlay,
    next,
    prev,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
  } = usePlayer();

  const volumePct = muted ? 0 : Math.round(volume * 100);
  const volumeStyle = { '--slider-progress': `${volumePct}%` } as React.CSSProperties;

  const repeatLabel =
    repeat === 'one'
      ? 'Повтор: текущий трек'
      : repeat === 'all'
        ? 'Повтор: вся очередь'
        : 'Повтор выключен';

  const handleRestore = () => {
    void window.myousic?.window.restoreNormalSize();
  };

  return (
    <div className="mini-shell" aria-label="Компактный плеер">
      <header className="mini-topbar">
        <span className="app-brand-wordmark mini-wordmark">myousic</span>
        <button
          type="button"
          className="btn-ghost icon-btn btn-sm"
          aria-label="Развернуть в нормальный размер"
          title="Развернуть в нормальный размер"
          onClick={handleRestore}
        >
          <Icon name="expand" size={16} />
        </button>
      </header>

      <div className="mini-body">
        <div className="mini-track">
          <div className="mini-cover">
            <CoverArt
              coverArtId={currentSong?.coverArt}
              alt={currentSong?.title || 'Обложка трека'}
              size={160}
              priority="high"
              lazy={false}
              iconSize={22}
            />
          </div>
          <div className="mini-meta">
            <div className="mini-title">
              {currentSong ? currentSong.title : 'Ничего не играет'}
            </div>
            <div className="mini-artist">
              {currentSong
                ? currentSong.artist || 'Неизвестный артист'
                : 'Разверните окно, чтобы выбрать трек'}
            </div>
          </div>
        </div>

        <div className="mini-controls-stack">
          <div className="mini-transport">
            <button
              type="button"
              className={`btn-ghost icon-btn btn-sm ${shuffle ? 'player-toggle-active' : ''}`}
              aria-label="Перемешать очередь"
              aria-pressed={shuffle}
              disabled={queue.length === 0}
              onClick={toggleShuffle}
            >
              <Icon name="shuffle" size={16} />
            </button>
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label="Предыдущий трек"
              disabled={!currentSong}
              onClick={prev}
            >
              <Icon name="prev" size={17} />
            </button>
            <button
              type="button"
              className="btn icon-btn mini-play-btn"
              aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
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
              disabled={queue.length === 0}
              onClick={cycleRepeat}
            >
              <Icon name={repeat === 'one' ? 'repeat-one' : 'repeat'} size={16} />
            </button>
          </div>

          <TrackTimeline className="mini-timeline" />

          <div className="mini-volume">
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label={muted ? 'Включить звук' : 'Выключить звук'}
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
        </div>
      </div>
    </div>
  );
};
