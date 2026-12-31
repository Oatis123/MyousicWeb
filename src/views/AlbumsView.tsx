import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Album, AlbumListType } from '../api/subsonic';
import { AlbumGrid } from '../components/AlbumGrid';
import { Icon } from '../components/Icon';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';

const ALBUM_TABS: { id: AlbumListType; label: string }[] = [
  { id: 'newest', label: 'Новые' },
  { id: 'random', label: 'Случайные' },
  { id: 'frequent', label: 'Частые' },
  { id: 'recent', label: 'Недавние' },
  { id: 'alphabeticalByName', label: 'По названию' },
];

const PAGE_SIZE = 24;

interface AlbumsViewCache {
  serverUrl: string;
  sortType: AlbumListType;
  albums: Album[];
  hasMore: boolean;
}

let albumsViewCache: AlbumsViewCache | null = null;

export const AlbumsView: React.FC = () => {
  const { client } = useApp();
  const initialCache =
    client && albumsViewCache && albumsViewCache.serverUrl === client.baseUrl
      ? albumsViewCache
      : null;

  const [sortType, setSortType] = useState<AlbumListType>(initialCache?.sortType ?? 'newest');
  const [albums, setAlbums] = useState<Album[]>(initialCache?.albums ?? []);
  const [loading, setLoading] = useState(!initialCache);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(initialCache?.hasMore ?? true);
  const [error, setError] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const inflightRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set(initialCache?.albums.map((a) => a.id) ?? []));

  const loadAlbums = useCallback(
    async (type: AlbumListType, offset: number, append: boolean, signal?: AbortSignal) => {
      if (!client) return;
      if (append && inflightRef.current) return;
      inflightRef.current = true;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }

      try {
        const list = await client.getAlbumList2(type, PAGE_SIZE, offset, signal);
        if (signal?.aborted) return;

        let nextHasMore = list.length === PAGE_SIZE;
        let uniqueNew = list;
        if (append) {
          uniqueNew = list.filter((a) => !seenIdsRef.current.has(a.id));
          for (const a of uniqueNew) seenIdsRef.current.add(a.id);
          if (uniqueNew.length === 0) {
            nextHasMore = false;
          }
        } else {
          seenIdsRef.current = new Set(list.map((a) => a.id));
        }

        setAlbums((prev) => {
          const nextAlbums = append ? [...prev, ...uniqueNew] : list;
          albumsViewCache = {
            serverUrl: client.baseUrl,
            sortType: type,
            albums: nextAlbums,
            hasMore: nextHasMore,
          };
          return nextAlbums;
        });
        setHasMore(nextHasMore);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить альбомы');
      } finally {
        inflightRef.current = false;
        if (!signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [client],
  );

  useEffect(() => {
    if (
      client &&
      albumsViewCache &&
      albumsViewCache.serverUrl === client.baseUrl &&
      albumsViewCache.sortType === sortType &&
      albumsViewCache.albums.length > 0
    ) {
      seenIdsRef.current = new Set(albumsViewCache.albums.map((a) => a.id));
      setAlbums(albumsViewCache.albums);
      setHasMore(albumsViewCache.hasMore);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadAlbums(sortType, 0, false, controller.signal);
    return () => controller.abort();
  }, [client, sortType, loadAlbums]);

  // Automatic infinite scroll when approaching the bottom of .app-main.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || loading || !hasMore || !client) return;

    const root = sentinel.closest('.app-main');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadAlbums(sortType, albums.length, true);
        }
      },
      {
        root,
        rootMargin: '420px 0px',
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [albums.length, client, hasMore, loadAlbums, loading, sortType]);

  return (
    <div className="enter">
      <div className="section-header">
        <h1 className="page-title">Альбомы</h1>
        {sortType === 'random' && (
          <button
            type="button"
            className="btn-outline btn-sm"
            onClick={() => void loadAlbums('random', 0, false)}
          >
            <Icon name="refresh" size={15} />
            <span>Перемешать</span>
          </button>
        )}
      </div>

      <div className="tabs" role="tablist" aria-label="Сортировка альбомов" style={{ marginBottom: 20 }}>
        {ALBUM_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={sortType === tab.id}
            onClick={() => setSortType(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="album-grid">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="album-tile">
              <div className="skeleton" style={{ aspectRatio: '1 / 1', marginBottom: 10 }} />
              <div className="skeleton" style={{ height: 14, width: '75%', marginBottom: 6 }} />
              <div className="skeleton" style={{ height: 12, width: '48%' }} />
            </div>
          ))}
        </div>
      ) : error ? (
        <ViviState
          mood="annoyed"
          title="Ошибка загрузки альбомов"
          description={error}
          action={
            <button
              type="button"
              className="btn-outline"
              onClick={() => void loadAlbums(sortType, 0, false)}
            >
              Повторить
            </button>
          }
        />
      ) : albums.length === 0 ? (
        <ViviState mood="sleep" title="Альбомов нет" description="В этом разделе пока нет записей" />
      ) : (
        <>
          <AlbumGrid albums={albums} highlightFirst />
          <div ref={sentinelRef} className="feed-sentinel" aria-hidden="true" />
          {loadingMore && (
            <div className="feed-loading-row">
              <span className="spinner" aria-hidden="true" />
              <span className="meta" style={{ fontSize: 13 }}>
                Загрузка альбомов...
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
};
