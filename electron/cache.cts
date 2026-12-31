import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SubsonicServerCredentials {
  serverUrl: string;
  accessSecret: string;
  username: string;
  password: string;
}

export interface CacheStats {
  coversBytes: number;
  coversCount: number;
  tracksBytes: number;
  tracksCount: number;
  totalBytes: number;
  limitBytes: number;
}

interface CacheEntryMeta {
  schemaVersion?: number;
  key: string;
  kind: 'cover' | 'track';
  contentType: string;
  sizeBytes: number;
  lastAccess: number;
  // Track-specific fields
  totalSize?: number;
  acceptRanges?: boolean;
  isComplete?: boolean;
}

const CACHE_SCHEMA_VERSION = 2;
const API_VERSION = '1.16.1';
const CLIENT_NAME = 'myousic-desktop';
const DEFAULT_LIMIT_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
const MIN_PREFIX_BYTES = 256 * 1024; // 256 KiB
const MAX_PREFIX_BYTES = 2 * 1024 * 1024; // 2 MiB (~12s of FLAC / ~50s of 320k MP3)
const PRELOAD_SECONDS = 12;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 32);
}

function md5Hex(value: string): string {
  return crypto.createHash('md5').update(value).digest('hex');
}

function corsHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    ...extra,
  };
}

function parseRangeHeader(
  rangeHeader: string | null,
  totalSize: number,
): { start: number; end: number } | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice(6).split(',')[0]?.trim();
  if (!spec) return null;
  const [rawStart, rawEnd] = spec.split('-');
  if (rawStart === '' && rawEnd) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    const start = Math.max(0, totalSize - suffix);
    return { start, end: totalSize - 1 };
  }
  const start = Number(rawStart);
  if (!Number.isFinite(start) || start < 0 || start >= totalSize) return null;
  const end = rawEnd ? Math.min(totalSize - 1, Number(rawEnd)) : totalSize - 1;
  if (!Number.isFinite(end) || end < start) return null;
  return { start, end };
}

function parseContentRangeTotal(header: string | null): number | null {
  if (!header) return null;
  // Format: "bytes 0-524287/12345678"
  const slashIdx = header.lastIndexOf('/');
  if (slashIdx === -1) return null;
  const rawTotal = header.slice(slashIdx + 1).trim();
  if (rawTotal === '*') return null;
  const total = Number(rawTotal);
  return Number.isFinite(total) && total > 0 ? total : null;
}

export function computePrefixTargetBytes(quality: string, bitRateKbps?: number): number {
  if (quality === 'opus128') {
    return MIN_PREFIX_BYTES;
  }
  const kbps = bitRateKbps && Number.isFinite(bitRateKbps) && bitRateKbps > 32 ? bitRateKbps : 320;
  const estimated = Math.ceil(((kbps * 1000) / 8) * PRELOAD_SECONDS);
  return Math.max(MIN_PREFIX_BYTES, Math.min(MAX_PREFIX_BYTES, estimated));
}

export class MediaDiskCache {
  private readonly rootDir: string;
  private readonly coversDir: string;
  private readonly tracksDir: string;
  private readonly limitBytes: number;
  private credentials: SubsonicServerCredentials | null = null;
  private readonly inflightCovers = new Map<string, Promise<Buffer | null>>();
  private readonly inflightPreloads = new Map<string, Promise<void>>();
  private evictTimer: NodeJS.Timeout | null = null;

  constructor(baseDir: string, limitBytes = DEFAULT_LIMIT_BYTES) {
    this.rootDir = path.join(baseDir, 'media-cache');
    this.coversDir = path.join(this.rootDir, 'covers');
    this.tracksDir = path.join(this.rootDir, 'tracks');
    this.limitBytes = limitBytes;
    fs.mkdirSync(this.coversDir, { recursive: true });
    fs.mkdirSync(this.tracksDir, { recursive: true });
    this.purgeLegacyTrackEntries();
  }

