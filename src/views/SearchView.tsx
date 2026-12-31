import React, { useEffect, useState } from 'react';
import type { Search3Result } from '../api/subsonic';
import { AlbumGrid } from '../components/AlbumGrid';
import { Icon } from '../components/Icon';
import { TrackList } from '../components/TrackList';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { pluralizeRu } from '../utils/format';

interface SearchViewProps {
  initialQuery?: string;
}

export const SearchView: React.FC<SearchViewProps> = ({ initialQuery = '' }) => {
  const { client, navigate } = useApp();
  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState<Search3Result>({ artist: [], album: [], song: [] });
  const [loading, setLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    if (!client) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResult({ artist: [], album: [], song: [] });
      setSearchedQuery('');
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      client
        .search3(trimmed, { songCount: 30, albumCount: 16, artistCount: 12 }, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setResult(res);
            setSearchedQuery(trimmed);
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setError(err instanceof Error ? err.message : 'Ошибка поиска');
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [client, query]);

  const hasResults =
    result.song.length > 0 || result.album.length > 0 || result.artist.length > 0;

  return (
    <div className="enter">
      <div className="section-header">
        <h1 className="page-title">Поиск</h1>
      </div>

      <div className="field-wrap" style={{ maxWidth: 520, marginBottom: 24 }}>
        <Icon name="search" size={16} />
        <input
          className="field"
          type="search"
          autoFocus
          placeholder="Треки, альбомы, артисты..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 0' }}>
          <span className="spinner" aria-hidden="true" />
          <span className="meta">Поиск по библиотеке...</span>
        </div>
      )}

      {error && (
        <ViviState mood="annoyed" title="Не удалось выполнить поиск" description={error} />
      )}

      {!loading && !error && !query.trim() && (
        <ViviState
          mood="idle"
          title="Введите запрос"
          description="Ищет одновременно по трекам, альбомам и артистам"
        />
      )}

      {!loading && !error && searchedQuery && !hasResults && (
        <ViviState
          mood="sleep"
          title="Ничего не найдено"
          description={`По запросу «${searchedQuery}» нет совпадений`}
        />
      )}

      {!error && hasResults && (
        <div>
          {result.song.length > 0 && (
            <section className="section-block">
              <div className="section-header">
                <h2 className="h2">Треки</h2>
                <span className="meta tnum">{result.song.length}</span>
              </div>
              <TrackList songs={result.song} showCover showAlbum />
            </section>
          )}

          {result.album.length > 0 && (
            <section className="section-block">
              <div className="section-header">
                <h2 className="h2">Альбомы</h2>
                <span className="meta tnum">{result.album.length}</span>
              </div>
              <AlbumGrid albums={result.album} />
            </section>
          )}

          {result.artist.length > 0 && (
            <section className="section-block">
              <div className="section-header">
                <h2 className="h2">Артисты</h2>
                <span className="meta tnum">{result.artist.length}</span>
              </div>
              <div className="artist-grid">
                {result.artist.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    className="artist-row-btn"
                    onClick={() => navigate({ view: 'artist', id: artist.id })}
                  >
                    <span style={{ fontWeight: 500 }}>{artist.name}</span>
                    {artist.albumCount != null && (
                      <span className="meta tnum" style={{ fontSize: 12 }}>
                        {pluralizeRu(artist.albumCount, 'альбом', 'альбома', 'альбомов')}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
