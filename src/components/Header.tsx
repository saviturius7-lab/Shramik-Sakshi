import React, { useState } from 'react';
import { RefreshCw, Globe, ShieldCheck, Printer, Volume2, VolumeX, CheckCircle2, Smartphone, UserPlus, LogIn, Lock, Unlock, Cloud } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useFirebaseOptional } from '../context/FirebaseContext';
import { SupportedLanguage, UserRole, SignedInAccount } from '../types';
import { speakText, stopSpeaking } from '../utils/speech';

interface HeaderProps {
  onOpenRegisterLabour?: () => void;
  onRefresh: () => void;
  onOpenTutorial: (role?: 'worker' | 'admin') => void;
  onPrintPassbook?: () => void;
  userRole?: UserRole;
  onSwitchRole?: (role: UserRole) => void;
  onOpenInstallModal?: () => void;
  isAppInstalled?: boolean;
  activeShiftWorker?: string | null;
  activeAccount?: SignedInAccount | null;
  isAdminUnlocked?: boolean;
  onOpenSignIn?: () => void;
  onOpenAdminLock?: () => void;
}


const LANGUAGES: Array<{ code: SupportedLanguage; label: string; native: string }> = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिंदी' },
  { code: 'kn', label: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'te', label: 'Telugu', native: 'తెలుగు' },
  { code: 'ta', label: 'Tamil', native: 'தமிழ்' },
  { code: 'ml', label: 'Malayalam', native: 'മലയാളം' },
];

