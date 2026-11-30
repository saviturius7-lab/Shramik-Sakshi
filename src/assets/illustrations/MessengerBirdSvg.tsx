import React from 'react';

interface SvgProps {
  className?: string;
  animated?: boolean;
}

export const MessengerBirdSvg: React.FC<SvgProps> = ({ className = 'w-12 h-12', animated = false }) => (
  <svg
    viewBox="0 0 96 96"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Envelope / Dispatch Note */}
    <rect
      x="14"
      y="54"
      width="42"
      height="26"
      rx="4"
      fill="#F4EDE0"
      stroke="#232B28"
      strokeWidth="2.5"
    />
    <path
      d="M14 56L35 70L56 56"
      stroke="#232B28"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="35" cy="70" r="4" fill="#E8638B" stroke="#232B28" strokeWidth="2" />

    {/* Tail Feathers */}
    <path
      d="M28 42L12 34L17 44L10 49L26 48Z"
      fill="#1E7587"
      stroke="#232B28"
      strokeWidth="2.4"
      strokeLinejoin="round"
    />

    {/* Bird Body */}
    <ellipse
      cx="48"
      cy="44"
      rx="20"
      ry="15"
      fill="#E8638B"
      stroke="#232B28"
      strokeWidth="2.5"
    />

    {/* Breast Highlight */}
    <path
      d="M36 47C40 53 52 55 61 49C56 43 44 42 36 47Z"
      fill="#F4EDE0"
      stroke="#232B28"
      strokeWidth="2"
    />

    {/* Wing */}
    <g className={animated ? 'animate-bird-wing origin-[44px_38px]' : ''}>
      <path
        d="M37 40C40 24 55 20 61 29C56 38 46 43 37 40Z"
        fill="#D9E6A5"
        stroke="#232B28"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d="M43 34C48 31 53 30 56 31"
        stroke="#1B4332"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </g>

    {/* Head Cap & Eye */}
    <circle cx="64" cy="34" r="10" fill="#E8638B" stroke="#232B28" strokeWidth="2.5" />
    <circle cx="67" cy="32" r="2.3" fill="#232B28" />
    <circle cx="67.7" cy="31.3" r="0.8" fill="#FFFDF8" />

    {/* Beak */}
    <path
      d="M73 33L84 36L73 39Z"
      fill="#E8C547"
      stroke="#232B28"
      strokeWidth="2.3"
      strokeLinejoin="round"
    />

    {/* Dispatch Cap Ribbon */}
    <path
      d="M57 26C61 23 67 23 71 26"
      stroke="#1B4332"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
  </svg>
);
