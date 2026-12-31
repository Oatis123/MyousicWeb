import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LyricSnippetMatch } from '../api/sidecar';
import type { Search3Result } from '../api/subsonic';
import { AlbumGrid } from '../components/AlbumGrid';
import { Icon } from '../components/Icon';
import { TrackList } from '../components/TrackList';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { usePlayer, volumeToGain } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { formatDuration, pluralizeRu } from '../utils/format';

interface SearchViewProps {
  initialQuery?: string;
}

type SearchMode = 'library' | 'lyrics';

const SOURCE_LABELS: Record<string, string> = {
  local: 'Локально',
  deezer: 'Deezer',
  itunes: 'iTunes',
};

export const SearchView: React.FC<SearchViewProps> = ({ initialQuery = '' }) => {
  const { client, navigate, pushToast } = useApp();
  const { isPlaying, volume, muted, togglePlay, playTrack } = usePlayer();
  const { sidecar, sidecarAvailable, trackJob } = useSidecar();

  const [mode, setMode] = useState<SearchMode>('library');
  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState<Search3Result>({ artist: [], album: [], song: [] });
  const [loading, setLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Lyric snippet search state
  const [snippetQuery, setSnippetQuery] = useState('');
  const [snippetMatches, setSnippetMatches] = useState<LyricSnippetMatch[]>([]);
  const [snippetSearched, setSnippetSearched] = useState('');
  const [snippetLoading, setSnippetLoading] = useState(false);
  const [snippetError, setSnippetError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopPreview = useCallback(() => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.src = '';
    }
    setPreviewUrl(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, [stopPreview]);

  useEffect(() => {
    if (mode !== 'lyrics') {
      stopPreview();
    }
  }, [mode, stopPreview]);

  useEffect(() => {
    setQuery(initialQuery);
    if (initialQuery) {
      setMode('library');
    }
  }, [initialQuery]);

  // Library search3 (debounced)
  useEffect(() => {
    if (mode !== 'library' || !client) return;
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
  }, [client, mode, query]);

  const handleSnippetSearch = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = snippetQuery.trim();
    if (!sidecar || !trimmed || snippetLoading) return;
    stopPreview();
    setSnippetLoading(true);
    setSnippetError(null);
    try {
      const list = await sidecar.findTrackByLyrics(trimmed, 10);
      setSnippetMatches(list);
      setSnippetSearched(trimmed);
    } catch (err) {
      setSnippetError(err instanceof Error ? err.message : 'Не удалось найти трек по тексту');
      setSnippetMatches([]);
    } finally {
      setSnippetLoading(false);
    }
  };

  const handleTogglePreview = (url: string) => {
    if (previewUrl === url) {
      stopPreview();
      return;
    }
    if (isPlaying) {
      togglePlay();
    }
    let audio = previewAudioRef.current;
    if (!audio) {
      audio = new Audio();
      audio.addEventListener('ended', () => setPreviewUrl(null));
      audio.addEventListener('error', () => {
        setPreviewUrl(null);
        pushToast({ message: 'Не удалось воспроизвести превью', tone: 'warn' });
      });
      previewAudioRef.current = audio;
    }
    audio.pause();
    audio.src = url;
    audio.volume = muted ? 0 : volumeToGain(volume);
    audio.currentTime = 0;
    setPreviewUrl(url);
    void audio.play().catch(() => {
      setPreviewUrl(null);
    });
  };

  const handlePlayLibraryMatch = async (match: LyricSnippetMatch, key: string) => {
    if (!client || !match.song_id || busyKey) return;
    stopPreview();
    setBusyKey(key);
    try {
      const song = await client.getSong(match.song_id);
      playTrack(song);
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось открыть трек из библиотеки',
        tone: 'danger',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadMatch = async (match: LyricSnippetMatch, key: string) => {
    if (!sidecar || busyKey) return;
    setBusyKey(key);
    try {
      const job = await sidecar.queueDownload({
        input: match.download_query || `${match.artist} - ${match.title}`,
        source: 'auto',
        fetch_lyrics: true,
        skip_existing: true,
        trim_non_music: true,
      });
      trackJob(job);
      pushToast({ message: `В очереди загрузки: ${match.title}`, tone: 'ok' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось поставить загрузку в очередь',
        tone: 'danger',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const hasResults =
    result.song.length > 0 || result.album.length > 0 || result.artist.length > 0;

  return (
    <div className="enter">
      <div className="section-header">
        <h1 className="page-title">Поиск</h1>

        {sidecarAvailable !== false && (
          <div className="toggle" role="tablist" aria-label="Режим поиска">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'library'}
              aria-pressed={mode === 'library'}
              onClick={() => setMode('library')}
            >
              Библиотека
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'lyrics'}
              aria-pressed={mode === 'lyrics'}
              onClick={() => setMode('lyrics')}
            >
              По строчке текста
            </button>
          </div>
        )}
      </div>

      {mode === 'library' ? (
        <>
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
        </>
      ) : (
        <div className="sidecar-section-stack">
          <form className="snippet-search-form" onSubmit={(e) => void handleSnippetSearch(e)}>
            <div className="field-wrap" style={{ flex: 1 }}>
              <Icon name="search" size={16} />
              <input
                className="field"
                type="search"
                autoFocus
                placeholder="Введите строчку из песни..."
                aria-label="Поиск трека по строчке текста"
                value={snippetQuery}
                onChange={(e) => setSnippetQuery(e.target.value)}
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={snippetLoading || !snippetQuery.trim()}
            >
              {snippetLoading ? 'Поиск...' : 'Найти'}
            </button>
          </form>

          {snippetError && (
            <div className="alert" role="alert">
              <span className="status-dot danger" />
              <span>{snippetError}</span>
            </div>
          )}

          {snippetLoading ? (
            <div className="sidecar-loading-rows">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="skeleton" style={{ height: 64 }} />
              ))}
            </div>
          ) : !snippetSearched ? (
            <ViviState
              mood="idle"
              title="Поиск по тексту песни"
              description="Сначала проверяет локальные .lrc в библиотеке, затем ищет через Deezer и iTunes"
            />
          ) : snippetMatches.length === 0 ? (
            <ViviState
              mood="sleep"
              title="Совпадений не найдено"
              description={`По строчке «${snippetSearched}» ничего не нашлось`}
            />
          ) : (
            <div className="suspect-list" role="list">
              {snippetMatches.map((match, idx) => {
                const key = `${match.song_id ?? match.download_query}-${idx}`;
                const isPreviewing = Boolean(match.preview_url && previewUrl === match.preview_url);
                return (
                  <div key={key} role="listitem" className="suspect-row">
                    <div className="snippet-row-main">
                      <div className="snippet-cover">
                        {match.cover_url ? (
                          <img
                            className="cover-art"
                            src={match.cover_url}
                            alt={match.title}
                            loading="lazy"
                          />
                        ) : (
                          <div className="cover-art-fallback" aria-hidden="true">
                            <Icon name="headphones" size={18} />
                          </div>
                        )}
                      </div>

                      <div className="suspect-info">
                        <div className="candidate-title">
                          <span>{match.title}</span>
                          {match.in_library && (
                            <span className="badge candidate-badge-sync">В библиотеке</span>
                          )}
                          <span className="badge">
                            {SOURCE_LABELS[match.source] ?? match.source}
                          </span>
                        </div>
                        <div className="candidate-meta">
                          <span>{match.artist}</span>
                          {match.album && <span>{match.album}</span>}
                          {match.duration != null && (
                            <span className="tnum">{formatDuration(match.duration)}</span>
                          )}
                        </div>
                        {match.matched_line && (
                          <div className="snippet-matched-line">«{match.matched_line}»</div>
                        )}
                      </div>
                    </div>

                    <div className="suspect-actions">
                      {match.preview_url && (
                        <button
                          type="button"
                          className={`btn-ghost icon-btn btn-sm ${isPreviewing ? 'player-toggle-active' : ''}`}
                          aria-label={isPreviewing ? 'Остановить превью' : 'Слушать 30с превью'}
                          title={isPreviewing ? 'Остановить превью' : 'Превью (30 сек)'}
                          onClick={() => handleTogglePreview(match.preview_url!)}
                        >
                          <Icon name={isPreviewing ? 'stop' : 'play'} size={15} />
                        </button>
                      )}

                      {match.in_library && match.song_id ? (
                        <button
                          type="button"
                          className="btn-outline btn-sm"
                          disabled={busyKey === key}
                          onClick={() => void handlePlayLibraryMatch(match, key)}
                        >
                          <Icon name="play" size={14} />
                          <span>{busyKey === key ? '...' : 'Слушать'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-outline btn-sm"
                          disabled={busyKey === key}
                          onClick={() => void handleDownloadMatch(match, key)}
                        >
                          <Icon name="download" size={14} />
                          <span>{busyKey === key ? '...' : 'Скачать'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
