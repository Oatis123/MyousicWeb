import React, { useEffect, useMemo, useState } from 'react';
import type { ArtistIndex } from '../api/subsonic';
import { Icon } from '../components/Icon';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { pluralizeRu } from '../utils/format';

export const ArtistsView: React.FC = () => {
  const { client, navigate } = useApp();
  const [indices, setIndices] = useState<ArtistIndex[]>([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    client
      .getArtists(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setIndices(res);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить артистов');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return indices;
    return indices
      .map((group) => ({
        ...group,
        artist: group.artist.filter((a) => a.name.toLowerCase().includes(q)),
      }))
      .filter((group) => group.artist.length > 0);
  }, [indices, filter]);

  const totalCount = useMemo(
    () => indices.reduce((acc, grp) => acc + grp.artist.length, 0),
    [indices],
  );

  const jumpToLetter = (letter: string) => {
    const el = document.getElementById(`artist-group-${letter}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (loading) {
    return (
      <div className="enter">
        <div className="section-header">
          <h1 className="page-title">Артисты</h1>
        </div>
        <div className="artist-grid">
          {Array.from({ length: 18 }).map((_, i) => (
            <div key={i} className="artist-row-btn">
              <div className="skeleton" style={{ height: 14, width: '65%' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="enter">
        <ViviState mood="annoyed" title="Ошибка загрузки артистов" description={error} />
      </div>
    );
  }

  return (
    <div className="enter">
      <div className="section-header">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <h1 className="page-title">Артисты</h1>
          <span className="meta tnum">{totalCount}</span>
        </div>

        <div className="field-wrap" style={{ width: '100%', maxWidth: 280 }}>
          <Icon name="filter" size={16} />
          <input
            className="field"
            type="search"
            placeholder="Фильтр по имени"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>

      {!filter && indices.length > 3 && (
        <nav className="artist-alpha-bar" aria-label="Алфавитный указатель">
          {indices.map((group) => (
            <button
              key={group.name}
              type="button"
              className="btn-outline btn-sm"
              style={{ minWidth: 30, padding: '0 6px' }}
              onClick={() => jumpToLetter(group.name)}
            >
              {group.name}
            </button>
          ))}
        </nav>
      )}

      {filtered.length === 0 ? (
        <ViviState
          mood="sleep"
          title="Артисты не найдены"
          description={filter ? `По фильтру «${filter}» нет совпадений` : undefined}
        />
      ) : (
        filtered.map((group) => (
          <section
            key={group.name}
            id={`artist-group-${group.name}`}
            className="artist-group"
          >
            <h2 className="artist-group-letter">{group.name}</h2>
            <div className="artist-grid">
              {group.artist.map((artist) => (
                <button
                  key={artist.id}
                  type="button"
                  className="artist-row-btn"
                  onClick={() => navigate({ view: 'artist', id: artist.id })}
                >
                  <span
                    style={{
                      fontWeight: 500,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {artist.name}
                  </span>
                  {artist.albumCount != null && (
                    <span className="meta tnum" style={{ fontSize: 12, flexShrink: 0 }}>
                      {pluralizeRu(artist.albumCount, 'альбом', 'альбома', 'альбомов')}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
};
