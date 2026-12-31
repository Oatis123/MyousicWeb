import React, { useCallback, useEffect, useState } from 'react';
import type { SuspectTrack } from '../api/sidecar';
import type { Song } from '../api/subsonic';
import { CoverArt } from '../components/CoverArt';
import { EditTrackModal, type EditableTrack } from '../components/EditTrackModal';
import { Icon } from '../components/Icon';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { useSidecar } from '../context/SidecarContext';
import { formatDuration } from '../utils/format';

type EditorTab = 'suspects' | 'search';

export const TrackEditorView: React.FC = () => {
  const { client, pushToast } = useApp();
  const {
    sidecar,
    sidecarAvailable,
    refreshHealth,
    trackJob,
    openReplaceModal,
    openLyricsPicker,
  } = useSidecar();

  const [tab, setTab] = useState<EditorTab>('suspects');
  const [editingTrack, setEditingTrack] = useState<EditableTrack | null>(null);

  // Suspects state
  const [suspects, setSuspects] = useState<SuspectTrack[]>([]);
  const [suspectsLoading, setSuspectsLoading] = useState(false);
  const [suspectsLoaded, setSuspectsLoaded] = useState(false);
  const [suspectsError, setSuspectsError] = useState<string | null>(null);
  const [autoReplacingId, setAutoReplacingId] = useState<string | null>(null);

  // Library track search state
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Song[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchTouched, setSearchTouched] = useState(false);

  const loadSuspects = useCallback(async () => {
    if (!sidecar) return;
    setSuspectsLoading(true);
    setSuspectsError(null);
    try {
      const list = await sidecar.getSuspectTracks(100);
      setSuspects(list);
      setSuspectsLoaded(true);
    } catch (err) {
      setSuspectsError(err instanceof Error ? err.message : 'Не удалось проверить библиотеку');
    } finally {
      setSuspectsLoading(false);
    }
  }, [sidecar]);

  useEffect(() => {
    if (tab === 'suspects' && !suspectsLoaded && sidecarAvailable === true) {
      void loadSuspects();
    }
  }, [loadSuspects, sidecarAvailable, suspectsLoaded, tab]);

  // Debounced search across Navidrome tracks for editing any track.
  useEffect(() => {
    if (tab !== 'search' || !client) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      setSearchTouched(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      setSearchTouched(true);
      client
        .search3(trimmed, { songCount: 40, albumCount: 0, artistCount: 0 }, controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setSearchResults(res.song);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setSearchResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [client, query, tab]);

  const handleAutoReplace = async (track: SuspectTrack) => {
    if (!sidecar || autoReplacingId) return;
    setAutoReplacingId(track.song_id);
    try {
      const job = await sidecar.replaceTrack(track.song_id, { auto: true, fetch_lyrics: false });
      trackJob(job);
      pushToast({ message: `Автозамена в очереди: ${track.title}`, tone: 'ok' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось запустить автозамену',
        tone: 'danger',
      });
    } finally {
      setAutoReplacingId(null);
    }
  };

  if (sidecarAvailable === false) {
    return (
      <div className="enter">
        <div className="section-header">
          <h1 className="page-title">Редактор</h1>
        </div>
        <ViviState
          mood="annoyed"
          size={88}
          title="Сервис редактирования не отвечает"
          description="Проверьте, запущен ли sidecar-сервис рядом с Navidrome по адресу /api"
          action={
            <button
              type="button"
              className="btn-outline"
              onClick={() => void refreshHealth()}
            >
              Проверить снова
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="enter">
      <div className="section-header">
        <div>
          <h1 className="page-title">Редактор</h1>
        </div>

        <div className="toggle" role="tablist" aria-label="Режимы редактора треков">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'suspects'}
            aria-pressed={tab === 'suspects'}
            onClick={() => setTab('suspects')}
          >
            Подозрительные
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'search'}
            aria-pressed={tab === 'search'}
            onClick={() => setTab('search')}
          >
            Поиск трека
          </button>
        </div>
      </div>

      {tab === 'suspects' && (
        <div className="sidecar-section-stack">
          <div className="sidecar-toolbar">
            <span className="meta" style={{ fontSize: 13 }}>
              Треки с признаками концертной записи, ремикса, клипа или ускоренной версии
            </span>
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label="Обновить список"
              title="Обновить список"
              disabled={suspectsLoading}
              onClick={() => void loadSuspects()}
            >
              <Icon name="refresh" size={16} />
            </button>
          </div>

          {suspectsError && (
            <div className="alert" role="alert">
              <span className="status-dot danger" />
              <span>{suspectsError}</span>
            </div>
          )}

          {suspectsLoading ? (
            <div className="sidecar-loading-rows">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="skeleton" style={{ height: 64 }} />
              ))}
            </div>
          ) : suspects.length === 0 ? (
            <ViviState
              mood="happy"
              size={84}
              title="Подозрительных треков нет"
              description="В библиотеке не найдено записей с пометками live, remix или music video"
            />
          ) : (
            <div className="suspect-list" role="list">
              {suspects.map((track) => (
                <div key={track.song_id} role="listitem" className="suspect-row">
                  <div className="suspect-info">
                    <div className="suspect-title-line">
                      <span className="suspect-title">{track.title}</span>
                      {track.duration != null && (
                        <span className="meta tnum" style={{ fontSize: 12 }}>
                          {formatDuration(track.duration)}
                        </span>
                      )}
                    </div>
                    <div className="meta" style={{ fontSize: 13 }}>
                      {[track.artist, track.album].filter(Boolean).join(' — ')}
                    </div>
                    <div className="suspect-path mono">{track.path}</div>
                    {track.reasons.length > 0 && (
                      <div className="candidate-flags">
                        {track.reasons.map((reason) => (
                          <span key={reason} className="flag-chip">
                            {reason}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="suspect-actions">
                    <button
                      type="button"
                      className="btn-ghost icon-btn btn-sm"
                      aria-label={`Редактировать метаданные: ${track.title}`}
                      title="Теги, обложка и удаление"
                      onClick={() =>
                        setEditingTrack({
                          id: track.song_id,
                          title: track.title,
                          artist: track.artist,
                          album: track.album ?? undefined,
                          path: track.path,
                        })
                      }
                    >
                      <Icon name="edit" size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-outline btn-sm"
                      disabled={autoReplacingId === track.song_id}
                      onClick={() => void handleAutoReplace(track)}
                    >
                      {autoReplacingId === track.song_id ? '...' : 'Автозамена'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      onClick={() =>
                        openReplaceModal({
                          id: track.song_id,
                          title: track.title,
                          artist: track.artist,
                          album: track.album ?? undefined,
                          duration: track.duration ?? undefined,
                        })
                      }
                    >
                      Подобрать
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'search' && (
        <div className="sidecar-section-stack">
          <div className="field-wrap">
            <Icon name="search" size={16} />
            <input
              className="field"
              type="search"
              placeholder="Найти трек по названию или артисту"
              aria-label="Поиск трека для редактирования"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {searching ? (
            <div className="sidecar-loading-rows">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="skeleton" style={{ height: 54 }} />
              ))}
            </div>
          ) : !searchTouched ? (
            <ViviState
              mood="idle"
              size={80}
              title="Выберите трек"
              description="Введите название или артиста, чтобы заменить аудио или подобрать текст песни"
            />
          ) : searchResults.length === 0 ? (
            <ViviState
              mood="sleep"
              size={80}
              title="Ничего не найдено"
              description="Попробуйте другой запрос"
            />
          ) : (
            <div className="suspect-list" role="list">
              {searchResults.map((song) => (
                <div key={song.id} role="listitem" className="suspect-row">
                  <div className="track-row-main" style={{ flex: 1 }}>
                    <div className="track-row-thumb">
                      <CoverArt
                        coverArtId={song.coverArt}
                        alt={song.album || song.title}
                        size={96}
                        iconSize={16}
                      />
                    </div>
                    <div className="suspect-info">
                      <div className="suspect-title-line">
                        <span className="suspect-title">{song.title}</span>
                        {song.duration != null && (
                          <span className="meta tnum" style={{ fontSize: 12 }}>
                            {formatDuration(song.duration)}
                          </span>
                        )}
                      </div>
                      <div className="meta" style={{ fontSize: 13 }}>
                        {[song.artist, song.album].filter(Boolean).join(' — ')}
                      </div>
                    </div>
                  </div>

                  <div className="suspect-actions">
                    <button
                      type="button"
                      className="btn-ghost icon-btn btn-sm"
                      aria-label={`Подобрать текст: ${song.title}`}
                      title="Текст песни"
                      onClick={() =>
                        openLyricsPicker({
                          id: song.id,
                          title: song.title,
                          artist: song.artist,
                          album: song.album,
                          duration: song.duration,
                          coverArt: song.coverArt,
                        })
                      }
                    >
                      <Icon name="note" size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-ghost icon-btn btn-sm"
                      aria-label={`Заменить аудио: ${song.title}`}
                      title="Заменить аудио"
                      onClick={() =>
                        openReplaceModal({
                          id: song.id,
                          title: song.title,
                          artist: song.artist,
                          album: song.album,
                          duration: song.duration,
                          coverArt: song.coverArt,
                        })
                      }
                    >
                      <Icon name="refresh" size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn-outline btn-sm"
                      onClick={() =>
                        setEditingTrack({
                          id: song.id,
                          title: song.title,
                          artist: song.artist,
                          album: song.album,
                          albumId: song.albumId,
                          year: song.year,
                          coverArt: song.coverArt,
                          path: song.path,
                        })
                      }
                    >
                      Редактировать
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <EditTrackModal
        track={editingTrack}
        onClose={() => setEditingTrack(null)}
        onSaved={(res) => {
          const joinedArtist = res.artists.join(', ');
          const parsedYear = Number(res.date);
          setSearchResults((prev) =>
            prev.map((song) =>
              song.id === res.song_id
                ? {
                    ...song,
                    title: res.title,
                    artist: joinedArtist || song.artist,
                    album: res.album,
                    year: Number.isFinite(parsedYear) && parsedYear > 0 ? parsedYear : song.year,
                  }
                : song,
            ),
          );
          setSuspects((prev) =>
            prev.map((item) =>
              item.song_id === res.song_id
                ? {
                    ...item,
                    title: res.title,
                    artist: joinedArtist || item.artist,
                    album: res.album,
                  }
                : item,
            ),
          );
        }}
        onDeleted={(res) => {
          setSearchResults((prev) => prev.filter((song) => song.id !== res.song_id));
          setSuspects((prev) => prev.filter((item) => item.song_id !== res.song_id));
        }}
      />
    </div>
  );
};
