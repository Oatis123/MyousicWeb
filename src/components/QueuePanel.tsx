import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { WAVE_MODE_LABELS, useWave } from '../context/WaveContext';
import { formatDuration, getTrackQualityParts } from '../utils/format';
import { CoverArt } from './CoverArt';
import { Icon } from './Icon';
import { ViviState } from './ViviState';

export const QueueContent: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { config } = useApp();
  const {
    queue,
    currentIndex,
    currentSong,
    isPlaying,
    jumpToIndex,
    removeFromQueue,
    reorderQueue,
    clearQueue,
  } = usePlayer();
  const { waveActive, mode, starting, refilling, refreshWave, stopWave } = useWave();

  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  const quality = useMemo(() => {
    if (!currentSong) return null;
    return getTrackQualityParts(currentSong, config?.streamQuality ?? 'raw');
  }, [currentSong, config?.streamQuality]);

  return (
    <>
      <div className="queue-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 className="h3">Очередь</h2>
          <span className="badge tnum">{queue.length}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {queue.length > 0 && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={clearQueue}
            >
              Очистить
            </button>
          )}
          <button
            type="button"
            className="btn-ghost icon-btn btn-sm"
            aria-label="Закрыть очередь"
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      </div>

      {/* Active Wave indicator inside queue */}
      {waveActive && (
        <div className="queue-wave-bar">
          <div className="queue-wave-info">
            <span className="status-dot glacier" />
            <span className="queue-wave-title">Моя волна</span>
            <span className="meta" style={{ fontSize: 12 }}>
              {WAVE_MODE_LABELS[mode]}
            </span>
          </div>
          <div className="queue-wave-actions">
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              style={{ width: 26, height: 26 }}
              aria-label="Обновить подборку волны"
              title="Обновить подборку"
              disabled={starting}
              onClick={() => void refreshWave()}
            >
              <Icon name="refresh" size={14} />
            </button>
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              style={{ width: 26, height: 26 }}
              aria-label="Отключить автодобор волны"
              title="Отключить автодобор"
              onClick={stopWave}
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Audio quality readout inside queue drawer on narrow screens */}
      {quality && (
        <div
          className="queue-quality-bar"
          style={{
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            borderBottom: '1px solid var(--line)',
          }}
        >
          <span className="meta" style={{ fontSize: 12 }}>Поток</span>
          <div className="quality-oled">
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

      <div className="queue-list" role="list">
        {queue.length === 0 ? (
          <div style={{ padding: '16px 12px' }}>
            <ViviState
              mood="sleep"
              size={76}
              title="Очередь пуста"
              description="Запустите альбом, плейлист или добавьте треки кнопкой «+»"
            />
          </div>
        ) : (
          queue.map((item, idx) => {
            const isCurrent = idx === currentIndex;
            const isOver = dragOver === idx && dragFrom !== null && dragFrom !== idx;

            return (
              <div
                key={item.queueId}
                role="listitem"
                draggable
                className={`queue-item ${isCurrent ? 'is-current' : ''} ${
                  isOver ? 'is-drag-over' : ''
                }`}
                onDragStart={(e) => {
                  setDragFrom(idx);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(idx));
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOver !== idx) setDragOver(idx);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragFrom !== null && dragFrom !== idx) {
                    reorderQueue(dragFrom, idx);
                  }
                  setDragFrom(null);
                  setDragOver(null);
                }}
                onDragEnd={() => {
                  setDragFrom(null);
                  setDragOver(null);
                }}
              >
                <span
                  className="drag-handle"
                  title="Перетащить для изменения порядка"
                  aria-hidden="true"
                >
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>

                <div className="track-row-thumb">
                  <CoverArt
                    coverArtId={item.song.coverArt}
                    alt={item.song.title}
                    size={72}
                    iconSize={14}
                  />
                </div>

                <button
                  type="button"
                  style={{
                    background: 'transparent',
                    border: 0,
                    padding: 0,
                    textAlign: 'left',
                    minWidth: 0,
                    cursor: 'pointer',
                  }}
                  onClick={() => jumpToIndex(idx)}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                      fontWeight: isCurrent ? 600 : 500,
                      color: isCurrent ? 'var(--glacier)' : 'var(--text)',
                    }}
                  >
                    {isCurrent && isPlaying && (
                      <span className="voice-bars" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.song.title}
                    </span>
                  </div>
                  <div
                    className="meta"
                    style={{
                      fontSize: 12,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.song.artist || 'Неизвестный артист'}
                  </div>
                </button>

                <div className="queue-item-actions">
                  <span className="meta tnum" style={{ fontSize: 11, marginRight: 2 }}>
                    {formatDuration(item.song.duration)}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost icon-btn btn-sm"
                    style={{ width: 24, height: 24 }}
                    aria-label={`Поднять выше: ${item.song.title}`}
                    disabled={idx === 0}
                    onClick={() => reorderQueue(idx, idx - 1)}
                  >
                    <Icon name="chevron-up" size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn-ghost icon-btn btn-sm"
                    style={{ width: 24, height: 24 }}
                    aria-label={`Опустить ниже: ${item.song.title}`}
                    disabled={idx === queue.length - 1}
                    onClick={() => reorderQueue(idx, idx + 1)}
                  >
                    <Icon name="chevron-down" size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn-ghost icon-btn btn-sm"
                    style={{ width: 24, height: 24 }}
                    aria-label={`Убрать из очереди: ${item.song.title}`}
                    onClick={() => removeFromQueue(item.queueId)}
                  >
                    <Icon name="close" size={13} />
                  </button>
                </div>
              </div>
            );
          })
        )}

        {waveActive && refilling && (
          <div className="queue-wave-loading">
            <span className="spinner" style={{ width: 14, height: 14 }} aria-hidden="true" />
            <span className="meta" style={{ fontSize: 12 }}>
              Подбор треков...
            </span>
          </div>
        )}
      </div>
    </>
  );
};

export const QueuePanel: React.FC = () => {
  const { queueOpen, setQueueOpen } = usePlayer();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 1040,
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1040px)');
    const onChange = () => setIsNarrow(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (queueOpen && isNarrow) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [queueOpen, isNarrow]);

  return (
    <>
      {queueOpen && !isNarrow && (
        <aside className="queue-panel desktop-queue" aria-label="Очередь воспроизведения">
          <QueueContent onClose={() => setQueueOpen(false)} />
        </aside>
      )}

      <dialog
        ref={dialogRef}
        className="app-drawer from-end"
        aria-label="Очередь воспроизведения"
        onCancel={(e) => {
          e.preventDefault();
          setQueueOpen(false);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) {
            setQueueOpen(false);
          }
        }}
      >
        {queueOpen && isNarrow && <QueueContent onClose={() => setQueueOpen(false)} />}
      </dialog>
    </>
  );
};
