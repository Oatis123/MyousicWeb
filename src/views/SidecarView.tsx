import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  DownloadResolveResponse,
  DownloadSource,
  JobResponse,
  SuspectTrack,
} from '../api/sidecar';
import { Icon } from '../components/Icon';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { useSidecar } from '../context/SidecarContext';
import { formatDuration, pluralizeRu } from '../utils/format';

type SidecarTab = 'download' | 'suspects' | 'jobs';
type JobFilter = 'all' | 'active' | 'finished';

const KIND_LABELS: Record<JobResponse['kind'], string> = {
  download: 'Загрузка',
  replace: 'Замена аудио',
  lyrics_sync: 'Тексты',
};

const RESOLVE_KIND_LABELS: Record<DownloadResolveResponse['kind'], string> = {
  track: 'Трек',
  album: 'Альбом',
  playlist: 'Плейлист',
  query: 'Поиск',
  youtube: 'YouTube',
};

const STATUS_LABELS: Record<JobResponse['status'], string> = {
  queued: 'В очереди',
  running: 'Выполняется',
  completed: 'Готово',
  failed: 'Ошибка',
  cancelled: 'Отменено',
};

function formatJobSummary(job: JobResponse): string | null {
  if (job.error) return job.error;
  if (job.status === 'running' || job.status === 'queued') {
    return job.message || null;
  }
  const r = job.result;
  if (!r) return job.message || null;

  if (job.kind === 'download') {
    const parts: string[] = [];
    if (typeof r.downloaded === 'number') parts.push(`скачано: ${r.downloaded}`);
    if (typeof r.skipped_existing === 'number' && r.skipped_existing > 0) {
      parts.push(`пропущено: ${r.skipped_existing}`);
    }
    if (typeof r.failed === 'number' && r.failed > 0) parts.push(`ошибок: ${r.failed}`);
    if (parts.length > 0) return parts.join(', ');
  } else if (job.kind === 'replace') {
    const oldDur = typeof r.old_duration === 'number' ? formatDuration(r.old_duration) : null;
    const newDur = typeof r.new_duration === 'number' ? formatDuration(r.new_duration) : null;
    if (oldDur && newDur) return `Длительность: ${oldDur} → ${newDur}`;
  } else if (job.kind === 'lyrics_sync') {
    const parts: string[] = [];
    if (typeof r.synced_saved === 'number') parts.push(`синхр.: ${r.synced_saved}`);
    if (typeof r.plain_saved === 'number') parts.push(`обычных: ${r.plain_saved}`);
    if (typeof r.not_found === 'number' && r.not_found > 0) parts.push(`не найдено: ${r.not_found}`);
    if (parts.length > 0) return parts.join(', ');
  }
  return job.message || null;
}

function formatJobTitle(job: JobResponse): string {
  const resultName =
    typeof job.result?.name === 'string' && job.result.name.trim() ? job.result.name.trim() : null;
  if (resultName) return resultName;
  const artist =
    typeof job.result?.artist === 'string' && job.result.artist.trim() ? job.result.artist.trim() : null;
  const title =
    typeof job.result?.title === 'string' && job.result.title.trim() ? job.result.title.trim() : null;
  if (artist && title) return `${artist} — ${title}`;
  if (title) return title;
  const payloadInput =
    typeof job.payload?.input === 'string' && job.payload.input.trim() ? job.payload.input.trim() : null;
  if (payloadInput) return payloadInput;
  if (job.kind === 'lyrics_sync') return 'Синхронизация текстов библиотеки';
  return KIND_LABELS[job.kind];
}

