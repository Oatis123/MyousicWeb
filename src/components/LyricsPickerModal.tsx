import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LyricsCandidate } from '../api/sidecar';
import { useApp } from '../context/AppContext';
import { useSidecar } from '../context/SidecarContext';
import { formatDuration } from '../utils/format';
import { Icon } from './Icon';

type PickerTab = 'search' | 'manual';

const LRC_LINE_REGEX = /^\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/m;

export const LyricsPickerModal: React.FC = () => {
  const { pushToast } = useApp();
  const {
    sidecar,
    lyricsPickerTarget,
    closeLyricsPicker,
    getCachedLyrics,
    setCachedLyrics,
  } = useSidecar();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [tab, setTab] = useState<PickerTab>('search');
  const [artist, setArtist] = useState('');
  const [title, setTitle] = useState('');
  const [album, setAlbum] = useState('');
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [savingId, setSavingId] = useState<number | 'manual' | null>(null);
  const [manualText, setManualText] = useState('');

  const open = Boolean(lyricsPickerTarget);

  const runSearch = useCallback(
    async (params: { artist: string; title: string; album?: string; duration?: number }) => {
      if (!sidecar) return;
      const a = params.artist.trim();
      const t = params.title.trim();
      if (!a && !t) return;
      setSearching(true);
      setSearchError(null);
      setPreviewId(null);
      try {
        const list = await sidecar.searchLyrics({
          artist: a,
          title: t,
          album: params.album?.trim() || undefined,
          duration: params.duration,
        });
        setCandidates(list);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Ошибка поиска в LRCLIB');
        setCandidates([]);
      } finally {
        setSearching(false);
      }
    },
    [sidecar],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (lyricsPickerTarget) {
      setTab('search');
      setArtist(lyricsPickerTarget.artist ?? '');
      setTitle(lyricsPickerTarget.title ?? '');
      setAlbum(lyricsPickerTarget.album ?? '');
      setCandidates([]);
      setSearchError(null);
      setPreviewId(null);

      const existing = getCachedLyrics(lyricsPickerTarget.id);
      setManualText(existing?.synced_lyrics || existing?.plain_lyrics || '');

      if (!dialog.open) dialog.showModal();
      void runSearch({
        artist: lyricsPickerTarget.artist ?? '',
        title: lyricsPickerTarget.title ?? '',
        album: lyricsPickerTarget.album,
        duration: lyricsPickerTarget.duration,
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [getCachedLyrics, lyricsPickerTarget, runSearch]);

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void runSearch({
      artist,
      title,
      album,
      duration: lyricsPickerTarget?.duration,
    });
  };

  const handleBindCandidate = async (candidate: LyricsCandidate) => {
    if (!sidecar || !lyricsPickerTarget || savingId !== null) return;
    setSavingId(candidate.lrclib_id);
    try {
      const updated = await sidecar.saveLyrics(lyricsPickerTarget.id, {
        lrclib_id: candidate.lrclib_id,
      });
      setCachedLyrics(lyricsPickerTarget.id, updated);
      pushToast({ message: 'Текст сохранён на сервере', tone: 'ok' });
      closeLyricsPicker();
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось сохранить текст',
        tone: 'danger',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveManual = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!sidecar || !lyricsPickerTarget || savingId !== null) return;
    const trimmed = manualText.trim();
    if (!trimmed) return;

    setSavingId('manual');
    try {
      const isLrc = LRC_LINE_REGEX.test(trimmed);
      const updated = await sidecar.saveLyrics(
        lyricsPickerTarget.id,
        isLrc ? { synced_lyrics: trimmed } : { plain_lyrics: trimmed },
      );
      setCachedLyrics(lyricsPickerTarget.id, updated);
      pushToast({ message: 'Текст сохранён на сервере', tone: 'ok' });
      closeLyricsPicker();
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось сохранить текст',
        tone: 'danger',
      });
    } finally {
      setSavingId(null);
    }
  };

  const busy = savingId !== null;

  return (
    <dialog
      ref={dialogRef}
      className="modal sidecar-modal"
      aria-labelledby="lyrics-picker-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) closeLyricsPicker();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) closeLyricsPicker();
      }}
    >
      {open && lyricsPickerTarget && (
        <>
          <div className="pl-modal-header">
            <div style={{ minWidth: 0 }}>
              <h2 id="lyrics-picker-title" className="h3">
                Подбор текста
              </h2>
              <div className="meta modal-subtitle">
                {[lyricsPickerTarget.artist, lyricsPickerTarget.title].filter(Boolean).join(' — ')}
              </div>
            </div>
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label="Закрыть"
              disabled={busy}
              onClick={closeLyricsPicker}
            >
              <Icon name="close" size={16} />
            </button>
          </div>

          <div className="sidecar-modal-tabs">
            <div className="toggle" role="tablist" aria-label="Способ задания текста">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'search'}
                aria-pressed={tab === 'search'}
                onClick={() => setTab('search')}
              >
                Поиск LRCLIB
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'manual'}
                aria-pressed={tab === 'manual'}
                onClick={() => setTab('manual')}
              >
                Свой текст
              </button>
            </div>
          </div>

          {tab === 'search' ? (
            <div className="sidecar-modal-body">
              <form className="lyrics-search-form" onSubmit={handleSearchSubmit}>
                <input
                  className="field"
                  type="text"
                  placeholder="Артист"
                  aria-label="Артист"
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                />
                <input
                  className="field"
                  type="text"
                  placeholder="Название трека"
                  aria-label="Название трека"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={searching || (!artist.trim() && !title.trim())}
                >
                  {searching ? 'Поиск...' : 'Найти'}
                </button>
              </form>

              {searchError && (
                <div className="alert" role="alert">
                  <span className="status-dot danger" />
                  <span>{searchError}</span>
                </div>
              )}

              <div className="sidecar-candidate-list" role="list">
                {searching ? (
                  <div className="sidecar-loading-rows">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="skeleton" style={{ height: 54 }} />
                    ))}
                  </div>
                ) : candidates.length === 0 ? (
                  <div className="meta" style={{ padding: '18px 4px', fontSize: 13 }}>
                    Совпадений в LRCLIB не найдено. Попробуйте упростить название или перейдите во вкладку «Свой текст».
                  </div>
                ) : (
                  candidates.map((cand) => {
                    const expanded = previewId === cand.lrclib_id;
                    const previewSource = cand.synced_lyrics || cand.plain_lyrics || '';
                    return (
                      <div key={cand.lrclib_id} role="listitem" className="candidate-item">
                        <div className="candidate-row">
                          <div className="candidate-info">
                            <div className="candidate-title">
                              <span>{cand.track_name}</span>
                              {cand.has_synced ? (
                                <span className="badge candidate-badge-sync">С таймингами</span>
                              ) : cand.instrumental ? (
                                <span className="badge">Инструментал</span>
                              ) : (
                                <span className="badge">Обычный</span>
                              )}
                            </div>
                            <div className="candidate-meta">
                              <span>{cand.artist_name}</span>
                              {cand.album_name && <span>{cand.album_name}</span>}
                              {cand.duration != null && (
                                <span className="tnum">{formatDuration(cand.duration)}</span>
                              )}
                            </div>
                          </div>

                          <div className="candidate-actions">
                            {previewSource && (
                              <button
                                type="button"
                                className={`btn-ghost icon-btn btn-sm ${expanded ? 'player-toggle-active' : ''}`}
                                aria-label="Предпросмотр текста"
                                title="Предпросмотр"
                                onClick={() =>
                                  setPreviewId(expanded ? null : cand.lrclib_id)
                                }
                              >
                                <Icon name="eye" size={15} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-outline btn-sm"
                              disabled={busy}
                              onClick={() => void handleBindCandidate(cand)}
                            >
                              {savingId === cand.lrclib_id ? '...' : 'Выбрать'}
                            </button>
                          </div>
                        </div>

                        {expanded && previewSource && (
                          <pre className="candidate-preview">{previewSource.slice(0, 1400)}</pre>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <form className="sidecar-modal-body" onSubmit={(e) => void handleSaveManual(e)}>
              <div className="field-group">
                <label className="caption" htmlFor="manual-lyrics-input">
                  Текст песни или LRC с таймингами [мм:сс.сс]
                </label>
                <textarea
                  id="manual-lyrics-input"
                  className="field mono lyrics-textarea"
                  rows={12}
                  placeholder="[00:12.40] Первая строка..."
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                />
              </div>

              <div className="pl-modal-actions">
                <button
                  type="button"
                  className="btn-outline"
                  disabled={busy}
                  onClick={closeLyricsPicker}
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || !manualText.trim()}
                >
                  {savingId === 'manual' ? 'Сохранение...' : 'Сохранить текст'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </dialog>
  );
};
