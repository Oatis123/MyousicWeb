import React from 'react';
import { usePlayer } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { useWave } from '../context/WaveContext';
import { Icon } from './Icon';

export const WaveLauncher: React.FC = () => {
  const { sidecarAvailable } = useSidecar();
  const { isPlaying } = usePlayer();
  const {
    waveActive,
    starting,
    toggleWavePlay,
    refreshWave,
  } = useWave();

  if (sidecarAvailable === false) {
    return null;
  }

  const controlsDisabled = starting || sidecarAvailable === null;

  return (
    <section className="section-block wave-section" aria-label="Моя волна">
      <div className="wave-bar">
        <div className="wave-bar-head">
          <div className="wave-bar-title-group">
            <Icon
              name="wave"
              size={20}
              className={waveActive ? 'wave-icon-active' : 'wave-icon'}
            />
            <h1 className="page-title">Моя волна</h1>
            {waveActive && (
              <span className="wave-live-state">
                <span className="status-dot glacier" />
                <span>{isPlaying ? 'Играет' : 'На паузе'}</span>
              </span>
            )}
          </div>

          <div className="wave-bar-actions">
            <button
              type="button"
              className="btn-primary"
              disabled={controlsDisabled}
              onClick={toggleWavePlay}
            >
              {starting ? (
                <>
                  <span className="spinner" style={{ width: 15, height: 15 }} aria-hidden="true" />
                  <span>Подбор...</span>
                </>
              ) : waveActive && isPlaying ? (
                <>
                  <Icon name="pause" size={16} />
                  <span>Пауза</span>
                </>
              ) : waveActive ? (
                <>
                  <Icon name="play" size={16} />
                  <span>Продолжить</span>
                </>
              ) : (
                <>
                  <Icon name="play" size={16} />
                  <span>Слушать</span>
                </>
              )}
            </button>

            {waveActive && (
              <button
                type="button"
                className="btn-ghost icon-btn"
                aria-label="Обновить подборку волны"
                title="Обновить подборку"
                disabled={starting}
                onClick={() => void refreshWave()}
              >
                <Icon name="refresh" size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
