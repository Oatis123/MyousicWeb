import { normalizeServerUrl, type Song, type SubsonicConfig } from './subsonic';

export type JobKind = 'download' | 'replace' | 'lyrics_sync';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type DownloadSource = 'auto' | 'soulseek' | 'ytmusic';
export type WaveMode = 'balanced' | 'pure_random' | 'favorites' | 'unheard' | 'forgotten';

export interface SidecarHealth {
  status: string;
  version: string;
  navidrome_db_ok: boolean;
  tracks_count: number;
  worker_running: boolean;
  queued_jobs: number;
}

export interface JobResponse {
  id: string;
  kind: JobKind;
  status: JobStatus;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: string | null;
  message: string | null;
  progress_current: number;
  progress_total: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface LyricsLine {
  time_ms: number;
  text: string;
}

export interface LyricsResponse {
  song_id: string;
  artist: string;
  title: string;
  album: string | null;
  found: boolean;
  synced: boolean;
  instrumental: boolean;
  source: string | null;
  synced_lyrics: string | null;
  plain_lyrics: string | null;
  lines: LyricsLine[];
  saved_path: string | null;
}

export interface LyricsCandidate {
  lrclib_id: number;
  track_name: string;
  artist_name: string;
  album_name: string | null;
  duration: number | null;
  instrumental: boolean;
  has_synced: boolean;
  synced_lyrics: string | null;
  plain_lyrics: string | null;
}

export interface ResolvedTrack {
  title: string;
  artists: string[];
  album: string | null;
  duration_ms: number | null;
  release_date: string | null;
  spotify_uri: string | null;
  cover_url: string | null;
  youtube_url: string | null;
}

export interface DownloadResolveResponse {
  kind: 'track' | 'playlist' | 'album' | 'query' | 'youtube';
  name: string;
  source_url: string | null;
  cover_url: string | null;
  total_tracks: number;
  truncated: boolean;
  tracks: ResolvedTrack[];
}

export interface TrimmedSegment {
  start: number;
  end: number;
}

export interface QueueDownloadPayload {
  input: string;
  source?: DownloadSource;
  playlist_name?: string | null;
  fetch_lyrics?: boolean;
  skip_existing?: boolean;
  trim_non_music?: boolean;
}

export interface SuspectTrack {
  song_id: string;
  artist: string;
  title: string;
  album: string | null;
  path: string;
  duration: number | null;
  comment: string | null;
  reasons: string[];
  approved?: boolean;
}

export interface ApproveTrackResponse {
  song_id: string;
  approved: boolean;
  approved_at?: string;
}

export interface TrackCandidate {
  video_id: string;
  url: string;
  title: string;
  channel: string;
  duration: number | null;
  score: number;
  is_topic: boolean;
  flags: string[];
  thumbnail: string | null;
}

export interface ReplaceTrackPayload {
  url?: string | null;
  query?: string | null;
  auto?: boolean;
  fetch_lyrics?: boolean;
  trim_non_music?: boolean;
}

export interface PatchTrackPayload {
  title?: string;
  artists?: string[];
  artist?: string;
  album?: string;
  album_artist?: string;
  date?: string;
  cover_url?: string;
  cover_base64?: string;
  refetch_cover?: boolean;
}

export interface PatchTrackResponse {
  song_id: string;
  path: string;
  title: string;
  artists: string[];
  album: string;
  album_artist: string;
  date: string;
  cover_updated: boolean;
}

export interface DeleteTrackResponse {
  song_id: string;
  artist: string;
  title: string;
  path: string;
  deleted_files: string[];
  updated_playlists: string[];
}

export interface LyricSnippetMatch {
  title: string;
  artist: string;
  album: string | null;
  duration: number | null;
  cover_url: string | null;
  preview_url: string | null;
  source: 'local' | 'deezer' | 'itunes' | string;
  in_library: boolean;
  song_id: string | null;
  matched_line: string | null;
  download_query: string;
}

export type WrappedPeriod = 'week' | 'month' | 'year' | 'all';
export type WrappedChronotype = 'night_owl' | 'morning_bird' | 'afternoon' | 'evening' | 'silent';

export interface WrappedTrackItem {
  song_id: string;
  title: string;
  artist: string;
  album: string | null;
  play_count: number;
  total_minutes: number;
  last_played_at: string | null;
}

export interface WrappedArtistItem {
  artist: string;
  play_count: number;
  unique_tracks: number;
  total_minutes: number;
}

export interface WrappedAlbumItem {
  album: string;
  artist: string;
  play_count: number;
  unique_tracks: number;
  total_minutes: number;
}

export interface WrappedHourlyBucket {
  hour: number;
  plays: number;
}

export interface WrappedWeekdayBucket {
  weekday: number;
  name: string;
  plays: number;
}

export interface WrappedForgottenItem {
  song_id: string;
  title: string;
  artist: string;
  album: string | null;
  play_count: number;
  days_since_last_play: number;
  last_played_at: string | null;
}

export interface WrappedRecentItem {
  song_id: string;
  title: string;
  artist: string;
  album: string | null;
  played_at: string;
}

export interface WrappedStatsResponse {
  period: WrappedPeriod;
  tz_offset_hours: number;
  from_at: string | null;
  to_at: string;
  summary: {
    total_plays: number;
    total_minutes: number;
    total_hours: number;
    unique_tracks: number;
    unique_artists: number;
    unique_albums: number;
    active_days: number;
    library_tracks_total: number;
    library_coverage_pct: number;
    peak_hour: number | null;
    chronotype: WrappedChronotype;
  };
  top_tracks: WrappedTrackItem[];
  top_artists: WrappedArtistItem[];
  top_albums: WrappedAlbumItem[];
  hourly_distribution: WrappedHourlyBucket[];
  weekday_distribution: WrappedWeekdayBucket[];
  forgotten_favorites: WrappedForgottenItem[];
  recent_plays: WrappedRecentItem[];
}

export interface WaveTrack {
  song_id: string;
  title: string;
  artist: string;
  album: string | null;
  duration: number | null;
  play_count: number;
  last_played_at: string | null;
}

export interface WaveNextPayload {
  count?: number;
  mode?: WaveMode;
  exclude_ids?: string[];
  exclude_recent_hours?: number;
}

export interface WaveNextResponse {
  mode: WaveMode;
  count: number;
  library_total: number;
  tracks: WaveTrack[];
}

export function waveTrackToSong(track: WaveTrack): Song {
  return {
    id: track.song_id,
    title: track.title,
    artist: track.artist || undefined,
    album: track.album ?? undefined,
    duration:
      track.duration != null && Number.isFinite(track.duration)
        ? Math.round(track.duration)
        : undefined,
    coverArt: track.song_id,
    playCount: track.play_count,
  };
}

export class SidecarApiError extends Error {
  readonly httpStatus?: number;

