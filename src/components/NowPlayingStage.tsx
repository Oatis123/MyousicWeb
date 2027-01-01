import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { WAVE_MODE_LABELS, useWave } from '../context/WaveContext';
import { getTrackQualityParts } from '../utils/format';
import { CoverArt } from './CoverArt';
import { Icon } from './Icon';
import { LyricsContent } from './LyricsPanel';
import { QueueContent } from './QueuePanel';
import { TrackTimeline } from './TrackTimeline';
import { ViviCircularVisualizer } from './ViviCircularVisualizer';
import { WindowControls } from './WindowControls';

interface NowPlayingStageProps {
  suppressed?: boolean;
}

export const NowPlayingStage: React.FC<NowPlayingStageProps> = ({ suppressed = false }) => {
  const { config, navigate, openAddToPlaylist } = useApp();
  const { sidecarAvailable } = useSidecar();
  const { waveActive, mode } = useWave();
  const {
    currentSong,
    isPlaying,
    isBuffering,
    volume,
    muted,
    shuffle,
    repeat,
    lyricsOpen,
    nowPlayingOpen,
    setNowPlayingOpen,
    toggleLyrics,
    togglePlay,
    next,
    prev,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
  } = usePlayer();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [showLargeCover, setShowLargeCover] = useState(false);
  const [queueOpenInStage, setQueueOpenInStage] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (nowPlayingOpen && currentSong && !suppressed) {
      if (!dialog.open) {
        // Blur any previously focused element inside <main> so closing <dialog> never scrolls <main> back to it.
        const active = document.activeElement as HTMLElement | null;
        if (active && active.closest('.app-main')) {
          active.blur();
        }
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
      if (!nowPlayingOpen) {
        setQueueOpenInStage(false);
      }
    }
  }, [nowPlayingOpen, currentSong, suppressed]);

  const volumePct = muted ? 0 : Math.round(volume * 100);

  const quality = useMemo(() => {
    if (!currentSong) return null;
    return getTrackQualityParts(currentSong, config?.streamQuality ?? 'raw');
  }, [currentSong, config?.streamQuality]);

  const volumeStyle = { '--slider-progress': `${volumePct}%` } as React.CSSProperties;

  const handleNavigate = (action: () => void) => {
    setQueueOpenInStage(false);
    setNowPlayingOpen(false);
    action();
  };

  return (
    <dialog
      ref={dialogRef}
      className="np-stage"
      aria-label="Полноэкранный плеер"
      onCancel={(e) => {
        e.preventDefault();
        if (queueOpenInStage) {
          setQueueOpenInStage(false);
        } else {
          setNowPlayingOpen(false);
        }
      }}
    >
      {currentSong && nowPlayingOpen && (
        <div className="np-root">
          <header className="np-topbar">
            <div className="np-topbar-source">
              <span className="app-brand-wordmark" style={{ fontSize: 16 }}>
                myousic
              </span>
              {waveActive && (
                <span className="np-wave-badge" title={`Моя волна: ${WAVE_MODE_LABELS[mode]}`}>
                  <span className="status-dot glacier" />
                  <span>Моя волна</span>
                </span>
              )}
              {currentSong.album && (
                <button
                  type="button"
                  className="track-link-btn np-album-crumb"
                  onClick={() => {
                    if (currentSong.albumId) {
                      handleNavigate(() => navigate({ view: 'album', id: currentSong.albumId! }));
                    }
                  }}
                >
                  {currentSong.album}
                </button>
              )}
            </div>

            <div className="np-topbar-actions">
              {sidecarAvailable !== false && (
                <button
                  type="button"
                  className={`btn-ghost icon-btn btn-sm ${lyricsOpen ? 'player-toggle-active' : ''}`}
                  aria-label="Текст песни"
                  aria-pressed={lyricsOpen}
                  title="Текст песни (L)"
                  onClick={toggleLyrics}
                >
                  <Icon name="note" size={16} />
                </button>
              )}
              <button
                type="button"
                className={`btn-ghost icon-btn btn-sm ${queueOpenInStage ? 'player-toggle-active' : ''}`}
                aria-label="Очередь воспроизведения"
                aria-pressed={queueOpenInStage}
                onClick={() => setQueueOpenInStage((open) => !open)}
              >
                <Icon name="list" size={16} />
              </button>
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                aria-label="Свернуть плеер"
                title="Свернуть (Esc / F)"
                onClick={() => setNowPlayingOpen(false)}
              >
                <Icon name="minimize" size={16} />
              </button>
            </div>

            <WindowControls />
          </header>

          <div className={`np-layout ${queueOpenInStage ? 'has-queue' : ''}`}>
            <div className="np-shell">
              <div className="np-body">
              <div className={`np-stage-center ${lyricsOpen && sidecarAvailable !== false ? 'has-lyrics' : ''}`}>
                <div className="np-visual-zone">
                  {showLargeCover ? (
                    <button
                      type="button"
                      className="np-cover-frame np-stage-switch"
                      aria-label="Вернуть визуализатор Vivi"
                      title="Нажмите, чтобы вернуть визуализатор Vivi"
                      onClick={() => setShowLargeCover(false)}
                    >
                      <CoverArt
                        coverArtId={currentSong.coverArt}
                        alt={currentSong.album || currentSong.title}
                        size={640}
                        priority="high"
                        lazy={false}
                        iconSize={56}
                      />
                    </button>
                  ) : (
                    <ViviCircularVisualizer active={nowPlayingOpen} />
                  )}
                </div>

                {lyricsOpen && sidecarAvailable !== false && (
                  <div className="np-lyrics-zone">
                    <LyricsContent variant="stage" />
                  </div>
                )}
              </div>

              <footer className="np-footer">
                <div className="np-meta-bar">
                  <div className="np-meta-left">
                    <button
                      type="button"
                      className={`np-mini-cover ${showLargeCover ? 'is-active' : ''}`}
                      aria-label={showLargeCover ? 'Показать визуализатор Vivi' : 'Показать крупную обложку'}
                      title={showLargeCover ? 'Показать визуализатор Vivi' : 'Показать крупную обложку'}
                      onClick={() => setShowLargeCover((v) => !v)}
                    >
                      <CoverArt
                        coverArtId={currentSong.coverArt}
                        alt={currentSong.album || currentSong.title}
                        size={128}
                        lazy={false}
                        iconSize={20}
                      />
                    </button>
                    <div className="np-meta-titles">
                      <h1 className="h2 np-title">{currentSong.title}</h1>
                      <div className="np-sub">
                        {currentSong.artistId ? (
                          <button
                            type="button"
                            className="track-link-btn"
                            onClick={() =>
                              handleNavigate(() => navigate({ view: 'artist', id: currentSong.artistId! }))
                            }
                          >
                            {currentSong.artist || 'Неизвестный артист'}
                          </button>
                        ) : (
                          <span>{currentSong.artist || 'Неизвестный артист'}</span>
                        )}
                        {currentSong.year ? <span className="tnum">{currentSong.year}</span> : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost icon-btn btn-sm np-add-pl-btn"
                      aria-label="Добавить трек в плейлист"
                      title="Добавить в плейлист"
                      onClick={() => openAddToPlaylist(currentSong)}
                    >
                      <Icon name="plus" size={17} />
                    </button>
                  </div>

                  {quality && (
                    <div className="np-meta-right">
                      <div className="quality-oled np-quality-oled">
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
                    </div>
                  )}
                </div>

                <TrackTimeline className="np-timeline" />

                <div className="np-controls-row">
                  <div className="np-transport">
                    <button
                      type="button"
                      className={`btn-ghost icon-btn ${shuffle ? 'player-toggle-active' : ''}`}
                      aria-label="Перемешать очередь"
                      aria-pressed={shuffle}
                      onClick={toggleShuffle}
                    >
                      <Icon name="shuffle" size={18} />
                    </button>
                    <button
                      type="button"
                      className="btn-ghost icon-btn"
                      aria-label="Предыдущий трек"
                      onClick={prev}
                    >
                      <Icon name="prev" size={20} />
                    </button>
                    <button
                      type="button"
                      className="btn icon-btn np-play-btn"
                      aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
                      onClick={togglePlay}
                    >
                      {isBuffering ? (
                        <span className="spinner" style={{ width: 18, height: 18 }} aria-hidden="true" />
                      ) : (
                        <Icon name={isPlaying ? 'pause' : 'play'} size={20} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost icon-btn"
                      aria-label="Следующий трек"
                      onClick={next}
                    >
                      <Icon name="next" size={20} />
                    </button>
                    <button
                      type="button"
                      className={`btn-ghost icon-btn ${repeat !== 'off' ? 'player-toggle-active' : ''}`}
                      aria-label="Повтор"
                      aria-pressed={repeat !== 'off'}
                      onClick={cycleRepeat}
                    >
                      <Icon name={repeat === 'one' ? 'repeat-one' : 'repeat'} size={18} />
                    </button>
                  </div>

                  <div className="np-volume">
                    <button
                      type="button"
                      className="btn-ghost icon-btn btn-sm"
                      aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                      onClick={toggleMute}
                    >
                      <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={17} />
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
              </footer>
            </div>
          </div>

            {queueOpenInStage && (
              <aside className="np-queue-drawer" aria-label="Очередь воспроизведения">
                <QueueContent onClose={() => setQueueOpenInStage(false)} />
              </aside>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
};
