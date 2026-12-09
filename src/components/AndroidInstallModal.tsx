import React, { useState, useEffect } from 'react';
import {
  X,
  Smartphone,
  DownloadCloud,
  CheckCircle2,
  Volume2,
  VolumeX,
  ShieldCheck,
  WifiOff,
  Zap,
  Copy,
  PackageCheck,
  FileDown,
  QrCode,
  ExternalLink,
  Check,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useLanguage } from '../context/LanguageContext';
import { speakText, stopSpeaking } from '../utils/speech';
import { apiUrl } from '../utils/apiBase';

const WEB_APP_QR_URL = 'https://shramik-sakshi.ai.studio';

interface AndroidInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  canInstall?: boolean;
  isInstalled: boolean;
  isAndroid?: boolean;
  isNativeApp?: boolean;
  onTriggerInstall?: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

interface ApkInfo {
  available: boolean;
  packageId: string;
  version: string;
  minSdk?: number;
  targetSdk?: number;
  sizeMB?: number;
  downloadUrl: string;
}

export const AndroidInstallModal: React.FC<AndroidInstallModalProps> = ({
  isOpen,
  onClose,
  isNativeApp = false,
}) => {
  const { language } = useLanguage();
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedWebUrl, setCopiedWebUrl] = useState(false);
  const [apkInfo, setApkInfo] = useState<ApkInfo>({
    available: true,
    packageId: 'in.shramiksakshi.app',
    version: '1.1.0',
    minSdk: 24,
    targetSdk: 36,
    downloadUrl: '/download/shramik-sakshi.apk',
  });

  useEffect(() => {
    if (!isOpen) return;
    fetch(apiUrl('/api/android/info'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.packageId) {
          setApkInfo(data);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const sharedApkUrl =
    'https://ais-pre-uoqvwycrm5u3fbnfejrbix-231442645315.asia-northeast1.run.app/download/shramik-sakshi.apk';

  const qrDownloadUrl = (() => {
    if (typeof window === 'undefined') return sharedApkUrl;
    const host = window.location.hostname || '';
    if (host === 'localhost' || host === '127.0.0.1' || host.includes('ais-dev-')) {
      return sharedApkUrl;
    }
    return `${window.location.origin}/download/shramik-sakshi.apk`;
  })();

  const localDownloadHref = apiUrl('/download/shramik-sakshi.apk');

  const handleCopyLink = () => {
    navigator.clipboard.writeText(qrDownloadUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleCopyWebUrl = () => {
    navigator.clipboard.writeText(WEB_APP_QR_URL);
    setCopiedWebUrl(true);
    setTimeout(() => setCopiedWebUrl(false), 2500);
  };

  const handlePlayVoice = () => {
    if (isPlayingAudio) {
      stopSpeaking();
      setIsPlayingAudio(false);
      return;
    }

    let speechText = '';
    if (language === 'hi') {
      speechText =
        'श्रमिक साक्षी एंड्रॉयड ऐप डाउनलोड करने के लिए नीचे दिए गए बड़े हरे बटन "Download Android APK" को दबाएं। फ़ाइल डाउनलोड होने पर उसे खोलें और Install पर दबाएं। यह एक असली एंड्रॉयड ऐप है जो बिना इंटरनेट के भी काम करती है।';
    } else if (language === 'kn') {
      speechText =
        'ಶ್ರಮಿಕ್ ಸಾಕ್ಷಿ ಆಂಡ್ರಾಯ್ಡ್ ಆ್ಯಪ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಲು ಕೆಳಗಿನ ಹಸಿರು ಬಟನ್ ಒತ್ತಿರಿ. ಡೌನ್‌ಲೋಡ್ ಆದ APK ಫೈಲ್ ತೆರೆದು ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ.';
    } else if (language === 'te') {
      speechText =
        'శ్రమిక్ సాక్షి ఆండ్రాయిడ్ యాప్ డౌన్‌లోడ్ చేయడానికి ఆకుపచ్చ బటన్‌ను నొక్కండి. డౌన్‌లోడ్ అయిన APK ఫైల్ తెరిచి ఇన్‌స్టాల్ చేయండి.';
    } else if (language === 'ta') {
      speechText =
        'ஷ்ரமிக் சாக்ஷி ஆண்ட்ராய்டு செயலியை பதிவிறக்க பச்சை பொத்தானை அழுத்தவும். பதிவிறக்கிய APK கோப்பை திறந்து நிறுவவும்.';
    } else if (language === 'ml') {
      speechText =
        'ശ്രമിക് സാക്ഷി ആൻഡ്രോയിഡ് ആപ്പ് ഡൗൺലോഡ് ചെയ്യാൻ പച്ച ബട്ടൺ അമർത്തുക. ഡൗൺലോഡ് ചെയ്ത APK ഫയൽ തുറന്ന് ഇൻസ്റ്റാൾ ചെയ്യുക.';
    } else {
      speechText =
        'Tap the green Download Android APK button to download the native Shramik Sakshi Android app package directly to your phone. Open the downloaded file and tap Install.';
    }

    setIsPlayingAudio(true);
    speakText(
      speechText,
      language,
      () => setIsPlayingAudio(true),
      () => setIsPlayingAudio(false)
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#141d1a]/85 backdrop-blur-xs overflow-y-auto">
      <div
        className="relative w-full max-w-xl bg-[#fffdfa] rounded-2xl border-4 border-[#1c2421] shadow-[8px_8px_0px_#1c2421] overflow-hidden my-6 transition-all"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-modal-title"
      >
        {/* Top Scalloped Archival Trim */}
        <div className="roof-scallops-gold -mx-1 -mt-1 mb-2" />

        {/* Modal Header */}
        <div className="px-5 py-4 border-b-2 border-[#1c2421]/20 flex items-start justify-between bg-[#f4faee]">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#1b4332] text-white flex items-center justify-center border-2 border-[#1c2421] shadow-[2px_2px_0px_#1c2421] shrink-0">
              <Smartphone className="w-7 h-7 text-[#c29437]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider bg-[#1b4332] text-white px-2 py-0.5 rounded border border-[#1c2421]">
                  Native Android APK
                </span>
                <span className="text-xs font-black text-[#2e7d32]">
                  ✓ Signed .apk {apkInfo.sizeMB ? `• ${apkInfo.sizeMB} MB` : ''} • Not a Web Shortcut
                </span>
              </div>
              <h2 id="install-modal-title" className="text-lg sm:text-xl font-black text-[#19231f] tracking-tight mt-0.5">
                Download Android App (.apk)
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handlePlayVoice}
              className={`p-2 rounded-xl border-2 border-[#1c2421] cursor-pointer shadow-[2px_2px_0px_#1c2421] transition-all active:scale-95 ${
                isPlayingAudio ? 'bg-[#ef4444] text-white animate-pulse' : 'bg-[#fef3c7] hover:bg-[#fde68a] text-[#19231f]'
              }`}
              title="Listen to instructions in your language"
              aria-label="Voice guide"
            >
              {isPlayingAudio ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5 text-[#1b4332]" />}
            </button>

            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-white hover:bg-[#fae1dd] text-[#19231f] border-2 border-[#1c2421] shadow-[2px_2px_0px_#1c2421] cursor-pointer active:scale-95 transition-all"
              aria-label="Close install modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Audio instruction banner */}
          <div className="flex items-center justify-between gap-3 bg-[#fef3c7] border-2 border-[#1c2421] rounded-xl p-3 shadow-xs">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-[#19231f]">
              <Volume2 className="w-4 h-4 text-[#1b4332] shrink-0" />
              <span>
                {language === 'hi'
                  ? 'आवाज से सुनने के लिए ऊपर दिए गए पीले स्पीकर बटन 🔊 को दबाएं।'
                  : 'Tap the yellow speaker button 🔊 above to hear spoken instructions.'}
              </span>
            </div>
            <button
              onClick={handlePlayVoice}
              className="text-xs bg-[#1b4332] text-white px-2.5 py-1 rounded-lg font-black border border-[#1c2421] cursor-pointer hover:bg-[#235842] shrink-0"
            >
              {isPlayingAudio ? 'Stop' : 'Play 🔊'}
            </button>
          </div>

          {isNativeApp && (
            <div className="bg-[#eaf4ea] border-3 border-[#2e7d32] rounded-xl p-4 flex items-center gap-3">
              <CheckCircle2 className="w-8 h-8 text-[#2e7d32] shrink-0" />
              <div>
                <h3 className="text-sm font-black text-[#19231f]">
                  ✓ Running inside Native Android APK (in.shramiksakshi.app)
                </h3>
                <p className="text-xs text-[#2e7d32] font-bold mt-0.5">
                  Native ShramikNative bridge active with OS mock-GPS guard and hardware GNSS telemetry.
                </p>
              </div>
            </div>
          )}

          {/* Primary 1-Click Direct APK Download Box */}
          <div className="bg-[#f0f9f3] border-3 border-[#1b4332] rounded-2xl p-4 sm:p-5 text-center space-y-3 shadow-[4px_4px_0px_#1c2421]">
            <div className="inline-flex items-center gap-2 bg-[#1b4332] text-white text-xs font-black px-3 py-1 rounded-full uppercase tracking-wider">
              <PackageCheck className="w-3.5 h-3.5 text-[#c29437]" />
              <span>1-Click Direct APK Download</span>
            </div>

            <h3 className="text-base sm:text-lg font-black text-[#19231f]">
              {language === 'hi'
                ? 'सीधे असली Android ऐप (.apk) डाउनलोड करें'
                : 'Download Native Android App Package (shramik-sakshi.apk)'}
            </h3>

            <p className="text-xs sm:text-sm text-[#3d4a44] font-bold max-w-md mx-auto">
              {language === 'hi'
                ? 'एक क्लिक में पूरा Android APK पैकेज डाउनलोड करें। इसमें OS-स्तर GPS एंटी-स्पूफ गार्ड और ऑफ़लाइन रिकॉर्डिंग शामिल है।'
                : 'Direct signed Android installer (.apk) for Android 7.0 – 16. Standalone native app with hardware GNSS verification and offline wage storage.'}
            </p>

            <a
              href={localDownloadHref}
              download="shramik-sakshi.apk"
              onClick={() => setDownloadStarted(true)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-3 px-6 py-4 bg-[#2e7d32] hover:bg-[#236b27] text-white text-base sm:text-lg font-black rounded-xl border-3 border-[#1c2421] shadow-[4px_4px_0px_#1c2421] cursor-pointer active:scale-95 transition-transform no-underline"
            >
              <DownloadCloud className="w-6 h-6 text-[#c29437]" />
              <span>📲 DOWNLOAD ANDROID APK {apkInfo.sizeMB ? `(${apkInfo.sizeMB} MB)` : ''}</span>
            </a>

            {downloadStarted && (
              <div className="bg-[#fff8ea] border-2 border-[#1c2421] rounded-xl p-2.5 text-xs font-black text-[#19231f]">
                {language === 'hi'
                  ? '✓ डाउनलोड शुरू हो गया! नोटिफिकेशन में shramik-sakshi.apk खोलें → Install दबाएं।'
                  : '✓ Download started! Open shramik-sakshi.apk from your Downloads notification and tap Install.'}
              </div>
            )}

            <div className="flex items-center justify-center gap-4 text-xs font-black text-[#1b4332] pt-1 flex-wrap">
              <span className="flex items-center gap-1">
                <WifiOff className="w-3.5 h-3.5" /> Offline Ready
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Zap className="w-3.5 h-3.5" /> Android 7 – 16 (API 24–36)
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> Signed Native APK
              </span>
            </div>
          </div>

          {/* 3-Step Native APK Sideload Guide */}
          <div className="space-y-3">
            <h4 className="text-xs font-black text-[#19231f] uppercase tracking-wider flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#1b4332]" />
              <span>
                {language === 'hi'
                  ? 'फ़ोन में APK इंस्टॉल करने के 3 आसान कदम'
                  : 'How to Install the Downloaded .apk on Android (3 Steps)'}
              </span>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-[#fcfbf7] border-2 border-[#1c2421] rounded-xl p-3 relative shadow-[2px_2px_0px_#1c2421]">
                <div className="w-6 h-6 rounded-full bg-[#1b4332] text-white text-xs font-black flex items-center justify-center mb-2">
                  1
                </div>
                <div className="flex items-center gap-1.5 font-black text-xs text-[#19231f] mb-1">
                  <FileDown className="w-4 h-4 text-[#1b4332]" />
                  <span>Download APK</span>
                </div>
                <p className="text-[11px] text-[#3d4a44] font-bold leading-tight">
                  {language === 'hi'
                    ? 'ऊपर दिए हरे बटन पर क्लिक करें — shramik-sakshi.apk डाउनलोड होगा।'
                    : 'Tap the green button above to download shramik-sakshi.apk directly.'}
                </p>
              </div>

              <div className="bg-[#fcfbf7] border-2 border-[#1c2421] rounded-xl p-3 relative shadow-[2px_2px_0px_#1c2421]">
                <div className="w-6 h-6 rounded-full bg-[#1b4332] text-white text-xs font-black flex items-center justify-center mb-2">
                  2
                </div>
                <div className="flex items-center gap-1.5 font-black text-xs text-[#19231f] mb-1">
                  <ShieldCheck className="w-4 h-4 text-[#1b4332]" />
                  <span>Allow Once</span>
                </div>
                <p className="text-[11px] text-[#3d4a44] font-bold leading-tight">
                  {language === 'hi'
                    ? 'यदि Android पूछे, तो Settings में "Allow from this source" चालू करें।'
                    : 'Open the APK file; if prompted by Android, enable "Allow from this source".'}
                </p>
              </div>

              <div className="bg-[#fcfbf7] border-2 border-[#1c2421] rounded-xl p-3 relative shadow-[2px_2px_0px_#1c2421]">
                <div className="w-6 h-6 rounded-full bg-[#1b4332] text-white text-xs font-black flex items-center justify-center mb-2">
                  3
                </div>
                <div className="flex items-center gap-1.5 font-black text-xs text-[#19231f] mb-1">
                  <CheckCircle2 className="w-4 h-4 text-[#2e7d32]" />
                  <span>Tap Install</span>
                </div>
                <p className="text-[11px] text-[#3d4a44] font-bold leading-tight">
                  {language === 'hi'
                    ? '"Install" दबाएं — असली Shramik Sakshi ऐप फ़ोन में खुल जाएगी।'
                    : 'Tap Install. Native app Shramik Sakshi opens with full GNSS access.'}
                </p>
              </div>
            </div>
          </div>

          {/* Scannable QR Codes: Live Web App & Direct APK Download */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Web App QR Code (https://shramik-sakshi.ai.studio) */}
            <div className="bg-[#f4faee] border-2 border-[#1c2421] rounded-xl p-4 flex flex-col items-center text-center gap-2.5 shadow-[2px_2px_0px_#1c2421]">
              <span className="text-[11px] font-black uppercase tracking-wider bg-[#1b4332] text-white px-2.5 py-0.5 rounded border border-[#1c2421] inline-flex items-center gap-1">
                <QrCode className="w-3.5 h-3.5 text-[#c29437]" />
                <span>Open Live App</span>
              </span>
              <div className="bg-white p-2 rounded-xl border-2 border-[#1c2421] shadow-[2px_2px_0px_#1c2421]">
                <QRCodeSVG
                  value={WEB_APP_QR_URL}
                  size={120}
                  bgColor="#FFFFFF"
                  fgColor="#19231F"
                  level="M"
                  includeMargin={true}
                  title={`Scan QR Code to open ${WEB_APP_QR_URL}`}
                />
              </div>
              <a
                href={WEB_APP_QR_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-mono font-black text-[#1b4332] hover:underline break-all inline-flex items-center gap-1"
              >
                <span>{WEB_APP_QR_URL}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
              <button
                type="button"
                onClick={handleCopyWebUrl}
                className="min-h-[40px] w-full px-3 py-1.5 bg-white hover:bg-[#d8f1e9] text-[#19231f] border-2 border-[#1c2421] rounded-lg text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              >
                {copiedWebUrl ? <Check className="w-3.5 h-3.5 text-[#1b4332]" /> : <Copy className="w-3.5 h-3.5 text-[#1b4332]" />}
                <span>{copiedWebUrl ? 'Copied App URL' : 'Copy App URL'}</span>
              </button>
            </div>

            {/* Direct APK Download QR Code */}
            <div className="bg-[#fff8ea] border-2 border-[#1c2421] rounded-xl p-4 flex flex-col items-center text-center gap-2.5 shadow-[2px_2px_0px_#1c2421]">
              <span className="text-[11px] font-black uppercase tracking-wider bg-[#c29437] text-[#19231f] px-2.5 py-0.5 rounded border border-[#1c2421] inline-flex items-center gap-1">
                <DownloadCloud className="w-3.5 h-3.5" />
                <span>Direct APK Download</span>
              </span>
              <div className="bg-white p-2 rounded-xl border-2 border-[#1c2421] shadow-[2px_2px_0px_#1c2421]">
                <QRCodeSVG
                  value={qrDownloadUrl}
                  size={120}
                  bgColor="#FFFFFF"
                  fgColor="#1B4332"
                  level="M"
                  includeMargin={true}
                  title="Scan QR Code to download Android APK"
                />
              </div>
              <p className="text-[11px] font-mono font-bold text-[#3d4a44] break-all line-clamp-2">
                {qrDownloadUrl}
              </p>
              <button
                type="button"
                onClick={handleCopyLink}
                className="min-h-[40px] w-full px-3 py-1.5 bg-white hover:bg-[#d8f1e9] text-[#19231f] border-2 border-[#1c2421] rounded-lg text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 mt-auto"
              >
                <Copy className="w-3.5 h-3.5 text-[#1b4332]" />
                <span>{copiedLink ? '✓ Copied APK URL!' : 'Copy APK Link'}</span>
              </button>
            </div>
          </div>

          {/* Native Android Package Specifications */}
          <div className="bg-[#f0f4ea] border-2 border-[#1b4332]/60 rounded-xl p-3.5 text-xs text-[#232b28] space-y-2">
            <div className="font-black text-[#1b4332] uppercase tracking-wide flex items-center justify-between gap-1.5 flex-wrap">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#1b4332]" />
                <span>Native Android Package Metadata</span>
              </span>
              <span className="text-[10px] bg-[#1b4332] text-white px-2 py-0.5 rounded font-mono">
                {apkInfo.packageId}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px] font-bold">
              <div>
                <span className="text-[#3d4a44] block">Android OS:</span>
                <span className="text-[#19231f]">7.0 – 16 (API 24–36)</span>
              </div>
              <div>
                <span className="text-[#3d4a44] block">APK Signing:</span>
                <span className="text-[#19231f]">v1 + v2 + v3 + v4</span>
              </div>
              <div>
                <span className="text-[#3d4a44] block">Native Bridge:</span>
                <span className="text-[#19231f]">ShramikNative OS</span>
              </div>
              <div>
                <span className="text-[#3d4a44] block">Binary Size:</span>
                <span className="text-[#2e7d32]">{apkInfo.sizeMB ? `${apkInfo.sizeMB} MB APK` : 'Compiled APK'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-[#fcfbf7] border-t-2 border-[#1c2421]/20 flex items-center justify-between">
          <div className="text-xs font-black text-[#1b4332] flex items-center gap-1">
            <span>🛠️ Shramik Sakshi</span>
            <span className="text-[#1c2421]/30">·</span>
            <span>Native Android APK v{apkInfo.version}</span>
          </div>
          <button
            onClick={onClose}
            className="civic-btn-secondary px-4 py-1.5 text-xs font-black cursor-pointer active:scale-95"
          >
            Close (बंद करें)
          </button>
        </div>
      </div>
    </div>
  );
};

export default AndroidInstallModal;
