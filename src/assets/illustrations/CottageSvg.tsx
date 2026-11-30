import React from 'react';

interface SvgProps {
  className?: string;
}

export const CottageSvg: React.FC<SvgProps> = ({ className = 'w-16 h-16' }) => (
  <svg
    viewBox="0 0 96 96"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Meadow Mound */}
    <path
      d="M8 82C22 72 74 72 88 82H8Z"
      fill="#D9E6A5"
      stroke="#232B28"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />

    {/* Sun Crest */}
    <circle cx="74" cy="24" r="9" fill="#E8C547" stroke="#232B28" strokeWidth="2.3" />

    {/* Cottage Walls */}
    <rect
      x="22"
      y="42"
      width="52"
      height="36"
      rx="2"
      fill="#E8638B"
      stroke="#232B28"
      strokeWidth="2.5"
    />

    {/* Floor Divider */}
    <line x1="22" y1="59" x2="74" y2="59" stroke="#232B28" strokeWidth="2" />

    {/* Pitched Gable Roof (No Chimney) */}
    <path
      d="M15 43L48 18L81 43H15Z"
      fill="#1B4332"
      stroke="#232B28"
      strokeWidth="2.6"
      strokeLinejoin="round"
    />

    {/* Attic Dormer */}
    <rect
      x="42"
      y="27"
      width="12"
      height="11"
      fill="#F4EDE0"
      stroke="#232B28"
      strokeWidth="2.2"
    />
    <path d="M40 27L48 21L56 27H40Z" fill="#E8C547" stroke="#232B28" strokeWidth="2" strokeLinejoin="round" />

    {/* Windows */}
    <rect x="28" y="47" width="10" height="9" fill="#F4EDE0" stroke="#232B28" strokeWidth="2" />
    <rect x="58" y="47" width="10" height="9" fill="#F4EDE0" stroke="#232B28" strokeWidth="2" />
    <rect x="28" y="64" width="10" height="9" fill="#E8C547" stroke="#232B28" strokeWidth="2" />
    <rect x="58" y="64" width="10" height="9" fill="#E8C547" stroke="#232B28" strokeWidth="2" />

    {/* Entrance Door */}
    <rect x="43" y="62" width="10" height="16" fill="#1E7587" stroke="#232B28" strokeWidth="2.2" />
    <circle cx="50.5" cy="70" r="1.3" fill="#E8C547" />
  </svg>
);
