import React from 'react';
import { useApp } from '../context/AppContext';
import { Icon } from './Icon';

export const ToastStack: React.FC = () => {
  const { config, toasts, dismissToast } = useApp();

  if (toasts.length === 0) return null;

  return (
    <div className={`toast-stack ${config ? 'above-player' : ''}`} aria-live="polite">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`toast ${toast.tone !== 'default' ? toast.tone : ''}`}
        >
          <span>{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => {
                  toast.onAction?.();
                  dismissToast(toast.id);
                }}
              >
                {toast.actionLabel}
              </button>
              <button
                type="button"
                className="btn-ghost icon-btn btn-sm"
                aria-label="Закрыть уведомление"
                onClick={() => dismissToast(toast.id)}
              >
                <Icon name="close" size={14} />
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
};