export const Header: React.FC<HeaderProps> = ({ 
  onOpenRegisterLabour, 
  onRefresh, 
  onOpenTutorial,
  onPrintPassbook,
  userRole = 'worker',
  onSwitchRole,
  onOpenInstallModal,
  isAppInstalled = false,
  activeShiftWorker,
  activeAccount,
  isAdminUnlocked = false,
  onOpenSignIn,
  onOpenAdminLock,
}) => {

  const { language, setLanguage, t } = useLanguage();
  const firebase = useFirebaseOptional();
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);

  const handlePrint = () => {
    if (onPrintPassbook) {
      onPrintPassbook();
    } else {
      window.print();
    }
  };

  const handleToggleAudio = () => {
    if (isPlayingAudio) {
      stopSpeaking();
      setIsPlayingAudio(false);
      return;
    }

    let audioText = '';
    if (language === 'hi') {
      audioText = 'श्रमिक साक्षी में आपका स्वागत है। यह आपका काम और मजदूरी का पक्का खाता है। आज का काम दर्ज करने और 600 रुपये की सरकारी पर्ची पाने के लिए बड़ा हरा बटन दबाएं। अपनी कुल कमाई देखने के लिए हिसाब बटन दबाएं।';
    } else if (language === 'kn') {
      audioText = 'ಶ್ರಮಿಕ್ ಸಾಕ್ಷಿಗೆ ಸುಸ್ವಾಗತ. ಇದು ನಿಮ್ಮ ದೈನಂದಿನ ಕೆಲಸ ಮತ್ತು ಕೂಲಿಯ ಅಧಿಕೃತ ಪುಸ್ತಕ. ಇಂದಿನ ಕೆಲಸವನ್ನು ದಾಖಲಿಸಲು ಮತ್ತು 600 ರೂಪಾಯಿ ರಸೀದಿ ಪಡೆಯಲು ದೊಡ್ಡ ಹಸಿರು ಬಟನ್ ಒತ್ತಿ.';
    } else if (language === 'te') {
      audioText = 'శ్రమిక్ సాక్షికి స్వాగతం. ఇది మీ రోజువారీ పని మరియు వేతన పుస్తకం. నేటి పనిని నమోదు చేయడానికి మరియు 600 రూపాయల రసీదు పొందడానికి పెద్ద ఆకుపచ్చ బటన్ నొక్కండి.';
    } else if (language === 'ta') {
      audioText = 'ஷ்ரமிக் சாக்ஷிக்கு வரவேற்கிறோம். இது உங்கள் தினசரி வேலை மற்றும் கூலி புத்தகம். இன்றைய வருகையை பதிவு செய்ய பெரிய பச்சை பொத்தானை அழுத்தவும்.';
    } else if (language === 'ml') {
      audioText = 'ശ്രമിക് സാക്ഷിയിലേക്ക് സ്വാഗതം. ഇത് നിങ്ങളുടെ ദൈനംദിന ജോലിയും വേതനവും രേഖപ്പെടുത്തുന്ന പുസ്തകം. ഇന്നത്തെ ജോലി രേഖപ്പെടുത്താൻ വലിയ പച്ച ബട്ടൺ അമർത്തുക.';
    } else {
      audioText = 'Welcome to Shramik Sakshi, your daily work and wage book. Tap the big green button to mark your work today and get an official 600 rupee slip so your contractor cannot deny your wage.';
    }

    setIsPlayingAudio(true);
    speakText(
      audioText,
      language,
      () => setIsPlayingAudio(true),
      () => setIsPlayingAudio(false)
    );
  };

  return (
    <header className="mb-6 comic-card p-4 sm:p-6 overflow-hidden relative">
      {/* Scalloped Trim across Header */}
      <div className="roof-scallops-pink -mx-4 sm:-mx-6 -mt-4 sm:-mt-6 mb-4" />

      {/* Top Regulatory Identity Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1 mb-4 border-b border-[#D8CCB9] pb-3.5">
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Official Registry Badge */}
          <span className="bg-[#1B4332] text-[#FFFFFF] micro-label px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 shadow-[2px_2px_0px_#232B28] border-2 border-[#232B28]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#E8C547]" />
            <span>SHRAMIK SAKSHI • DAILY WORK &amp; WAGE BOOK</span>
          </span>
          <span className="text-xs text-[#1B4332] font-bold tracking-tight flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#1B4332]" />
            <span>CERTIFIED CONTEMPORANEOUS WORK &amp; WAGE RECORD UNDER SECTION 63 BSA</span>
          </span>
        </div>

        {/* Top Controls: Voice Read-Aloud, Role Switcher & Language Selector */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Voice Read-Aloud Button for Illiterate and Low-Literacy Workers */}
          <button
            type="button"
            onClick={handleToggleAudio}
            className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-[#232B28] text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-[2px_2px_0px_#232B28] transition-all ${
              isPlayingAudio
                ? 'bg-[#E84A36] text-[#FFFFFF] animate-pulse'
                : 'bg-[#F4EDE0] hover:bg-[#E8C547] text-[#19231F]'
            }`}
            title="Listen to voice instructions"
            aria-label="Listen to voice guide"
          >
            {isPlayingAudio ? (
              <>
                <VolumeX className="w-4 h-4 text-[#FFFFFF]" />
                <span>Stop Voice (रोकें)</span>
              </>
            ) : (
              <>
                <Volume2 className="w-4 h-4 text-[#1B4332]" />
                <span>Listen (बोलकर सुनें)</span>
              </>
            )}
          </button>

          {/* Shared Cloud Firestore Connection Button (Web + Android App Sync) */}
          {firebase && (
            <button
              type="button"
              disabled={firebase.isSigningIn}
              onClick={() => {
                if (firebase.firebaseUser) {
                  onOpenSignIn?.();
                } else {
                  firebase.signInWithGoogle(userRole);
                }
              }}
              className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-[#232B28] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-[2px_2px_0px_#232B28] transition-all ${
                firebase.firebaseUser
                  ? 'bg-[#E8F5E9] hover:bg-[#D9E6A5] text-[#1B4332]'
                  : 'bg-[#1E7587] hover:bg-[#172B63] text-[#FFFFFF]'
              }`}
              title={
                firebase.firebaseUser
                  ? `Connected to shared Cloud Firestore (${firebase.firebaseUser.email || 'Google Account'})`
                  : 'Connect Google Account to sync records across Web & Android App via Cloud Firestore'
              }
            >
              <Cloud className={`w-4 h-4 ${firebase.firebaseUser ? 'text-[#1B4332]' : 'text-[#E8C547]'}`} />
              <span>
                {firebase.isSigningIn
                  ? 'Connecting...'
                  : firebase.firebaseUser
                  ? `Cloud Live: ${(firebase.firebaseUser.displayName || firebase.firebaseUser.email || 'Synced').split(' ')[0]}`
                  : 'Connect Cloud Sync'}
              </span>
            </button>
          )}

          {/* Sign In / Active Account Button */}
          {onOpenSignIn && (
            <button
              type="button"
              onClick={onOpenSignIn}
              className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-[#232B28] text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-[2px_2px_0px_#232B28] transition-all ${
                activeAccount
                  ? 'bg-[#D9E6A5] hover:bg-[#E8C547] text-[#19231F]'
                  : 'bg-[#FFFDF8] hover:bg-[#F4EDE0] text-[#19231F]'
              }`}
              title="Sign in offline or online"
            >
              <LogIn className="w-4 h-4 text-[#1B4332]" />
              <span>
                {activeAccount ? `${activeAccount.name.split(' ')[0]} (${activeAccount.offlineSignedIn ? 'Offline' : 'Signed In'})` : 'Sign In (लॉगिन)'}
              </span>
            </button>
          )}

          {/* Admin Password Lock Button */}
          {onOpenAdminLock && (
            <button
              type="button"
              onClick={onOpenAdminLock}
              className={`min-h-[44px] px-3 py-2 rounded-xl border-2 border-[#232B28] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-[2px_2px_0px_#232B28] transition-all ${
                isAdminUnlocked
                  ? 'bg-[#E8C547] text-[#19231F]'
                  : 'bg-[#172B63] text-[#FFFDF8] hover:bg-[#232B28]'
              }`}
              title={isAdminUnlocked ? 'Admin Mode Active — Click to lock' : 'Unlock Admin Mode with passcode'}
            >
              {isAdminUnlocked ? (
                <>
                  <Unlock className="w-4 h-4 text-[#19231F]" />
                  <span>ADMIN MODE ACTIVE</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 text-[#E8C547]" />
                  <span>Admin Lock</span>
                </>
              )}
            </button>
          )}

          {/* Role Switcher */}
          {onSwitchRole && (
            <div className="min-h-[44px] flex items-center gap-1.5 bg-[#F4EDE0] px-2.5 py-1 rounded-xl border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28]">
              <span className="micro-label text-[#526057]">WHO:</span>
              <select
                value={userRole}
                onChange={(e) => onSwitchRole(e.target.value as UserRole)}
                className="min-h-[34px] bg-[#FFFDF8] text-[#19231F] text-xs font-bold border border-[#232B28] rounded-lg px-2 py-1 cursor-pointer"
                aria-label="Switch User Role"
              >
                <option value="worker">Worker (कामगार)</option>
                <option value="employer">Contractor (ठेकेदार)</option>
                <option value="administrator">{isAdminUnlocked ? 'Inspector (Admin Unlocked)' : 'Inspector (🔒 Admin Lock)'}</option>
              </select>
            </div>
          )}

          {/* Language Selector with Native Glyphs */}
          <div className="min-h-[44px] flex items-center gap-1.5 bg-[#D9E6A5]/60 px-2.5 py-1 rounded-xl border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28]">
            <Globe className="w-3.5 h-3.5 text-[#1B4332] shrink-0" />
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
              className="min-h-[34px] bg-[#FFFDF8] text-[#19231F] text-xs font-bold border border-[#232B28] rounded-lg px-2 py-1 cursor-pointer"
              aria-label="Select Language"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.native} ({lang.label})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Title & Action Row */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-black text-[#19231F] tracking-tight">
              {t.appTitle}
            </h1>
            <span className="rubber-stamp-verified">
              ✓ LEGAL WAGE SLIP GUARANTEED
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#526057] mt-1.5 leading-relaxed max-w-3xl font-medium">
            {t.appDescription || "Your official daily work and wage record. Tap 1 button to mark today's work, get a paper wage slip, and protect your ₹600 daily pay."}
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {/* Quick Print Passbook for CSC cyber cafes (₹2 printouts) */}
          <button
            type="button"
            onClick={handlePrint}
            className="civic-btn-secondary px-3 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            title="Print Official Shramik Passbook (₹2 CSC Printout)"
          >
            <Printer className="w-4 h-4 text-[#1B4332]" />
            <span>Print Passbook (₹2 CSC)</span>
          </button>

          {/* Sync Button */}
          <button
            type="button"
            onClick={onRefresh}
            className="civic-btn-secondary px-3 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            title="Refresh records"
          >
            <RefreshCw className="w-4 h-4 text-[#1E7587]" />
            <span>Refresh</span>
          </button>

          {/* Android App APK Download Button */}
          {onOpenInstallModal && (
            <button
              type="button"
              onClick={onOpenInstallModal}
              className="nav-tab-btn min-h-[44px] bg-[#1B4332] hover:bg-[#829A75] hover:text-[#19231F] text-[#FFFFFF] px-3.5 py-2 text-xs font-extrabold rounded-xl border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28] flex items-center gap-1.5 cursor-pointer"
              title="Download native Android APK (in.shramiksakshi.app)"
            >
              <Smartphone className="w-4 h-4 text-[#E8C547]" />
              <span>{isAppInstalled ? '✓ Android App Ready' : 'Download APK (ऐप .apk)'}</span>
            </button>
          )}

          {/* Register Labour Button */}
          {onOpenRegisterLabour && (
            <button
              type="button"
              onClick={onOpenRegisterLabour}
              className="civic-btn-primary px-3.5 py-2 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              title="Register new worker in this app"
            >
              <UserPlus className="w-4 h-4 text-[#E8C547]" />
              <span>Register Labour (मजदूर पंजीकरण)</span>
            </button>
          )}
        </div>
      </div>

      {/* Reassuring Plain Status Indicator */}
      <div className="mt-4 pt-3 border-t border-[#D8CCB9] flex flex-wrap items-center justify-between gap-2 text-xs text-[#526057]">
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full inline-block ${activeShiftWorker ? 'bg-[#1E7587] animate-ping' : 'bg-[#1B4332]'}`} />
          <span className="font-bold text-[#19231F]">
            {activeShiftWorker
              ? `ACTIVE SHIFT: ${activeShiftWorker} IS CURRENTLY ON DUTY`
              : 'ALL-IN-ONE SHRAMIK LEDGER: ATTENDANCE, EPC COMPLIANCE, SKILL PASSPORTS & HISAAB'}
          </span>
        </div>
        <div className="flex items-center gap-3 font-bold text-xs text-[#1B4332] flex-wrap">
          <span>✓ GPS Location Verified</span>
          <span className="text-[#D8CCB9]">·</span>
          <span>✓ Agreed Daily Wage Rate Protected</span>
          <span className="text-[#D8CCB9]">·</span>
          <span>✓ Section 63 BSA Evidentiary Slips</span>
        </div>
      </div>

    </header>
  );
};

export default Header;

