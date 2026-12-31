import { generateSalt, md5 } from '../utils/md5';

export type StreamQuality = 'raw' | 'opus128';

export interface SubsonicConfig {
  serverUrl: string;
  accessSecret: string;
  username: string;
  password: string;
  streamQuality: StreamQuality;
}

export interface SubsonicError {
  code: number;
  message: string;
}

export interface PingResult {
  ok: boolean;
  version?: string;
  serverVersion?: string;
  type?: string;
  openSubsonic?: boolean;
  error?: string;
}

export interface Song {
  id: string;
  parent?: string;
  title: string;
  album?: string;
  albumId?: string;
  artist?: string;
  artistId?: string;
  track?: number;
  discNumber?: number;
  year?: number;
  genre?: string;
  coverArt?: string;
  size?: number;
  contentType?: string;
  suffix?: string;
  duration?: number;
  bitRate?: number;
  samplingRate?: number;
  bitDepth?: number;
  channelCount?: number;
  path?: string;
  starred?: string;
  playCount?: number;
}

export interface Album {
  id: string;
  name: string;
  title?: string;
  artist?: string;
  artistId?: string;
  coverArt?: string;
  songCount?: number;
  duration?: number;
  created?: string;
  year?: number;
  genre?: string;
  starred?: string;
  song?: Song[];
}

export interface Artist {
  id: string;
  name: string;
  coverArt?: string;
  albumCount?: number;
  starred?: string;
  album?: Album[];
}

export interface ArtistIndex {
  name: string;
  artist: Artist[];
}

export interface Playlist {
  id: string;
  name: string;
  comment?: string;
  owner?: string;
  public?: boolean;
  songCount?: number;
  duration?: number;
  created?: string;
  changed?: string;
  coverArt?: string;
  entry?: Song[];
}

export interface Starred2Result {
  artist: Artist[];
  album: Album[];
  song: Song[];
}

export interface Search3Result {
  artist: Artist[];
  album: Album[];
  song: Song[];
}

export type AlbumListType =
  | 'newest'
  | 'random'
  | 'frequent'
  | 'recent'
  | 'alphabeticalByName'
  | 'alphabeticalByArtist'
  | 'highest'
  | 'starred';

interface SubsonicResponseEnvelope<T> {
  'subsonic-response': {
    status: 'ok' | 'failed';
    version?: string;
    type?: string;
    serverVersion?: string;
    openSubsonic?: boolean;
    error?: SubsonicError;
  } & T;
}

const API_VERSION = '1.16.1';
const CLIENT_NAME = 'myousic-desktop';