  constructor(message: string, httpStatus?: number) {
    super(message);
    this.name = 'SidecarApiError';
    this.httpStatus = httpStatus;
  }
}

function mapStatusMessage(status: number, detail?: string): string {
  if (detail && detail.trim()) {
    return detail.trim();
  }
  switch (status) {
    case 400:
      return 'Некорректные параметры запроса';
    case 403:
      return 'Доступ запрещён (HTTP 403). Проверьте ключ Cloudflare WAF.';
    case 404:
      return 'Объект не найден на сервере';
    case 409:
      return 'Невозможно отменить задачу, пока она выполняется';
    case 502:
      return 'Не удалось получить данные из внешнего источника (возможно, приватный плейлист)';
    case 503:
      return 'База данных Navidrome временно недоступна';
    default:
      return `Ошибка сервиса (HTTP ${status})`;
  }
}

export class SidecarClient {
  private readonly baseUrl: string;
  private readonly accessSecret: string;

  constructor(config: Pick<SubsonicConfig, 'serverUrl' | 'accessSecret'>) {
    const root = normalizeServerUrl(config.serverUrl);
    this.baseUrl = `${root}/api`;
    this.accessSecret = config.accessSecret.trim();
  }

  private async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      query?: Record<string, string | number | boolean | undefined>;
      body?: unknown;
      signal?: AbortSignal;
    } = {},
  ): Promise<T> {
    const method = options.method ?? 'GET';
    const params = new URLSearchParams();
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value === undefined || value === '') continue;
        params.set(key, String(value));
      }
    }
    const qs = params.toString();
    const url = `${this.baseUrl}${path}${qs ? `?${qs}` : ''}`;

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    // In Electron desktop, main-process webRequest injects X-Music-Key automatically.
    if (this.accessSecret && !window.myousic?.isDesktop) {
      headers['X-Music-Key'] = this.accessSecret;
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      throw new SidecarApiError('Сервис расширений недоступен');
    }

    if (!response.ok) {
      let detail: string | undefined;
      try {
        const errBody = (await response.json()) as { detail?: unknown; message?: unknown };
        if (typeof errBody.detail === 'string') {
          detail = errBody.detail;
        } else if (typeof errBody.message === 'string') {
          detail = errBody.message;
        }
      } catch {
        // Non-JSON error body.
      }
      throw new SidecarApiError(mapStatusMessage(response.status, detail), response.status);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new SidecarApiError('Сервис вернул некорректный JSON', response.status);
    }
  }

  async getHealth(signal?: AbortSignal): Promise<SidecarHealth> {
    return this.request<SidecarHealth>('/health', { signal });
  }

  async listJobs(
    params?: { status?: JobStatus; kind?: JobKind; limit?: number },
    signal?: AbortSignal,
  ): Promise<JobResponse[]> {
    return this.request<JobResponse[]>('/jobs', {
      query: {
        status: params?.status,
        kind: params?.kind,
        limit: params?.limit ?? 50,
      },
      signal,
    });
  }

  async getJob(jobId: string, signal?: AbortSignal): Promise<JobResponse> {
    return this.request<JobResponse>(`/jobs/${encodeURIComponent(jobId)}`, { signal });
  }

  async deleteJob(jobId: string): Promise<void> {
    await this.request<void>(`/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
  }

  async getLyrics(
    songId: string,
    options?: { refresh?: boolean; save?: boolean },
    signal?: AbortSignal,
  ): Promise<LyricsResponse> {
    return this.request<LyricsResponse>(`/lyrics/${encodeURIComponent(songId)}`, {
      query: {
        refresh: options?.refresh ? 'true' : 'false',
        save: options?.save === false ? 'false' : 'true',
      },
      signal,
    });
  }

  async searchLyrics(
    payload: { artist: string; title: string; album?: string; duration?: number },
    signal?: AbortSignal,
  ): Promise<LyricsCandidate[]> {
    return this.request<LyricsCandidate[]>('/lyrics/search', {
      method: 'POST',
      body: {
        artist: payload.artist,
        title: payload.title,
        ...(payload.album ? { album: payload.album } : {}),
        ...(payload.duration && Number.isFinite(payload.duration)
          ? { duration: payload.duration }
          : {}),
      },
      signal,
    });
  }

  async saveLyrics(
    songId: string,
    payload: { lrclib_id: number } | { synced_lyrics?: string | null; plain_lyrics?: string | null },
  ): Promise<LyricsResponse> {
    return this.request<LyricsResponse>(`/lyrics/${encodeURIComponent(songId)}`, {
      method: 'PUT',
      body: payload,
    });
  }

  async startLyricsSync(payload?: { force?: boolean; limit?: number | null }): Promise<JobResponse> {
    return this.request<JobResponse>('/lyrics/sync', {
      method: 'POST',
      body: {
        force: Boolean(payload?.force),
        limit: payload?.limit ?? null,
      },
    });
  }

  async resolveDownload(input: string, signal?: AbortSignal): Promise<DownloadResolveResponse> {
    return this.request<DownloadResolveResponse>('/downloads/resolve', {
      method: 'POST',
      body: { input: input.trim() },
      signal,
    });
  }

  async queueDownload(payload: QueueDownloadPayload): Promise<JobResponse> {
    return this.request<JobResponse>('/downloads', {
      method: 'POST',
      body: {
        input: payload.input.trim(),
        source: payload.source ?? 'auto',
        playlist_name: payload.playlist_name?.trim() ? payload.playlist_name.trim() : null,
        fetch_lyrics: payload.fetch_lyrics ?? true,
        skip_existing: payload.skip_existing ?? true,
        trim_non_music: payload.trim_non_music ?? true,
      },
    });
  }

  async getSuspectTracks(
    limit = 100,
    includeApproved = false,
    signal?: AbortSignal,
  ): Promise<SuspectTrack[]> {
    return this.request<SuspectTrack[]>('/tracks/suspects', {
      query: {
        limit,
        include_approved: includeApproved ? 'true' : 'false',
      },
      signal,
    });
  }

  async approveTrack(songId: string): Promise<ApproveTrackResponse> {
    return this.request<ApproveTrackResponse>(`/tracks/${encodeURIComponent(songId)}/approve`, {
      method: 'POST',
    });
  }

  async unapproveTrack(songId: string): Promise<ApproveTrackResponse> {
    return this.request<ApproveTrackResponse>(`/tracks/${encodeURIComponent(songId)}/approve`, {
      method: 'DELETE',
    });
  }

  async searchTrackCandidates(
    songId: string,
    payload?: { query?: string | null; limit?: number },
    signal?: AbortSignal,
  ): Promise<TrackCandidate[]> {
    return this.request<TrackCandidate[]>(`/tracks/${encodeURIComponent(songId)}/candidates`, {
      method: 'POST',
      body: {
        query: payload?.query?.trim() ? payload.query.trim() : null,
        limit: payload?.limit ?? 5,
      },
      signal,
    });
  }

  async replaceTrack(songId: string, payload: ReplaceTrackPayload): Promise<JobResponse> {
    return this.request<JobResponse>(`/tracks/${encodeURIComponent(songId)}/replace`, {
      method: 'POST',
      body: {
        url: payload.url?.trim() ? payload.url.trim() : null,
        query: payload.query?.trim() ? payload.query.trim() : null,
        auto: payload.auto ?? !payload.url,
        fetch_lyrics: Boolean(payload.fetch_lyrics),
        trim_non_music: payload.trim_non_music ?? true,
      },
    });
  }

  async patchTrack(songId: string, payload: PatchTrackPayload): Promise<PatchTrackResponse> {
    return this.request<PatchTrackResponse>(`/tracks/${encodeURIComponent(songId)}`, {
      method: 'PATCH',
      body: payload,
    });
  }

  async deleteTrack(songId: string): Promise<DeleteTrackResponse> {
    return this.request<DeleteTrackResponse>(`/tracks/${encodeURIComponent(songId)}`, {
      method: 'DELETE',
    });
  }

  async findTrackByLyrics(
    query: string,
    limit = 10,
    signal?: AbortSignal,
  ): Promise<LyricSnippetMatch[]> {
    return this.request<LyricSnippetMatch[]>('/lyrics/find-track', {
      method: 'POST',
      body: {
        query: query.trim(),
        limit,
      },
      signal,
    });
  }

  async getWrappedStats(
    params: {
      period: WrappedPeriod;
      tzOffsetHours: number;
      topLimit?: number;
      forgottenDays?: number;
    },
    signal?: AbortSignal,
  ): Promise<WrappedStatsResponse> {
    return this.request<WrappedStatsResponse>('/stats/wrapped', {
      query: {
        period: params.period,
        tz_offset_hours: params.tzOffsetHours,
        top_limit: params.topLimit ?? 10,
        forgotten_days: params.forgottenDays ?? 30,
      },
      signal,
    });
  }

  async getWaveNext(
    payload?: WaveNextPayload,
    signal?: AbortSignal,
  ): Promise<WaveNextResponse> {
    return this.request<WaveNextResponse>('/wave/next', {
      method: 'POST',
      body: {
        count: payload?.count ?? 10,
        mode: payload?.mode ?? 'balanced',
        exclude_ids: payload?.exclude_ids ?? [],
        exclude_recent_hours: payload?.exclude_recent_hours ?? 6,
      },
      signal,
    });
  }
}
