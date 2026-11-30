import React from 'react';

interface SvgProps {
  className?: string;
}

export const FilingCabinetSvg: React.FC<SvgProps> = ({ className = 'w-14 h-14' }) => (
  <svg
    viewBox="0 0 96 96"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Cabinet Outer Body */}
    <rect
      x="22"
      y="14"
      width="52"
      height="68"
      rx="5"
      fill="#1B4332"
      stroke="#232B28"
      strokeWidth="2.6"
    />

    {/* Top Drawer (Open slightly with folder tabs) */}
    <path d="M29 14V8H44L47 14" fill="#D9E6A5" stroke="#232B28" strokeWidth="2.2" strokeLinejoin="round" />
    <path d="M48 14V9H63L66 14" fill="#E8638B" stroke="#232B28" strokeWidth="2.2" strokeLinejoin="round" />

    <rect
      x="28"
      y="20"
      width="40"
      height="16"
      rx="2"
      fill="#F4EDE0"
      stroke="#232B28"
      strokeWidth="2.2"
    />
    <rect x="42" y="25" width="12" height="5" rx="1.5" fill="#E8C547" stroke="#232B28" strokeWidth="1.8" />

    {/* Middle Drawer */}
    <rect
      x="28"
      y="40"
      width="40"
      height="16"
      rx="2"
      fill="#F4EDE0"
      stroke="#232B28"
      strokeWidth="2.2"
    />
    <rect x="42" y="45" width="12" height="5" rx="1.5" fill="#1E7587" stroke="#232B28" strokeWidth="1.8" />

    {/* Bottom Drawer */}
    <rect
      x="28"
      y="60"
      width="40"
      height="16"
      rx="2"
      fill="#F4EDE0"
      stroke="#232B28"
      strokeWidth="2.2"
    />
    <rect x="42" y="65" width="12" height="5" rx="1.5" fill="#E8C547" stroke="#232B28" strokeWidth="1.8" />

    {/* Feet */}
    <rect x="26" y="82" width="8" height="4" rx="1" fill="#232B28" />
    <rect x="62" y="82" width="8" height="4" rx="1" fill="#232B28" />
  </svg>
);
