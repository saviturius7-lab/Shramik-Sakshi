import React, { useEffect, useRef, useState } from 'react';
import { WorkLog } from '../types';
import { formatISTDateTime } from '../services/storage';
import { Search, Download, MapPin, ArrowUpDown, FileText, CheckCircle2, AlertCircle, Scale, Minimize2, Maximize2 } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { CourtEvidenceCertificateModal } from './CourtEvidenceCertificateModal';
import { DocumentHeaderMeta } from './DocumentHeaderMeta';
import { Illustration } from './illustrations/Illustration';

interface LedgerTableProps {
  logs: WorkLog[];
  onOpenReceipt: (log: WorkLog) => void;
  userRole?: string;
  onAttendanceAction?: (id: string, action: 'acknowledge' | 'dispute') => void;
  onMarkAttendance?: () => void;
}

export const LedgerTable: React.FC<LedgerTableProps> = ({ 
  logs, 
  onOpenReceipt,
  userRole = 'worker',
  onAttendanceAction,
  onMarkAttendance,
}) => {
  const { t } = useLanguage();
  const [searchTerm, setSearchTerm] = useState('');
  const [sortAsc, setSortAsc] = useState(false);
  const [courtExhibitLog, setCourtExhibitLog] = useState<WorkLog | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [transitionedIds, setTransitionedIds] = useState<Record<string, boolean>>({});
  const prevStatusMapRef = useRef<Record<string, string> | null>(null);

  // Animate rubber stamps ONLY on actual status transitions (never on initial render or 6s polling)
  useEffect(() => {
    const currentMap: Record<string, string> = {};
    logs.forEach((l) => {
      currentMap[l.id] = l.verification_status || l.status;
    });

    if (prevStatusMapRef.current === null) {
      prevStatusMapRef.current = currentMap;
      return;
    }

    const changed: Record<string, boolean> = {};
    let hasChanges = false;
    logs.forEach((l) => {
      const prev = prevStatusMapRef.current![l.id];
      const next = currentMap[l.id];
      if (prev && prev !== next) {
        changed[l.id] = true;
        hasChanges = true;
      }
    });

    prevStatusMapRef.current = currentMap;

    if (hasChanges) {
      setTransitionedIds((prev) => ({ ...prev, ...changed }));
      const timer = window.setTimeout(() => {
        setTransitionedIds((prev) => {
          const next = { ...prev };
          Object.keys(changed).forEach((id) => delete next[id]);
          return next;
        });
      }, 400);
      return () => window.clearTimeout(timer);
    }
  }, [logs]);

  const filteredLogs = logs
    .filter((log) => {
      const term = searchTerm.toLowerCase();
      return (
        log.phone_number.toLowerCase().includes(term) ||
        (log.raw_message && log.raw_message.toLowerCase().includes(term)) ||
        (log.location_name && log.location_name.toLowerCase().includes(term)) ||
        (log.verification_token && log.verification_token.toLowerCase().includes(term))
      );
    })
    .sort((a, b) => {
      const timeA = new Date(a.created_at).getTime();
      const timeB = new Date(b.created_at).getTime();
      return sortAsc ? timeA - timeB : timeB - timeA;
    });

  const exportCSV = () => {
    const headers = [
      'Slip Number',
      'Date & Time (IST)',
      'Worker Phone',
      'Work Place',
      'Daily Wage (INR)',
      'Verification Status',
      'Is Demo'
    ];

    const rows = filteredLogs.map((log) => [
      log.verification_token,
      `"${formatISTDateTime(log.created_at)}"`,
      `"${log.phone_number}"`,
      `"${(log.location_name || log.raw_message || '').replace(/"/g, '""')}"`,
      log.actual_wage_earned ?? log.estimated_wage ?? 600,
      log.verification_status || log.status,
      log.is_demo ? 'YES' : 'NO',
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance_register_${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const confirmedCount = filteredLogs.filter(
    (l) => (l.verification_status || l.status) === 'attendance_acknowledged'
  ).length;
  const totalDisplayedWages = filteredLogs.reduce(
    (sum, l) => sum + (l.actual_wage_earned ?? l.estimated_wage ?? 600),
    0
  );

  return (
    <div className="dossier-card doc-unfold p-4 sm:p-6 overflow-hidden">
      {/* Scalloped Roof Trim */}
      <div className="roof-scallops -mx-4 sm:-mx-6 -mt-4 sm:-mt-6 mb-4" />

      {/* Document Header Metadata */}
      <DocumentHeaderMeta
        recordNo={`MUSTER-${String(filteredLogs.length).padStart(3, '0')}`}
        issued={formatISTDateTime().slice(0, 10)}
        status={isMinimized ? 'MINIMIZED' : 'ACTIVE REGISTER'}
        reference="RULE 26 FORM V"
        accentTone="teal"
      />

      {/* Header */}
      <div
        className={`flex flex-col md:flex-row md:items-center md:justify-between gap-3 ${
          isMinimized ? 'mb-0 pb-0' : 'mb-5 border-b border-[#D8CCB9] pb-4'
        }`}
      >
        <div className="flex items-start gap-3">
          <span className="section-numeral text-[#1E7587]/25 select-none hidden sm:inline-block" aria-hidden="true">
            03
          </span>
          <Illustration name="clipboard-pencil" className="w-12 h-12 shrink-0 hidden sm:inline-flex" />
          <div>
            <div className="flex items-center gap-2.5 mb-1.5 flex-wrap">
              <span className="bg-[#1E7587] text-[#FFFFFF] border-2 border-[#232B28] micro-label px-2.5 py-0.5 rounded-lg shadow-[2px_2px_0px_#232B28]">
                {t.officialRegisterBadge}
              </span>
              <span className="doc-ref-num font-bold text-[#1B4332]">
                {filteredLogs.length} Records
              </span>
              {(userRole === 'employer' || userRole === 'administrator') && (
                <span className="bg-[#E8C547]/40 text-[#19231F] border border-[#232B28] micro-label px-2 py-0.5 rounded">
                  Supervisor Mode: Review &amp; Confirm
                </span>
              )}
            </div>
            <h3 className="font-display text-xl sm:text-2xl font-black text-[#19231F]">
              {t.musterScheduleTitle}
            </h3>
            {isMinimized ? (
              <p className="text-xs text-[#526057] mt-1 font-mono font-bold flex items-center gap-2 flex-wrap">
                <span>{confirmedCount} Confirmed</span>
                <span aria-hidden="true">•</span>
                <span className="text-[#1B4332]">₹{totalDisplayedWages.toLocaleString('en-IN')} Total Wages</span>
                {searchTerm && (
                  <>
                    <span aria-hidden="true">•</span>
                    <span className="text-[#1E7587]">Filter: &ldquo;{searchTerm}&rdquo;</span>
                  </>
                )}
              </p>
            ) : (
              <p className="text-xs sm:text-sm text-[#526057] mt-0.5 font-medium">
                {t.ledgerSubtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {!isMinimized && (
            <>
              {/* Search Input */}
              <div className="relative min-w-[220px]">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#1E7587]" />
                <input
                  type="text"
                  placeholder={t.filterPlaceholder}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="min-h-[44px] w-full pl-9 pr-3 py-2 bg-[#FFFDF8] border-2 border-[#232B28] rounded-xl text-xs sm:text-sm font-semibold text-[#19231F] placeholder-[#526057]/60 shadow-[2px_2px_0px_#232B28]"
                />
              </div>

              <button
                type="button"
                onClick={() => setSortAsc(!sortAsc)}
                className="comic-btn-cream inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold cursor-pointer"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-[#1E7587]" />
                <span>{sortAsc ? t.oldestBtn : t.newestBtn}</span>
              </button>

              <button
                type="button"
                onClick={exportCSV}
                className="comic-btn-teal inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{t.exportCsvBtn}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setIsMinimized((prev) => !prev)}
            aria-expanded={!isMinimized}
            aria-controls="daily-attendance-register-body"
            title={isMinimized ? 'Expand Daily Attendance Register' : 'Minimize Daily Attendance Register'}
            className={`${
              isMinimized ? 'comic-btn-teal font-extrabold' : 'comic-btn-cream font-bold'
            } inline-flex items-center gap-1.5 px-3 py-2 text-xs cursor-pointer`}
          >
            {isMinimized ? (
              <>
                <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                <span>Expand</span>
              </>
            ) : (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-[#1E7587] shrink-0" />
                <span>Minimize</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Ruled Ledger Table Container */}
      {!isMinimized && (
      <div id="daily-attendance-register-body" className="overflow-x-auto border-2 border-[#232B28] rounded-xl bg-[#FFFDF8]">
        <table className="w-full text-left text-xs sm:text-sm border-collapse">
          <thead>
            <tr className="bg-[#1E7587] text-[#FFFFFF] font-bold border-b-2 border-[#232B28] micro-label">
              <th className="py-3.5 px-3.5 whitespace-nowrap">Slip No.</th>
              <th className="py-3.5 px-3.5 whitespace-nowrap">Date &amp; Time</th>
              <th className="py-3.5 px-3.5 whitespace-nowrap">Worker Phone</th>
              <th className="py-3.5 px-3.5 whitespace-nowrap">Work Place</th>
              <th className="py-3.5 px-3.5 text-right whitespace-nowrap">Daily Wage</th>
              <th className="py-3.5 px-3.5 text-center whitespace-nowrap">Status (स्थिति)</th>
              <th className="py-3.5 px-3.5 text-center whitespace-nowrap">Open Slip</th>
            </tr>
          </thead>
          <tbody className="text-[#19231F]">
            {filteredLogs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 px-4 text-center bg-[#FFFDF8]">
                  <div className="flex flex-col items-center justify-center gap-3 max-w-md mx-auto">
                    <Illustration name="clipboard-pencil" className="w-16 h-16" />
                    <div>
                      <div className="font-display text-base font-black text-[#19231F]">
                        No Matching Attendance Slips
                      </div>
                      <p className="text-xs text-[#526057] font-medium mt-1">
                        {t.emptyLedgerText}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap justify-center">
                      {searchTerm && (
                        <button
                          type="button"
                          onClick={() => setSearchTerm('')}
                          className="civic-btn-secondary px-3.5 py-2 text-xs font-bold cursor-pointer"
                        >
                          Clear Filter
                        </button>
                      )}
                      {onMarkAttendance && (
                        <button
                          type="button"
                          onClick={onMarkAttendance}
                          className="civic-btn-primary px-4 py-2 text-xs font-extrabold cursor-pointer"
                        >
                          Mark Attendance Now
                        </button>
                      )}
                    </div>
                  </div>
                </td>
              </tr>
            ) : (
              filteredLogs.map((log) => {
                const status = log.verification_status || log.status;
                const isPending = status === 'location_submitted' || status === 'pending';
                const animateStamp = Boolean(transitionedIds[log.id]);

                return (
                  <tr
                    key={log.id}
                    className="odd:bg-[#FFFDF8] even:bg-[#F4EDE0] border-b border-[#D8CCB9] last:border-b-0 hover:bg-[#E9DFCF]/60 transition-colors duration-150 font-medium group"
                  >
                    <td className="py-3.5 px-3.5 doc-ref-num font-bold text-[#1E7587] whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>#{log.verification_token}</span>
                        {log.is_demo && (
                          <span className="text-[9px] bg-[#E8C547] text-[#19231F] border border-[#232B28] px-1.5 py-0.5 rounded font-black">
                            SAMPLE
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-3.5 whitespace-nowrap doc-ref-num text-[#526057]">
                      {formatISTDateTime(log.created_at)}
                    </td>
                    <td className="py-3.5 px-3.5 font-bold font-mono whitespace-nowrap text-[#19231F]">
                      {log.phone_number}
                    </td>
                    <td className="py-3.5 px-3.5 min-w-[170px] max-w-xs text-[#19231F] leading-snug">
                      <div className="flex items-start gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#CB382D] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <span className="line-clamp-2 text-xs font-bold text-[#19231F]">
                            {log.location_name || log.raw_message}
                          </span>
                          {log.latitude !== null && log.longitude !== null && !isNaN(Number(log.latitude)) && (
                            <div className="text-[10px] font-mono font-bold text-[#1B4332] flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <span>{Number(log.latitude).toFixed(6)}°, {Number(log.longitude).toFixed(6)}°</span>
                              <span className="bg-[#E5EAF5] text-[#172B63] px-1 rounded text-[9px] border border-[#172B63]/30">
                                ±{log.gps_accuracy_meters ? `${log.gps_accuracy_meters.toFixed(1)}m` : '4.5m'}
                              </span>
                              <span className="bg-[#E8F5E9] text-[#1B4332] px-1 rounded text-[9px] border border-[#1B4332]/40 font-black">
                                {log.evidence_grade ? log.evidence_grade.replace('_', ' ') : 'SEC 63 BSA'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3.5 text-right font-black text-[#1B4332] font-mono text-sm sm:text-base whitespace-nowrap tabular-nums">
                      ₹{(log.actual_wage_earned ?? log.estimated_wage ?? 600).toFixed(2)}
                    </td>
                    <td className="py-3.5 px-3.5 text-center whitespace-nowrap">
                      {status === 'attendance_acknowledged' && (
                        <span className={`stamp-acknowledged ${animateStamp ? 'stamp-animate' : ''}`}>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          ✓ Confirmed (पक्का)
                        </span>
                      )}
                      {status === 'location_matched' && (
                        <span className={`rubber-stamp-info ${animateStamp ? 'stamp-animate' : ''}`}>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          ✓ At Site (साइट पर)
                        </span>
                      )}
                      {status === 'location_submitted' && (
                        <span className={`stamp-submitted ${animateStamp ? 'stamp-animate' : ''}`}>
                          Pending (दर्ज हुआ)
                        </span>
                      )}
                      {status === 'attendance_disputed' && (
                        <span className={`stamp-disputed ${animateStamp ? 'stamp-animate' : ''}`}>
                          <AlertCircle className="w-3.5 h-3.5" />
                          Disputed (विवाद)
                        </span>
                      )}
                      {!['attendance_acknowledged', 'location_matched', 'location_submitted', 'attendance_disputed'].includes(status) && (
                        <span className={`stamp-submitted ${animateStamp ? 'stamp-animate' : ''}`}>
                          {status}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3.5 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5 flex-wrap">
                        {/* Employer Acknowledgement / Dispute buttons */}
                        {(userRole === 'employer' || userRole === 'administrator') && isPending && onAttendanceAction && (
                          <>
                            <button
                              type="button"
                              onClick={() => onAttendanceAction(log.id, 'acknowledge')}
                              className="comic-btn-emerald px-2.5 py-1 text-xs font-bold cursor-pointer"
                              title="Acknowledge Attendance"
                            >
                              ✓ Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => onAttendanceAction(log.id, 'dispute')}
                              className="civic-btn-danger px-2.5 py-1 text-xs font-bold cursor-pointer"
                              title="Dispute Attendance"
                            >
                              ✗ Dispute
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setCourtExhibitLog(log)}
                          className="comic-btn-emerald px-2.5 py-1.5 text-xs font-bold cursor-pointer flex items-center gap-1 shrink-0"
                          title="View Section 63 BSA Court Exhibit"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          <span>Court Exhibit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenReceipt(log)}
                          className="civic-btn-brass px-3 py-1.5 text-xs font-bold cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>View Slip</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}

      {/* Section 63 Court Exhibit Modal */}
      {courtExhibitLog && (
        <CourtEvidenceCertificateModal
          log={courtExhibitLog}
          onClose={() => setCourtExhibitLog(null)}
          allLogs={logs}
        />
      )}
    </div>
  );
};
