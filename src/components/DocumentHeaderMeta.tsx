import React from 'react';

interface DocumentHeaderMetaProps {
  recordNo: string;
  issued: string;
  status: string;
  reference: string;
  accentTone?: 'green' | 'teal' | 'brass' | 'blue' | 'pink';
}

const TONE_MAP: Record<NonNullable<DocumentHeaderMetaProps['accentTone']>, string> = {
  green: 'text-[#1B4332]',
  teal: 'text-[#1E7587]',
  brass: 'text-[#826020]',
  blue: 'text-[#172B63]',
  pink: 'text-[#C73A62]',
};

export const DocumentHeaderMeta: React.FC<DocumentHeaderMetaProps> = ({
  recordNo,
  issued,
  status,
  reference,
  accentTone = 'green',
}) => {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 px-3 py-2 bg-[#F4EDE0] border border-[#D8CCB9] rounded-lg mb-4 text-left">
      <div className="min-w-0">
        <span className="micro-label text-[#526057] block">RECORD NO.</span>
        <span className={`doc-ref-num font-bold truncate block ${TONE_MAP[accentTone]}`}>
          {recordNo}
        </span>
      </div>
      <div className="min-w-0">
        <span className="micro-label text-[#526057] block">ISSUED</span>
        <span className="doc-ref-num font-semibold text-[#19231F] truncate block">
          {issued}
        </span>
      </div>
      <div className="min-w-0">
        <span className="micro-label text-[#526057] block">STATUS</span>
        <span className="doc-ref-num font-bold text-[#19231F] truncate block">
          {status}
        </span>
      </div>
      <div className="min-w-0">
        <span className="micro-label text-[#526057] block">REFERENCE</span>
        <span className="doc-ref-num font-semibold text-[#526057] truncate block">
          {reference}
        </span>
      </div>
    </div>
  );
};

export default DocumentHeaderMeta;
