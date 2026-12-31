import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  SidecarClient,
  type JobResponse,
  type LyricsResponse,
  type SidecarHealth,
} from '../api/sidecar';
import { useApp } from './AppContext';
import { usePlayer } from './PlayerContext';

export interface TrackRef {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  duration?: number;
  coverArt?: string;
}

interface SidecarContextValue {
  sidecar: SidecarClient | null;
  health: SidecarHealth | null;
  sidecarAvailable: boolean | null;
  sidecarError: string | null;
  jobs: JobResponse[];
  jobsLoading: boolean;
  activeJobsCount: number;
  lyricsVersion: number;
  approvedEvent: { songId: string; seq: number } | null;
  replaceModalTarget: TrackRef | null;
  lyricsPickerTarget: TrackRef | null;
  refreshHealth: () => Promise<SidecarHealth | null>;
  refreshJobs: () => Promise<JobResponse[]>;
  trackJob: (job: JobResponse) => void;
  deleteJob: (jobId: string) => Promise<void>;
  notifyTrackApproved: (songId: string) => void;
  getCachedLyrics: (songId: string) => LyricsResponse | undefined;
  setCachedLyrics: (songId: string, lyrics: LyricsResponse) => void;
  invalidateLyrics: (songId?: string) => void;
  openReplaceModal: (target: TrackRef) => void;
  closeReplaceModal: () => void;
  openLyricsPicker: (target: TrackRef) => void;
  closeLyricsPicker: () => void;
}

const SidecarContext = createContext<SidecarContextValue | null>(null);

const ACTIVE_JOB_POLL_MS = 2500;

function isJobActive(status: JobResponse['status']): boolean {
  return status === 'queued' || status === 'running';
}

