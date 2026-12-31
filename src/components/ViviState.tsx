import React, { useEffect, useRef } from 'react';

type ViviMood = 'idle' | 'listen' | 'talk' | 'think' | 'sleep' | 'annoyed' | 'happy' | 'glitch';

interface ViviInstance {
  destroy?: () => void;
  setState?: (state: ViviMood) => void;
}

declare global {
  interface Window {
    ViviCloud?: {
      create: (
        canvas: HTMLCanvasElement,
        opts: {
          size?: number;
          state?: ViviMood;
          theme?: string;
          transparent?: boolean;
          interactive?: boolean;
        },
      ) => ViviInstance;
    };
  }
}

interface ViviStateProps {
  mood?: ViviMood;
  size?: number;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const ViviState: React.FC<ViviStateProps> = ({
  mood = 'sleep',
  size = 84,
  title,
  description,
  action,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let instance: ViviInstance | undefined;

    const mount = () => {
      if (window.ViviCloud && canvasRef.current) {
        instance = window.ViviCloud.create(canvasRef.current, {
          size,
          state: mood,
          theme: 'auto',
          transparent: true,
          interactive: true,
        });
      }
    };

    if (window.ViviCloud) {
      mount();
    } else {
      const timer = window.setTimeout(mount, 120);
      return () => {
        window.clearTimeout(timer);
        instance?.destroy?.();
      };
    }

    return () => {
      instance?.destroy?.();
    };
  }, [mood, size]);

  return (
    <div className="empty-state" style={{ alignItems: 'flex-start', textAlign: 'left', padding: '28px 0' }}>
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        data-vivi={mood}
        data-vivi-size={size}
        data-vivi-transparent=""
        aria-hidden="true"
      />
      <h2 className="h3">{title}</h2>
      {description && <p className="meta" style={{ maxWidth: '52ch' }}>{description}</p>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
};
