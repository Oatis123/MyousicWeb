import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { Icon } from './Icon';

interface CoverArtProps {
  coverArtId?: string;
  alt: string;
  size?: number;
  priority?: 'high' | 'low' | 'normal';
  lazy?: boolean;
  iconSize?: number;
}

export const CoverArt: React.FC<CoverArtProps> = React.memo(({
  coverArtId,
  alt,
  size = 360,
  priority = 'normal',
  lazy = true,
  iconSize = 24,
}) => {
  const { client, coverVersion } = useApp();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const src =
    client && coverArtId
      ? client.getCoverArtUrl(coverArtId, size, coverVersion || undefined)
      : null;

  if (!src || failedSrc === src) {
    return (
      <div className="cover-art-fallback" aria-hidden="true">
        <Icon name="headphones" size={iconSize} />
      </div>
    );
  }

  const fetchPriorityProp =
    priority === 'high'
      ? { fetchPriority: 'high' as const }
      : priority === 'low'
        ? { fetchPriority: 'low' as const }
        : {};

  // Never combine fetchPriority="high" with loading="lazy" (Modern Web Guidance).
  const loadingProp = priority === 'high' || !lazy ? undefined : 'lazy';

  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading={loadingProp}
      decoding="async"
      className="cover-art"
      onError={() => setFailedSrc(src)}
      {...fetchPriorityProp}
    />
  );
});

CoverArt.displayName = 'CoverArt';