function getStringProp(obj: Record<string, unknown> | null | undefined, key: string): string | null {
  if (!obj) return null;
  const value = obj[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function getNumberProp(obj: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!obj) return null;
  const value = obj[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export const SidecarProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { config, client, networkReady, serverInfo, pushToast, refreshPlaylists } = useApp();
  const { reloadTrackIfLoaded } = usePlayer();

  const [health, setHealth] = useState<SidecarHealth | null>(null);
  const [sidecarAvailable, setSidecarAvailable] = useState<boolean | null>(null);
  const [sidecarError, setSidecarError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<JobResponse[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [lyricsVersion, setLyricsVersion] = useState(0);
  const [approvedEvent, setApprovedEvent] = useState<{ songId: string; seq: number } | null>(null);
  const [replaceModalTarget, setReplaceModalTarget] = useState<TrackRef | null>(null);
  const [lyricsPickerTarget, setLyricsPickerTarget] = useState<TrackRef | null>(null);

  const lyricsCacheRef = useRef<Map<string, LyricsResponse>>(new Map());
  const prevJobStatusRef = useRef<Map<string, JobResponse['status']>>(new Map());
  const initialJobsLoadedRef = useRef(false);

  const sidecar = useMemo(
    () => (config?.serverUrl && networkReady ? new SidecarClient(config) : null),
    [config, networkReady],
  );

  const getCachedLyrics = useCallback((songId: string) => {
    return lyricsCacheRef.current.get(songId);
  }, []);

  const setCachedLyrics = useCallback((songId: string, lyrics: LyricsResponse) => {
    lyricsCacheRef.current.set(songId, lyrics);
    setLyricsVersion((v) => v + 1);
  }, []);

  const invalidateLyrics = useCallback((songId?: string) => {
    if (songId) {
      lyricsCacheRef.current.delete(songId);
    } else {
      lyricsCacheRef.current.clear();
    }
    setLyricsVersion((v) => v + 1);
  }, []);

  const handleJobTransitions = useCallback(
    (incoming: JobResponse[]) => {
      const prevMap = prevJobStatusRef.current;
      const shouldNotify = initialJobsLoadedRef.current;

      for (const job of incoming) {
        const prevStatus = prevMap.get(job.id);
        prevMap.set(job.id, job.status);

        if (!shouldNotify || prevStatus === job.status) continue;
        // Only trigger post-job actions when a previously active (or newly observed queued/running) job finishes.
        const wasActive = prevStatus === 'queued' || prevStatus === 'running';
        if (!wasActive) continue;

        if (job.status === 'completed') {
          if (job.kind === 'download') {
            void client?.startScan().catch(() => {});
            const playlistFile = getStringProp(job.result, 'playlist_file');
            if (playlistFile) {
              window.setTimeout(() => {
                void refreshPlaylists();
              }, 2500);
            }
            const name = getStringProp(job.result, 'name');
            const downloaded = getNumberProp(job.result, 'downloaded');
            const failed = getNumberProp(job.result, 'failed');
            const summary =
              downloaded != null
                ? failed && failed > 0
                  ? `Загрузка завершена: скачано ${downloaded}, ошибок ${failed}`
                  : name
                    ? `Загружено: ${name} (${downloaded})`
                    : `Загружено треков: ${downloaded}`
                : name
                  ? `Загружено: ${name}`
                  : 'Загрузка завершена';
            pushToast({ message: summary, tone: 'ok' });
          } else if (job.kind === 'replace') {
            const songId =
              getStringProp(job.result, 'song_id') || getStringProp(job.payload, 'song_id');
            const title = getStringProp(job.result, 'title');
            const artist = getStringProp(job.result, 'artist');
            const lyricsSaved = Boolean(job.result?.lyrics_saved);

            if (songId) {
              void window.myousic?.cache.invalidateTrack(songId).finally(() => {
                reloadTrackIfLoaded(songId);
              });
              if (lyricsSaved) {
                invalidateLyrics(songId);
              }
            }
            void client?.startScan().catch(() => {});
            const label = artist && title ? `${artist} — ${title}` : title || 'трек обновлён';
            pushToast({ message: `Аудио заменено: ${label}`, tone: 'ok' });
          } else if (job.kind === 'lyrics_sync') {
            const synced = getNumberProp(job.result, 'synced_saved') ?? 0;
            const plain = getNumberProp(job.result, 'plain_saved') ?? 0;
            invalidateLyrics();
            pushToast({
              message: `Тексты обновлены: ${synced} синхр., ${plain} обычных`,
              tone: 'ok',
            });
          }
        } else if (job.status === 'failed') {
          const reason = job.error || job.message || 'Задача завершилась с ошибкой';
          pushToast({ message: reason, tone: 'danger' });
        }
      }

      initialJobsLoadedRef.current = true;
    },
    [client, invalidateLyrics, pushToast, refreshPlaylists, reloadTrackIfLoaded],
  );

  const refreshHealth = useCallback(async (): Promise<SidecarHealth | null> => {
    if (!sidecar) {
      setHealth(null);
      setSidecarAvailable(null);
      setSidecarError(null);
      return null;
    }
    try {
      const res = await sidecar.getHealth();
      setHealth(res);
      setSidecarAvailable(true);
      setSidecarError(null);
      return res;
    } catch (err) {
      setHealth(null);
      setSidecarAvailable(false);
      setSidecarError(err instanceof Error ? err.message : 'Сервис расширений недоступен');
      return null;
    }
  }, [sidecar]);

  const refreshJobs = useCallback(async (): Promise<JobResponse[]> => {
    if (!sidecar) {
      setJobs([]);
      return [];
    }
    try {
      const list = await sidecar.listJobs({ limit: 50 });
      handleJobTransitions(list);
      setJobs(list);
      return list;
    } catch {
      return [];
    }
  }, [handleJobTransitions, sidecar]);

  // Initial health & jobs bootstrap on server change.
  useEffect(() => {
    lyricsCacheRef.current.clear();
    prevJobStatusRef.current.clear();
    initialJobsLoadedRef.current = false;
    setJobs([]);
    setHealth(null);
    setSidecarAvailable(null);
    setSidecarError(null);

    if (!sidecar) return;

    const controller = new AbortController();
    const bootstrap = async () => {
      try {
        const res = await sidecar.getHealth(controller.signal);
        if (controller.signal.aborted) return;
        setHealth(res);
        setSidecarAvailable(true);
        setSidecarError(null);

        setJobsLoading(true);
        try {
          const list = await sidecar.listJobs({ limit: 50 }, controller.signal);
          if (!controller.signal.aborted) {
            handleJobTransitions(list);
            setJobs(list);
          }
        } catch {
          // Non-fatal.
        } finally {
          if (!controller.signal.aborted) setJobsLoading(false);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setHealth(null);
          setSidecarAvailable(false);
          setSidecarError(err instanceof Error ? err.message : 'Сервис расширений недоступен');
        }
      }
    };

    void bootstrap();
    return () => controller.abort();
  }, [handleJobTransitions, sidecar]);

  // Retry sidecar health once Navidrome ping succeeds if initial check failed transiently.
  useEffect(() => {
    if (!sidecar || !serverInfo?.ok || sidecarAvailable !== false) return;
    const timer = window.setTimeout(() => {
      void refreshHealth().then((res) => {
        if (res) void refreshJobs();
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [refreshHealth, refreshJobs, serverInfo?.ok, sidecar, sidecarAvailable]);

  const activeJobsCount = useMemo(
    () => jobs.filter((job) => isJobActive(job.status)).length,
    [jobs],
  );

  // Poll /api/jobs every 2.5s whenever at least one job is queued or running.
  useEffect(() => {
    if (!sidecar || sidecarAvailable !== true || activeJobsCount === 0) return;

    const timer = window.setInterval(() => {
      void refreshJobs();
    }, ACTIVE_JOB_POLL_MS);

    return () => window.clearInterval(timer);
  }, [activeJobsCount, refreshJobs, sidecar, sidecarAvailable]);

  const trackJob = useCallback((job: JobResponse) => {
    prevJobStatusRef.current.set(job.id, job.status);
    initialJobsLoadedRef.current = true;
    setJobs((prev) => {
      const exists = prev.some((item) => item.id === job.id);
      if (exists) {
        return prev.map((item) => (item.id === job.id ? job : item));
      }
      return [job, ...prev];
    });
  }, []);

  const deleteJob = useCallback(
    async (jobId: string) => {
      if (!sidecar) return;
      await sidecar.deleteJob(jobId);
      await refreshJobs();
    },
    [refreshJobs, sidecar],
  );

  const notifyTrackApproved = useCallback((songId: string) => {
    if (!songId) return;
    setApprovedEvent((prev) => ({ songId, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const openReplaceModal = useCallback((target: TrackRef) => {
    setReplaceModalTarget(target);
  }, []);

  const closeReplaceModal = useCallback(() => {
    setReplaceModalTarget(null);
  }, []);

  const openLyricsPicker = useCallback((target: TrackRef) => {
    setLyricsPickerTarget(target);
  }, []);

  const closeLyricsPicker = useCallback(() => {
    setLyricsPickerTarget(null);
  }, []);

  const value = useMemo<SidecarContextValue>(
    () => ({
      sidecar,
      health,
      sidecarAvailable,
      sidecarError,
      jobs,
      jobsLoading,
      activeJobsCount,
      lyricsVersion,
      approvedEvent,
      replaceModalTarget,
      lyricsPickerTarget,
      refreshHealth,
      refreshJobs,
      trackJob,
      deleteJob,
      notifyTrackApproved,
      getCachedLyrics,
      setCachedLyrics,
      invalidateLyrics,
      openReplaceModal,
      closeReplaceModal,
      openLyricsPicker,
      closeLyricsPicker,
    }),
    [
      sidecar,
      health,
      sidecarAvailable,
      sidecarError,
      jobs,
      jobsLoading,
      activeJobsCount,
      lyricsVersion,
      approvedEvent,
      replaceModalTarget,
      lyricsPickerTarget,
      refreshHealth,
      refreshJobs,
      trackJob,
      deleteJob,
      notifyTrackApproved,
      getCachedLyrics,
      setCachedLyrics,
      invalidateLyrics,
      openReplaceModal,
      closeReplaceModal,
      openLyricsPicker,
      closeLyricsPicker,
    ],
  );

  return <SidecarContext.Provider value={value}>{children}</SidecarContext.Provider>;
};

export function useSidecar(): SidecarContextValue {
  const ctx = useContext(SidecarContext);
  if (!ctx) throw new Error('useSidecar must be used inside SidecarProvider');
  return ctx;
}
