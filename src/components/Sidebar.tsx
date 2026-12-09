import React, { useState } from 'react';
import { Users, UserPlus, MapPin, RotateCcw, Search, Volume2, VolumeX, Smartphone, QrCode, Copy, ExternalLink, Check } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useLanguage } from '../context/LanguageContext';
import { speakText, stopSpeaking } from '../utils/speech';

const APP_SHARE_URL = 'https://shramik-sakshi.ai.studio';

interface SidebarProps {
  workers: string[];
  selectedWorker: string;
  onSelectWorker: (worker: string) => void;
  onOpenRegisterLabour?: () => void;
  onQuickCheckIn: () => void;
  onResetData: () => void;
  onOpenTutorial: (role?: 'worker' | 'admin') => void;
  onOpenInstallModal?: () => void;
  isAppInstalled?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  workers,
  selectedWorker,
  onSelectWorker,
  onOpenRegisterLabour,
  onQuickCheckIn,
  onResetData,
  onOpenTutorial,
  onOpenInstallModal,
  isAppInstalled = false,
}) => {

  const { language, t } = useLanguage();
  const [directPhone, setDirectPhone] = useState('');

  const handleDirectLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!directPhone.trim()) return;
    onSelectWorker(directPhone.trim());
  };

  const [isSpeakingSteps, setIsSpeakingSteps] = useState(false);
  const [copiedAppUrl, setCopiedAppUrl] = useState(false);

  const handleCopyAppUrl = () => {
    navigator.clipboard?.writeText(APP_SHARE_URL).catch(() => {});
    setCopiedAppUrl(true);
    setTimeout(() => setCopiedAppUrl(false), 2200);
  };

  const handleSpeakSteps = () => {
    if (isSpeakingSteps) {
      stopSpeaking();
      setIsSpeakingSteps(false);
      return;
    }
    const text = language === 'hi'
      ? 'सरल नियम: 1. अपना फोन नंबर चुनें। 2. काम की जगह चुनें। 3. हाजिरी लगाएं बटन दबाएं और तुरंत 600 रुपये की सरकारी पर्ची पाएं।'
      : 'Simple steps: 1. Choose your phone number. 2. Choose your job location. 3. Tap Mark Attendance to immediately get your 600 rupee slip.';
    setIsSpeakingSteps(true);
    speakText(
      text,
      language,
      () => setIsSpeakingSteps(true),
      () => setIsSpeakingSteps(false)
    );
  };

  return (
    <aside className="w-full lg:w-72 shrink-0 comic-card p-4 sm:p-5 space-y-4 no-print overflow-hidden">
      {/* Scalloped Gold Trim */}
      <div className="roof-scallops-gold -mx-4 sm:-mx-5 -mt-4 sm:-mt-5 mb-3" />

      {/* Sidebar Header */}
      <div className="border-b border-[#D8CCB9] pb-2.5">
        <h2 className="font-display text-base font-black text-[#19231F] uppercase tracking-wide flex items-center gap-2">
          <Users className="w-4 h-4 text-[#1B4332] shrink-0" />
          <span>{t.dossierSection}</span>
        </h2>
        <p className="text-xs text-[#526057] mt-0.5 font-medium">
          Pick a worker to view days and wage slips
        </p>
      </div>

      {/* Select Worker Filter */}
      <div className="bg-[#F4EDE0] border-2 border-[#232B28] rounded-xl p-3 shadow-[2px_2px_0px_#232B28]">
        <label className="micro-label text-[#526057] mb-2 flex items-center justify-between">
          <span>{t.workerDossierSelect}</span>
          <span className="doc-ref-num bg-[#FFFDF8] text-[#1B4332] px-2 py-0.5 rounded-lg font-bold border border-[#232B28]">
            {workers.length} {t.enrolledCount}
          </span>
        </label>
        <select
          value={selectedWorker}
          onChange={(e) => onSelectWorker(e.target.value)}
          className="min-h-[44px] w-full px-3 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl text-xs sm:text-sm font-bold text-[#19231F] cursor-pointer shadow-[2px_2px_0px_#232B28]"
        >
          <option value="All Workers" className="bg-[#FFFDF8] text-[#19231F]">{t.allLaborersOption}</option>
          {workers.map((phone) => (
            <option key={phone} value={phone} className="bg-[#FFFDF8] text-[#19231F]">
              {phone}
            </option>
          ))}
        </select>
      </div>

      {/* Primary Action Buttons with Tactile Feel */}
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={onQuickCheckIn}
          className="civic-btn-primary w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm cursor-pointer font-extrabold"
        >
          <MapPin className="w-4 h-4 text-[#E8C547] shrink-0" />
          <span>{t.dispatchGpsPinBtn}</span>
        </button>

        {onOpenRegisterLabour && (
          <button
            type="button"
            onClick={onOpenRegisterLabour}
            className="civic-btn-secondary w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm cursor-pointer font-bold"
          >
            <UserPlus className="w-4 h-4 text-[#1B4332] shrink-0" />
            <span>Register Labour (नया मजदूर जोड़ें)</span>
          </button>
        )}

        {onOpenInstallModal && (
          <button
            type="button"
            onClick={onOpenInstallModal}
            className="nav-tab-btn min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm cursor-pointer font-extrabold bg-[#1B4332] hover:bg-[#829A75] hover:text-[#19231F] text-[#FFFFFF] rounded-xl border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28]"
          >
            <Smartphone className="w-4 h-4 text-[#E8C547] shrink-0" />
            <span>{isAppInstalled ? '✓ Android App Ready' : 'Download Android APK (.apk)'}</span>
          </button>
        )}
      </div>

      {/* Simple Rules Box with Audio Listen */}
      <div className="vellum-sheet p-3.5 text-xs text-[#19231F]">
        <div className="font-bold text-[#1B4332] micro-label mb-2 flex items-center justify-between">
          <span>{t.regulationInstructions}</span>
          <button
            type="button"
            onClick={handleSpeakSteps}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg bg-[#FFFDF8] hover:bg-[#E8C547] border-2 border-[#232B28] text-[#1B4332] cursor-pointer shadow-[2px_2px_0px_#232B28]"
            title="Listen to steps"
            aria-label="Listen to simple rules"
          >
            {isSpeakingSteps ? <VolumeX className="w-4 h-4 text-[#CB382D]" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
        <ol className="list-decimal list-inside space-y-1.5 text-xs text-[#526057] leading-relaxed font-medium">
          <li>{t.instStep1}</li>
          <li>{t.instStep2}</li>
          <li>{t.instStep3}</li>
        </ol>
      </div>

      {/* Direct Search by Phone */}
      <form onSubmit={handleDirectLookup} className="pt-3 border-t border-[#D8CCB9]">
        <label className="block micro-label text-[#1B4332] mb-1.5">
          {t.directWorkerChatLabel}
        </label>
        <div className="flex gap-1.5">
          <input
            type="text"
            placeholder="+91..."
            value={directPhone}
            onChange={(e) => setDirectPhone(e.target.value)}
            className="min-h-[44px] flex-1 min-w-0 px-3 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl text-xs sm:text-sm font-mono font-bold text-[#19231F] placeholder-[#526057]/60"
          />
          <button
            type="submit"
            className="civic-btn-secondary px-3.5 py-2 text-xs font-bold shrink-0 flex items-center gap-1 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-[#1E7587]" />
            <span>{t.chatBtn}</span>
          </button>
        </div>
      </form>

      {/* Scannable QR Code for Live App URL */}
      <div className="bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl p-3.5 shadow-[2px_2px_0px_#232B28] text-center space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="micro-label text-[#1B4332] flex items-center gap-1.5">
            <QrCode className="w-3.5 h-3.5 text-[#1B4332]" />
            <span>{language === 'hi' ? 'ऐप खोलने के लिए स्कैन करें' : 'Scan to Open App'}</span>
          </span>
          <a
            href={APP_SHARE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-bold text-[#1E7587] hover:text-[#1B4332] inline-flex items-center gap-0.5 no-underline"
            title="Open https://shramik-sakshi.ai.studio"
          >
            <span>Open</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        <div className="inline-block bg-white p-1.5 rounded-lg border-2 border-[#232B28]">
          <QRCodeSVG
            value={APP_SHARE_URL}
            size={128}
            bgColor="#FFFFFF"
            fgColor="#19231F"
            level="M"
            includeMargin={true}
            title={`Scan QR Code to open ${APP_SHARE_URL}`}
          />
        </div>

        <a
          href={APP_SHARE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="block text-[11px] font-mono font-bold text-[#1B4332] hover:underline break-all"
        >
          {APP_SHARE_URL}
        </a>

        <button
          type="button"
          onClick={handleCopyAppUrl}
          className="min-h-[40px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#F4EDE0] hover:bg-[#E8C547] text-[#19231F] border-2 border-[#232B28] rounded-lg text-xs font-bold cursor-pointer transition-colors"
        >
          {copiedAppUrl ? <Check className="w-3.5 h-3.5 text-[#1B4332]" /> : <Copy className="w-3.5 h-3.5 text-[#1B4332]" />}
          <span>{copiedAppUrl ? 'Copied App URL' : 'Copy App Link'}</span>
        </button>
      </div>

      {/* Reset Records */}
      <div className="pt-2 border-t border-dashed border-[#D8CCB9]">
        <button
          type="button"
          onClick={onResetData}
          className="min-h-[44px] w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs text-[#526057] hover:text-[#CB382D] font-bold transition-colors cursor-pointer rounded-lg"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          <span>{t.resetArchivedBtn}</span>
        </button>
      </div>
    </aside>
  );
};
