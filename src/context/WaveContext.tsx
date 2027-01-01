import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { waveTrackToSong, type WaveMode } from '../api/sidecar';
import {
  loadWaveMode,
  loadWaveRecentHours,
  saveWaveMode,
  saveWaveRecentHours,
} from '../store/config';
import { useApp } from './AppContext';
import { usePlayer } from './PlayerContext';
import { useSidecar } from './SidecarContext';

export interface WaveModeMeta {
  id: WaveMode;
  label: string;
  hint: string;
}

export const WAVE_MODES: WaveModeMeta[] = [
  { id: 'balanced', label: 'Баланс', hint: 'Сбалансированный микс привычных и редких треков' },
  { id: 'pure_random', label: 'Случайно', hint: 'Полностью случайный порядок по библиотеке' },
  { id: 'favorites', label: 'Частые', hint: 'Треки с наибольшим числом прослушиваний' },
  { id: 'unheard', label: 'Новые', hint: 'Треки, которые ещё не слушали' },
  { id: 'forgotten', label: 'Забытые', hint: 'Треки, которые давно не включались' },
];

export const WAVE_MODE_LABELS: Record<WaveMode, string> = {
  balanced: 'Баланс',
  pure_random: 'Случайно',
  favorites: 'Частые',
  unheard: 'Новые',
  forgotten: 'Забытые',
};

export const WAVE_RECENT_PRESETS: Array<{ hours: number; label: string }> = [
  { hours: 0, label: 'Не ограничивать' },
  { hours: 2, label: '2 часа' },
  { hours: 6, label: '6 часов' },
  { hours: 24, label: '24 часа' },
  { hours: 72, label: '3 дня' },
  { hours: 168, label: '7 дней' },
];

const WAVE_BATCH_SIZE = 10;
const WAVE_REFILL_THRESHOLD = 3;

interface WaveContextValue {
  waveActive: boolean;
  mode: WaveMode;
  excludeRecentHours: number;
  starting: boolean;
  refilling: boolean;
  libraryTotal: number | null;
  startWave: (options?: {
    mode?: WaveMode;
    excludeRecentHours?: number;
    keepHistory?: boolean;
  }) => Promise<void>;
  refreshWave: () => Promise<void>;
  toggleWavePlay: () => void;
  selectMode: (nextMode: WaveMode) => void;
  setExcludeRecentHours: (hours: number) => void;
  stopWave: () => void;
}

const WaveContext = createContext<WaveContextValue | null>(null);