export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export class SubsonicApiError extends Error {
  readonly code?: number;
  readonly httpStatus?: number;

  constructor(message: string, code?: number, httpStatus?: number) {
    super(message);
    this.name = 'SubsonicApiError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class SubsonicClient {
  private readonly config: SubsonicConfig;
  // Session-stable salt for cover art URLs so browser image cache remains effective across renders.
  private readonly coverSalt: string;
  private readonly coverToken: string;

  constructor(config: SubsonicConfig) {
    this.config = {
      ...config,
      serverUrl: normalizeServerUrl(config.serverUrl),
      accessSecret: config.accessSecret.trim(),
      username: config.username.trim(),
    };
    this.coverSalt = generateSalt(12);
    this.coverToken = md5(`${this.config.password}${this.coverSalt}`);
  }

  get baseUrl(): string {
    return this.config.serverUrl;
  }

  get streamQuality(): StreamQuality {
    return this.config.streamQuality;
  }

  private buildAuthParams(useSessionSalt = false): URLSearchParams {
    const salt = useSessionSalt ? this.coverSalt : generateSalt(12);
    const token = useSessionSalt ? this.coverToken : md5(`${this.config.password}${salt}`);
    const params = new URLSearchParams();
    params.set('u', this.config.username);
    params.set('t', token);
    params.set('s', salt);
    params.set('v', API_VERSION);
    params.set('c', CLIENT_NAME);
    params.set('f', 'json');
    return params;
  }

  private async request<T>(
    endpoint: string,
    extraParams?: Record<string, string | number | boolean | Array<string | number> | undefined>,
    signal?: AbortSignal,
  ): Promise<SubsonicResponseEnvelope<T>['subsonic-response']> {
    if (!this.config.serverUrl) {
      throw new SubsonicApiError('Не указан адрес сервера');
    }

    const params = this.buildAuthParams(false);
    if (extraParams) {
      for (const [key, value] of Object.entries(extraParams)) {
        if (value === undefined || value === '') continue;
        if (Array.isArray(value)) {
          for (const item of value) {
            if (item !== undefined && item !== '') {
              params.append(key, String(item));
            }
          }
        } else {
          params.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    // In Electron desktop, main-process webRequest injects X-Music-Key without triggering CORS preflight.
    if (this.config.accessSecret && !window.myousic?.isDesktop) {
      headers['X-Music-Key'] = this.config.accessSecret;
    }

    const url = `${this.config.serverUrl}/rest/${endpoint}.view?${params.toString()}`;
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers,
        signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      throw new SubsonicApiError(
        'Не удалось подключиться к серверу. Проверьте URL, CORS и доступность сети.',
      );
    }

    if (!response.ok) {
      if (response.status === 403 || response.status === 401) {
        throw new SubsonicApiError(
          `Доступ запрещён (HTTP ${response.status}). Проверьте ключ доступа и учётные данные.`,
          undefined,
          response.status,
        );
      }
      throw new SubsonicApiError(
        `Ошибка сервера (HTTP ${response.status})`,
        undefined,
        response.status,
      );
    }

    let data: SubsonicResponseEnvelope<T>;
    try {
      data = (await response.json()) as SubsonicResponseEnvelope<T>;
    } catch {
      throw new SubsonicApiError(
        'Сервер вернул некорректный JSON. Возможно, сработал WAF или неверный URL.',
      );
    }

    const body = data?.['subsonic-response'];
    if (!body) {
      throw new SubsonicApiError('Неверный формат ответа OpenSubsonic');
    }

    if (body.status !== 'ok') {
      throw new SubsonicApiError(
        body.error?.message || 'Ошибка OpenSubsonic API',
        body.error?.code,
        response.status,
      );
    }

    return body;
  }

  async ping(signal?: AbortSignal): Promise<PingResult> {
    try {
      const res = await this.request<Record<string, never>>('ping', undefined, signal);
      return {
        ok: true,
        version: res.version,
        serverVersion: res.serverVersion,
        type: res.type,
        openSubsonic: res.openSubsonic,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка подключения';
      return { ok: false, error: message };
    }
  }

  async getAlbumList2(
    type: AlbumListType,
    size = 24,
    offset = 0,
    signal?: AbortSignal,
  ): Promise<Album[]> {
    const res = await this.request<{ albumList2?: { album?: Album[] } }>(
      'getAlbumList2',
      { type, size, offset },
      signal,
    );
    return res.albumList2?.album ?? [];
  }

  async getSong(id: string, signal?: AbortSignal): Promise<Song> {
    const res = await this.request<{ song?: Song }>('getSong', { id }, signal);
    if (!res.song) {
      throw new SubsonicApiError('Трек не найден');
    }
    return res.song;
  }

  async getAlbum(id: string, signal?: AbortSignal): Promise<Album> {
    const res = await this.request<{ album?: Album }>('getAlbum', { id }, signal);
    if (!res.album) {
      throw new SubsonicApiError('Альбом не найден');
    }
    return {
      ...res.album,
      song: res.album.song ?? [],
    };
  }

  async getPlaylists(signal?: AbortSignal): Promise<Playlist[]> {
    const res = await this.request<{ playlists?: { playlist?: Playlist[] } }>(
      'getPlaylists',
      undefined,
      signal,
    );
    return res.playlists?.playlist ?? [];
  }

  async getPlaylist(id: string, signal?: AbortSignal): Promise<Playlist> {
    const res = await this.request<{ playlist?: Playlist }>('getPlaylist', { id }, signal);
    if (!res.playlist) {
      throw new SubsonicApiError('Плейлист не найден');
    }
    return {
      ...res.playlist,
      entry: res.playlist.entry ?? [],
    };
  }

  async createPlaylist(name: string, songIds?: string[]): Promise<Playlist | null> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new SubsonicApiError('Укажите название плейлиста');
    }
    const res = await this.request<{ playlist?: Playlist }>('createPlaylist', {
      name: trimmed,
      songId: songIds && songIds.length > 0 ? songIds : undefined,
    });
    return res.playlist ?? null;
  }

  async updatePlaylist(
    playlistId: string,
    options: {
      name?: string;
      comment?: string;
      songIdsToAdd?: string[];
      songIndexesToRemove?: number[];
    },
  ): Promise<void> {
    await this.request('updatePlaylist', {
      playlistId,
      name: options.name,
      comment: options.comment,
      songIdToAdd:
        options.songIdsToAdd && options.songIdsToAdd.length > 0
          ? options.songIdsToAdd
          : undefined,
      songIndexToRemove:
        options.songIndexesToRemove && options.songIndexesToRemove.length > 0
          ? options.songIndexesToRemove
          : undefined,
    });
  }

  async deletePlaylist(id: string): Promise<void> {
    await this.request('deletePlaylist', { id });
  }

  async getArtists(signal?: AbortSignal): Promise<ArtistIndex[]> {
    const res = await this.request<{ artists?: { index?: ArtistIndex[] } }>(
      'getArtists',
      undefined,
      signal,
    );
    return res.artists?.index ?? [];
  }

  async getArtist(id: string, signal?: AbortSignal): Promise<Artist> {
    const res = await this.request<{ artist?: Artist }>('getArtist', { id }, signal);
    if (!res.artist) {
      throw new SubsonicApiError('Артист не найден');
    }
    return {
      ...res.artist,
      album: res.artist.album ?? [],
    };
  }

  async getStarred2(signal?: AbortSignal): Promise<Starred2Result> {
    const res = await this.request<{
      starred2?: { artist?: Artist[]; album?: Album[]; song?: Song[] };
    }>('getStarred2', undefined, signal);
    return {
      artist: res.starred2?.artist ?? [],
      album: res.starred2?.album ?? [],
      song: res.starred2?.song ?? [],
    };
  }

  async getRandomSongs(size = 40, signal?: AbortSignal): Promise<Song[]> {
    const res = await this.request<{ randomSongs?: { song?: Song[] } }>(
      'getRandomSongs',
      { size },
      signal,
    );
    return res.randomSongs?.song ?? [];
  }

  async getAllSongsPage(offset = 0, count = 40, signal?: AbortSignal): Promise<Song[]> {
    const res = await this.request<{
      searchResult3?: { song?: Song[] };
    }>(
      'search3',
      {
        query: '""',
        songCount: count,
        songOffset: offset,
        albumCount: 0,
        artistCount: 0,
      },
      signal,
    );
    return res.searchResult3?.song ?? [];
  }

  async search3(
    query: string,
    counts: { songCount?: number; albumCount?: number; artistCount?: number } = {},
    signal?: AbortSignal,
  ): Promise<Search3Result> {
    const trimmed = query.trim();
    if (!trimmed) {
      return { artist: [], album: [], song: [] };
    }
    const res = await this.request<{
      searchResult3?: { artist?: Artist[]; album?: Album[]; song?: Song[] };
    }>(
      'search3',
      {
        query: trimmed,
        songCount: counts.songCount ?? 30,
        albumCount: counts.albumCount ?? 18,
        artistCount: counts.artistCount ?? 12,
      },
      signal,
    );
    return {
      artist: res.searchResult3?.artist ?? [],
      album: res.searchResult3?.album ?? [],
      song: res.searchResult3?.song ?? [],
    };
  }

  async star(id: string, kind: 'song' | 'album' | 'artist' = 'song'): Promise<void> {
    const key = kind === 'album' ? 'albumId' : kind === 'artist' ? 'artistId' : 'id';
    await this.request('star', { [key]: id });
  }

  async unstar(id: string, kind: 'song' | 'album' | 'artist' = 'song'): Promise<void> {
    const key = kind === 'album' ? 'albumId' : kind === 'artist' ? 'artistId' : 'id';
    await this.request('unstar', { [key]: id });
  }

  async scrobble(id: string, submission: boolean): Promise<void> {
    await this.request('scrobble', {
      id,
      submission: submission ? 'true' : 'false',
      time: Date.now(),
    });
  }

  async startScan(): Promise<void> {
    await this.request('startScan');
  }

  getStreamUrl(
    songId: string,
    quality: StreamQuality = this.config.streamQuality,
    bitRate?: number,
    cacheBust?: number,
  ): string {
    if (window.myousic?.isDesktop) {
      const params = new URLSearchParams({ quality });
      if (bitRate && Number.isFinite(bitRate)) {
        params.set('br', String(bitRate));
      }
      if (cacheBust) {
        params.set('v', String(cacheBust));
      }
      return `myousic-cache://stream/${encodeURIComponent(songId)}?${params.toString()}`;
    }
    const params = this.buildAuthParams(false);
    params.set('id', songId);
    if (quality === 'opus128') {
      params.set('format', 'opus');
      params.set('maxBitRate', '128');
    } else {
      params.set('format', 'raw');
    }
    if (this.config.accessSecret) {
      params.set('k', this.config.accessSecret);
    }
    if (cacheBust) {
      params.set('cb', String(cacheBust));
    }
    return `${this.config.serverUrl}/rest/stream.view?${params.toString()}`;
  }

  getCoverArtUrl(coverArtId?: string, size = 400, cacheBust?: number): string | null {
    if (!coverArtId || !this.config.serverUrl) return null;
    if (window.myousic?.isDesktop) {
      const bust = cacheBust ? `&v=${cacheBust}` : '';
      return `myousic-cache://cover/${encodeURIComponent(coverArtId)}?size=${size}${bust}`;
    }
    return this.getUpstreamCoverArtUrl(coverArtId, size, cacheBust);
  }

  getUpstreamCoverArtUrl(coverArtId?: string, size = 400, cacheBust?: number): string | null {
    if (!coverArtId || !this.config.serverUrl) return null;
    const params = this.buildAuthParams(true);
    params.set('id', coverArtId);
    if (size > 0) {
      params.set('size', String(size));
    }
    if (this.config.accessSecret) {
      params.set('k', this.config.accessSecret);
    }
    if (cacheBust) {
      params.set('v', String(cacheBust));
    }
    return `${this.config.serverUrl}/rest/getCoverArt.view?${params.toString()}`;
  }
}