export const SidecarView: React.FC = () => {
  const { pushToast } = useApp();
  const {
    sidecar,
    sidecarAvailable,
    jobs,
    activeJobsCount,
    refreshHealth,
    refreshJobs,
    trackJob,
    deleteJob,
    openReplaceModal,
  } = useSidecar();

  const [tab, setTab] = useState<SidecarTab>('download');

  // Download state
  const [downloadInput, setDownloadInput] = useState('');
  const [source, setSource] = useState<DownloadSource>('auto');
  const [playlistName, setPlaylistName] = useState('');
  const [fetchLyrics, setFetchLyrics] = useState(true);
  const [skipExisting, setSkipExisting] = useState(true);
  const [resolving, setResolving] = useState(false);
  const [resolved, setResolved] = useState<DownloadResolveResponse | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [queueing, setQueueing] = useState(false);

  // Suspects state
  const [suspects, setSuspects] = useState<SuspectTrack[]>([]);
  const [suspectsLoading, setSuspectsLoading] = useState(false);
  const [suspectsLoaded, setSuspectsLoaded] = useState(false);
  const [suspectsError, setSuspectsError] = useState<string | null>(null);
  const [autoReplacingId, setAutoReplacingId] = useState<string | null>(null);

  // Jobs state
  const [jobFilter, setJobFilter] = useState<JobFilter>('all');
  const [syncForce, setSyncForce] = useState(false);
  const [startingSync, setStartingSync] = useState(false);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);

  const loadSuspects = useCallback(async () => {
    if (!sidecar) return;
    setSuspectsLoading(true);
    setSuspectsError(null);
    try {
      const list = await sidecar.getSuspectTracks(100);
      setSuspects(list);
      setSuspectsLoaded(true);
    } catch (err) {
      setSuspectsError(err instanceof Error ? err.message : 'Не удалось проверить библиотеку');
    } finally {
      setSuspectsLoading(false);
    }
  }, [sidecar]);

  useEffect(() => {
    if (tab === 'suspects' && !suspectsLoaded && sidecarAvailable === true) {
      void loadSuspects();
    }
  }, [loadSuspects, sidecarAvailable, suspectsLoaded, tab]);

  useEffect(() => {
    if (tab === 'jobs' && sidecarAvailable === true) {
      void refreshJobs();
    }
  }, [refreshJobs, sidecarAvailable, tab]);

  const handleResolve = async () => {
    if (!sidecar || !downloadInput.trim() || resolving) return;
    setResolving(true);
    setResolveError(null);
    setResolved(null);
    try {
      const data = await sidecar.resolveDownload(downloadInput);
      setResolved(data);
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : 'Не удалось распознать ссылку');
    } finally {
      setResolving(false);
    }
  };

  const handleQueueDownload = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!sidecar || !downloadInput.trim() || queueing) return;
    setQueueing(true);
    setResolveError(null);
    try {
      const job = await sidecar.queueDownload({
        input: downloadInput,
        source,
        playlist_name: playlistName.trim() || null,
        fetch_lyrics: fetchLyrics,
        skip_existing: skipExisting,
      });
      trackJob(job);
      pushToast({ message: 'Загрузка добавлена в очередь', tone: 'ok' });
      setDownloadInput('');
      setPlaylistName('');
      setResolved(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось поставить загрузку в очередь';
      setResolveError(message);
      pushToast({ message, tone: 'danger' });
    } finally {
      setQueueing(false);
    }
  };

  const handleAutoReplace = async (track: SuspectTrack) => {
    if (!sidecar || autoReplacingId) return;
    setAutoReplacingId(track.song_id);
    try {
      const job = await sidecar.replaceTrack(track.song_id, { auto: true, fetch_lyrics: false });
      trackJob(job);
      pushToast({ message: `Автозамена в очереди: ${track.title}`, tone: 'ok' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось запустить автозамену',
        tone: 'danger',
      });
    } finally {
      setAutoReplacingId(null);
    }
  };

  const handleStartLyricsSync = async () => {
    if (!sidecar || startingSync) return;
    setStartingSync(true);
    try {
      const job = await sidecar.startLyricsSync({ force: syncForce, limit: null });
      trackJob(job);
      pushToast({ message: 'Синхронизация текстов добавлена в очередь', tone: 'ok' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось запустить синхронизацию',
        tone: 'danger',
      });
    } finally {
      setStartingSync(false);
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    if (deletingJobId) return;
    setDeletingJobId(jobId);
    try {
      await deleteJob(jobId);
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось удалить задачу',
        tone: 'danger',
      });
    } finally {
      setDeletingJobId(null);
    }
  };

  const activeJobs = useMemo(
    () => jobs.filter((job) => job.status === 'queued' || job.status === 'running'),
    [jobs],
  );

  const filteredJobs = useMemo(() => {
    if (jobFilter === 'active') return activeJobs;
    if (jobFilter === 'finished') {
      return jobs.filter((job) => job.status !== 'queued' && job.status !== 'running');
    }
    return jobs;
  }, [activeJobs, jobFilter, jobs]);

  if (sidecarAvailable === false) {
    return (
      <div className="enter">
        <div className="section-header">
          <h1 className="page-title">Загрузки</h1>
        </div>
        <ViviState
          mood="annoyed"
          size={88}
          title="Сервис загрузок не отвечает"
          description="Проверьте, запущен ли sidecar-сервис рядом с Navidrome по адресу /api"
          action={
            <button
              type="button"
              className="btn-outline"
              onClick={() => void refreshHealth()}
            >
              Проверить снова
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="enter">
      <div className="section-header">
        <div>
          <h1 className="page-title">Загрузки</h1>
        </div>

        <div className="toggle" role="tablist" aria-label="Разделы загрузок">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'download'}
            aria-pressed={tab === 'download'}
            onClick={() => setTab('download')}
          >
            Скачать
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'suspects'}
            aria-pressed={tab === 'suspects'}
            onClick={() => setTab('suspects')}
          >
            Замена треков
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'jobs'}
            aria-pressed={tab === 'jobs'}
            onClick={() => setTab('jobs')}
          >
            Задачи{activeJobsCount > 0 ? ` (${activeJobsCount})` : ''}
          </button>
        </div>
      </div>

      {tab === 'download' && (
        <div className="sidecar-section-stack">
          <form className="download-form" onSubmit={(e) => void handleQueueDownload(e)}>
            <div className="download-input-row">
              <input
                className="field"
                type="text"
                placeholder="Ссылка Spotify, YouTube или «Артист - Трек»"
                aria-label="Ссылка или запрос для скачивания"
                value={downloadInput}
                onChange={(e) => {
                  setDownloadInput(e.target.value);
                  if (resolved) setResolved(null);
                }}
              />
              <button
                type="button"
                className="btn-outline"
                disabled={resolving || queueing || !downloadInput.trim()}
                onClick={() => void handleResolve()}
              >
                {resolving ? 'Проверка...' : 'Проверить'}
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={queueing || !downloadInput.trim()}
              >
                <Icon name="download" size={16} />
                <span>{queueing ? 'Отправка...' : 'Скачать'}</span>
              </button>
            </div>

            <div className="download-options-row">
              <div className="toggle" role="group" aria-label="Источник загрузки">
                {(
                  [
                    { id: 'auto', label: 'Авто' },
                    { id: 'soulseek', label: 'Soulseek' },
                    { id: 'ytmusic', label: 'YouTube Music' },
                  ] as { id: DownloadSource; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={source === opt.id}
                    onClick={() => setSource(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <input
                className="field download-playlist-input"
                type="text"
                placeholder="Имя плейлиста (опционально)"
                aria-label="Имя плейлиста"
                value={playlistName}
                onChange={(e) => setPlaylistName(e.target.value)}
              />

              <label className="sidecar-check-label">
                <input
                  type="checkbox"
                  className="check"
                  checked={fetchLyrics}
                  onChange={(e) => setFetchLyrics(e.target.checked)}
                />
                <span>Текст (.lrc)</span>
              </label>

              <label className="sidecar-check-label">
                <input
                  type="checkbox"
                  className="check"
                  checked={skipExisting}
                  onChange={(e) => setSkipExisting(e.target.checked)}
                />
                <span>Пропускать существующие</span>
              </label>
            </div>
          </form>

          {resolveError && (
            <div className="alert" role="alert">
              <span className="status-dot danger" />
              <span>{resolveError}</span>
            </div>
          )}

          {resolved && (
            <section className="resolve-preview">
              <div className="resolve-preview-head">
                {resolved.cover_url && (
                  <img
                    className="resolve-preview-cover"
                    src={resolved.cover_url}
                    alt={resolved.name}
                  />
                )}
                <div className="resolve-preview-meta">
                  <div className="resolve-preview-title">
                    <h2 className="h3">{resolved.name}</h2>
                    <span className="badge">{RESOLVE_KIND_LABELS[resolved.kind]}</span>
                  </div>
                  <div className="meta tnum" style={{ fontSize: 13 }}>
                    {pluralizeRu(resolved.total_tracks, 'трек', 'трека', 'треков')}
                  </div>
                </div>
              </div>

              {resolved.truncated && (
                <div className="sidecar-notice" role="status">
                  <span className="status-dot warn" />
                  <span>
                    Для плейлистов Spotify без API-ключа доступно не более 100 треков
                  </span>
                </div>
              )}

              {resolved.tracks.length > 0 && (
                <div className="resolve-track-list" role="list">
                  {resolved.tracks.map((track, idx) => (
                    <div
                      key={`${track.spotify_uri ?? track.title}-${idx}`}
                      role="listitem"
                      className="resolve-track-row"
                    >
                      <span className="meta tnum" style={{ fontSize: 12, width: 26 }}>
                        {idx + 1}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="resolve-track-title">{track.title}</div>
                        <div className="meta resolve-track-sub">
                          {track.artists.join(', ')}
                          {track.album ? ` — ${track.album}` : ''}
                        </div>
                      </div>
                      {track.duration_ms != null && (
                        <span className="meta tnum" style={{ fontSize: 12 }}>
                          {formatDuration(track.duration_ms / 1000)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeJobs.length > 0 && (
            <section className="section-block">
              <div className="section-header">
                <h2 className="h3">Активные задачи</h2>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => setTab('jobs')}
                >
                  Все задачи
                </button>
              </div>
              <div className="job-list" role="list">
                {activeJobs.map((job) => {
                  const pct =
                    job.progress_total > 0
                      ? Math.min(100, Math.round((job.progress_current / job.progress_total) * 100))
                      : null;
                  return (
                    <div key={job.id} role="listitem" className="job-row">
                      <div className="job-row-top">
                        <div className="job-row-title">
                          <span className="status-dot glacier" />
                          <span className="badge">{KIND_LABELS[job.kind]}</span>
                          <span className="job-name">{formatJobTitle(job)}</span>
                        </div>
                        <div className="job-row-right">
                          <span className="meta tnum" style={{ fontSize: 12 }}>
                            {job.progress_total > 0
                              ? `${job.progress_current} / ${job.progress_total}`
                              : STATUS_LABELS[job.status]}
                          </span>
                          <button
                            type="button"
                            className="btn-ghost icon-btn btn-sm"
                            aria-label="Отменить задачу"
                            title={
                              job.status === 'running'
                                ? 'Нельзя отменить во время выполнения'
                                : 'Отменить задачу'
                            }
                            disabled={job.status === 'running' || deletingJobId === job.id}
                            onClick={() => void handleDeleteJob(job.id)}
                          >
                            <Icon name="close" size={14} />
                          </button>
                        </div>
                      </div>
                      {job.message && (
                        <div className="meta" style={{ fontSize: 12 }}>
                          {job.message}
                        </div>
                      )}
                      {pct !== null && (
                        <progress className="job-progress" value={job.progress_current} max={job.progress_total} />
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {tab === 'suspects' && (
        <div className="sidecar-section-stack">
          <div className="sidecar-toolbar">
            <span className="meta" style={{ fontSize: 13 }}>
              Треки с признаками концертной записи, ремикса, клипа или ускоренной версии
            </span>
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label="Обновить список"
              title="Обновить список"
              disabled={suspectsLoading}
              onClick={() => void loadSuspects()}
            >
              <Icon name="refresh" size={16} />
            </button>
          </div>

          {suspectsError && (
            <div className="alert" role="alert">
              <span className="status-dot danger" />
              <span>{suspectsError}</span>
            </div>
          )}

          {suspectsLoading ? (
            <div className="sidecar-loading-rows">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="skeleton" style={{ height: 64 }} />
              ))}
            </div>
          ) : suspects.length === 0 ? (
            <ViviState
              mood="happy"
              size={84}
              title="Подозрительных треков нет"
              description="В библиотеке не найдено записей с пометками live, remix или music video"
            />
          ) : (
            <div className="suspect-list" role="list">
              {suspects.map((track) => (
                <div key={track.song_id} role="listitem" className="suspect-row">
                  <div className="suspect-info">
                    <div className="suspect-title-line">
                      <span className="suspect-title">{track.title}</span>
                      {track.duration != null && (
                        <span className="meta tnum" style={{ fontSize: 12 }}>
                          {formatDuration(track.duration)}
                        </span>
                      )}
                    </div>
                    <div className="meta" style={{ fontSize: 13 }}>
                      {[track.artist, track.album].filter(Boolean).join(' — ')}
                    </div>
                    <div className="suspect-path mono">{track.path}</div>
                    {track.reasons.length > 0 && (
                      <div className="candidate-flags">
                        {track.reasons.map((reason) => (
                          <span key={reason} className="flag-chip">
                            {reason}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="suspect-actions">
                    <button
                      type="button"
                      className="btn-outline btn-sm"
                      disabled={autoReplacingId === track.song_id}
                      onClick={() => void handleAutoReplace(track)}
                    >
                      {autoReplacingId === track.song_id ? '...' : 'Автозамена'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() =>
                        openReplaceModal({
                          id: track.song_id,
                          title: track.title,
                          artist: track.artist,
                          album: track.album ?? undefined,
                          duration: track.duration ?? undefined,
                        })
                      }
                    >
                      Подобрать
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'jobs' && (
        <div className="sidecar-section-stack">
          <div className="sidecar-toolbar">
            <div className="toggle" role="group" aria-label="Фильтр задач">
              {(
                [
                  { id: 'all', label: 'Все' },
                  { id: 'active', label: 'Активные' },
                  { id: 'finished', label: 'Завершённые' },
                ] as { id: JobFilter; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={jobFilter === opt.id}
                  onClick={() => setJobFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="sidecar-toolbar-right">
              <label className="sidecar-check-label">
                <input
                  type="checkbox"
                  className="check"
                  checked={syncForce}
                  onChange={(e) => setSyncForce(e.target.checked)}
                />
                <span>Перезаписать .lrc</span>
              </label>
              <button
                type="button"
                className="btn-outline btn-sm"
                disabled={startingSync}
                onClick={() => void handleStartLyricsSync()}
              >
                {startingSync ? 'Запуск...' : 'Синхр. тексты'}
              </button>
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                aria-label="Обновить список задач"
                title="Обновить"
                onClick={() => void refreshJobs()}
              >
                <Icon name="refresh" size={16} />
              </button>
            </div>
          </div>

          {filteredJobs.length === 0 ? (
            <ViviState
              mood="sleep"
              size={80}
              title="Задач нет"
              description="Здесь отображаются загрузки, замены треков и фоновая синхронизация текстов"
            />
          ) : (
            <div className="job-list" role="list">
              {filteredJobs.map((job) => {
                const isRunning = job.status === 'running';
                const isQueued = job.status === 'queued';
                const dotClass =
                  job.status === 'completed'
                    ? 'ok'
                    : job.status === 'failed'
                      ? 'danger'
                      : isRunning || isQueued
                        ? 'glacier'
                        : '';
                const summary = formatJobSummary(job);

                return (
                  <div key={job.id} role="listitem" className="job-row">
                    <div className="job-row-top">
                      <div className="job-row-title">
                        <span className={`status-dot ${dotClass}`} />
                        <span className="badge">{KIND_LABELS[job.kind]}</span>
                        <span className="job-name">{formatJobTitle(job)}</span>
                      </div>
                      <div className="job-row-right">
                        <span className="meta tnum" style={{ fontSize: 12 }}>
                          {(isRunning || isQueued) && job.progress_total > 0
                            ? `${job.progress_current} / ${job.progress_total}`
                            : STATUS_LABELS[job.status]}
                        </span>
                        <button
                          type="button"
                          className="btn-ghost icon-btn btn-sm"
                          aria-label={isQueued ? 'Отменить задачу' : 'Удалить запись'}
                          title={
                            isRunning
                              ? 'Нельзя отменить во время выполнения'
                              : isQueued
                                ? 'Отменить'
                                : 'Удалить из истории'
                          }
                          disabled={isRunning || deletingJobId === job.id}
                          onClick={() => void handleDeleteJob(job.id)}
                        >
                          <Icon name={isQueued ? 'close' : 'trash'} size={14} />
                        </button>
                      </div>
                    </div>

                    {summary && (
                      <div
                        className="meta"
                        style={{
                          fontSize: 12,
                          color: job.status === 'failed' ? 'var(--danger)' : undefined,
                        }}
                      >
                        {summary}
                      </div>
                    )}

                    {(isRunning || isQueued) && job.progress_total > 0 && (
                      <progress
                        className="job-progress"
                        value={job.progress_current}
                        max={job.progress_total}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
