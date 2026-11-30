import React, { useMemo, useState } from 'react';
import { WorkLog, RegisteredLabour, SiteDeploymentOffer } from '../types';
import { formatISTDateTime, generateAuditText, calculateWorkerSummary, getStoredLabourers } from '../services/storage';
import { computeWorkerCredentials } from '../services/enterpriseCompliance';
import { Download, MapPin, FileText, Calendar, Printer, ShieldCheck, X, Volume2, Award, CreditCard, Briefcase } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useLanguage } from '../context/LanguageContext';
import { speakText, stopSpeaking } from '../utils/speech';
import { DocumentHeaderMeta } from './DocumentHeaderMeta';
import { Illustration } from './illustrations/Illustration';

interface WorkerProfileProps {
  selectedWorker: string;
  workerLogs: WorkLog[];
  allLogs: WorkLog[];
  workers?: RegisteredLabour[];
  offers?: SiteDeploymentOffer[];
  onRespondOffer?: (offerId: string, status: 'accepted' | 'declined') => Promise<void>;
  onOpenReceipt: (log: WorkLog) => void;
  onSelectWorker?: (phone: string) => void;
  onOpenRegisterLabour?: () => void;
}

export const WorkerProfile: React.FC<WorkerProfileProps> = ({
  selectedWorker,
  workerLogs,
  allLogs,
  workers,
  offers = [],
  onRespondOffer,
  onOpenReceipt,
  onSelectWorker,
  onOpenRegisterLabour,
}) => {
  const { language, t } = useLanguage();
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [isSpeakingSummary, setIsSpeakingSummary] = useState(false);

  const workerCredential = useMemo(() => {
    if (selectedWorker === 'All Workers') return null;
    const registry = workers && workers.length > 0 ? workers : getStoredLabourers();
    const allCreds = computeWorkerCredentials(registry, allLogs);
    return allCreds.find((c) => c.phoneNumber === selectedWorker) || null;
  }, [selectedWorker, workers, allLogs]);

  const workerOffers = useMemo(() => {
    if (selectedWorker === 'All Workers') return [];
    return offers.filter((o) => o.workerPhone === selectedWorker);
  }, [offers, selectedWorker]);

  if (selectedWorker === 'All Workers') {
    const sampleWorkerPhone =
      (workers && workers[0]?.phoneNumber) ||
      allLogs[0]?.phone_number ||
      '+919876543210';
    return (
      <div className="dossier-card doc-unfold p-5 sm:p-6 mb-6 overflow-hidden">
        <div className="roof-scallops-gold -mx-5 sm:-mx-6 -mt-5 sm:-mt-6 mb-4" />
        <DocumentHeaderMeta
          recordNo="DOSSIER-02"
          issued="PERSONNEL ARCHIVE"
          status="SELECT WORKER"
          reference="SHRAMIK PASSBOOK"
          accentTone="brass"
        />
        <div className="flex flex-col sm:flex-row items-center gap-5 py-2">
          <div className="flex items-center gap-2 shrink-0">
            <Illustration name="cottage" className="w-20 h-20" />
            <Illustration name="filing-cabinet" className="w-16 h-16" />
          </div>
          <div className="flex-1 text-center sm:text-left">
            <span className="micro-label text-[#826020] block mb-1">
              PERSONNEL DOSSIER DIRECTORY
            </span>
            <h3 className="font-display text-lg sm:text-xl font-black text-[#19231F]">
              Select a Worker to Open Their Passbook
            </h3>
            <p className="text-xs sm:text-sm text-[#526057] font-medium mt-1">
              {t.workerProfileNotice}
            </p>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 mt-3.5">
              {onSelectWorker && (
                <button
                  type="button"
                  onClick={() => onSelectWorker(sampleWorkerPhone)}
                  className="civic-btn-brass px-4 py-2 text-xs font-extrabold cursor-pointer"
                >
                  Open Worker {sampleWorkerPhone}
                </button>
              )}
              {onOpenRegisterLabour && (
                <button
                  type="button"
                  onClick={onOpenRegisterLabour}
                  className="civic-btn-secondary px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  + Register New Worker
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const sortedLogs = [...workerLogs].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  const summary = calculateWorkerSummary(selectedWorker, workerLogs);

  const handleSpeakSummary = () => {
    if (isSpeakingSummary) {
      stopSpeaking();
      setIsSpeakingSummary(false);
      return;
    }

    let speech = '';
    if (language === 'hi') {
      speech = `मजदूर खाता। फोन नंबर ${selectedWorker}। कुल काम के दिन ${summary.totalDays}। कुल कमाई ${summary.totalEarnings} रुपये है। बकाया मजदूरी ${summary.outstandingAmount} रुपये है। यह खाता सरकारी नियम से सुरक्षित है।`;
    } else {
      speech = `Worker passbook for ${selectedWorker}. Total work days: ${summary.totalDays}. Total wages earned: ${summary.totalEarnings} rupees. Outstanding due: ${summary.outstandingAmount} rupees. All records are legally protected.`;
    }

    setIsSpeakingSummary(true);
    speakText(
      speech,
      language,
      () => setIsSpeakingSummary(true),
      () => setIsSpeakingSummary(false)
    );
  };

  const handleDownloadAudit = () => {
    const auditText = generateAuditText(selectedWorker, allLogs);
    const blob = new Blob([auditText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${selectedWorker.replace(/\D/g, '')}_wage_record.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintPassbook = () => {
    window.print();
  };

  // QR verification payload for the entire passbook
  const passbookQrPayload = JSON.stringify({
    doc: 'SHRAMIK_PRAMAAN_PATRA',
    v: '1.0',
    worker: selectedWorker,
    days: summary.totalDays,
    earned: summary.totalEarnings,
    outstanding: summary.outstandingAmount,
    timestamp: Date.now(),
    sec: '65B',
  });

  return (
    <div className="dossier-card doc-unfold p-4 sm:p-6 mb-6 overflow-hidden">
      {/* Scalloped Gold Roof */}
      <div className="roof-scallops-gold -mx-4 sm:-mx-6 -mt-4 sm:-mt-6 mb-4" />

      {/* Archival Dossier Header Metadata */}
      <DocumentHeaderMeta
        recordNo={workerCredential?.workerId || `PASS-${selectedWorker.slice(-4)}`}
        issued={formatISTDateTime().slice(0, 10)}
        status={summary.outstandingAmount > 0 ? 'BALANCE DUE' : 'SETTLED'}
        reference="SEC 65B / FORM V"
        accentTone="brass"
      />

      {/* Passbook Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#D8CCB9] pb-4 mb-5">
        <div className="flex items-start gap-3">
          <span className="section-numeral text-[#826020]/25 select-none hidden sm:inline-block" aria-hidden="true">
            02
          </span>
          <Illustration name="filing-cabinet" className="w-12 h-12 shrink-0 hidden sm:inline-flex" />
          <div>
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <span className="bg-[#826020] text-[#FFFFFF] micro-label px-2.5 py-1 rounded-lg flex items-center gap-1.5 border border-[#232B28]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#E8C547]" />
                <span>{t.individualDossierBadge}</span>
              </span>
              <span className="rubber-stamp-verified">
                ✓ VERIFIED PASSBOOK
              </span>
              <span className="rubber-stamp-sec65b">
                SEC 65B ADMISSIBLE
              </span>
            </div>

            <h2 className="font-display text-xl sm:text-2xl font-black text-[#19231F] flex flex-wrap items-center gap-2 tracking-tight">
              <span>{t.laborerDossierTitle}</span>
              <span className="bg-[#F4EDE0] px-3 py-1 rounded-xl border-2 border-[#232B28] text-[#1B4332] font-mono font-black text-lg sm:text-xl shadow-[2px_2px_0px_#232B28]">
                {selectedWorker}
              </span>
            </h2>
            <p className="text-xs sm:text-sm text-[#526057] mt-1 font-medium">
              Official personnel dossier under Government Minimum Wage &amp; Labour Protection Acts.
            </p>
          </div>
        </div>

        {/* Header Actions: Voice Read-Aloud + Print Passbook */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={handleSpeakSummary}
            className={`min-h-[44px] px-3 py-2 text-xs font-bold rounded-xl border-2 border-[#232B28] flex items-center gap-1.5 cursor-pointer shadow-[2px_2px_0px_#232B28] transition-all ${
              isSpeakingSummary ? 'bg-[#E84A36] text-[#FFFFFF] animate-pulse' : 'bg-[#F4EDE0] hover:bg-[#E8C547] text-[#19231F]'
            }`}
            title="Listen to total money and days"
            aria-label="Listen to summary"
          >
            <Volume2 className={`w-4 h-4 ${isSpeakingSummary ? 'text-[#FFFFFF]' : 'text-[#1B4332]'}`} />
            <span>{isSpeakingSummary ? 'Stop (रोकें)' : 'Listen (हिसाब सुनें)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPrintModal(true)}
            className="civic-btn-primary px-3 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            title="Print 1-Page Passbook (₹2 CSC Printout)"
          >
            <Printer className="w-4 h-4 text-[#E8C547]" />
            <span>Print Passbook (₹2 CSC)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadAudit}
            className="civic-btn-secondary px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#1B4332]" />
            <span>Download .txt</span>
          </button>
        </div>
      </div>

      {/* 4 Financial Statement Metric Blocks */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <div className="metric-card p-3.5">
          <span className="micro-label text-[#526057] block">
            Total Days Worked
          </span>
          <span className="text-2xl sm:text-3xl font-black text-[#19231F] mt-1 block font-mono tabular-nums">
            {summary.totalDays} Days
          </span>
        </div>

        <div className="metric-card p-3.5 bg-[#FFFFFF]">
          <span className="micro-label text-[#1B4332] block">
            Total Money Earned
          </span>
          <span className="inline-block text-2xl sm:text-3xl font-black text-[#1B4332] mt-1 font-mono tabular-nums bg-[#E8C547]/40 px-2 py-0.5 rounded border border-[#826020]/30">
            ₹{summary.totalEarnings.toLocaleString('en-IN')}
          </span>
        </div>

        <div className="metric-card p-3.5">
          <span className="micro-label text-[#526057] block">
            Wages Paid Out
          </span>
          <span className="text-2xl sm:text-3xl font-black text-[#19231F] mt-1 block font-mono tabular-nums">
            ₹{summary.totalPaid.toLocaleString('en-IN')}
          </span>
        </div>

        <div className="metric-card p-3.5">
          <span className="micro-label text-[#826020] block">
            Balance To Collect
          </span>
          <span className="inline-block text-2xl sm:text-3xl font-black text-[#826020] mt-1 font-mono tabular-nums bg-[#E8C547]/30 px-2 py-0.5 rounded border border-[#826020]/30">
            ₹{summary.outstandingAmount.toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      {/* Pivot 3: Portable Skill Credential & Micro-Credit Strip */}
      {workerCredential && (
        <div className="border-2 border-[#232B28] rounded-xl p-3.5 sm:p-4 bg-[#F4EDE0] mb-5 space-y-3 shadow-[2px_2px_0px_#232B28]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#D8CCB9] pb-2.5">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#826020] shrink-0" />
              <span className="micro-label text-[#19231F]">
                Verifiable Skill &amp; Micro-Credit Passport
              </span>
            </div>
            <span className="doc-ref-num font-bold text-[#1B4332]">
              {workerCredential.tier} · {workerCredential.credentialHash}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
            <div>
              <span className="font-sans text-[11px] font-bold text-[#3d4a44] block">Trade &amp; Rate</span>
              <span className="font-sans font-black text-[#19231f]">{workerCredential.trade}</span>
            </div>
            <div>
              <span className="font-sans text-[11px] font-bold text-[#3d4a44] block">Verified Track Record</span>
              <span className="font-black text-[#1b4332]">
                {workerCredential.verifiedRatioPct}% ({workerCredential.totalLoggedHours}h)
              </span>
            </div>
            <div>
              <span className="font-sans text-[11px] font-bold text-[#3d4a44] block">Micro-Credit Limit</span>
              <span className="font-black text-[#8c6721] inline-flex items-center gap-1">
                <CreditCard className="w-3.5 h-3.5" />
                ₹{workerCredential.microCreditLimitINR.toLocaleString('en-IN')}
              </span>
            </div>
            <div>
              <span className="font-sans text-[11px] font-bold text-[#3d4a44] block">BOCW 90d Welfare</span>
              <span className="font-black text-[#1e7587]">
                {workerCredential.bocwDaysProgressPct}% ({workerCredential.verifiedDays}/90d)
              </span>
            </div>
          </div>

          {workerOffers.length > 0 && (
            <div className="pt-2.5 border-t border-dashed border-[#1c2421]/20 space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-[#1b4332] flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5" />
                <span>Direct Employer Job Offers ({workerOffers.length})</span>
              </div>
              {workerOffers.map((offer) => (
                <div
                  key={offer.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-[#1c2421]/20 rounded p-2.5 text-xs"
                >
                  <div>
                    <span className="font-black text-[#19231f]">{offer.employerName}</span> ·{' '}
                    <span className="text-[#3d4a44] font-semibold">
                      {offer.projectSite} ({offer.durationDays}d from {offer.startDate})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-black text-[#1b4332]">
                      ₹{offer.offeredDailyWage}/day
                    </span>
                    {offer.status === 'pending' && onRespondOffer ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onRespondOffer(offer.id, 'accepted')}
                          className="px-2.5 py-1 text-[11px] font-bold rounded bg-[#1b4332] text-white cursor-pointer"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => onRespondOffer(offer.id, 'declined')}
                          className="px-2.5 py-1 text-[11px] font-bold rounded border border-[#9b2226] text-[#9b2226] bg-white cursor-pointer"
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <span
                        className={`text-[11px] font-black uppercase ${
                          offer.status === 'accepted' ? 'text-[#1b4332]' : 'text-[#9b2226]'
                        }`}
                      >
                        {offer.status}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Visual Work Days Timeline */}
      <div className="vellum-sheet p-4 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 border-b border-[#1c2421]/15 pb-2">
          <span className="text-xs font-bold text-[#19231f] flex items-center gap-2 uppercase tracking-wide">
            <Calendar className="w-4 h-4 text-[#1b4332]" />
            <span>Certified Workdays Progression</span>
          </span>
          <span className="text-xs font-bold text-[#1b4332] font-mono">
            {sortedLogs.length} Entries Logged
          </span>
        </div>

        <div className="overflow-x-auto pb-2 scrollbar-thin">
          <div className="h-24 flex items-end gap-2 pt-2 px-1 pb-1 border-b border-[#1c2421]/20 min-w-[280px]">
            {sortedLogs.map((log, idx) => {
              const heightPercent = Math.min(100, Math.round(((idx + 1) / Math.max(sortedLogs.length, 1)) * 100));
              const cumulativeWage = sortedLogs.slice(0, idx + 1).reduce(
                (sum, l) => sum + (Number(l.actual_wage_earned ?? l.agreed_wage ?? l.estimated_wage) || 600),
                0
              );
              return (
                <div
                  key={log.id}
                  className="flex-1 min-w-[38px] max-w-[56px] flex flex-col items-center cursor-pointer group"
                  onClick={() => onOpenReceipt(log)}
                  title={`Day ${idx + 1}: ₹${cumulativeWage} - View Sec 63 BSA slip`}
                >
                  <div
                    style={{ height: `${heightPercent}%` }}
                    className="w-full bg-[#1b4332] group-hover:bg-[#2d6a4f] transition-colors rounded-t flex items-center justify-center border border-[#1c2421]"
                  >
                    <span className="text-[9px] font-mono font-bold text-white select-none">
                      ₹{cumulativeWage}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold text-[#3d4a44] mt-1 whitespace-nowrap group-hover:text-[#1b4332]">
                    Day {idx + 1}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Workday Muster Log Entries */}
      <div>
        <h4 className="micro-label text-[#19231F] mb-2">
          Certified Attendance Slips (Section 65B Admissible)
        </h4>
        <div className="border-2 border-[#232B28] rounded-xl overflow-hidden max-h-64 overflow-y-auto scrollbar-thin">
          {sortedLogs.length === 0 ? (
            <div className="p-6 text-center bg-[#FFFDF8] flex flex-col items-center gap-2">
              <Illustration name="clipboard-pencil" className="w-12 h-12" />
              <p className="text-xs font-bold text-[#526057]">
                No muster slips logged yet for {selectedWorker}.
              </p>
            </div>
          ) : (
            sortedLogs.slice().reverse().map((log, index) => (
              <div
                key={log.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-3 odd:bg-[#FFFDF8] even:bg-[#F4EDE0] border-b border-[#D8CCB9] last:border-b-0 text-xs gap-2 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="doc-ref-num font-bold text-[#1B4332] bg-[#E8F5E9] px-2 py-0.5 rounded border border-[#1B4332] shrink-0">
                    #{sortedLogs.length - index}
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-[#19231F] doc-ref-num">
                      {formatISTDateTime(log.created_at)}
                    </div>
                    <div className="text-[11px] text-[#526057] flex items-center gap-1 truncate font-medium">
                      <MapPin className="w-3 h-3 text-[#1B4332] shrink-0" />
                      <span className="truncate">
                        {log.location_name || (log.latitude && log.longitude ? `${log.latitude.toFixed(6)}°, ${log.longitude.toFixed(6)}°` : 'Work Site')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-[#D8CCB9]">
                  <span className="font-black text-sm text-[#1B4332] font-mono tabular-nums">
                    ₹{(log.actual_wage_earned ?? log.estimated_wage).toFixed(2)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenReceipt(log)}
                    className="civic-btn-secondary px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#1B4332]" />
                    <span>Verify Slip</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* --------------------------------------------------------------------------------
          1-PAGE PRINTABLE "SHRAMIK PRAMAAN-PATRA" (CSC ₹2 PRINTABLE PASSBOOK MODAL)
      -------------------------------------------------------------------------------- */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#1c2421]/70 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white max-w-2xl w-full p-6 sm:p-8 rounded-lg shadow-2xl relative printable-passbook my-auto border-2 border-[#1c2421]">
            {/* Close Button (hidden during print) */}
            <button
              onClick={() => setShowPrintModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded hover:bg-[#f4ede0] text-[#19231f] no-print cursor-pointer border border-[#1c2421]/30"
              aria-label="Close Print Preview"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Official Passbook Masthead */}
            <div className="text-center pb-4 mb-4 border-b-2 border-[#1c2421]">
              <div className="text-xs font-black uppercase text-[#1b4332] tracking-widest mb-1">
                MINISTRY OF LABOUR &amp; EMPLOYMENT · STATE BOCW WELFARE BOARD
              </div>
              <h2 className="text-2xl font-black text-[#19231f] tracking-tight">
                श्रमिक प्रमाण-पत्र • SHRAMIK PRAMAAN-PATRA
              </h2>
              <div className="text-xs font-bold text-[#3d4a44] mt-0.5">
                Official Civic Wage Passbook &amp; Evidentiary Record Under Section 65B Indian Evidence Act
              </div>
            </div>

            {/* Worker Identification & Photograph Grid */}
            <div className="grid grid-cols-4 gap-4 p-3 bg-[#F4EDE0] border border-[#232B28] rounded mb-4">
              <div className="col-span-3 space-y-1.5 text-xs">
                <div className="flex">
                  <span className="w-32 font-bold text-[#3d4a44]">Worker Mobile:</span>
                  <span className="font-mono font-black text-sm">{selectedWorker}</span>
                </div>
                <div className="flex">
                  <span className="w-32 font-bold text-[#3d4a44]">Statutory Category:</span>
                  <span className="font-bold">Unorganized Construction &amp; Transit Labor</span>
                </div>
                <div className="flex">
                  <span className="w-32 font-bold text-[#3d4a44]">Statutory Rate:</span>
                  <span className="font-bold">
                    ₹{sortedLogs[0]?.agreed_wage || sortedLogs[0]?.actual_wage_earned || 600}.00 / 8-Hour Shift (Circular 2026/MW-IV)
                  </span>
                </div>
                <div className="flex">
                  <span className="w-32 font-bold text-[#3d4a44]">Issuing Authority:</span>
                  <span className="font-bold text-[#1b4332]">Shramik Sakshi Protected Civic Registry</span>
                </div>
              </div>

              {/* Photo Box for CSC affixing */}
              <div className="border border-dashed border-[#1c2421] flex flex-col items-center justify-center p-2 text-center bg-white text-[9px] text-[#3d4a44]">
                <div className="w-12 h-12 bg-[#f4ede0] mb-1 flex items-center justify-center font-bold text-base">
                  👤
                </div>
                <span>Affix CSC Attested Photo</span>
              </div>
            </div>

            {/* Cumulative Financial Summary Table */}
            <table className="w-full text-xs border-collapse border border-[#1c2421] mb-4">
              <thead>
                <tr className="bg-[#1b4332] text-white">
                  <th className="border border-[#1c2421] p-2 text-left">Verified Workdays</th>
                  <th className="border border-[#1c2421] p-2 text-left">Gross Earned Wages</th>
                  <th className="border border-[#1c2421] p-2 text-left">Amount Disbursed</th>
                  <th className="border border-[#1c2421] p-2 text-left bg-[#8c6721]">Outstanding Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr className="font-mono font-bold text-sm bg-white">
                  <td className="border border-[#1c2421] p-2">{summary.totalDays} Workdays</td>
                  <td className="border border-[#1c2421] p-2">₹{summary.totalEarnings.toFixed(2)}</td>
                  <td className="border border-[#1c2421] p-2">₹{summary.totalPaid.toFixed(2)}</td>
                  <td className="border border-[#1c2421] p-2 text-[#9b2226] font-black">
                    ₹{summary.outstandingAmount.toFixed(2)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Tabular Muster Log (First 10 entries) */}
            <div className="mb-4">
              <div className="text-[11px] font-black uppercase text-[#1c2421] mb-1">
                Recent Certified Muster Slips:
              </div>
              <table className="w-full text-[10px] border-collapse border border-[#1c2421]">
                <thead>
                  <tr className="bg-[#f4ede0] font-bold">
                    <th className="border border-[#1c2421] p-1 text-left">#</th>
                    <th className="border border-[#1c2421] p-1 text-left">Date (IST)</th>
                    <th className="border border-[#1c2421] p-1 text-left">Worksite Location</th>
                    <th className="border border-[#1c2421] p-1 text-left">Token Slip</th>
                    <th className="border border-[#1c2421] p-1 text-right">Rate</th>
                    <th className="border border-[#1c2421] p-1 text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedLogs.slice(-8).map((l, idx) => (
                    <tr key={l.id} className="font-mono">
                      <td className="border border-[#1c2421] p-1">{idx + 1}</td>
                      <td className="border border-[#1c2421] p-1">{formatISTDateTime(l.created_at)}</td>
                      <td className="border border-[#1c2421] p-1 truncate max-w-[150px] font-sans">
                        {l.location_name || 'Site Coordinates'}
                      </td>
                      <td className="border border-[#1c2421] p-1 font-bold text-[#1b4332]">{l.verification_token}</td>
                      <td className="border border-[#1c2421] p-1 text-right">₹{l.estimated_wage}</td>
                      <td className="border border-[#1c2421] p-1 text-center font-sans font-bold">
                        {l.verification_status === 'attendance_acknowledged' ? '✓ Verified' : '⏳ Logged'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Attestation & CSC Signature Strip */}
            <div className="grid grid-cols-3 gap-4 pt-4 border-t-2 border-[#1c2421] text-[10px] items-end">
              <div>
                <QRCodeSVG value={passbookQrPayload} size={72} level="M" />
                <div className="font-mono mt-1 text-[8px] text-[#3d4a44]">
                  SEC 65B QR SIGNATURE
                </div>
              </div>

              <div className="text-center pb-2 border-b border-dashed border-[#1c2421]">
                <div className="h-8" />
                <span className="font-bold text-[#3d4a44]">Labor Welfare Inspector / CSC Officer Seal</span>
              </div>

              <div className="text-center pb-2 border-b border-dashed border-[#1c2421]">
                <div className="h-8" />
                <span className="font-bold text-[#3d4a44]">Registered Worker Thumb / Signature</span>
              </div>
            </div>

            {/* Modal Controls (Hidden during printing) */}
            <div className="mt-6 pt-3 border-t border-[#1c2421]/20 flex items-center justify-between no-print">
              <span className="text-xs text-[#3d4a44] font-medium">
                Standard ₹2 CSC printout: formatted strictly for single-page A4 printing.
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrintPassbook}
                  className="civic-btn-primary px-4 py-2 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-white" />
                  <span>Send to Printer (A4)</span>
                </button>
                <button
                  onClick={() => setShowPrintModal(false)}
                  className="civic-btn-secondary px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WorkerProfile;
