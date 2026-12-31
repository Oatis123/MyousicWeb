import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { pluralizeRu } from '../utils/format';
import { Icon } from './Icon';

interface CreatePlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (playlistId: string) => void;
}

export const CreatePlaylistModal: React.FC<CreatePlaylistModalProps> = ({
  open,
  onClose,
  onCreated,
}) => {
  const { createPlaylist, pushToast } = useApp();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setName('');
      setComment('');
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const trimmedName = name.trim();

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!trimmedName || submitting) return;
    setSubmitting(true);
    try {
      const created = await createPlaylist(trimmedName, { comment: comment.trim() || undefined });
      onClose();
      if (created?.id) {
        onCreated?.(created.id);
      }
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось создать плейлист',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="modal pl-modal"
      aria-labelledby="create-pl-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!submitting) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !submitting) onClose();
      }}
    >
      <div className="pl-modal-header">
        <h2 id="create-pl-title" className="h3">
          Новый плейлист
        </h2>
        <button
          type="button"
          className="btn-ghost icon-btn btn-sm"
          aria-label="Закрыть"
          disabled={submitting}
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <form className="pl-modal-body" onSubmit={(e) => void handleSubmit(e)}>
        <div className="field-group">
          <label className="caption" htmlFor="new-pl-name">
            Название
          </label>
          <input
            id="new-pl-name"
            className="field"
            type="text"
            autoFocus
            placeholder="Например, Ночная дорога"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>

        <div className="field-group">
          <label className="caption" htmlFor="new-pl-comment">
            Описание
          </label>
          <input
            id="new-pl-comment"
            className="field"
            type="text"
            placeholder="Опционально"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </div>

        <div className="pl-modal-actions">
          <button
            type="button"
            className="btn-outline"
            disabled={submitting}
            onClick={onClose}
          >
            Отмена
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting || !trimmedName}
          >
            {submitting ? 'Создание...' : 'Создать'}
          </button>
        </div>
      </form>
    </dialog>
  );
};

export const AddToPlaylistModal: React.FC = () => {
  const {
    playlists,
    pinnedPlaylistIds,
    addToPlaylistSongs,
    closeAddToPlaylist,
    addSongsToPlaylist,
    createPlaylist,
    pushToast,
  } = useApp();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [newName, setNewName] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const open = Boolean(addToPlaylistSongs && addToPlaylistSongs.length > 0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setNewName('');
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const sortedPlaylists = useMemo(() => {
    const pinnedSet = new Set(pinnedPlaylistIds);
    return [...playlists].sort((a, b) => {
      const ap = pinnedSet.has(a.id) ? 0 : 1;
      const bp = pinnedSet.has(b.id) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return a.name.localeCompare(b.name, 'ru');
    });
  }, [playlists, pinnedPlaylistIds]);

  const handleSelectPlaylist = async (playlistId: string) => {
    if (!addToPlaylistSongs || busyId || creating) return;
    setBusyId(playlistId);
    try {
      await addSongsToPlaylist(playlistId, addToPlaylistSongs);
      closeAddToPlaylist();
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось добавить в плейлист',
        tone: 'danger',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAndAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || !addToPlaylistSongs || creating || busyId) return;
    setCreating(true);
    try {
      await createPlaylist(trimmed, {
        songIds: addToPlaylistSongs.map((s) => s.id),
      });
      closeAddToPlaylist();
    } catch (err) {
      pushToast({
        message: err instanceof Error ? err.message : 'Не удалось создать плейлист',
        tone: 'danger',
      });
    } finally {
      setCreating(false);
    }
  };

  const subtitle = addToPlaylistSongs
    ? addToPlaylistSongs.length === 1
      ? addToPlaylistSongs[0].title
      : pluralizeRu(addToPlaylistSongs.length, 'трек', 'трека', 'треков')
    : '';

  return (
    <dialog
      ref={dialogRef}
      className="modal pl-modal"
      aria-labelledby="add-pl-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busyId && !creating) closeAddToPlaylist();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !busyId && !creating) closeAddToPlaylist();
      }}
    >
      <div className="pl-modal-header">
        <div style={{ minWidth: 0 }}>
          <h2 id="add-pl-title" className="h3">
            Добавить в плейлист
          </h2>
          {subtitle && (
            <div
              className="meta"
              style={{
                fontSize: 12,
                marginTop: 2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {subtitle}
            </div>
          )}
        </div>
        <button
          type="button"
          className="btn-ghost icon-btn btn-sm"
          aria-label="Закрыть"
          disabled={Boolean(busyId) || creating}
          onClick={closeAddToPlaylist}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="pl-modal-list" role="list">
        {sortedPlaylists.length === 0 ? (
          <div className="meta" style={{ padding: '14px 16px', fontSize: 13 }}>
            Плейлистов пока нет — создайте новый ниже
          </div>
        ) : (
          sortedPlaylists.map((pl) => {
            const pinned = pinnedPlaylistIds.includes(pl.id);
            return (
              <button
                key={pl.id}
                type="button"
                role="listitem"
                className="pl-pick-row"
                disabled={Boolean(busyId) || creating}
                onClick={() => void handleSelectPlaylist(pl.id)}
              >
                <span className="pl-pick-left">
                  <Icon name={pinned ? 'pin' : 'list'} size={15} />
                  <span className="pl-pick-name">{pl.name}</span>
                </span>
                <span className="meta tnum" style={{ fontSize: 12, flexShrink: 0 }}>
                  {busyId === pl.id
                    ? '...'
                    : pluralizeRu(pl.songCount ?? 0, 'трек', 'трека', 'треков')}
                </span>
              </button>
            );
          })
        )}
      </div>

      <form className="pl-quick-create" onSubmit={(e) => void handleCreateAndAdd(e)}>
        <input
          className="field"
          type="text"
          placeholder="Новый плейлист"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={creating || Boolean(busyId) || !newName.trim()}
        >
          {creating ? '...' : 'Создать'}
        </button>
      </form>
    </dialog>
  );
};
