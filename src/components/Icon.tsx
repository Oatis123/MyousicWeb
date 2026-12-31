import React from 'react';

export type OatisIconName =
  | 'home'
  | 'menu'
  | 'list'
  | 'grid'
  | 'arrow-right'
  | 'arrow-down'
  | 'arrow-left'
  | 'arrow-up'
  | 'chevron-right'
  | 'chevron-down'
  | 'chevron-left'
  | 'chevron-up'
  | 'more'
  | 'search'
  | 'filter'
  | 'sort'
  | 'plus'
  | 'minus'
  | 'close'
  | 'check'
  | 'edit'
  | 'copy'
  | 'trash'
  | 'refresh'
  | 'pin'
  | 'download'
  | 'upload'
  | 'link'
  | 'note'
  | 'image'
  | 'chart'
  | 'lock'
  | 'unlock'
  | 'eye'
  | 'star'
  | 'heart'
  | 'warn'
  | 'info'
  | 'error'
  | 'clock'
  | 'user'
  | 'gear'
  | 'play'
  | 'pause'
  | 'stop'
  | 'volume'
  | 'mute'
  | 'headphones'
  | 'wave'
  | 'server'
  | 'sun'
  | 'sleep'
  | 'prev'
  | 'next'
  | 'shuffle'
  | 'repeat'
  | 'repeat-one'
  | 'eye-off'
  | 'expand'
  | 'minimize'
  | 'win-min'
  | 'win-max'
  | 'win-restore'
  | 'win-close';

const MEDIA_SPRITE_ICONS = new Set<string>([
  'prev',
  'next',
  'shuffle',
  'repeat',
  'repeat-one',
  'eye-off',
  'expand',
  'minimize',
  'win-min',
  'win-max',
  'win-restore',
  'win-close',
]);

interface IconProps {
  name: OatisIconName;
  size?: number;
  filled?: boolean;
  className?: string;
}

export const Icon: React.FC<IconProps> = ({ name, size = 18, filled = false, className = '' }) => {
  const useMediaSprite = MEDIA_SPRITE_ICONS.has(name) || (name === 'heart' && filled);
  const symbolId = name === 'heart' && filled ? 'heart-filled' : name;
  const href = useMediaSprite ? `./oatis/media-icons.svg#${symbolId}` : `./oatis/icons.svg#${symbolId}`;

  return (
    <svg
      width={size}
      height={size}
      className={`icon ${className}`.trim()}
      aria-hidden="true"
    >
      <use href={href} />
    </svg>
  );
};