  // Clean out pre-v2 track cache entries that may have had incorrect Content-Length/isComplete metadata.
  private purgeLegacyTrackEntries(): void {
    let files: string[];
    try {
      files = fs.readdirSync(this.tracksDir);
    } catch {
      return;
    }
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const metaPath = path.join(this.tracksDir, file);
      const dataPath = metaPath.slice(0, -5) + '.bin';
      const meta = this.readMeta(metaPath);
      if (!meta || meta.schemaVersion !== CACHE_SCHEMA_VERSION) {
        try {
          fs.unlinkSync(metaPath);
        } catch {}
        try {
          if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
        } catch {}
      }
    }
  }

  setCredentials(creds: SubsonicServerCredentials | null): void {
    if (!creds || !creds.serverUrl) {
      this.credentials = null;
      return;
    }
    this.credentials = {
      serverUrl: creds.serverUrl.trim().replace(/\/+$/, ''),
      accessSecret: (creds.accessSecret || '').trim(),
      username: (creds.username || '').trim(),
      password: creds.password || '',
    };
  }

  private buildSubsonicUrl(endpoint: string, extra: Record<string, string | number>): string | null {
    const creds = this.credentials;
    if (!creds || !creds.serverUrl || !creds.username || !creds.password) return null;
    const salt = crypto.randomBytes(6).toString('hex');
    const token = md5Hex(`${creds.password}${salt}`);
    const params = new URLSearchParams();
    params.set('u', creds.username);
    params.set('t', token);
    params.set('s', salt);
    params.set('v', API_VERSION);
    params.set('c', CLIENT_NAME);
    params.set('f', 'json');
    for (const [key, value] of Object.entries(extra)) {
      params.set(key, String(value));
    }
    if (creds.accessSecret) {
      params.set('k', creds.accessSecret);
    }
    return `${creds.serverUrl}/rest/${endpoint}.view?${params.toString()}`;
  }

  private buildUpstreamHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.credentials?.accessSecret) {
      headers['X-Music-Key'] = this.credentials.accessSecret;
    }
    return headers;
  }

  private getEntryPaths(kind: 'cover' | 'track', key: string): { dataPath: string; metaPath: string } {
    const dir = kind === 'cover' ? this.coversDir : this.tracksDir;
    const fileBase = sha256Hex(key);
    return {
      dataPath: path.join(dir, `${fileBase}.bin`),
      metaPath: path.join(dir, `${fileBase}.json`),
    };
  }

  private readMeta(metaPath: string): CacheEntryMeta | null {
    try {
      const raw = fs.readFileSync(metaPath, 'utf-8');
      return JSON.parse(raw) as CacheEntryMeta;
    } catch {
      return null;
    }
  }

  private touchMeta(metaPath: string, meta: CacheEntryMeta): void {
    const now = Date.now();
    if (now - meta.lastAccess < 60_000) return;
    meta.lastAccess = now;
    try {
      fs.writeFileSync(metaPath, JSON.stringify(meta), 'utf-8');
    } catch {
      // Non-fatal.
    }
  }

  private writeEntryAtomic(
    kind: 'cover' | 'track',
    key: string,
    data: Buffer,
    meta: Omit<CacheEntryMeta, 'schemaVersion' | 'key' | 'kind' | 'sizeBytes' | 'lastAccess'>,
  ): void {
    const { dataPath, metaPath } = this.getEntryPaths(kind, key);
    const tmpData = `${dataPath}.${process.pid}.${Date.now()}.tmp`;
    const tmpMeta = `${metaPath}.${process.pid}.${Date.now()}.tmp`;
    const fullMeta: CacheEntryMeta = {
      ...meta,
      schemaVersion: CACHE_SCHEMA_VERSION,
      key,
      kind,
      sizeBytes: data.byteLength,
      lastAccess: Date.now(),
    };
    try {
      fs.writeFileSync(tmpData, data);
      fs.renameSync(tmpData, dataPath);
      fs.writeFileSync(tmpMeta, JSON.stringify(fullMeta), 'utf-8');
      fs.renameSync(tmpMeta, metaPath);
      this.scheduleEviction();
    } catch {
      try {
        if (fs.existsSync(tmpData)) fs.unlinkSync(tmpData);
      } catch {}
      try {
        if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta);
      } catch {}
    }
  }

  private scheduleEviction(): void {
    if (this.evictTimer) return;
    this.evictTimer = setTimeout(() => {
      this.evictTimer = null;
      this.enforceLimit();
    }, 2000);
  }

  private collectEntries(): Array<{ meta: CacheEntryMeta; dataPath: string; metaPath: string }> {
    const entries: Array<{ meta: CacheEntryMeta; dataPath: string; metaPath: string }> = [];
    for (const dir of [this.coversDir, this.tracksDir]) {
      let files: string[];
      try {
        files = fs.readdirSync(dir);
      } catch {
        continue;
      }
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const metaPath = path.join(dir, file);
        const dataPath = metaPath.slice(0, -5) + '.bin';
        const meta = this.readMeta(metaPath);
        if (!meta || !fs.existsSync(dataPath)) {
          try {
            fs.unlinkSync(metaPath);
          } catch {}
          continue;
        }
        entries.push({ meta, dataPath, metaPath });
      }
    }
    return entries;
  }

  private enforceLimit(): void {
    const entries = this.collectEntries();
    let total = entries.reduce((acc, item) => acc + item.meta.sizeBytes, 0);
    if (total <= this.limitBytes) return;

    const target = Math.floor(this.limitBytes * 0.9);
    entries.sort((a, b) => a.meta.lastAccess - b.meta.lastAccess);

    for (const item of entries) {
      if (total <= target) break;
      try {
        fs.unlinkSync(item.dataPath);
      } catch {}
      try {
        fs.unlinkSync(item.metaPath);
      } catch {}
      total -= item.meta.sizeBytes;
    }
  }

  getStats(): CacheStats {
    const entries = this.collectEntries();
    let coversBytes = 0;
    let coversCount = 0;
    let tracksBytes = 0;
    let tracksCount = 0;
    for (const { meta } of entries) {
      if (meta.kind === 'cover') {
        coversBytes += meta.sizeBytes;
        coversCount += 1;
      } else {
        tracksBytes += meta.sizeBytes;
        tracksCount += 1;
      }
    }
    return {
      coversBytes,
      coversCount,
      tracksBytes,
      tracksCount,
      totalBytes: coversBytes + tracksBytes,
      limitBytes: this.limitBytes,
    };
  }

  clearAll(): CacheStats {
    for (const dir of [this.coversDir, this.tracksDir]) {
      try {
        for (const file of fs.readdirSync(dir)) {
          try {
            fs.unlinkSync(path.join(dir, file));
          } catch {}
        }
      } catch {}
    }
    return this.getStats();
  }

  invalidateTrack(songId: string): void {
    const origin = this.credentials?.serverUrl || '';
    if (!origin || !songId) return;
    for (const quality of ['raw', 'opus128']) {
      const key = `track:${origin}:${songId}:${quality}`;
      const { dataPath, metaPath } = this.getEntryPaths('track', key);
      try {
        if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
      } catch {}
      try {
        if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      } catch {}
    }
  }

  invalidateCovers(ids?: string[]): void {
    let files: string[];
    try {
      files = fs.readdirSync(this.coversDir);
    } catch {
      return;
    }
    const needles = (ids ?? []).filter((id) => typeof id === 'string' && id.trim().length > 0);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const metaPath = path.join(this.coversDir, file);
      const dataPath = metaPath.slice(0, -5) + '.bin';
      if (needles.length > 0) {
        const meta = this.readMeta(metaPath);
        if (meta && !needles.some((needle) => meta.key.includes(needle))) {
          continue;
        }
      }
      try {
        if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      } catch {}
      try {
        if (fs.existsSync(dataPath)) fs.unlinkSync(dataPath);
      } catch {}
    }
  }

  async handleCoverRequest(coverArtId: string, size: number): Promise<Response> {
    const origin = this.credentials?.serverUrl || '';
    if (!origin || !coverArtId) {
      return new Response(null, { status: 404, headers: corsHeaders() });
    }

    const key = `cover:${origin}:${coverArtId}:${size}`;
    const { dataPath, metaPath } = this.getEntryPaths('cover', key);
    const cachedMeta = this.readMeta(metaPath);

    if (cachedMeta && fs.existsSync(dataPath)) {
      try {
        const data = fs.readFileSync(dataPath);
        this.touchMeta(metaPath, cachedMeta);
        return new Response(new Uint8Array(data), {
          status: 200,
          headers: corsHeaders({
            'Content-Type': cachedMeta.contentType || 'image/jpeg',
            'Content-Length': String(data.byteLength),
            'Cache-Control': 'public, max-age=31536000, immutable',
          }),
        });
      } catch {
        // Fall through to network fetch.
      }
    }

    let pending = this.inflightCovers.get(key);
    if (!pending) {
      pending = (async () => {
        const upstreamUrl = this.buildSubsonicUrl('getCoverArt', {
          id: coverArtId,
          ...(size > 0 ? { size } : {}),
        });
        if (!upstreamUrl) return null;
        try {
          const res = await fetch(upstreamUrl, {
            method: 'GET',
            headers: this.buildUpstreamHeaders({ Accept: 'image/*,*/*;q=0.8' }),
          });
          if (!res.ok) return null;
          const contentType = res.headers.get('content-type') || 'image/jpeg';
          if (contentType.includes('json') || contentType.includes('xml') || contentType.includes('html')) {
            return null;
          }
          const arrayBuf = await res.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          if (buf.byteLength === 0) return null;
          this.writeEntryAtomic('cover', key, buf, { contentType });
          return buf;
        } catch {
          return null;
        }
      })().finally(() => {
        this.inflightCovers.delete(key);
      });
      this.inflightCovers.set(key, pending);
    }

    const buf = await pending;
    if (!buf) {
      return new Response(null, { status: 404, headers: corsHeaders() });
    }
    const freshMeta = this.readMeta(metaPath);
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: corsHeaders({
        'Content-Type': freshMeta?.contentType || 'image/jpeg',
        'Content-Length': String(buf.byteLength),
        'Cache-Control': 'public, max-age=31536000, immutable',
      }),
    });
  }

  async preloadTrackPrefix(songId: string, quality: string, bitRateKbps?: number): Promise<void> {
    const origin = this.credentials?.serverUrl || '';
    if (!origin || !songId) return;

    // Never prefix-cache transcoded streams (e.g. opus128) because ffmpeg transcode streams
    // typically do not support exact byte Range continuation.
    if (quality !== 'raw') return;

    const key = `track:${origin}:${songId}:${quality}`;
    const { dataPath, metaPath } = this.getEntryPaths('track', key);
    const existingMeta = this.readMeta(metaPath);
    if (
      existingMeta &&
      existingMeta.schemaVersion === CACHE_SCHEMA_VERSION &&
      fs.existsSync(dataPath)
    ) {
      this.touchMeta(metaPath, existingMeta);
      return;
    }

    if (this.inflightPreloads.has(key)) {
      return this.inflightPreloads.get(key);
    }

    const prefixTarget = computePrefixTargetBytes(quality, bitRateKbps);

    const task = (async () => {
      const upstreamUrl = this.buildSubsonicUrl('stream', { id: songId, format: 'raw' });
      if (!upstreamUrl) return;

      const controller = new AbortController();
      try {
        const res = await fetch(upstreamUrl, {
          method: 'GET',
          headers: this.buildUpstreamHeaders({
            Range: `bytes=0-${prefixTarget - 1}`,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) return;

        const contentType = res.headers.get('content-type') || 'audio/mpeg';
        if (contentType.includes('json') || contentType.includes('xml') || contentType.includes('html')) {
          controller.abort();
          return;
        }

        // Strict check: only trust totalSize from Content-Range on a 206 Partial Content response,
        // never fall back to Content-Length of a partial slice!
        const isPartial = res.status === 206;
        const totalSizeFromRange = isPartial
          ? parseContentRangeTotal(res.headers.get('content-range'))
          : null;

        if (!isPartial || !totalSizeFromRange) {
          controller.abort();
          return;
        }

        const chunks: Uint8Array[] = [];
        let collected = 0;

        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            const remaining = prefixTarget - collected;
            if (value.byteLength >= remaining) {
              chunks.push(value.subarray(0, remaining));
              collected += remaining;
              controller.abort();
              break;
            }
            chunks.push(value);
            collected += value.byteLength;
          }
        }

        if (collected === 0 || totalSizeFromRange < collected) return;

        const buf = Buffer.concat(chunks, collected);
        const isComplete = collected === totalSizeFromRange;

        this.writeEntryAtomic('track', key, buf, {
          contentType,
          totalSize: totalSizeFromRange,
          acceptRanges: true,
          isComplete,
        });
      } catch {
        // Ignore aborts and transient network errors during background preload.
      }
    })().finally(() => {
      this.inflightPreloads.delete(key);
    });

    this.inflightPreloads.set(key, task);
    return task;
  }

  private readSliceFromFile(dataPath: string, start: number, length: number): Buffer {
    const fd = fs.openSync(dataPath, 'r');
    const slice = Buffer.allocUnsafe(length);
    try {
      const read = fs.readSync(fd, slice, 0, length, start);
      return read === length ? slice : slice.subarray(0, read);
    } finally {
      fs.closeSync(fd);
    }
  }

  async handleStreamRequest(
    request: Request,
    songId: string,
    quality: string,
    bitRateKbps?: number,
  ): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const origin = this.credentials?.serverUrl || '';
    if (!origin || !songId) {
      return new Response(null, { status: 404, headers: corsHeaders() });
    }

    const extra: Record<string, string | number> = { id: songId };
    if (quality === 'opus128') {
      extra.format = 'opus';
      extra.maxBitRate = 128;
    } else {
      extra.format = 'raw';
    }

    const key = `track:${origin}:${songId}:${quality}`;
    const { dataPath, metaPath } = this.getEntryPaths('track', key);
    const cachedMeta = this.readMeta(metaPath);
    const validCache =
      quality === 'raw' &&
      cachedMeta &&
      cachedMeta.schemaVersion === CACHE_SCHEMA_VERSION &&
      cachedMeta.acceptRanges === true &&
      typeof cachedMeta.totalSize === 'number' &&
      cachedMeta.totalSize > 0 &&
      fs.existsSync(dataPath)
        ? cachedMeta
        : null;

    const rangeHeader = request.headers.get('range');

    if (validCache && validCache.totalSize) {
      const cachedLen = validCache.sizeBytes;
      const totalSize = validCache.totalSize;

      // Handle HEAD requests cleanly from cached metadata.
      if (request.method === 'HEAD') {
        this.touchMeta(metaPath, validCache);
        return new Response(null, {
          status: 200,
          headers: corsHeaders({
            'Content-Type': validCache.contentType || 'audio/mpeg',
            'Content-Length': String(totalSize),
            'Accept-Ranges': 'bytes',
          }),
        });
      }

      const parsedRange = rangeHeader
        ? parseRangeHeader(rangeHeader, totalSize)
        : { start: 0, end: totalSize - 1 };

      if (parsedRange && parsedRange.start < cachedLen) {
        const { start, end } = parsedRange;
        const expectedLen = end - start + 1;

        // Case A: entire requested range fits inside cached disk prefix -> instant 0 ms response!
        if (end < cachedLen) {
          try {
            const slice = this.readSliceFromFile(dataPath, start, expectedLen);
            this.touchMeta(metaPath, validCache);
            return new Response(new Uint8Array(slice), {
              status: rangeHeader ? 206 : 200,
              headers: corsHeaders({
                'Content-Type': validCache.contentType || 'audio/mpeg',
                'Content-Length': String(slice.byteLength),
                ...(rangeHeader
                  ? { 'Content-Range': `bytes ${start}-${end}/${totalSize}` }
                  : {}),
                'Accept-Ranges': 'bytes',
              }),
            });
          } catch {
            // Fall through to upstream proxy.
          }
        }

        // Case B: request starts inside cached prefix and continues past it (e.g. "Range: bytes=0-") ->
        // stitch disk prefix immediately (0 ms playback start) + seamlessly stream remaining bytes from upstream!
        const upstreamUrl = this.buildSubsonicUrl('stream', extra);
        if (upstreamUrl) {
          try {
            const prefixLen = cachedLen - start;
            const prefixChunk = this.readSliceFromFile(dataPath, start, prefixLen);
            this.touchMeta(metaPath, validCache);

            const upstreamController = new AbortController();
            const stream = new ReadableStream<Uint8Array>({
              start: async (controller) => {
                try {
                  controller.enqueue(new Uint8Array(prefixChunk));

                  const tailRes = await fetch(upstreamUrl, {
                    method: 'GET',
                    headers: this.buildUpstreamHeaders({
                      Range: `bytes=${cachedLen}-${end}`,
                    }),
                    signal: upstreamController.signal,
                  });

                  if (tailRes.status !== 206 || !tailRes.body) {
                    controller.error(new Error(`Upstream tail HTTP ${tailRes.status}`));
                    return;
                  }

                  const reader = tailRes.body.getReader();
                  while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value && value.byteLength > 0) {
                      controller.enqueue(value);
                    }
                  }
                  controller.close();
                } catch (err) {
                  if (!upstreamController.signal.aborted) {
                    controller.error(err);
                  }
                }
              },
              cancel: () => {
                upstreamController.abort();
              },
            });

            return new Response(stream, {
              status: rangeHeader ? 206 : 200,
              headers: corsHeaders({
                'Content-Type': validCache.contentType || 'audio/mpeg',
                'Content-Length': String(expectedLen),
                ...(rangeHeader
                  ? { 'Content-Range': `bytes ${start}-${end}/${totalSize}` }
                  : {}),
                'Accept-Ranges': 'bytes',
              }),
            });
          } catch {
            // Fall through to full upstream proxy.
          }
        }
      }
    }

    // Fallback / seek past cached prefix / uncached / transcoded stream -> transparent upstream proxy.
    const upstreamUrl = this.buildSubsonicUrl('stream', extra);
    if (!upstreamUrl) {
      return new Response(null, { status: 401, headers: corsHeaders() });
    }

    const upstreamHeaders = this.buildUpstreamHeaders(
      rangeHeader ? { Range: rangeHeader } : undefined,
    );

    try {
      const upstreamRes = await fetch(upstreamUrl, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: upstreamHeaders,
      });

      const outHeaders: Record<string, string> = {};
      for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstreamRes.headers.get(name);
        if (val) outHeaders[name] = val;
      }

      // Opportunistically cache prefix for raw tracks when playing from byte 0.
      if (
        quality === 'raw' &&
        !validCache &&
        request.method === 'GET' &&
        (!rangeHeader || rangeHeader.startsWith('bytes=0-'))
      ) {
        void this.preloadTrackPrefix(songId, quality, bitRateKbps);
      }

      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: corsHeaders(outHeaders),
      });
    } catch {
      return new Response(null, { status: 502, headers: corsHeaders() });
    }
  }
}
