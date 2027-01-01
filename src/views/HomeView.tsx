import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Album, Song } from '../api/subsonic';
import { AlbumGrid } from '../components/AlbumGrid';
import { Icon } from '../components/Icon';
import { TrackGrid } from '../components/TrackGrid';
import { ViviState } from '../components/ViviState';
import { WaveLauncher } from '../components/WaveLauncher';
import { useApp } from '../context/AppContext';
import { useSidecar } from '../context/SidecarContext';

const FEED_BATCH_SIZE = 40;
const DRAIN_BATCH_SIZE = 60;

interface HomeCache {
  serverUrl: string;
  newest: Album[];
  randomAlbums: Album[];
  feedSongs: Song[];
  feedMode: 'random' | 'drain';
  drainOffset: number;
  feedExhausted: boolean;
}

let homeCache: HomeCache | null = null;

export const HomeView: React.FC = () => {
  const { client, navigate } = useApp();
  const { sidecarAvailable } = useSidecar();
  const initial =
    client && homeCache && homeCache.serverUrl === client.baseUrl ? homeCache : null;

  const [newest, setNewest] = useState<Album[]>(initial?.newest ?? []);
  const [randomAlbums, setRandomAlbums] = useState<Album[]>(initial?.randomAlbums ?? []);
  const [feedSongs, setFeedSongs] = useState<Song[]>(initial?.feedSongs ?? []);
  const [feedExhausted, setFeedExhausted] = useState<boolean>(initial?.feedExhausted ?? false);
  const [feedLoading, setFeedLoading] = useState(false);
  const [loading, setLoading] = useState(!initial);
  const [shufflingRandom, setShufflingRandom] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const feedSentinelRef = useRef<HTMLDivElement | null>(null);
  const feedInflightRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set(initial?.feedSongs.map((s) => s.id) ?? []));
  const feedModeRef = useRef<'random' | 'drain'>(initial?.feedMode ?? 'random');
  const drainOffsetRef = useRef<number>(initial?.drainOffset ?? 0);
  const feedExhaustedRef = useRef<boolean>(initial?.feedExhausted ?? false);

  const syncCache = useCallback(
    (next: Partial<HomeCache>) => {
      if (!client) return;
      homeCache = {
        serverUrl: client.baseUrl,
        newest: next.newest ?? homeCache?.newest ?? [],
        randomAlbums: next.randomAlbums ?? homeCache?.randomAlbums ?? [],
        feedSongs: next.feedSongs ?? homeCache?.feedSongs ?? [],
        feedMode: next.feedMode ?? feedModeRef.current,
        drainOffset: next.drainOffset ?? drainOffsetRef.current,
        feedExhausted: next.feedExhausted ?? feedExhaustedRef.current,
      };
    },
    [client],
  );

  const loadMoreFeed = useCallback(
    async (signal?: AbortSignal) => {
      if (!client || feedInflightRef.current || feedExhaustedRef.current) return;
      feedInflightRef.current = true;
      setFeedLoading(true);

      try {
        let added: Song[] = [];

        if (feedModeRef.current === 'random') {
          const batch = await client.getRandomSongs(FEED_BATCH_SIZE, signal);
          if (signal?.aborted) return;

          for (const song of batch) {
            if (!seenIdsRef.current.has(song.id)) {
              seenIdsRef.current.add(song.id);
              added.push(song);
            }
          }

          // Switch to sequential library drain once random sampling starts hitting mostly seen tracks.
          if (batch.length < FEED_BATCH_SIZE) {
            feedExhaustedRef.current = true;
            setFeedExhausted(true);
          } else if (added.length < Math.floor(FEED_BATCH_SIZE * 0.35)) {
            feedModeRef.current = 'drain';
          }
        }

        // In drain mode (or if random batch yielded nothing new), pull remaining unseen tracks sequentially.
        if (feedModeRef.current === 'drain' && !feedExhaustedRef.current && added.length === 0) {
          let guard = 0;
          while (added.length < FEED_BATCH_SIZE && guard < 12) {
            guard += 1;
            const page = await client.getAllSongsPage(
              drainOffsetRef.current,
              DRAIN_BATCH_SIZE,
              signal,
            );
            if (signal?.aborted) return;
            drainOffsetRef.current += page.length;

            for (const song of page) {
              if (!seenIdsRef.current.has(song.id)) {
                seenIdsRef.current.add(song.id);
                added.push(song);
              }
            }

            if (page.length < DRAIN_BATCH_SIZE) {
              feedExhaustedRef.current = true;
              setFeedExhausted(true);
              break;
            }
          }
        }

        if (added.length > 0) {
          setFeedSongs((prev) => {
            const nextList = [...prev, ...added];
            syncCache({ feedSongs: nextList });
            return nextList;
          });
        } else {
          syncCache({ feedExhausted: feedExhaustedRef.current });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Non-fatal: stop auto-looping on error until next scroll or reload.
      } finally {
        feedInflightRef.current = false;
        if (!signal?.aborted) setFeedLoading(false);
      }
    },
    [client, syncCache],
  );

  const loadHome = useCallback(
    async (signal?: AbortSignal) => {
      if (!client) return;
      setLoading(true);
      setError(null);
      try {
        const [newList, randList, initialFeed] = await Promise.all([
          client.getAlbumList2('newest', 12, 0, signal),
          client.getAlbumList2('random', 12, 0, signal),
          client.getRandomSongs(FEED_BATCH_SIZE, signal).catch(() => [] as Song[]),
        ]);
        if (signal?.aborted) return;

        const uniqueFeed: Song[] = [];
        const seen = new Set<string>();
        for (const song of initialFeed) {
          if (!seen.has(song.id)) {
            seen.add(song.id);
            uniqueFeed.push(song);
          }
        }
        seenIdsRef.current = seen;
        feedModeRef.current = 'random';
        drainOffsetRef.current = 0;
        const exhausted = initialFeed.length < FEED_BATCH_SIZE;
        feedExhaustedRef.current = exhausted;

        setNewest(newList);
        setRandomAlbums(randList);
        setFeedSongs(uniqueFeed);
        setFeedExhausted(exhausted);
        syncCache({
          newest: newList,
          randomAlbums: randList,
          feedSongs: uniqueFeed,
          feedMode: 'random',
          drainOffset: 0,
          feedExhausted: exhausted,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить библиотеку');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [client, syncCache],
  );

  useEffect(() => {
    if (!client) return;
    if (homeCache && homeCache.serverUrl === client.baseUrl && homeCache.newest.length > 0) {
      setNewest(homeCache.newest);
      setRandomAlbums(homeCache.randomAlbums);
      setFeedSongs(homeCache.feedSongs);
      setFeedExhausted(homeCache.feedExhausted);
      seenIdsRef.current = new Set(homeCache.feedSongs.map((s) => s.id));
      feedModeRef.current = homeCache.feedMode;
      drainOffsetRef.current = homeCache.drainOffset;
      feedExhaustedRef.current = homeCache.feedExhausted;
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadHome(controller.signal);
    return () => controller.abort();
  }, [client, loadHome]);

  // Auto-load next track batch when scrolling near the bottom of .app-main.
  useEffect(() => {
    const sentinel = feedSentinelRef.current;
    if (!sentinel || loading || feedExhausted || !client) return;

    const root = sentinel.closest('.app-main');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMoreFeed();
        }
      },
      {
        root,
        rootMargin: '420px 0px',
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [client, feedExhausted, feedSongs.length, loadMoreFeed, loading]);

  const refreshRandom = async () => {
    if (!client) return;
    setShufflingRandom(true);
    try {
      const randList = await client.getAlbumList2('random', 12, 0);
      setRandomAlbums(randList);
      syncCache({ randomAlbums: randList });
    } finally {
      setShufflingRandom(false);
    }
  };

  if (loading) {
    return (
      <div className="enter">
        <div className="section-header">
          <h1 className="page-title">Главная</h1>
        </div>
        <div className="album-grid">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="album-tile">
              <div className="skeleton" style={{ aspectRatio: '1 / 1', marginBottom: 10 }} />
              <div className="skeleton" style={{ height: 14, width: '78%', marginBottom: 6 }} />
              <div className="skeleton" style={{ height: 12, width: '50%' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="enter">
        <ViviState
          mood="annoyed"
          title="Не удалось загрузить главную"
          description={error}
          action={
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn-outline" onClick={() => void loadHome()}>
                Повторить
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => navigate({ view: 'settings' })}
              >
                Открыть настройки
              </button>
            </div>
          }
        />
      </div>
    );
  }

  if (newest.length === 0 && randomAlbums.length === 0 && feedSongs.length === 0) {
    return (
      <div className="enter">
        <ViviState
          mood="sleep"
          title="Библиотека пока пуста"
          description="На сервере Navidrome не найдено альбомов"
        />
      </div>
    );
  }

  return (
    <div className="enter">
      <WaveLauncher />

      <section className="section-block">
        <div className="section-header">
          {sidecarAvailable === false ? (
            <h1 className="page-title">Недавно добавленные</h1>
          ) : (
            <h2 className="h2">Недавно добавленные</h2>
          )}
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={() => navigate({ view: 'albums' })}
          >
            <span>Все альбомы</span>
            <Icon name="chevron-right" size={15} />
          </button>
        </div>
        <AlbumGrid albums={newest} highlightFirst />
      </section>

      <section className="section-block">
        <div className="section-header">
          <h2 className="h2">Случайные альбомы</h2>
          <button
            type="button"
            className="btn-outline btn-sm"
            disabled={shufflingRandom}
            onClick={() => void refreshRandom()}
          >
            <Icon name="refresh" size={15} />
            <span>{shufflingRandom ? 'Обновление...' : 'Обновить'}</span>
          </button>
        </div>
        <AlbumGrid albums={randomAlbums} />
      </section>

      {feedSongs.length > 0 && (
        <section className="section-block">
          <div className="section-header">
            <h2 className="h2">Лента треков</h2>
            <span className="meta tnum" style={{ fontSize: 13 }}>
              {feedSongs.length}
            </span>
          </div>
          <TrackGrid songs={feedSongs} />
          <div ref={feedSentinelRef} className="feed-sentinel" aria-hidden="true" />
          {feedLoading && (
            <div className="feed-loading-row">
              <span className="spinner" aria-hidden="true" />
              <span className="meta" style={{ fontSize: 13 }}>
                Подгрузка треков...
              </span>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
