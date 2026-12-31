import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';

export const WindowControls: React.FC = () => {
  const desktop = window.myousic;
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void desktop.window.isMaximized().then((value) => {
      if (active) setIsMaximized(value);
    });
    const unsubscribe = desktop.window.onMaximizedChange((value) => {
      setIsMaximized(value);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [desktop]);

  if (!desktop) return null;

  return (
    <div className="window-controls" role="group" aria-label="Управление окном">
      <button
        type="button"
        className="win-btn"
        aria-label="Свернуть окно"
        title="Свернуть"
        onClick={() => void desktop.window.minimize()}
      >
        <Icon name="win-min" size={14} />
      </button>
      <button
        type="button"
        className="win-btn"
        aria-label={isMaximized ? 'Восстановить размер окна' : 'Развернуть окно'}
        title={isMaximized ? 'Восстановить' : 'Развернуть'}
        onClick={() => void desktop.window.toggleMaximize()}
      >
        <Icon name={isMaximized ? 'win-restore' : 'win-max'} size={14} />
      </button>
      <button
        type="button"
        className="win-btn win-btn-close"
        aria-label="Закрыть окно"
        title="Закрыть"
        onClick={() => void desktop.window.close()}
      >
        <Icon name="win-close" size={14} />
      </button>
    </div>
  );
};
