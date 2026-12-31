import React, { useCallback, useEffect, useState } from 'react';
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

export const AlbumsView: React.FC = () => {
  const { client } = useApp();
  const [sortType, setSortType] = useState<AlbumListType>('newest');
  const [albums, setAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAlbums = useCallback(
    async (type: AlbumListType, offset: number, append: boolean, signal?: AbortSignal) => {
      if (!client) return;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }

      try {
        const list = await client.getAlbumList2(type, PAGE_SIZE, offset, signal);
        if (signal?.aborted) return;
        setAlbums((prev) => (append ? [...prev, ...list] : list));
        setHasMore(type !== 'random' && list.length === PAGE_SIZE);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить альбомы');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [client],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAlbums(sortType, 0, false, controller.signal);
    return () => controller.abort();
  }, [sortType, loadAlbums]);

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
          {hasMore && (
            <div style={{ marginTop: 20 }}>
              <button
                type="button"
                className="btn-outline"
                disabled={loadingMore}
                onClick={() => void loadAlbums(sortType, albums.length, true)}
              >
                {loadingMore ? 'Загрузка...' : 'Показать ещё'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
