import React, { useEffect, useRef, useState } from 'react';
import type { DeleteTrackResponse, PatchTrackPayload, PatchTrackResponse } from '../api/sidecar';
import { useApp } from '../context/AppContext';
import { usePlayer } from '../context/PlayerContext';
import { useSidecar } from '../context/SidecarContext';
import { CoverArt } from './CoverArt';
import { Icon } from './Icon';

export interface EditableTrack {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  albumId?: string;
  albumArtist?: string;
  year?: number | string;
  coverArt?: string;
  path?: string;
}

interface EditTrackModalProps {
  track: EditableTrack | null;
  onClose: () => void;
  onSaved?: (res: PatchTrackResponse) => void;
  onDeleted?: (res: DeleteTrackResponse) => void;
}

function splitArtists(raw: string): string[] {
  return raw
    .split(/[;,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export const EditTrackModal: React.FC<EditTrackModalProps> = ({
  track,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const { client, pushToast, refreshPlaylists, bumpCoverVersion } = useApp();
  const { removeSongFromQueueById, updateSongMetadataInQueue } = usePlayer();
  const { sidecar, invalidateLyrics } = useSidecar();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState('');
  const [artistsText, setArtistsText] = useState('');
  const [album, setAlbum] = useState('');
  const [albumArtist, setAlbumArtist] = useState('');
  const [date, setDate] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [coverBase64, setCoverBase64] = useState<string | null>(null);
  const [coverFileName, setCoverFileName] = useState<string | null>(null);
  const [refetchCover, setRefetchCover] = useState(false);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (track) {
      setTitle(track.title ?? '');
      setArtistsText(track.artist ?? '');
      setAlbum(track.album ?? '');
      setAlbumArtist(track.albumArtist ?? '');
      setDate(track.year != null ? String(track.year) : '');
      setCoverUrl('');
      setCoverBase64(null);
      setCoverFileName(null);
      setRefetchCover(false);
      setConfirmDelete(false);
      setError(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [track]);

  const busy = saving || deleting;

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCoverBase64(reader.result);
        setCoverFileName(file.name);
        setCoverUrl('');
        setRefetchCover(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!sidecar || !track || busy) return;

    const payload: PatchTrackPayload = {};
    const trimmedTitle = title.trim();
    const trimmedArtists = artistsText.trim();
    const trimmedAlbum = album.trim();
    const trimmedAlbumArtist = albumArtist.trim();
    const trimmedDate = date.trim();

    if (trimmedTitle && trimmedTitle !== track.title) {
      payload.title = trimmedTitle;
    }
    if (trimmedArtists !== (track.artist ?? '').trim()) {
      const list = splitArtists(trimmedArtists);
      if (list.length > 0) {
        payload.artists = list;
        payload.artist = list.join('; ');
      }
    }
    if (trimmedAlbum !== (track.album ?? '').trim()) {
      payload.album = trimmedAlbum;
    }
    if (trimmedAlbumArtist !== (track.albumArtist ?? '').trim()) {
      payload.album_artist = trimmedAlbumArtist;
    }
    if (trimmedDate !== (track.year != null ? String(track.year) : '')) {
      payload.date = trimmedDate;
    }
    if (coverBase64) {
      payload.cover_base64 = coverBase64;
    } else if (coverUrl.trim()) {
      payload.cover_url = coverUrl.trim();
    } else if (refetchCover) {
      payload.refetch_cover = true;
    }

    if (Object.keys(payload).length === 0) {
      onClose();
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await sidecar.patchTrack(track.id, payload);
      void client?.startScan().catch(() => {});

      const parsedYear = Number(res.date);
      updateSongMetadataInQueue(track.id, {
        title: res.title,
        artist: res.artists.join(', ') || track.artist,
        album: res.album,
        year: Number.isFinite(parsedYear) && parsedYear > 0 ? parsedYear : undefined,
      });

      if (res.cover_updated) {
        const idsToBust = [track.id, track.coverArt, track.albumId].filter(
          (v): v is string => Boolean(v),
        );
        await window.myousic?.cache.invalidateCover(idsToBust).catch(() => {});
        bumpCoverVersion();
      }

      pushToast({
        message: res.cover_updated ? 'Теги и обложка обновлены' : 'Метаданные трека обновлены',
        tone: 'ok',
      });
      onSaved?.(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить изменения');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!sidecar || !track || busy) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await sidecar.deleteTrack(track.id);
      void window.myousic?.cache.invalidateTrack(track.id).catch(() => {});
      removeSongFromQueueById(track.id);
      invalidateLyrics(track.id);
      void client?.startScan().catch(() => {});
      if (res.updated_playlists.length > 0) {
        window.setTimeout(() => {
          void refreshPlaylists();
        }, 2000);
      }
      pushToast({ message: `Трек удалён: ${res.title || track.title}`, tone: 'default' });
      onDeleted?.(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить трек');
    } finally {
      setDeleting(false);
    }
  };

  const previewCoverSrc = coverBase64 || (coverUrl.trim() ? coverUrl.trim() : null);

  return (
    <dialog
      ref={dialogRef}
      className="modal sidecar-modal"
      aria-labelledby="edit-track-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busy) onClose();
      }}
    >
      {track && (
        <>
          <div className="pl-modal-header">
            <div style={{ minWidth: 0 }}>
              <h2 id="edit-track-title" className="h3">
                Редактирование трека
              </h2>
              {track.path && <div className="meta mono modal-subtitle">{track.path}</div>}
            </div>
            <button
              type="button"
              className="btn-ghost icon-btn btn-sm"
              aria-label="Закрыть"
              disabled={busy}
              onClick={onClose}
            >
              <Icon name="close" size={16} />
            </button>
          </div>

          <form className="sidecar-modal-body" onSubmit={(e) => void handleSave(e)}>
            <div className="edit-cover-block">
              <div className="edit-cover-preview">
                {previewCoverSrc ? (
                  <img className="cover-art" src={previewCoverSrc} alt={title || track.title} />
                ) : (
                  <CoverArt
                    coverArtId={track.coverArt}
                    alt={title || track.title}
                    size={256}
                    lazy={false}
                    iconSize={28}
                  />
                )}
              </div>

              <div className="edit-cover-controls">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                  />
                  <button
                    type="button"
                    className="btn-outline btn-sm"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Icon name="upload" size={14} />
                    <span>{coverFileName ? coverFileName : 'Загрузить обложку'}</span>
                  </button>
                  {coverBase64 && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => {
                        setCoverBase64(null);
                        setCoverFileName(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                    >
                      Сбросить
                    </button>
                  )}
                </div>

                <input
                  className="field mono"
                  type="url"
                  placeholder="Или ссылка на изображение (https://...)"
                  aria-label="Ссылка на обложку"
                  value={coverUrl}
                  onChange={(e) => {
                    setCoverUrl(e.target.value);
                    if (e.target.value.trim()) {
                      setCoverBase64(null);
                      setCoverFileName(null);
                      setRefetchCover(false);
                    }
                  }}
                />

                <label className="sidecar-check-label">
                  <input
                    type="checkbox"
                    className="check"
                    checked={refetchCover}
                    onChange={(e) => {
                      setRefetchCover(e.target.checked);
                      if (e.target.checked) {
                        setCoverUrl('');
                        setCoverBase64(null);
                        setCoverFileName(null);
                      }
                    }}
                  />
                  <span>Перезагрузить обложку автоматически</span>
                </label>
              </div>
            </div>

            <div className="field-group">
              <label className="caption" htmlFor="edit-track-name">
                Название
              </label>
              <input
                id="edit-track-name"
                className="field"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="settings-grid">
              <div className="field-group">
                <label className="caption" htmlFor="edit-track-artists">
                  Артисты (через «;» или «,»)
                </label>
                <input
                  id="edit-track-artists"
                  className="field"
                  type="text"
                  value={artistsText}
                  onChange={(e) => setArtistsText(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label className="caption" htmlFor="edit-track-album">
                  Альбом
                </label>
                <input
                  id="edit-track-album"
                  className="field"
                  type="text"
                  value={album}
                  onChange={(e) => setAlbum(e.target.value)}
                />
              </div>
            </div>

            <div className="settings-grid">
              <div className="field-group">
                <label className="caption" htmlFor="edit-track-album-artist">
                  Артист альбома
                </label>
                <input
                  id="edit-track-album-artist"
                  className="field"
                  type="text"
                  placeholder="Опционально"
                  value={albumArtist}
                  onChange={(e) => setAlbumArtist(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label className="caption" htmlFor="edit-track-date">
                  Год
                </label>
                <input
                  id="edit-track-date"
                  className="field tnum"
                  type="text"
                  placeholder="2024"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </div>

            {error && (
              <div className="alert" role="alert">
                <span className="status-dot danger" />
                <span>{error}</span>
              </div>
            )}

            <div className="edit-modal-footer">
              <div>
                {!confirmDelete ? (
                  <button
                    type="button"
                    className="btn-danger btn-sm"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Удалить трек
                  </button>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-danger-solid btn-sm"
                      disabled={busy}
                      onClick={() => void handleDelete()}
                    >
                      {deleting ? 'Удаление...' : 'Подтвердить'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Отмена
                    </button>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn-outline"
                  disabled={busy}
                  onClick={onClose}
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || !title.trim()}
                >
                  {saving ? 'Сохранение...' : 'Сохранить'}
                </button>
              </div>
            </div>
          </form>
        </>
      )}
    </dialog>
  );
};
