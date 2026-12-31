import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LyricsResponse } from '../api/sidecar';
import { useApp } from '../context/AppContext';
import { usePlayer, usePlayerTime } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { Icon } from './Icon';
import { ViviState } from './ViviState';

interface LyricsContentProps {
  variant?: 'drawer' | 'stage';
  onClose?: () => void;
}

export const LyricsContent: React.FC<LyricsContentProps> = ({
  variant = 'drawer',
  onClose,
}) => {
  const { pushToast } = useApp();
  const { currentSong, seek } = usePlayer();
  const { currentTime } = usePlayerTime();
  const {
    sidecar,
    sidecarAvailable,
    lyricsVersion,
    getCachedLyrics,
    setCachedLyrics,
    openLyricsPicker,
  } = useSidecar();

  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userScrolling, setUserScrolling] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const lastScrolledIdxRef = useRef<number>(-2);

  const songId = currentSong?.id ?? null;

  // Load lyrics whenever active track or cached lyrics version changes.
  useEffect(() => {
    if (!songId || !sidecar) {
      setLyrics(null);
      setError(null);
      setLoading(false);
      return;
    }

    const cached = getCachedLyrics(songId);
    if (cached) {
      setLyrics(cached);
      setError(null);
      setLoading(false);
      return;
    }

    if (sidecarAvailable === false) {
      setLyrics(null);
      setError('Сервис текстов недоступен');
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setLyrics(null);
    lastScrolledIdxRef.current = -2;
    setUserScrolling(false);

    sidecar
      .getLyrics(songId, { refresh: false, save: true }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setCachedLyrics(songId, res);
        setLyrics(res);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Не удалось загрузить текст');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [getCachedLyrics, lyricsVersion, setCachedLyrics, sidecar, sidecarAvailable, songId]);

  // Reset scroll state when switching tracks.
  useEffect(() => {
    lastScrolledIdxRef.current = -2;
    setUserScrolling(false);
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [songId]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    if (!songId || !sidecar || refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      const fresh = await sidecar.getLyrics(songId, { refresh: true, save: true });
      setCachedLyrics(songId, fresh);
      setLyrics(fresh);
      lastScrolledIdxRef.current = -2;
      pushToast({
        message: fresh.found ? 'Текст обновлён' : 'Текст не найден в LRCLIB',
        tone: fresh.found ? 'ok' : 'default',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось обновить текст';
      setError(message);
      pushToast({ message, tone: 'danger' });
    } finally {
      setRefreshing(false);
    }
  }, [pushToast, refreshing, setCachedLyrics, sidecar, songId]);

  const handleOpenPicker = useCallback(() => {
    if (!currentSong) return;
    openLyricsPicker({
      id: currentSong.id,
      title: currentSong.title,
      artist: currentSong.artist,
      album: currentSong.album,
      duration: currentSong.duration,
      coverArt: currentSong.coverArt,
    });
  }, [currentSong, openLyricsPicker]);

  const syncedLines = useMemo(() => {
    if (!lyrics || !lyrics.found || !lyrics.synced || !Array.isArray(lyrics.lines)) {
      return [];
    }
    return lyrics.lines;
  }, [lyrics]);

  const activeIndex = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    const currentMs = currentTime * 1000;
    let idx = -1;
    for (let i = 0; i < syncedLines.length; i += 1) {
      if (syncedLines[i].time_ms <= currentMs) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [currentTime, syncedLines]);

  const scrollToActive = useCallback((instant = false) => {
    const el = activeLineRef.current;
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({
      behavior: instant || reduced ? 'auto' : 'smooth',
      block: 'center',
    });
  }, []);

  // Auto-follow active lyric line unless user is manually scrolling.
  useEffect(() => {
    if (activeIndex < 0 || userScrolling) return;
    if (lastScrolledIdxRef.current === activeIndex) return;
    lastScrolledIdxRef.current = activeIndex;
    scrollToActive(false);
  }, [activeIndex, scrollToActive, userScrolling]);

  const handleUserScrollIntent = () => {
    if (syncedLines.length === 0) return;
    setUserScrolling(true);
    if (scrollTimerRef.current) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      setUserScrolling(false);
    }, 4500);
  };

  const handleResumeSync = () => {
    if (scrollTimerRef.current) {
      window.clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
    setUserScrolling(false);
    lastScrolledIdxRef.current = activeIndex;
    scrollToActive(false);
  };

  return (
    <div className={`lyrics-shell ${variant === 'stage' ? 'is-stage' : ''}`}>
      <div className="lyrics-header">
        <div className="lyrics-header-title">
          <h2 className="h3">Текст</h2>
          {lyrics?.found && !lyrics.synced && !lyrics.instrumental && (
            <span className="meta" style={{ fontSize: 12 }}>
              без таймингов
            </span>
          )}
        </div>
        <div className="lyrics-header-actions">
          {currentSong && sidecarAvailable !== false && (
            <>
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                aria-label="Подобрать или изменить текст"
                title="Подобрать текст"
                onClick={handleOpenPicker}
              >
                <Icon name="search" size={15} />
              </button>
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                aria-label="Обновить текст из LRCLIB"
                title="Обновить из LRCLIB"
                disabled={refreshing || loading}
                onClick={() => void handleRefresh()}
              >
                <Icon name="refresh" size={15} />
              </button>
            </>
          )}
          {onClose && (
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label="Закрыть текст"
              onClick={onClose}
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
      </div>

      <div
        ref={listRef}
        className="lyrics-scroll"
        onWheel={handleUserScrollIntent}
        onTouchStart={handleUserScrollIntent}
      >
        {!currentSong ? (
          <div className="lyrics-empty">
            <ViviState
              mood="sleep"
              size={72}
              title="Трек не выбран"
              description="Включите трек, чтобы открыть синхронизированный текст"
            />
          </div>
        ) : loading ? (
          <div className="lyrics-skeleton" aria-busy="true" aria-label="Загрузка текста">
            {[72, 58, 84, 64, 78, 52, 70, 62].map((width, idx) => (
              <div
                key={idx}
                className="skeleton"
                style={{ width: `${width}%`, height: variant === 'stage' ? 22 : 16 }}
              />
            ))}
          </div>
        ) : error ? (
          <div className="lyrics-empty">
            <ViviState
              mood="annoyed"
              size={72}
              title="Не удалось загрузить текст"
              description={error}
              action={
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={() => void handleRefresh()}
                >
                  Повторить
                </button>
              }
            />
          </div>
        ) : lyrics?.instrumental ? (
          <div className="lyrics-empty">
            <ViviState
              mood="sleep"
              size={72}
              title="Инструментальная композиция"
              description="У этого трека нет вокальной партии"
              action={
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={handleOpenPicker}
                >
                  Подобрать вручную
                </button>
              }
            />
          </div>
        ) : !lyrics || !lyrics.found ? (
          <div className="lyrics-empty">
            <ViviState
              mood="idle"
              size={72}
              title="Текст не найден"
              description="Попробуйте подобрать другой вариант в LRCLIB или вставить свой текст"
              action={
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={handleOpenPicker}
                >
                  Подобрать вручную
                </button>
              }
            />
          </div>
        ) : syncedLines.length > 0 ? (
          <div className="lyrics-lines" role="list">
            {syncedLines.map((line, idx) => {
              const isCurrent = idx === activeIndex;
              const isPast = activeIndex >= 0 && idx < activeIndex;
              const text = line.text.trim();

              return (
                <button
                  key={`${line.time_ms}-${idx}`}
                  ref={isCurrent ? activeLineRef : undefined}
                  type="button"
                  role="listitem"
                  aria-current={isCurrent ? 'true' : undefined}
                  className={`lyrics-line ${isCurrent ? 'is-current' : ''} ${
                    isPast ? 'is-past' : ''
                  } ${!text ? 'is-break' : ''}`}
                  onClick={() => {
                    seek(line.time_ms / 1000);
                    setUserScrolling(false);
                  }}
                >
                  {text || '• • •'}
                </button>
              );
            })}
          </div>
        ) : lyrics.plain_lyrics ? (
          <div className="lyrics-plain">{lyrics.plain_lyrics}</div>
        ) : (
          <div className="lyrics-empty">
            <ViviState
              mood="idle"
              size={72}
              title="Текст пуст"
              action={
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={handleOpenPicker}
                >
                  Подобрать вручную
                </button>
              }
            />
          </div>
        )}
      </div>

      {userScrolling && activeIndex >= 0 && syncedLines.length > 0 && (
        <div className="lyrics-sync-bar">
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={handleResumeSync}
          >
            К текущей строке
          </button>
        </div>
      )}
    </div>
  );
};

export const LyricsPanel: React.FC = () => {
  const { lyricsOpen, setLyricsOpen } = usePlayer();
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
    if (lyricsOpen && isNarrow) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [lyricsOpen, isNarrow]);

  return (
    <>
      {lyricsOpen && !isNarrow && (
        <aside className="queue-panel desktop-queue" aria-label="Текст песни">
          <LyricsContent variant="drawer" onClose={() => setLyricsOpen(false)} />
        </aside>
      )}

      <dialog
        ref={dialogRef}
        className="app-drawer from-end"
        aria-label="Текст песни"
        onCancel={(e) => {
          e.preventDefault();
          setLyricsOpen(false);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) {
            setLyricsOpen(false);
          }
        }}
      >
        {lyricsOpen && isNarrow && (
          <LyricsContent variant="drawer" onClose={() => setLyricsOpen(false)} />
        )}
      </dialog>
    </>
  );
};
