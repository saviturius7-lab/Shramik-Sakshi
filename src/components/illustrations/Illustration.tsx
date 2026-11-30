import React from 'react';
import {
  MessengerBirdSvg,
  CottageSvg,
  ClipboardPencilSvg,
  CompassMapSvg,
  FilingCabinetSvg,
} from '../../assets/illustrations';

export type IllustrationName =
  | 'messenger-bird'
  | 'cottage'
  | 'clipboard-pencil'
  | 'compass-map'
  | 'filing-cabinet';

interface IllustrationProps {
  name: IllustrationName;
  className?: string;
  animated?: boolean;
  decorative?: boolean;
  label?: string;
}

export const Illustration: React.FC<IllustrationProps> = ({
  name,
  className = 'w-14 h-14 shrink-0',
  animated = false,
  decorative = true,
  label,
}) => {
  const renderSvg = () => {
    switch (name) {
      case 'messenger-bird':
        return <MessengerBirdSvg className="w-full h-full" animated={animated} />;
      case 'cottage':
        return <CottageSvg className="w-full h-full" />;
      case 'clipboard-pencil':
        return <ClipboardPencilSvg className="w-full h-full" />;
      case 'compass-map':
        return <CompassMapSvg className="w-full h-full" />;
      case 'filing-cabinet':
        return <FilingCabinetSvg className="w-full h-full" />;
    }
  };

  return (
    <span
      className={`inline-flex items-center justify-center select-none ${
        decorative ? 'illustration-decorative' : ''
      } ${className}`}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
    >
      {renderSvg()}
    </span>
  );
};

export default Illustration;
