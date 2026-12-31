import React, { useState } from 'react';
import { usePlayer, usePlayerTime } from '../context/PlayerContext';
import { formatDuration } from '../utils/format';

interface TrackTimelineProps {
  className: string;
}

export const TrackTimeline: React.FC<TrackTimelineProps> = React.memo(({ className }) => {
  const { currentSong, seek } = usePlayer();
  const { currentTime, duration } = usePlayerTime();
  const [draggingTime, setDraggingTime] = useState<number | null>(null);

  const effectiveTime = draggingTime ?? currentTime;
  const maxDuration = duration > 0 ? duration : currentSong?.duration ?? 0;
  const progressPct = maxDuration > 0 ? Math.min(100, (effectiveTime / maxDuration) * 100) : 0;
  const sliderStyle = { '--slider-progress': `${progressPct}%` } as React.CSSProperties;

  return (
    <div className={className}>
      <span className="player-time tnum">{formatDuration(effectiveTime)}</span>
      <div
        className={`range-wrap ${!currentSong || maxDuration <= 0 ? 'is-disabled' : ''}`}
        style={sliderStyle}
      >
        <div className="range-track" aria-hidden="true">
          <div className="range-fill" />
        </div>
        <input
          type="range"
          className="range-slider"
          aria-label="Позиция воспроизведения"
          aria-valuetext={`${formatDuration(effectiveTime)} из ${formatDuration(maxDuration)}`}
          min={0}
          max={maxDuration || 100}
          step={0.5}
          value={Math.min(effectiveTime, maxDuration || 100)}
          disabled={!currentSong || maxDuration <= 0}
          onInput={(e) => setDraggingTime(Number((e.target as HTMLInputElement).value))}
          onChange={(e) => {
            const val = Number(e.target.value);
            setDraggingTime(null);
            seek(val);
          }}
          onMouseUp={(e) => {
            if (draggingTime !== null) {
              seek(Number((e.target as HTMLInputElement).value));
              setDraggingTime(null);
            }
          }}
          onTouchEnd={(e) => {
            if (draggingTime !== null) {
              seek(Number((e.target as HTMLInputElement).value));
              setDraggingTime(null);
            }
          }}
        />
      </div>
      <span className="player-time end tnum">{formatDuration(maxDuration)}</span>
    </div>
  );
});

TrackTimeline.displayName = 'TrackTimeline';
