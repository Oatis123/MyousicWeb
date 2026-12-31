import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  WrappedChronotype,
  WrappedPeriod,
  WrappedStatsResponse,
} from '../api/sidecar';
import { Icon } from '../components/Icon';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { pluralizeRu } from '../utils/format';

const PERIOD_OPTIONS: Array<{ id: WrappedPeriod; label: string }> = [
  { id: 'week', label: 'Неделя' },
  { id: 'month', label: 'Месяц' },
  { id: 'year', label: 'Год' },
  { id: 'all', label: 'Всё время' },
];

const CHRONOTYPE_LABELS: Record<WrappedChronotype, string> = {
  night_owl: 'Сова',
  morning_bird: 'Жаворонок',
  afternoon: 'Дневной ритм',
  evening: 'Вечерний ритм',
  silent: 'Нет активности',
};

const WEEKDAY_RU = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function formatMinutesRu(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 мин';
  if (minutes >= 60) {
    const hrs = Math.floor(minutes / 60);
    const rem = Math.round(minutes % 60);
    return rem > 0 ? `${hrs} ч ${rem} мин` : `${hrs} ч`;
  }
  return `${Math.max(1, Math.round(minutes))} мин`;
}

function formatPlayedAt(iso: string): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '';
  }
}

export const StatsView: React.FC = () => {
  const { client, pushToast } = useApp();
  const { playTrack } = usePlayer();
  const { sidecar, sidecarAvailable, refreshHealth } = useSidecar();

  const [period, setPeriod] = useState<WrappedPeriod>('month');
  const [data, setData] = useState<WrappedStatsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const tzOffsetHours = useMemo(() => Math.round(-new Date().getTimezoneOffset() / 60), []);

  const loadStats = useCallback(
    async (targetPeriod: WrappedPeriod, signal?: AbortSignal) => {
      if (!sidecar) return;
      setLoading(true);
      setError(null);
      try {
        const res = await sidecar.getWrappedStats(
          {
            period: targetPeriod,
            tzOffsetHours,
            topLimit: 10,
            forgottenDays: 30,
          },
          signal,
        );
        if (!signal?.aborted) {
          setData(res);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!signal?.aborted) {
          setError(err instanceof Error ? err.message : 'Не удалось загрузить статистику');
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [sidecar, tzOffsetHours],
  );

  useEffect(() => {
    if (sidecarAvailable === false || !sidecar) return;
    const controller = new AbortController();
    void loadStats(period, controller.signal);
    return () => controller.abort();
  }, [loadStats, period, sidecar, sidecarAvailable]);

  const handlePlaySongById = async (songId: string) => {
    if (!client || playingId) return;
    setPlayingId(songId);
    try {
      const song = await client.getSong(songId);
      playTrack(song);
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось воспроизвести трек',
        tone: 'danger',
      });
    } finally {
      setPlayingId(null);
    }
  };

  const hourlyBuckets = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of data?.hourly_distribution ?? []) {
      map.set(item.hour, item.plays);
    }
    return Array.from({ length: 24 }, (_, hour) => ({
      hour,
      plays: map.get(hour) ?? 0,
    }));
  }, [data]);

  const weekdayBuckets = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of data?.weekday_distribution ?? []) {
      map.set(item.weekday, item.plays);
    }
    return Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      label: WEEKDAY_RU[weekday] ?? String(weekday),
      plays: map.get(weekday) ?? 0,
    }));
  }, [data]);

  if (sidecarAvailable === false) {
    return (
      <div className="enter">
        <div className="section-header">
          <h1 className="page-title">Статистика</h1>
        </div>
        <ViviState
          mood="annoyed"
          size={88}
          title="Сервис статистики не отвечает"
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

  const maxHourly = Math.max(0, ...hourlyBuckets.map((b) => b.plays));
  const peakHourIdx =
    maxHourly > 0 ? hourlyBuckets.findIndex((b) => b.plays === maxHourly) : -1;

  const maxWeekday = Math.max(0, ...weekdayBuckets.map((b) => b.plays));
  const peakWeekdayIdx =
    maxWeekday > 0 ? weekdayBuckets.findIndex((b) => b.plays === maxWeekday) : -1;

  const maxTrackPlays = Math.max(1, ...(data?.top_tracks.map((t) => t.play_count) ?? [1]));
  const maxArtistPlays = Math.max(1, ...(data?.top_artists.map((a) => a.play_count) ?? [1]));
  const maxAlbumPlays = Math.max(1, ...(data?.top_albums.map((a) => a.play_count) ?? [1]));

  return (
    <div className="enter">
      <div className="section-header">
        <div>
          <h1 className="page-title">Статистика</h1>
        </div>

        <div className="stats-header-controls">
          <div className="toggle" role="tablist" aria-label="Период статистики">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={period === opt.id}
                aria-pressed={period === opt.id}
                onClick={() => setPeriod(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn-ghost icon-btn btn-sm"
            aria-label="Обновить статистику"
            title="Обновить"
            disabled={loading}
            onClick={() => void loadStats(period)}
          >
            <Icon name="refresh" size={16} />
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="sidecar-loading-rows">
          <div className="skeleton" style={{ height: 96 }} />
          <div className="skeleton" style={{ height: 220 }} />
          <div className="skeleton" style={{ height: 260 }} />
        </div>
      ) : error ? (
        <ViviState
          mood="annoyed"
          size={84}
          title="Не удалось загрузить статистику"
          description={error}
          action={
            <button
              type="button"
              className="btn-outline"
              onClick={() => void loadStats(period)}
            >
              Повторить
            </button>
          }
        />
      ) : !data || data.summary.total_plays === 0 ? (
        <ViviState
          mood="sleep"
          size={84}
          title="За этот период прослушиваний нет"
          description="Послушайте несколько треков или выберите более длинный период"
        />
      ) : (
        <div className="stats-stack">
          {/* Summary hairline strip */}
          <section className="stats-summary-grid" aria-label="Сводка прослушиваний">
            <div className="stats-summary-cell">
              <span className="caption">Прослушивания</span>
              <span className="stats-big-num tnum">{data.summary.total_plays}</span>
              <span className="meta tnum" style={{ fontSize: 12 }}>
                {pluralizeRu(data.summary.active_days, 'активный день', 'активных дня', 'активных дней')}
              </span>
            </div>

            <div className="stats-summary-cell">
              <span className="caption">Время прослушивания</span>
              <span className="stats-big-num tnum">
                {data.summary.total_hours >= 1
                  ? `${data.summary.total_hours.toFixed(1)} ч`
                  : `${Math.round(data.summary.total_minutes)} мин`}
              </span>
              <span className="meta tnum" style={{ fontSize: 12 }}>
                {pluralizeRu(data.summary.unique_artists, 'артист', 'артиста', 'артистов')},{' '}
                {pluralizeRu(data.summary.unique_albums, 'альбом', 'альбома', 'альбомов')}
              </span>
            </div>

            <div className="stats-summary-cell">
              <span className="caption">Охват библиотеки</span>
              <span className="stats-big-num tnum">{data.summary.library_coverage_pct.toFixed(1)}%</span>
              <span className="meta tnum" style={{ fontSize: 12 }}>
                {data.summary.unique_tracks} из {data.summary.library_tracks_total} треков
              </span>
            </div>

            <div className="stats-summary-cell">
              <span className="caption">Ритм</span>
              <span className="stats-big-num">
                {CHRONOTYPE_LABELS[data.summary.chronotype] ?? data.summary.chronotype}
              </span>
              <span className="meta tnum" style={{ fontSize: 12 }}>
                {data.summary.peak_hour != null
                  ? `Пик в ${String(data.summary.peak_hour).padStart(2, '0')}:00`
                  : 'Без выраженного пика'}
              </span>
            </div>
          </section>

          {/* Hourly & Weekday flat bar charts (zero-baseline, glacier series, coral peak) */}
          <section className="stats-charts-grid" aria-label="Распределение по времени">
            <div className="stats-chart-cell">
              <div className="stats-chart-head">
                <h2 className="h3">Активность по часам</h2>
                {peakHourIdx >= 0 && (
                  <span className="stats-peak-label tnum">
                    Пик {String(peakHourIdx).padStart(2, '0')}:00 ({maxHourly})
                  </span>
                )}
              </div>

              <div className="stats-chart-plot">
                <div className="stats-y-axis tnum" aria-hidden="true">
                  <span>{maxHourly}</span>
                  <span>{Math.round(maxHourly / 2)}</span>
                  <span>0</span>
                </div>
                <div className="stats-bars-area">
                  <div className="stats-bars-row is-hourly">
                    {hourlyBuckets.map((bucket, idx) => {
                      const pct = maxHourly > 0 ? (bucket.plays / maxHourly) * 100 : 0;
                      const isPeak = idx === peakHourIdx && bucket.plays > 0;
                      return (
                        <div
                          key={bucket.hour}
                          className="stats-bar-col"
                          title={`${String(bucket.hour).padStart(2, '0')}:00 — ${pluralizeRu(bucket.plays, 'прослушивание', 'прослушивания', 'прослушиваний')}`}
                        >
                          <div className="stats-bar-track">
                            <div
                              className={`stats-bar-rect ${isPeak ? 'is-peak' : ''}`}
                              style={{ height: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="stats-x-axis is-hourly tnum" aria-hidden="true">
                    <span>00</span>
                    <span>06</span>
                    <span>12</span>
                    <span>18</span>
                    <span>23</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="stats-chart-cell">
              <div className="stats-chart-head">
                <h2 className="h3">По дням недели</h2>
                {peakWeekdayIdx >= 0 && (
                  <span className="stats-peak-label tnum">
                    Пик {weekdayBuckets[peakWeekdayIdx].label} ({maxWeekday})
                  </span>
                )}
              </div>

              <div className="stats-chart-plot">
                <div className="stats-y-axis tnum" aria-hidden="true">
                  <span>{maxWeekday}</span>
                  <span>{Math.round(maxWeekday / 2)}</span>
                  <span>0</span>
                </div>
                <div className="stats-bars-area">
                  <div className="stats-bars-row is-weekday">
                    {weekdayBuckets.map((bucket, idx) => {
                      const pct = maxWeekday > 0 ? (bucket.plays / maxWeekday) * 100 : 0;
                      const isPeak = idx === peakWeekdayIdx && bucket.plays > 0;
                      return (
                        <div
                          key={bucket.weekday}
                          className="stats-bar-col"
                          title={`${bucket.label} — ${pluralizeRu(bucket.plays, 'прослушивание', 'прослушивания', 'прослушиваний')}`}
                        >
                          <div className="stats-bar-track">
                            <div
                              className={`stats-bar-rect ${isPeak ? 'is-peak' : ''}`}
                              style={{ height: `${pct}%` }}
                            />
                          </div>
                          <span className="stats-bar-val tnum">
                            {bucket.plays > 0 ? bucket.plays : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="stats-x-axis is-weekday" aria-hidden="true">
                    {weekdayBuckets.map((bucket) => (
                      <span key={bucket.weekday}>{bucket.label}</span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Top Tracks */}
          {data.top_tracks.length > 0 && (
            <section className="section-block">
              <div className="section-header">
                <h2 className="h2">Топ треков</h2>
                <span className="meta tnum">{data.top_tracks.length}</span>
              </div>
              <div className="stats-rank-list" role="list">
                {data.top_tracks.map((item, idx) => (
                  <button
                    key={item.song_id}
                    type="button"
                    role="listitem"
                    className="stats-rank-row is-clickable"
                    disabled={playingId === item.song_id}
                    onClick={() => void handlePlaySongById(item.song_id)}
                  >
                    <span className="stats-rank-num tnum">{idx + 1}</span>
                    <div className="stats-rank-main">
                      <div className="stats-rank-title">{item.title}</div>
                      <div className="meta stats-rank-sub">
                        {[item.artist, item.album].filter(Boolean).join(' — ')}
                      </div>
                      <div className="stats-inline-bar" aria-hidden="true">
                        <div
                          className="stats-inline-bar-fill"
                          style={{ width: `${(item.play_count / maxTrackPlays) * 100}%` }}
                        />
                      </div>
                    </div>
                    <div className="stats-rank-metrics tnum">
                      <span className="stats-rank-plays">
                        {pluralizeRu(item.play_count, 'раз', 'раза', 'раз')}
                      </span>
                      <span className="meta" style={{ fontSize: 12 }}>
                        {formatMinutesRu(item.total_minutes)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Top Artists & Top Albums */}
          {(data.top_artists.length > 0 || data.top_albums.length > 0) && (
            <section className="stats-two-col">
              {data.top_artists.length > 0 && (
                <div className="stats-col-block">
                  <div className="section-header">
                    <h2 className="h2">Топ артистов</h2>
                  </div>
                  <div className="stats-rank-list" role="list">
                    {data.top_artists.map((item, idx) => (
                      <div key={item.artist} role="listitem" className="stats-rank-row">
                        <span className="stats-rank-num tnum">{idx + 1}</span>
                        <div className="stats-rank-main">
                          <div className="stats-rank-title">{item.artist}</div>
                          <div className="meta stats-rank-sub tnum">
                            {pluralizeRu(item.unique_tracks, 'трек', 'трека', 'треков')}
                          </div>
                          <div className="stats-inline-bar" aria-hidden="true">
                            <div
                              className="stats-inline-bar-fill"
                              style={{ width: `${(item.play_count / maxArtistPlays) * 100}%` }}
                            />
                          </div>
                        </div>
                        <div className="stats-rank-metrics tnum">
                          <span className="stats-rank-plays">
                            {pluralizeRu(item.play_count, 'раз', 'раза', 'раз')}
                          </span>
                          <span className="meta" style={{ fontSize: 12 }}>
                            {formatMinutesRu(item.total_minutes)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {data.top_albums.length > 0 && (
                <div className="stats-col-block">
                  <div className="section-header">
                    <h2 className="h2">Топ альбомов</h2>
                  </div>
                  <div className="stats-rank-list" role="list">
                    {data.top_albums.map((item, idx) => (
                      <div
                        key={`${item.artist}-${item.album}`}
                        role="listitem"
                        className="stats-rank-row"
                      >
                        <span className="stats-rank-num tnum">{idx + 1}</span>
                        <div className="stats-rank-main">
                          <div className="stats-rank-title">{item.album}</div>
                          <div className="meta stats-rank-sub">{item.artist}</div>
                          <div className="stats-inline-bar" aria-hidden="true">
                            <div
                              className="stats-inline-bar-fill"
                              style={{ width: `${(item.play_count / maxAlbumPlays) * 100}%` }}
                            />
                          </div>
                        </div>
                        <div className="stats-rank-metrics tnum">
                          <span className="stats-rank-plays">
                            {pluralizeRu(item.play_count, 'раз', 'раза', 'раз')}
                          </span>
                          <span className="meta" style={{ fontSize: 12 }}>
                            {formatMinutesRu(item.total_minutes)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Forgotten Favorites & Recent Plays */}
          {(data.forgotten_favorites.length > 0 || data.recent_plays.length > 0) && (
            <section className="stats-two-col">
              {data.forgotten_favorites.length > 0 && (
                <div className="stats-col-block">
                  <div className="section-header">
                    <h2 className="h2">Забытые фавориты</h2>
                  </div>
                  <div className="stats-rank-list" role="list">
                    {data.forgotten_favorites.map((item) => (
                      <button
                        key={item.song_id}
                        type="button"
                        role="listitem"
                        className="stats-rank-row is-clickable"
                        disabled={playingId === item.song_id}
                        onClick={() => void handlePlaySongById(item.song_id)}
                      >
                        <Icon name="play" size={14} className="stats-play-icon" />
                        <div className="stats-rank-main">
                          <div className="stats-rank-title">{item.title}</div>
                          <div className="meta stats-rank-sub">{item.artist}</div>
                        </div>
                        <div className="stats-rank-metrics tnum">
                          <span className="stats-rank-plays">
                            {pluralizeRu(item.play_count, 'раз', 'раза', 'раз')}
                          </span>
                          <span className="meta" style={{ fontSize: 12 }}>
                            {pluralizeRu(item.days_since_last_play, 'день', 'дня', 'дней')} назад
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {data.recent_plays.length > 0 && (
                <div className="stats-col-block">
                  <div className="section-header">
                    <h2 className="h2">Недавние прослушивания</h2>
                  </div>
                  <div className="stats-rank-list" role="list">
                    {data.recent_plays.map((item, idx) => (
                      <button
                        key={`${item.song_id}-${item.played_at}-${idx}`}
                        type="button"
                        role="listitem"
                        className="stats-rank-row is-clickable"
                        disabled={playingId === item.song_id}
                        onClick={() => void handlePlaySongById(item.song_id)}
                      >
                        <Icon name="play" size={14} className="stats-play-icon" />
                        <div className="stats-rank-main">
                          <div className="stats-rank-title">{item.title}</div>
                          <div className="meta stats-rank-sub">{item.artist}</div>
                        </div>
                        <span className="meta tnum" style={{ fontSize: 12, flexShrink: 0 }}>
                          {formatPlayedAt(item.played_at)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
