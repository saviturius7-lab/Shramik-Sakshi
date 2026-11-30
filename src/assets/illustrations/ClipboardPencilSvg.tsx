import React from 'react';

interface SvgProps {
  className?: string;
}

export const ClipboardPencilSvg: React.FC<SvgProps> = ({ className = 'w-14 h-14' }) => (
  <svg
    viewBox="0 0 96 96"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Clipboard Board */}
    <rect
      x="18"
      y="18"
      width="50"
      height="66"
      rx="6"
      fill="#1E7587"
      stroke="#232B28"
      strokeWidth="2.5"
    />

    {/* Archival Vellum Sheet */}
    <rect
      x="24"
      y="25"
      width="38"
      height="52"
      rx="3"
      fill="#F4EDE0"
      stroke="#232B28"
      strokeWidth="2.2"
    />

    {/* Brass Clip */}
    <rect
      x="33"
      y="12"
      width="20"
      height="11"
      rx="3"
      fill="#E8C547"
      stroke="#232B28"
      strokeWidth="2.4"
    />
    <circle cx="43" cy="17.5" r="2" fill="#232B28" />

    {/* Ruled Ledger Lines & Checkmarks */}
    <path d="M29 37L32 40L37 34" stroke="#1B4332" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <line x1="41" y1="38" x2="57" y2="38" stroke="#232B28" strokeWidth="2.2" strokeLinecap="round" />

    <path d="M29 49L32 52L37 46" stroke="#1B4332" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <line x1="41" y1="50" x2="57" y2="50" stroke="#232B28" strokeWidth="2.2" strokeLinecap="round" />

    <rect x="29" y="59" width="7" height="7" rx="1.5" fill="#D9E6A5" stroke="#232B28" strokeWidth="2" />
    <line x1="41" y1="62.5" x2="54" y2="62.5" stroke="#232B28" strokeWidth="2.2" strokeLinecap="round" />

    {/* Pencil */}
    <g transform="rotate(-32 72 58)">
      <rect x="67" y="34" width="11" height="38" rx="2" fill="#E8638B" stroke="#232B28" strokeWidth="2.4" />
      <rect x="67" y="34" width="11" height="8" rx="1" fill="#E8C547" stroke="#232B28" strokeWidth="2.2" />
      <path d="M67 72L72.5 82L78 72H67Z" fill="#F4EDE0" stroke="#232B28" strokeWidth="2.2" strokeLinejoin="round" />
      <circle cx="72.5" cy="79.5" r="1.5" fill="#232B28" />
    </g>
  </svg>
);