export const WaveProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pushToast } = useApp();
  const { sidecar } = useSidecar();
  const {
    queue,
    currentIndex,
    currentSong,
    waveQueueActive,
    startWaveQueue,
    appendToWaveQueue,
    stopWaveQueue,
    togglePlay,
  } = usePlayer();

  const [mode, setMode] = useState<WaveMode>(() => loadWaveMode());
  const [excludeRecentHours, setExcludeRecentHoursState] = useState<number>(() =>
    loadWaveRecentHours(),
  );
  const [starting, setStarting] = useState(false);
  const [refilling, setRefilling] = useState(false);
  const [libraryTotal, setLibraryTotal] = useState<number | null>(null);

  const sessionExcludedIdsRef = useRef<Set<string>>(new Set());
  const requestSeqRef = useRef(0);
  const refillInflightRef = useRef(false);
  const exhaustedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const waveQueueActiveRef = useRef(waveQueueActive);
  waveQueueActiveRef.current = waveQueueActive;

  // Reset internal wave session tracking whenever wave playback is stopped externally (e.g. album played).
  useEffect(() => {
    if (!waveQueueActive) {
      requestSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      refillInflightRef.current = false;
      exhaustedRef.current = false;
      setRefilling(false);
    }
  }, [waveQueueActive]);

  const startWave = useCallback(
    async (options?: {
      mode?: WaveMode;
      excludeRecentHours?: number;
      keepHistory?: boolean;
    }) => {
      if (!sidecar) {
        pushToast({ message: 'Сервис расширений недоступен', tone: 'warn' });
        return;
      }

      const targetMode = options?.mode ?? mode;
      const targetHours = options?.excludeRecentHours ?? excludeRecentHours;
      const keepHistory = Boolean(options?.keepHistory);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      requestSeqRef.current += 1;
      const seq = requestSeqRef.current;
      refillInflightRef.current = false;
      exhaustedRef.current = false;

      if (!keepHistory) {
        sessionExcludedIdsRef.current = new Set();
        if (currentSong?.id && waveQueueActiveRef.current) {
          sessionExcludedIdsRef.current.add(currentSong.id);
        }
      }

      setStarting(true);
      setRefilling(false);

      try {
        const res = await sidecar.getWaveNext(
          {
            count: WAVE_BATCH_SIZE,
            mode: targetMode,
            exclude_ids: Array.from(sessionExcludedIdsRef.current),
            exclude_recent_hours: targetHours,
          },
          controller.signal,
        );
        if (controller.signal.aborted || requestSeqRef.current !== seq) return;

        setLibraryTotal(res.library_total);

        const uniqueSongs = [];
        const batchSeen = new Set<string>();
        for (const track of res.tracks) {
          if (!track.song_id || batchSeen.has(track.song_id)) continue;
          batchSeen.add(track.song_id);
          uniqueSongs.push(waveTrackToSong(track));
        }

        if (uniqueSongs.length === 0) {
          pushToast({
            message: `Нет треков для режима «${WAVE_MODE_LABELS[targetMode]}»`,
            tone: 'warn',
          });
          return;
        }

        // If backend gracefully reset exclusions after exhausting the library, mirror that locally.
        const allAlreadyExcluded = uniqueSongs.every((song) =>
          sessionExcludedIdsRef.current.has(song.id),
        );
        if (allAlreadyExcluded) {
          sessionExcludedIdsRef.current = new Set();
        }
        for (const song of uniqueSongs) {
          sessionExcludedIdsRef.current.add(song.id);
        }

        startWaveQueue(uniqueSongs);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (requestSeqRef.current !== seq) return;
        pushToast({
          message: err instanceof Error ? err.message : 'Не удалось запустить «Мою волну»',
          tone: 'danger',
        });
      } finally {
        if (requestSeqRef.current === seq) {
          setStarting(false);
        }
      }
    },
    [currentSong?.id, excludeRecentHours, mode, pushToast, sidecar, startWaveQueue],
  );

  const refreshWave = useCallback(async () => {
    await startWave({ keepHistory: true });
  }, [startWave]);

  const toggleWavePlay = useCallback(() => {
    if (waveQueueActive) {
      togglePlay();
    } else {
      void startWave();
    }
  }, [startWave, togglePlay, waveQueueActive]);

  const selectMode = useCallback(
    (nextMode: WaveMode) => {
      setMode(nextMode);
      saveWaveMode(nextMode);
      if (waveQueueActiveRef.current) {
        void startWave({ mode: nextMode, keepHistory: false });
      }
    },
    [startWave],
  );

  const setExcludeRecentHours = useCallback((hours: number) => {
    const clamped = Math.max(0, Math.min(720, Math.round(hours)));
    setExcludeRecentHoursState(clamped);
    saveWaveRecentHours(clamped);
  }, []);

  const stopWave = useCallback(() => {
    requestSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    refillInflightRef.current = false;
    exhaustedRef.current = false;
    setStarting(false);
    setRefilling(false);
    stopWaveQueue();
  }, [stopWaveQueue]);

  // Infinite auto-refill: when <= 3 tracks remain after currentIndex, fetch next batch passing exclude_ids.
  useEffect(() => {
    if (!waveQueueActive || !sidecar || starting) return;
    if (currentIndex < 0 || queue.length === 0) return;
    if (refillInflightRef.current || exhaustedRef.current) return;

    const remaining = queue.length - 1 - currentIndex;
    if (remaining > WAVE_REFILL_THRESHOLD) return;

    for (const item of queue) {
      sessionExcludedIdsRef.current.add(item.song.id);
    }

    const seq = requestSeqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    refillInflightRef.current = true;
    setRefilling(true);

    void sidecar
      .getWaveNext(
        {
          count: WAVE_BATCH_SIZE,
          mode,
          exclude_ids: Array.from(sessionExcludedIdsRef.current),
          exclude_recent_hours: excludeRecentHours,
        },
        controller.signal,
      )
      .then((res) => {
        if (
          controller.signal.aborted ||
          requestSeqRef.current !== seq ||
          !waveQueueActiveRef.current
        ) {
          return;
        }

        setLibraryTotal(res.library_total);

        if (res.tracks.length === 0) {
          exhaustedRef.current = true;
          return;
        }

        // Keep upcoming queued track IDs out of immediate duplicates even on full-library wrap-around.
        const upcomingIds = new Set(queue.slice(Math.max(0, currentIndex)).map((item) => item.song.id));

        const freshSongs = [];
        const batchSeen = new Set<string>();
        let hadUnseenInSession = false;

        for (const track of res.tracks) {
          if (!track.song_id || batchSeen.has(track.song_id)) continue;
          batchSeen.add(track.song_id);
          if (!sessionExcludedIdsRef.current.has(track.song_id)) {
            hadUnseenInSession = true;
          }
          if (!upcomingIds.has(track.song_id)) {
            freshSongs.push(waveTrackToSong(track));
          }
        }

        if (!hadUnseenInSession) {
          // Library cycled around; keep only currently active/upcoming + newly returned IDs.
          sessionExcludedIdsRef.current = new Set(upcomingIds);
        }

        const toAppend =
          freshSongs.length > 0
            ? freshSongs
            : res.tracks.map(waveTrackToSong);

        for (const song of toAppend) {
          sessionExcludedIdsRef.current.add(song.id);
        }

        appendToWaveQueue(toAppend);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Stop silent refill loop on error until user resumes/refreshes.
        exhaustedRef.current = true;
      })
      .finally(() => {
        if (requestSeqRef.current === seq) {
          refillInflightRef.current = false;
          setRefilling(false);
        }
      });
  }, [
    appendToWaveQueue,
    currentIndex,
    excludeRecentHours,
    mode,
    queue,
    sidecar,
    starting,
    waveQueueActive,
  ]);

  const value = useMemo<WaveContextValue>(
    () => ({
      waveActive: waveQueueActive,
      mode,
      excludeRecentHours,
      starting,
      refilling,
      libraryTotal,
      startWave,
      refreshWave,
      toggleWavePlay,
      selectMode,
      setExcludeRecentHours,
      stopWave,
    }),
    [
      waveQueueActive,
      mode,
      excludeRecentHours,
      starting,
      refilling,
      libraryTotal,
      startWave,
      refreshWave,
      toggleWavePlay,
      selectMode,
      setExcludeRecentHours,
      stopWave,
    ],
  );

  return <WaveContext.Provider value={value}>{children}</WaveContext.Provider>;
};

export function useWave(): WaveContextValue {
  const ctx = useContext(WaveContext);
  if (!ctx) throw new Error('useWave must be used inside WaveProvider');
  return ctx;
}
