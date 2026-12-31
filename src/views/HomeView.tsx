import React, { useCallback, useEffect, useState } from 'react';
import type { Album } from '../api/subsonic';
import { AlbumGrid } from '../components/AlbumGrid';
import { Icon } from '../components/Icon';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';

export const HomeView: React.FC = () => {
  const { client, navigate } = useApp();
  const [newest, setNewest] = useState<Album[]>([]);
  const [randomAlbums, setRandomAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(true);
  const [shufflingRandom, setShufflingRandom] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHome = useCallback(
    async (signal?: AbortSignal) => {
      if (!client) return;
      setLoading(true);
      setError(null);
      try {
        const [newList, randList] = await Promise.all([
          client.getAlbumList2('newest', 12, 0, signal),
          client.getAlbumList2('random', 12, 0, signal),
        ]);
        if (!signal?.aborted) {
          setNewest(newList);
          setRandomAlbums(randList);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить библиотеку');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [client],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadHome(controller.signal);
    return () => controller.abort();
  }, [loadHome]);

  const refreshRandom = async () => {
    if (!client) return;
    setShufflingRandom(true);
    try {
      const randList = await client.getAlbumList2('random', 12, 0);
      setRandomAlbums(randList);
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

  if (newest.length === 0 && randomAlbums.length === 0) {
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
      <section className="section-block">
        <div className="section-header">
          <h1 className="page-title">Недавно добавленные</h1>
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
    </div>
  );
};
