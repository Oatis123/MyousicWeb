import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Song } from '../api/subsonic';
import { loadVolume, saveVolume } from '../store/config';
import { useApp } from './AppContext';

export type RepeatMode = 'off' | 'all' | 'one';

export interface QueueItem {
  queueId: string;
  song: Song;
}

interface PlayerContextValue {
  queue: QueueItem[];
  currentIndex: number;
  currentSong: Song | null;
  waveQueueActive: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  queueOpen: boolean;
  lyricsOpen: boolean;
  nowPlayingOpen: boolean;
  audioError: string | null;
  corsAudioBlocked: boolean;
  analyser: AnalyserNode | null;
  ensureAudioAnalyser: () => AnalyserNode | null;
  setQueueOpen: (open: boolean) => void;
  toggleQueue: () => void;
  setLyricsOpen: (open: boolean) => void;
  toggleLyrics: () => void;
  setNowPlayingOpen: (open: boolean) => void;
  toggleNowPlaying: () => void;
  reloadTrackIfLoaded: (songId: string) => void;
  playTracks: (songs: Song[], startIndex?: number, startShuffled?: boolean) => void;
  playTrack: (song: Song) => void;
  startWaveQueue: (songs: Song[]) => void;
  appendToWaveQueue: (songs: Song[]) => void;
  stopWaveQueue: () => void;
  addToQueue: (songs: Song | Song[]) => void;
  playNextInQueue: (song: Song) => void;
  removeFromQueue: (queueId: string) => void;
  removeSongFromQueueById: (songId: string) => void;
  updateSongMetadataInQueue: (songId: string, patch: Partial<Song>) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  clearQueue: () => void;
  jumpToIndex: (index: number) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (value: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
}

interface PlayerTimeContextValue {
  currentTime: number;
  duration: number;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);
const PlayerTimeContext = createContext<PlayerTimeContextValue>({ currentTime: 0, duration: 0 });

// Perceptual cubic taper (approx. -60 dB at 10%, -18 dB at 50%) so low-volume listening has smooth fine control.
export function volumeToGain(sliderValue: number): number {
  const clamped = Math.max(0, Math.min(1, sliderValue));
  if (clamped <= 0) return 0;
  return clamped * clamped * clamped;
}

let queueSeq = 0;
function makeQueueItem(song: Song): QueueItem {
  queueSeq += 1;
  return { queueId: `q-${queueSeq}-${song.id}`, song };
}

function shuffleWithAnchor(items: QueueItem[], anchorIndex: number): QueueItem[] {
  if (items.length <= 1) return [...items];
  const anchor = items[anchorIndex];
  const rest = items.filter((_, i) => i !== anchorIndex);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return anchor ? [anchor, ...rest] : rest;
}

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { client, config, pushToast } = useApp();

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [originalQueue, setOriginalQueue] = useState<QueueItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [waveQueueActive, setWaveQueueActive] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => loadVolume());
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [queueOpen, setQueueOpenState] = useState(false);
  const [lyricsOpen, setLyricsOpenState] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [trackCacheBust, setTrackCacheBust] = useState<{ songId: string; nonce: number } | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [corsAudioBlocked, setCorsAudioBlocked] = useState(false);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const corsBlockedRef = useRef(false);
  const retriedWithoutCorsRef = useRef<string | null>(null);
  const currentTrackKeyRef = useRef<string | null>(null);
  const scrobbleSubmittedRef = useRef(false);
  const nowPlayingSentRef = useRef<string | null>(null);

  const currentItem = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const currentSong = currentItem?.song ?? null;

  // Keep latest values accessible inside event listeners without re-binding audio listeners.
  const stateRef = useRef({
    queue,
    currentIndex,
    currentSong,
    repeat,
    client,
    isPlaying,
  });
  stateRef.current = { queue, currentIndex, currentSong, repeat, client, isPlaying };

  const ensureAudioAnalyser = useCallback((): AnalyserNode | null => {
    const audio = audioRef.current;
    if (!audio || corsBlockedRef.current) return null;

    if (analyserRef.current) {
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      return analyserRef.current;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audio);
      const node = ctx.createAnalyser();
      node.fftSize = 512;
      node.smoothingTimeConstant = 0.78;
      node.minDecibels = -85;
      node.maxDecibels = -18;
      source.connect(node);
      node.connect(ctx.destination);
      audioCtxRef.current = ctx;
      analyserRef.current = node;
      setAnalyser(node);
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      return node;
    } catch {
      return null;
    }
  }, []);

  // Create persistent audio element once.
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.crossOrigin = 'anonymous';
    audio.volume = volumeToGain(volume);
    audioRef.current = audio;

    const onPlay = () => {
      setIsPlaying(true);
      setAudioError(null);
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      const { currentSong: song, client: api } = stateRef.current;
      if (song && api && nowPlayingSentRef.current !== currentTrackKeyRef.current) {
        nowPlayingSentRef.current = currentTrackKeyRef.current;
        void api.scrobble(song.id, false).catch(() => {});
      }
    };

    const onPause = () => {
      setIsPlaying(false);
    };

    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => setIsBuffering(false);
    const onPlaying = () => setIsBuffering(false);

    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };

    const onTimeUpdate = () => {
      const time = audio.currentTime || 0;
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : stateRef.current.currentSong?.duration || 0;

      // Skip UI time ticks while the window is hidden in tray; visibilitychange syncs immediately on return.
      if (!document.hidden) {
        setCurrentTime(time);
        if (dur > 0) setDuration(dur);
      }

      // Standard OpenSubsonic / Last.fm scrobble rule: submit once after 50% or 240s.
      const { currentSong: song, client: api } = stateRef.current;
      if (song && api && !scrobbleSubmittedRef.current && dur >= 15) {
        const threshold = Math.min(dur * 0.5, 240);
        if (time >= threshold) {
          scrobbleSubmittedRef.current = true;
          void api.scrobble(song.id, true).catch(() => {});
        }
      }
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        setCurrentTime(audio.currentTime || 0);
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDuration(audio.duration);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const onEnded = () => {
      const { queue: q, currentIndex: idx, repeat: rep } = stateRef.current;
      if (rep === 'one') {
        audio.currentTime = 0;
        scrobbleSubmittedRef.current = false;
        nowPlayingSentRef.current = null;
        void audio.play().catch(() => {});
        return;
      }
      if (idx + 1 < q.length) {
        setCurrentIndex(idx + 1);
      } else if (rep === 'all' && q.length > 0) {
        setCurrentIndex(0);
      } else {
        setIsPlaying(false);
      }
    };

    const onError = () => {
      // If server does not emit CORS headers for /rest/stream.view, fall back cleanly to non-CORS playback.
      if (
        !corsBlockedRef.current &&
        audio.crossOrigin === 'anonymous' &&
        audio.src &&
        retriedWithoutCorsRef.current !== audio.src
      ) {
        retriedWithoutCorsRef.current = audio.src;
        corsBlockedRef.current = true;
        setCorsAudioBlocked(true);
        const retrySrc = audio.src;
        audio.removeAttribute('crossorigin');
        audio.crossOrigin = null;
        audio.src = retrySrc;
        audio.load();
        void audio.play().catch(() => {});
        return;
      }
      setIsBuffering(false);
      setIsPlaying(false);
      setAudioError('Не удалось воспроизвести трек. Проверьте доступность потока.');
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      audio.pause();
      audio.src = '';
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      void audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  // Load audio source whenever current queue item or stream quality changes.
  const streamQuality = config?.streamQuality ?? 'raw';
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentItem || !client) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      currentTrackKeyRef.current = null;
      setCurrentTime(0);
      setDuration(0);
      setIsPlaying(false);
      setIsBuffering(false);
      setAudioError(null);
      return;
    }

    const bustNonce =
      trackCacheBust && trackCacheBust.songId === currentItem.song.id ? trackCacheBust.nonce : 0;
    const trackKey = `${currentItem.queueId}:${streamQuality}:${bustNonce}`;
    if (currentTrackKeyRef.current === trackKey) return;

    const wasSameQueueItem = currentTrackKeyRef.current?.startsWith(`${currentItem.queueId}:`);
    const resumeTime = wasSameQueueItem ? audio.currentTime : 0;
    const shouldResumePlay = wasSameQueueItem ? !audio.paused : true;

    currentTrackKeyRef.current = trackKey;
    if (!wasSameQueueItem) {
      scrobbleSubmittedRef.current = false;
      nowPlayingSentRef.current = null;
      setCurrentTime(0);
      setDuration(currentItem.song.duration ?? 0);
    }

    setAudioError(null);
    setIsBuffering(true);
    audio.src = client.getStreamUrl(
      currentItem.song.id,
      streamQuality,
      currentItem.song.bitRate,
      bustNonce || undefined,
    );
    audio.load();

    if (resumeTime > 0) {
      const seekAfterLoad = () => {
        const safeResume =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? Math.min(resumeTime, Math.max(0, audio.duration - 1))
            : resumeTime;
        audio.currentTime = safeResume;
        audio.removeEventListener('loadedmetadata', seekAfterLoad);
      };
      audio.addEventListener('loadedmetadata', seekAfterLoad);
    }

    if (shouldResumePlay) {
      void audio.play().catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setIsBuffering(false);
        setIsPlaying(false);
      });
    }
  }, [currentItem, client, streamQuality, trackCacheBust]);

  // Preload the first ~10-15 seconds of the upcoming track in the queue into Electron disk cache.
  useEffect(() => {
    const cacheApi = window.myousic?.cache;
    if (!cacheApi || !client || queue.length === 0 || currentIndex < 0) return;

    const nextIdx =
      currentIndex + 1 < queue.length
        ? currentIndex + 1
        : repeat === 'all' && queue.length > 1
          ? 0
          : -1;
    if (nextIdx < 0) return;

    const upcoming = queue[nextIdx]?.song;
    if (!upcoming) return;

    const timer = window.setTimeout(() => {
      void cacheApi.preloadTrack({
        songId: upcoming.id,
        quality: streamQuality,
        bitRate: upcoming.bitRate,
      });
    }, 900);

    return () => window.clearTimeout(timer);
  }, [client, currentIndex, queue, repeat, streamQuality]);

  // Sync volume & mute to audio element using perceptual cubic taper.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = muted ? 0 : volumeToGain(volume);
  }, [volume, muted]);

  const playTracks = useCallback((songs: Song[], startIndex = 0, startShuffled = false) => {
    if (songs.length === 0) return;
    const items = songs.map(makeQueueItem);
    const safeIndex = Math.max(0, Math.min(startIndex, items.length - 1));
    setWaveQueueActive(false);
    setOriginalQueue(items);
    if (startShuffled) {
      const shuffled = shuffleWithAnchor(items, safeIndex);
      setShuffle(true);
      setQueue(shuffled);
      setCurrentIndex(0);
    } else {
      setShuffle(false);
      setQueue(items);
      setCurrentIndex(safeIndex);
    }
  }, []);

  const playTrack = useCallback(
    (song: Song) => {
      playTracks([song], 0, false);
    },
    [playTracks],
  );

  const startWaveQueue = useCallback((songs: Song[]) => {
    if (songs.length === 0) return;
    const items = songs.map(makeQueueItem);
    setWaveQueueActive(true);
    setShuffle(false);
    setOriginalQueue(items);
    setQueue(items);
    setCurrentIndex(0);
  }, []);

  const appendToWaveQueue = useCallback((songs: Song[]) => {
    if (songs.length === 0) return;
    const items = songs.map(makeQueueItem);
    setQueue((prev) => [...prev, ...items]);
    setOriginalQueue((prev) => [...prev, ...items]);
  }, []);

  const stopWaveQueue = useCallback(() => {
    setWaveQueueActive(false);
  }, []);

  const addToQueue = useCallback(
    (input: Song | Song[]) => {
      const list = Array.isArray(input) ? input : [input];
      if (list.length === 0) return;
      const newItems = list.map(makeQueueItem);
      setQueue((prev) => {
        const nextQueue = [...prev, ...newItems];
        if (prev.length === 0) {
          setCurrentIndex(0);
        }
        return nextQueue;
      });
      setOriginalQueue((prev) => [...prev, ...newItems]);
      pushToast({
        message:
          list.length === 1
            ? `Добавлено в очередь: ${list[0].title}`
            : `Добавлено в очередь: ${list.length}`,
        tone: 'ok',
      });
    },
    [pushToast],
  );

  const playNextInQueue = useCallback(
    (song: Song) => {
      const item = makeQueueItem(song);
      setQueue((prev) => {
        if (prev.length === 0 || currentIndex < 0) {
          setCurrentIndex(0);
          return [item];
        }
        const copy = [...prev];
        copy.splice(currentIndex + 1, 0, item);
        return copy;
      });
      setOriginalQueue((prev) => [...prev, item]);
      pushToast({ message: `Следующим: ${song.title}`, tone: 'ok' });
    },
    [currentIndex, pushToast],
  );

  const removeFromQueue = useCallback((queueId: string) => {
    setQueue((prev) => {
      const idx = prev.findIndex((item) => item.queueId === queueId);
      if (idx === -1) return prev;
      const nextQueue = prev.filter((item) => item.queueId !== queueId);
      if (nextQueue.length === 0) {
        setWaveQueueActive(false);
      }
      setCurrentIndex((curr) => {
        if (nextQueue.length === 0) return -1;
        if (idx < curr) return curr - 1;
        if (idx === curr) return Math.min(curr, nextQueue.length - 1);
        return curr;
      });
      return nextQueue;
    });
    setOriginalQueue((prev) => prev.filter((item) => item.queueId !== queueId));
  }, []);

  const removeSongFromQueueById = useCallback((songId: string) => {
    if (!songId) return;
    setQueue((prev) => {
      const removedBefore = (curr: number) =>
        prev.slice(0, Math.max(0, curr)).filter((item) => item.song.id === songId).length;
      const nextQueue = prev.filter((item) => item.song.id !== songId);
      if (nextQueue.length === prev.length) return prev;
      if (nextQueue.length === 0) {
        setWaveQueueActive(false);
      }
      setCurrentIndex((curr) => {
        if (nextQueue.length === 0) return -1;
        const shifted = curr - removedBefore(curr);
        return Math.max(0, Math.min(shifted, nextQueue.length - 1));
      });
      return nextQueue;
    });
    setOriginalQueue((prev) => prev.filter((item) => item.song.id !== songId));
  }, []);

  const updateSongMetadataInQueue = useCallback((songId: string, patch: Partial<Song>) => {
    if (!songId) return;
    const applyPatch = (items: QueueItem[]) =>
      items.map((item) =>
        item.song.id === songId ? { ...item, song: { ...item.song, ...patch } } : item,
      );
    setQueue(applyPatch);
    setOriginalQueue(applyPatch);
  }, []);

  const reorderQueue = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setQueue((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const copy = [...prev];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);

      setCurrentIndex((curr) => {
        if (curr === fromIndex) return toIndex;
        if (fromIndex < curr && toIndex >= curr) return curr - 1;
        if (fromIndex > curr && toIndex <= curr) return curr + 1;
        return curr;
      });
      return copy;
    });
  }, []);

  const clearQueue = useCallback(() => {
    setWaveQueueActive(false);
    setQueue([]);
    setOriginalQueue([]);
    setCurrentIndex(-1);
  }, []);

  const jumpToIndex = useCallback((index: number) => {
    setQueue((prev) => {
      if (index >= 0 && index < prev.length) {
        setCurrentIndex(index);
      }
      return prev;
    });
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !stateRef.current.currentSong) return;
    if (audio.paused) {
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, []);

  const next = useCallback(() => {
    const { queue: q, currentIndex: idx, repeat: rep } = stateRef.current;
    if (q.length === 0) return;
    if (idx + 1 < q.length) {
      setCurrentIndex(idx + 1);
    } else if (rep === 'all') {
      setCurrentIndex(0);
    }
  }, []);

  const prev = useCallback(() => {
    const audio = audioRef.current;
    const { queue: q, currentIndex: idx, repeat: rep } = stateRef.current;
    if (q.length === 0) return;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (idx > 0) {
      setCurrentIndex(idx - 1);
    } else if (rep === 'all') {
      setCurrentIndex(q.length - 1);
    } else if (audio) {
      audio.currentTime = 0;
      setCurrentTime(0);
    }
  }, []);

  const syncMediaSessionPosition = useCallback((posSeconds: number, durSeconds: number, playing: boolean) => {
    if (!('mediaSession' in navigator) || !durSeconds || durSeconds <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: durSeconds,
        playbackRate: playing ? 1 : 0,
        position: Math.max(0, Math.min(posSeconds, durSeconds)),
      });
    } catch {
      // Ignore if browser rejects transient position state.
    }
  }, []);

  const seek = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio || !Number.isFinite(seconds)) return;
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : stateRef.current.currentSong?.duration || 0;
      const clamped = Math.max(0, maxDur > 0 ? Math.min(seconds, maxDur) : seconds);
      audio.currentTime = clamped;
      setCurrentTime(clamped);
      syncMediaSessionPosition(clamped, maxDur, stateRef.current.isPlaying);
    },
    [syncMediaSessionPosition],
  );

  const setVolume = useCallback((value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    setVolumeState(clamped);
    saveVolume(clamped);
    if (clamped > 0) setMuted(false);
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prevMuted) => !prevMuted);
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((prevShuffle) => {
      const nextShuffle = !prevShuffle;
      if (nextShuffle) {
        setQueue((q) => {
          if (q.length <= 1) return q;
          const anchorIdx = Math.max(0, currentIndex);
          const shuffled = shuffleWithAnchor(q, anchorIdx);
          setCurrentIndex(0);
          return shuffled;
        });
      } else {
        const activeId = queue[currentIndex]?.queueId;
        const restored = originalQueue.length > 0 ? originalQueue : queue;
        const newIdx = activeId ? restored.findIndex((i) => i.queueId === activeId) : 0;
        setQueue(restored);
        setCurrentIndex(newIdx >= 0 ? newIdx : 0);
      }
      return nextShuffle;
    });
  }, [currentIndex, originalQueue, queue]);

  const cycleRepeat = useCallback(() => {
    setRepeat((prevMode) => {
      if (prevMode === 'off') return 'all';
      if (prevMode === 'all') return 'one';
      return 'off';
    });
  }, []);

  const setQueueOpen = useCallback((open: boolean) => {
    setQueueOpenState(open);
    if (open) setLyricsOpenState(false);
  }, []);

  const toggleQueue = useCallback(() => {
    setQueueOpenState((prevOpen) => {
      const nextOpen = !prevOpen;
      if (nextOpen) setLyricsOpenState(false);
      return nextOpen;
    });
  }, []);

  const setLyricsOpen = useCallback((open: boolean) => {
    setLyricsOpenState(open);
    if (open) setQueueOpenState(false);
  }, []);

  const toggleLyrics = useCallback(() => {
    setLyricsOpenState((prevOpen) => {
      const nextOpen = !prevOpen;
      if (nextOpen) setQueueOpenState(false);
      return nextOpen;
    });
  }, []);

  const toggleNowPlaying = useCallback(() => {
    setNowPlayingOpen((prevOpen) => !prevOpen);
  }, []);

  const reloadTrackIfLoaded = useCallback((songId: string) => {
    if (!songId) return;
    if (stateRef.current.currentSong?.id === songId) {
      setTrackCacheBust({ songId, nonce: Date.now() });
    }
  }, []);

  // Hydrate full OpenSubsonic tags (codec, bitrate, artistId, albumId) for lightweight tracks (e.g., Wave).
  const hydratedSongIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!client || !currentSong) return;
    if (currentSong.suffix || currentSong.bitRate) return;
    if (hydratedSongIdRef.current === currentSong.id) return;

    hydratedSongIdRef.current = currentSong.id;
    const controller = new AbortController();
    const targetId = currentSong.id;

    void client
      .getSong(targetId, controller.signal)
      .then((full) => {
        if (controller.signal.aborted) return;
        updateSongMetadataInQueue(targetId, {
          ...full,
          coverArt: full.coverArt || currentSong.coverArt || targetId,
        });
      })
      .catch(() => {
        // Non-fatal: audio streams fine without extended metadata.
      });

    return () => controller.abort();
  }, [client, currentSong, updateSongMetadataInQueue]);

  // Browser Media Session API integration (hardware media keys, lock screen, OS overlay).
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;

    if (!currentSong || !client) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
      return;
    }

    const artwork: MediaImage[] = [];
    if (currentSong.coverArt) {
      const art256 = client.getUpstreamCoverArtUrl(currentSong.coverArt, 256);
      const art512 = client.getUpstreamCoverArtUrl(currentSong.coverArt, 512);
      if (art256) artwork.push({ src: art256, sizes: '256x256', type: 'image/jpeg' });
      if (art512) artwork.push({ src: art512, sizes: '512x512', type: 'image/jpeg' });
    }

    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentSong.title,
      artist: currentSong.artist || 'Неизвестный артист',
      album: currentSong.album || '',
      artwork,
    });
  }, [currentSong, client]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = currentSong
      ? isPlaying
        ? 'playing'
        : 'paused'
      : 'none';
  }, [currentSong, isPlaying]);

  useEffect(() => {
    if (!currentSong || !duration || duration <= 0) return;
    syncMediaSessionPosition(audioRef.current?.currentTime ?? 0, duration, isPlaying);
  }, [currentSong, duration, isPlaying, syncMediaSessionPosition]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Action not supported by this browser.
      }
    };

    safeSet('play', () => {
      void audioRef.current?.play().catch(() => {});
    });
    safeSet('pause', () => {
      audioRef.current?.pause();
    });
    safeSet('previoustrack', () => prev());
    safeSet('nexttrack', () => next());
    safeSet('seekbackward', (details) => {
      const offset = details.seekOffset ?? 10;
      seek((audioRef.current?.currentTime ?? 0) - offset);
    });
    safeSet('seekforward', (details) => {
      const offset = details.seekOffset ?? 10;
      seek((audioRef.current?.currentTime ?? 0) + offset);
    });
    safeSet('seekto', (details) => {
      if (details.seekTime != null) seek(details.seekTime);
    });
    safeSet('stop', () => {
      audioRef.current?.pause();
      seek(0);
    });

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
      safeSet('seekbackward', null);
      safeSet('seekforward', null);
      safeSet('seekto', null);
      safeSet('stop', null);
    };
  }, [next, prev, seek]);

  // Sync playback state to Electron tray & window title.
  useEffect(() => {
    void window.myousic?.playback.updateState({
      title: currentSong?.title ?? null,
      artist: currentSong?.artist ?? null,
      isPlaying,
      hasTrack: Boolean(currentSong),
    });
  }, [currentSong, isPlaying]);

  // Listen to Electron global media shortcuts & tray menu playback commands.
  useEffect(() => {
    const unsubscribe = window.myousic?.playback.onMediaCommand((command) => {
      switch (command) {
        case 'play-pause':
          togglePlay();
          break;
        case 'next':
          next();
          break;
        case 'prev':
          prev();
          break;
        case 'stop':
          audioRef.current?.pause();
          seek(0);
          break;
      }
    });
    return () => {
      unsubscribe?.();
    };
  }, [next, prev, seek, togglePlay]);

  // Global keyboard shortcuts (Space, ArrowLeft/Right, Shift+Arrows, M, Q, F).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
        // Let focused buttons/links handle Space naturally.
        if (event.code === 'Space' && (tag === 'BUTTON' || tag === 'A')) {
          return;
        }
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.code === 'Space') {
        if (stateRef.current.currentSong) {
          event.preventDefault();
          togglePlay();
        }
      } else if (event.code === 'ArrowRight') {
        if (stateRef.current.currentSong) {
          event.preventDefault();
          if (event.shiftKey) {
            next();
          } else {
            seek((audioRef.current?.currentTime ?? 0) + 5);
          }
        }
      } else if (event.code === 'ArrowLeft') {
        if (stateRef.current.currentSong) {
          event.preventDefault();
          if (event.shiftKey) {
            prev();
          } else {
            seek((audioRef.current?.currentTime ?? 0) - 5);
          }
        }
      } else if (event.key === 'm' || event.key === 'M') {
        toggleMute();
      } else if (event.key === 'q' || event.key === 'Q') {
        toggleQueue();
      } else if (event.key === 'l' || event.key === 'L') {
        if (stateRef.current.currentSong) {
          toggleLyrics();
        }
      } else if (event.key === 'f' || event.key === 'F') {
        if (stateRef.current.currentSong) {
          toggleNowPlaying();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [next, prev, seek, toggleLyrics, toggleMute, toggleNowPlaying, togglePlay, toggleQueue]);

  const timeValue = useMemo<PlayerTimeContextValue>(
    () => ({ currentTime, duration }),
    [currentTime, duration],
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      currentIndex,
      currentSong,
      waveQueueActive,
      isPlaying,
      isBuffering,
      volume,
      muted,
      shuffle,
      repeat,
      queueOpen,
      lyricsOpen,
      nowPlayingOpen,
      audioError,
      corsAudioBlocked,
      analyser,
      ensureAudioAnalyser,
      setQueueOpen,
      toggleQueue,
      setLyricsOpen,
      toggleLyrics,
      setNowPlayingOpen,
      toggleNowPlaying,
      reloadTrackIfLoaded,
      playTracks,
      playTrack,
      startWaveQueue,
      appendToWaveQueue,
      stopWaveQueue,
      addToQueue,
      playNextInQueue,
      removeFromQueue,
      removeSongFromQueueById,
      updateSongMetadataInQueue,
      reorderQueue,
      clearQueue,
      jumpToIndex,
      togglePlay,
      next,
      prev,
      seek,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
    }),
    [
      queue,
      currentIndex,
      currentSong,
      waveQueueActive,
      isPlaying,
      isBuffering,
      volume,
      muted,
      shuffle,
      repeat,
      queueOpen,
      lyricsOpen,
      nowPlayingOpen,
      audioError,
      corsAudioBlocked,
      analyser,
      ensureAudioAnalyser,
      setQueueOpen,
      toggleQueue,
      setLyricsOpen,
      toggleLyrics,
      toggleNowPlaying,
      reloadTrackIfLoaded,
      playTracks,
      playTrack,
      startWaveQueue,
      appendToWaveQueue,
      stopWaveQueue,
      addToQueue,
      playNextInQueue,
      removeFromQueue,
      removeSongFromQueueById,
      updateSongMetadataInQueue,
      reorderQueue,
      clearQueue,
      jumpToIndex,
      togglePlay,
      next,
      prev,
      seek,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
    ],
  );

  return (
    <PlayerContext.Provider value={value}>
      <PlayerTimeContext.Provider value={timeValue}>{children}</PlayerTimeContext.Provider>
    </PlayerContext.Provider>
  );
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}

export function usePlayerTime(): PlayerTimeContextValue {
  return useContext(PlayerTimeContext);
}
