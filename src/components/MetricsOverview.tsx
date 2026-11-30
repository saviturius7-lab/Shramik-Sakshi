import React, { useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { Users, Calendar, Banknote, ShieldCheck, Volume2, CheckCircle2 } from 'lucide-react';
import { speakText, stopSpeaking } from '../utils/speech';

interface MetricsOverviewProps {
  activeLaborers: number;
  totalDays: number;
  totalCapital: number;
}

export const MetricsOverview: React.FC<MetricsOverviewProps> = ({
  activeLaborers,
  totalDays,
  totalCapital,
}) => {
  const { language, t } = useLanguage();
  const [activeSpeechCard, setActiveSpeechCard] = useState<string | null>(null);

  const speakCard = (cardKey: string, text: string) => {
    if (activeSpeechCard === cardKey) {
      stopSpeaking();
      setActiveSpeechCard(null);
      return;
    }
    setActiveSpeechCard(cardKey);
    speakText(
      text,
      language,
      () => setActiveSpeechCard(cardKey),
      () => setActiveSpeechCard(null)
    );
  };

  return (
    <div className="mb-6">
      {/* 3 Simple, Clear Metric Cards with Voice Read-Aloud */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Metric 1: Registered Workers */}
        <div className="metric-card p-4 sm:p-5 flex flex-col justify-between group">
          <div className="flex items-center justify-between gap-2 border-b border-[#D8CCB9] pb-2.5 mb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#1E7587] text-[#FFFFFF] border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28]">
                <Users className="w-4 h-4" />
              </div>
              <span className="micro-label text-[#19231F]">
                {t.tab1Title}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                speakCard(
                  'workers',
                  language === 'hi'
                    ? `रजिस्टर में कुल ${activeLaborers} मजदूर दर्ज हैं।`
                    : `There are ${activeLaborers} registered workers in this ledger.`
                )
              }
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border-2 border-[#232B28] bg-[#F4EDE0] hover:bg-[#E8C547] text-[#172B63] cursor-pointer shadow-[2px_2px_0px_#232B28] transition-colors"
              title="Listen to this count"
              aria-label="Listen to worker count"
            >
              <Volume2 className={`w-4 h-4 ${activeSpeechCard === 'workers' ? 'text-[#CB382D]' : ''}`} />
            </button>
          </div>

          <div className="font-display text-3xl sm:text-4xl font-black text-[#19231F] my-1 tabular-nums tracking-tight">
            {String(activeLaborers).padStart(2, '0')}
          </div>

          <div className="text-xs text-[#526057] font-medium leading-relaxed">
            {t.tab1Desc}
          </div>

          <div className="mt-3 pt-2.5 border-t border-dashed border-[#D8CCB9] text-xs font-bold text-[#1E7587] flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#1E7587]" />
              <span>{t.tab1Foot}</span>
            </span>
          </div>
        </div>

        {/* Metric 2: Total Workdays Logged */}
        <div className="metric-card p-4 sm:p-5 flex flex-col justify-between group">
          <div className="flex items-center justify-between gap-2 border-b border-[#D8CCB9] pb-2.5 mb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#1B4332] text-[#FFFFFF] border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28]">
                <Calendar className="w-4 h-4" />
              </div>
              <span className="micro-label text-[#19231F]">
                {t.tab2Title}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                speakCard(
                  'days',
                  language === 'hi'
                    ? `कुल काम के दिन ${totalDays} हैं। हर दिन की दर 600 रुपये है।`
                    : `Total workdays logged are ${totalDays}. Daily wage rate is 600 rupees.`
                )
              }
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border-2 border-[#232B28] bg-[#F4EDE0] hover:bg-[#E8C547] text-[#1B4332] cursor-pointer shadow-[2px_2px_0px_#232B28] transition-colors"
              title="Listen to days worked"
              aria-label="Listen to days worked"
            >
              <Volume2 className={`w-4 h-4 ${activeSpeechCard === 'days' ? 'text-[#CB382D]' : ''}`} />
            </button>
          </div>

          <div className="font-display text-3xl sm:text-4xl font-black text-[#19231F] my-1 tabular-nums tracking-tight">
            {String(totalDays).padStart(3, '0')} <span className="text-xl font-bold text-[#526057]">Days</span>
          </div>

          <div className="text-xs text-[#526057] font-medium leading-relaxed">
            {t.tab2Desc}
          </div>

          <div className="mt-3 pt-2.5 border-t border-dashed border-[#D8CCB9] text-xs font-bold text-[#1B4332] flex items-center justify-between">
            <span>{t.tab2Foot}</span>
          </div>
        </div>

        {/* Metric 3: Total Money Earned */}
        <div className="metric-card p-4 sm:p-5 flex flex-col justify-between group">
          <div className="flex items-center justify-between gap-2 border-b border-[#D8CCB9] pb-2.5 mb-3">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-[#826020] text-[#FFFFFF] border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28]">
                <Banknote className="w-4 h-4 text-[#E8C547]" />
              </div>
              <span className="micro-label text-[#19231F]">
                {t.tab3Title}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                speakCard(
                  'money',
                  language === 'hi'
                    ? `मजदूरों की कुल कमाई ${totalCapital} रुपये है। यह मजदूरी कानूनन सुरक्षित है।`
                    : `Total money earned is ${totalCapital} rupees. Legally protected against wage cuts.`
                )
              }
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border-2 border-[#232B28] bg-[#F4EDE0] hover:bg-[#E8C547] text-[#826020] cursor-pointer shadow-[2px_2px_0px_#232B28] transition-colors"
              title="Listen to total money earned"
              aria-label="Listen to total money"
            >
              <Volume2 className={`w-4 h-4 ${activeSpeechCard === 'money' ? 'text-[#CB382D]' : ''}`} />
            </button>
          </div>

          <div className="flex items-baseline gap-2 my-1">
            <span className="font-mono text-3xl sm:text-4xl font-black text-[#1B4332] tabular-nums tracking-tight bg-[#E8C547]/35 px-2 py-0.5 rounded-lg border border-[#826020]/30">
              ₹{totalCapital.toLocaleString('en-IN')}
            </span>
          </div>

          <div className="text-xs text-[#526057] font-medium leading-relaxed">
            {t.tab3Desc}
          </div>

          <div className="mt-3 pt-2.5 border-t border-dashed border-[#D8CCB9] text-xs font-bold text-[#826020] flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1B4332]" />
              <span>{t.tab3Foot}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MetricsOverview;
