import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { TrackCandidate } from '../api/sidecar';
import { useApp } from '../context/AppContext';
import { useSidecar } from '../context/SidecarContext';
import { formatDuration } from '../utils/format';
import { Icon } from './Icon';

const FLAG_LABELS: Record<string, string> = {
  live: 'Live',
  concert: 'Концерт',
  remix: 'Ремикс',
  cover: 'Кавер',
  music_video: 'Клип',
  mv: 'Клип',
  sped_up: 'Ускоренная',
  slowed: 'Замедленная',
  duration_mismatch: 'Другая длительность',
  acoustic: 'Акустика',
};

function formatFlag(flag: string): string {
  return FLAG_LABELS[flag.toLowerCase()] ?? flag;
}

export const ReplaceTrackModal: React.FC = () => {
  const { pushToast } = useApp();
  const { sidecar, replaceModalTarget, closeReplaceModal, trackJob, notifyTrackApproved } =
    useSidecar();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [query, setQuery] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [fetchLyrics, setFetchLyrics] = useState(false);
  const [trimNonMusic, setTrimNonMusic] = useState(true);
  const [candidates, setCandidates] = useState<TrackCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);

  const open = Boolean(replaceModalTarget);

  const loadCandidates = useCallback(
    async (songId: string, customQuery?: string) => {
      if (!sidecar) return;
      setLoading(true);
      setError(null);
      try {
        const list = await sidecar.searchTrackCandidates(songId, {
          query: customQuery?.trim() ? customQuery.trim() : null,
          limit: 6,
        });
        setCandidates(list);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось найти варианты на YouTube Music');
        setCandidates([]);
      } finally {
        setLoading(false);
      }
    },
    [sidecar],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (replaceModalTarget) {
      setQuery('');
      setCustomUrl('');
      setFetchLyrics(false);
      setTrimNonMusic(true);
      setCandidates([]);
      setError(null);
      setSubmittingKey(null);
      if (!dialog.open) dialog.showModal();
      void loadCandidates(replaceModalTarget.id);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [loadCandidates, replaceModalTarget]);

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!replaceModalTarget) return;
    void loadCandidates(replaceModalTarget.id, query);
  };

  const queueReplace = async (
    key: string,
    payload: { url?: string | null; query?: string | null; auto?: boolean },
  ) => {
    if (!sidecar || !replaceModalTarget || submittingKey !== null) return;
    setSubmittingKey(key);
    try {
      const job = await sidecar.replaceTrack(replaceModalTarget.id, {
        ...payload,
        fetch_lyrics: fetchLyrics,
        trim_non_music: trimNonMusic,
      });
      trackJob(job);
      // Immediately auto-approve the suspect track so it clears from the list without waiting for download completion.
      notifyTrackApproved(replaceModalTarget.id);
      void sidecar.approveTrack(replaceModalTarget.id).catch(() => {});
      pushToast({
        message: `Замена трека добавлена в очередь: ${replaceModalTarget.title}`,
        tone: 'ok',
      });
      closeReplaceModal();
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось запустить замену трека',
        tone: 'danger',
      });
    } finally {
      setSubmittingKey(null);
    }
  };

  const busy = submittingKey !== null;

  return (
    <dialog
      ref={dialogRef}
      className="modal sidecar-modal"
      aria-labelledby="replace-track-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) closeReplaceModal();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) closeReplaceModal();
      }}
    >
      {open && replaceModalTarget && (
        <>
          <div className="pl-modal-header">
            <div style={{ minWidth: 0 }}>
              <h2 id="replace-track-title" className="h3">
                Замена аудио
              </h2>
              <div className="meta modal-subtitle">
                {[replaceModalTarget.artist, replaceModalTarget.title].filter(Boolean).join(' — ')}
                {replaceModalTarget.duration
                  ? ` (${formatDuration(replaceModalTarget.duration)})`
                  : ''}
              </div>
            </div>
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label="Закрыть"
              disabled={busy}
              onClick={closeReplaceModal}
            >
              <Icon name="close" size={16} />
            </button>
          </div>

          <div className="sidecar-modal-body">
            <form className="replace-search-row" onSubmit={handleSearch}>
              <input
                className="field"
                type="text"
                placeholder="Свой поисковый запрос (опционально)"
                aria-label="Поисковый запрос YouTube Music"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                type="submit"
                className="btn-outline btn-sm"
                disabled={loading || busy}
              >
                {loading ? 'Поиск...' : 'Найти'}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() =>
                  void queueReplace('auto', {
                    auto: true,
                    query: query.trim() || null,
                  })
                }
              >
                {submittingKey === 'auto' ? '...' : 'Автозамена'}
              </button>
            </form>

            {error && (
              <div className="alert" role="alert">
                <span className="status-dot danger" />
                <span>{error}</span>
              </div>
            )}

            <div className="sidecar-candidate-list" role="list">
              {loading ? (
                <div className="sidecar-loading-rows">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="skeleton" style={{ height: 60 }} />
                  ))}
                </div>
              ) : candidates.length === 0 ? (
                <div className="meta" style={{ padding: '16px 4px', fontSize: 13 }}>
                  Варианты не найдены. Уточните запрос выше или вставьте прямую ссылку YouTube ниже.
                </div>
              ) : (
                candidates.map((cand) => (
                  <div key={cand.video_id} role="listitem" className="candidate-item">
                    <div className="candidate-row">
                      {cand.thumbnail && (
                        <img
                          className="candidate-thumb"
                          src={cand.thumbnail}
                          alt=""
                          loading="lazy"
                        />
                      )}
                      <div className="candidate-info">
                        <div className="candidate-title">
                          <span>{cand.title}</span>
                          {cand.is_topic && (
                            <span className="badge candidate-badge-sync">Topic</span>
                          )}
                        </div>
                        <div className="candidate-meta">
                          <span>{cand.channel}</span>
                          {cand.duration != null && (
                            <span className="tnum">{formatDuration(cand.duration)}</span>
                          )}
                        </div>
                        {cand.flags.length > 0 && (
                          <div className="candidate-flags">
                            {cand.flags.map((flag) => (
                              <span key={flag} className="flag-chip">
                                {formatFlag(flag)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="candidate-actions">
                        <button
                          type="button"
                          className="btn-outline btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void queueReplace(cand.video_id, {
                              url: cand.url,
                              auto: false,
                            })
                          }
                        >
                          {submittingKey === cand.video_id ? '...' : 'Заменить'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              className="replace-url-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (!customUrl.trim()) return;
                void queueReplace('url', { url: customUrl.trim(), auto: false });
              }}
            >
              <input
                className="field mono"
                type="url"
                placeholder="Или вставьте ссылку YouTube (https://www.youtube.com/watch?v=...)"
                aria-label="Ссылка YouTube для замены"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
              />
              <button
                type="submit"
                className="btn-outline btn-sm"
                disabled={busy || !customUrl.trim()}
              >
                {submittingKey === 'url' ? '...' : 'По ссылке'}
              </button>
            </form>

            <div className="sidecar-check-row">
              <label className="sidecar-check-label">
                <input
                  type="checkbox"
                  className="check"
                  checked={trimNonMusic}
                  onChange={(e) => setTrimNonMusic(e.target.checked)}
                />
                <span>Вырезать не-музыку (SponsorBlock)</span>
              </label>
              <label className="sidecar-check-label">
                <input
                  type="checkbox"
                  className="check"
                  checked={fetchLyrics}
                  onChange={(e) => setFetchLyrics(e.target.checked)}
                />
                <span>Перезагрузить текст песни (.lrc)</span>
              </label>
            </div>
          </div>
        </>
      )}
    </dialog>
  );
};
