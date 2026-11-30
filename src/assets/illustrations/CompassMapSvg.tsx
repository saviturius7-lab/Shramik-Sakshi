import React from 'react';

interface SvgProps {
  className?: string;
}

export const CompassMapSvg: React.FC<SvgProps> = ({ className = 'w-14 h-14' }) => (
  <svg
    viewBox="0 0 96 96"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Folded Survey Map */}
    <path
      d="M12 24L34 16L62 24L84 16V70L62 78L34 70L12 78V24Z"
      fill="#F4EDE0"
      stroke="#232B28"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />
    <path
      d="M34 16L62 24V78L34 70V16Z"
      fill="#D9E6A5"
      stroke="#232B28"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />

    {/* Survey Route Line */}
    <path
      d="M20 62C28 45 45 48 54 34"
      stroke="#1E7587"
      strokeWidth="2.5"
      strokeDasharray="4 4"
      strokeLinecap="round"
    />

    {/* Worksite Pin */}
    <path
      d="M54 22C48.5 22 44 26.5 44 32C44 39.5 54 48 54 48C54 48 64 39.5 64 32C64 26.5 59.5 22 54 22Z"
      fill="#E8638B"
      stroke="#232B28"
      strokeWidth="2.4"
    />
    <circle cx="54" cy="32" r="3.8" fill="#F4EDE0" stroke="#232B28" strokeWidth="2" />

    {/* Brass Compass Rose Badge */}
    <circle cx="70" cy="64" r="14" fill="#E8C547" stroke="#232B28" strokeWidth="2.5" />
    <circle cx="70" cy="64" r="9.5" fill="#FFFDF8" stroke="#232B28" strokeWidth="1.8" />
    <path d="M70 55L73 64L70 73L67 64Z" fill="#1B4332" stroke="#232B28" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M70 55L73 64H67L70 55Z" fill="#E8638B" stroke="#232B28" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);
