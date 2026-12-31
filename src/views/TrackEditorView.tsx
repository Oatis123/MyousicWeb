import React, { useCallback, useEffect, useState } from 'react';
import type { SuspectTrack } from '../api/sidecar';
import type { Song } from '../api/subsonic';
import { CoverArt } from '../components/CoverArt';
import { EditTrackModal, type EditableTrack } from '../components/EditTrackModal';
import { Icon } from '../components/Icon';
import { ViviState } from '../components/ViviState';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { formatDuration } from '../utils/format';

type EditorTab = 'suspects' | 'search';

export const TrackEditorView: React.FC = () => {
  const { client, pushToast } = useApp();
  const { currentSong, isPlaying, playTrack, togglePlay } = usePlayer();
  const {
    sidecar,
    sidecarAvailable,
    approvedEvent,
    refreshHealth,
    trackJob,
    notifyTrackApproved,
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
  const [includeApproved, setIncludeApproved] = useState(false);
  const [autoReplacingId, setAutoReplacingId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [loadingPlayId, setLoadingPlayId] = useState<string | null>(null);

  // Library track search state
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Song[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchTouched, setSearchTouched] = useState(false);

  const loadSuspects = useCallback(
    async (withApproved = includeApproved) => {
      if (!sidecar) return;
      setSuspectsLoading(true);
      setSuspectsError(null);
      try {
        const list = await sidecar.getSuspectTracks(100, withApproved);
        setSuspects(list);
        setSuspectsLoaded(true);
      } catch (err) {
        setSuspectsError(err instanceof Error ? err.message : 'Не удалось проверить библиотеку');
      } finally {
        setSuspectsLoading(false);
      }
    },
    [includeApproved, sidecar],
  );

  useEffect(() => {
    if (tab === 'suspects' && !suspectsLoaded && sidecarAvailable === true) {
      void loadSuspects(includeApproved);
    }
  }, [includeApproved, loadSuspects, sidecarAvailable, suspectsLoaded, tab]);

  // Immediately hide or mark suspect rows when a replacement auto-approves them (including from ReplaceTrackModal).
  useEffect(() => {
    if (!approvedEvent) return;
    const { songId } = approvedEvent;
    setSuspects((prev) => {
      if (!prev.some((item) => item.song_id === songId)) return prev;
      if (includeApproved) {
        return prev.map((item) =>
          item.song_id === songId ? { ...item, approved: true } : item,
        );
      }
      return prev.filter((item) => item.song_id !== songId);
    });
  }, [approvedEvent, includeApproved]);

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

  const handleToggleIncludeApproved = (checked: boolean) => {
    setIncludeApproved(checked);
    void loadSuspects(checked);
  };

  const handlePlayById = async (songId: string) => {
    if (currentSong?.id === songId) {
      togglePlay();
      return;
    }
    if (!client || loadingPlayId) return;
    setLoadingPlayId(songId);
    try {
      const song = await client.getSong(songId);
      playTrack(song);
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось загрузить трек для прослушивания',
        tone: 'danger',
      });
    } finally {
      setLoadingPlayId(null);
    }
  };

  const handlePlaySong = (song: Song) => {
    if (currentSong?.id === song.id) {
      togglePlay();
    } else {
      playTrack(song);
    }
  };

  const handleApprove = async (track: SuspectTrack) => {
    if (!sidecar || approvingId) return;
    setApprovingId(track.song_id);
    try {
      await sidecar.approveTrack(track.song_id);
      if (includeApproved) {
        setSuspects((prev) =>
          prev.map((item) =>
            item.song_id === track.song_id ? { ...item, approved: true } : item,
          ),
        );
      } else {
        setSuspects((prev) => prev.filter((item) => item.song_id !== track.song_id));
      }
      pushToast({
        message: `Подтверждён: ${track.title}`,
        tone: 'ok',
        durationMs: 4500,
        actionLabel: 'Отменить',
        onAction: () => {
          void sidecar
            .unapproveTrack(track.song_id)
            .then(() => loadSuspects(includeApproved))
            .catch(() => {});
        },
      });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось подтвердить трек',
        tone: 'danger',
      });
    } finally {
      setApprovingId(null);
    }
  };

  const handleUnapprove = async (track: SuspectTrack) => {
    if (!sidecar || approvingId) return;
    setApprovingId(track.song_id);
    try {
      await sidecar.unapproveTrack(track.song_id);
      setSuspects((prev) =>
        prev.map((item) =>
          item.song_id === track.song_id ? { ...item, approved: false } : item,
        ),
      );
      pushToast({ message: `Подтверждение снято: ${track.title}`, tone: 'default' });
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось снять подтверждение',
        tone: 'danger',
      });
    } finally {
      setApprovingId(null);
    }
  };

  const handleAutoReplace = async (track: SuspectTrack) => {
    if (!sidecar || autoReplacingId) return;
    setAutoReplacingId(track.song_id);
    try {
      const job = await sidecar.replaceTrack(track.song_id, {
        auto: true,
        fetch_lyrics: false,
        trim_non_music: true,
      });
      trackJob(job);
      notifyTrackApproved(track.song_id);
      void sidecar.approveTrack(track.song_id).catch(() => {});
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
            <div className="sidecar-toolbar-right">
              <label className="sidecar-check-label">
                <input
                  type="checkbox"
                  className="check"
                  checked={includeApproved}
                  onChange={(e) => handleToggleIncludeApproved(e.target.checked)}
                />
                <span>Показать подтверждённые</span>
              </label>
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                aria-label="Обновить список"
                title="Обновить список"
                disabled={suspectsLoading}
                onClick={() => void loadSuspects(includeApproved)}
              >
                <Icon name="refresh" size={16} />
              </button>
            </div>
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
              description="Все записи проверены или в библиотеке нет треков с пометками live, remix и клипов"
            />
          ) : (
            <div className="suspect-list" role="list">
              {suspects.map((track) => {
                const isActive = currentSong?.id === track.song_id;
                const isApproved = Boolean(track.approved);
                return (
                  <div
                    key={track.song_id}
                    role="listitem"
                    className={`suspect-row ${isActive ? 'is-active' : ''}`}
                  >
                    <div className="suspect-left">
                      <button
                        type="button"
                        className={`btn-ghost icon-btn btn-sm suspect-play-btn ${
                          isActive ? 'player-toggle-active' : ''
                        }`}
                        aria-label={
                          isActive && isPlaying
                            ? `Пауза: ${track.title}`
                            : `Прослушать: ${track.title}`
                        }
                        title={isActive && isPlaying ? 'Пауза' : 'Прослушать трек'}
                        disabled={loadingPlayId === track.song_id}
                        onClick={() => void handlePlayById(track.song_id)}
                      >
                        {loadingPlayId === track.song_id ? (
                          <span className="spinner" style={{ width: 14, height: 14 }} aria-hidden="true" />
                        ) : (
                          <Icon name={isActive && isPlaying ? 'pause' : 'play'} size={15} />
                        )}
                      </button>

                      <div className="suspect-info">
                        <div className="suspect-title-line">
                          <span className="suspect-title">{track.title}</span>
                          {isApproved && (
                            <span className="badge suspect-badge-approved">Подтверждён</span>
                          )}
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
                    </div>

                    <div className="suspect-actions">
                      {isApproved ? (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          disabled={approvingId === track.song_id}
                          onClick={() => void handleUnapprove(track)}
                        >
                          {approvingId === track.song_id ? '...' : 'Снять'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost icon-btn btn-sm suspect-approve-btn"
                          aria-label={`Подтвердить трек: ${track.title}`}
                          title="Нормальный трек (скрыть из списка)"
                          disabled={approvingId === track.song_id}
                          onClick={() => void handleApprove(track)}
                        >
                          <Icon name="check" size={16} />
                        </button>
                      )}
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
                );
              })}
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
              description="Введите название или артиста, чтобы отредактировать теги, обложку, текст или заменить аудио"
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
              {searchResults.map((song) => {
                const isActive = currentSong?.id === song.id;
                return (
                  <div
                    key={song.id}
                    role="listitem"
                    className={`suspect-row ${isActive ? 'is-active' : ''}`}
                  >
                    <div className="suspect-left">
                      <button
                        type="button"
                        className={`btn-ghost icon-btn btn-sm suspect-play-btn ${
                          isActive ? 'player-toggle-active' : ''
                        }`}
                        aria-label={
                          isActive && isPlaying
                            ? `Пауза: ${song.title}`
                            : `Прослушать: ${song.title}`
                        }
                        title={isActive && isPlaying ? 'Пауза' : 'Прослушать трек'}
                        onClick={() => handlePlaySong(song)}
                      >
                        <Icon name={isActive && isPlaying ? 'pause' : 'play'} size={15} />
                      </button>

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
                );
              })}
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
