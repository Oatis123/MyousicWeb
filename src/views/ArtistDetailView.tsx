import React, { useEffect, useState } from 'react';
import type { Artist } from '../api/subsonic';
import { AlbumGrid } from '../components/AlbumGrid';
import { CoverArt } from '../components/CoverArt';
import { Icon } from '../components/Icon';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { pluralizeRu } from '../utils/format';

interface ArtistDetailViewProps {
  artistId: string;
}

export const ArtistDetailView: React.FC<ArtistDetailViewProps> = ({ artistId }) => {
  const { client, goBack } = useApp();
  const [artist, setArtist] = useState<Artist | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    client
      .getArtist(artistId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setArtist(res);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Не удалось загрузить артиста');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, artistId]);

  if (loading) {
    return (
      <div className="enter">
        <div className="detail-hero">
          <div className="skeleton detail-cover" />
          <div className="detail-info">
            <div className="skeleton" style={{ height: 28, width: 220 }} />
          </div>
        </div>
      </div>
    );
  }

  if (error || !artist) {
    return (
      <div className="enter">
        <ViviState
          mood="annoyed"
          title="Не удалось открыть артиста"
          description={error || 'Артист не найден'}
          action={
            <button type="button" className="btn-outline" onClick={goBack}>
              Назад
            </button>
          }
        />
      </div>
    );
  }

  const albums = artist.album ?? [];

  return (
    <div className="enter">
      <div style={{ marginBottom: 14 }}>
        <button type="button" className="btn-ghost btn-sm" onClick={goBack}>
          <Icon name="arrow-left" size={15} />
          <span>Назад</span>
        </button>
      </div>

      <header className="detail-hero">
        <div className="detail-cover">
          <CoverArt
            coverArtId={artist.coverArt || albums[0]?.coverArt}
            alt={artist.name}
            size={480}
            priority="high"
            lazy={false}
            iconSize={40}
          />
        </div>
        <div className="detail-info">
          <h1 className="page-title">{artist.name}</h1>
          <div className="detail-meta-row">
            <span className="tnum">
              {pluralizeRu(albums.length, 'альбом', 'альбома', 'альбомов')}
            </span>
          </div>
        </div>
      </header>

      {albums.length > 0 ? (
        <section>
          <h2 className="h2" style={{ marginBottom: 14 }}>Альбомы</h2>
          <AlbumGrid albums={albums} />
        </section>
      ) : (
        <ViviState mood="sleep" title="Альбомов нет" />
      )}
    </div>
  );
};
