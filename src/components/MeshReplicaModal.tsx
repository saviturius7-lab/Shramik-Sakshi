import React, { useEffect, useState } from 'react';
import {
  X,
  RefreshCw,
  Download,
  Upload,
  CheckCircle2,
  WifiOff,
  Server,
  Clock,
  AlertCircle,
  Users,
  Cloud,
} from 'lucide-react';
import { ReplicaSnapshot, UserRole } from '../types';
import { useFirebaseOptional } from '../context/FirebaseContext';
import {
  exportReplicaBundleJson,
  importAndMergeReplicaBundle,
  loadReplicaSnapshot,
} from '../services/replicaEngine';
import { convergeWithMesh, MeshConnectionState, subscribeToMeshState } from '../services/replicaSyncClient';

interface MeshReplicaModalProps {
  isOpen: boolean;
  onClose: () => void;
  userRole: UserRole;
  onConverged: (snap: ReplicaSnapshot) => void;
}

export const MeshReplicaModal: React.FC<MeshReplicaModalProps> = ({
  isOpen,
  onClose,
  userRole,
  onConverged,
}) => {
  const firebase = useFirebaseOptional();
  const [snapshot, setSnapshot] = useState<ReplicaSnapshot | null>(null);
  const [meshState, setMeshState] = useState<MeshConnectionState | null>(null);
  const [isConverging, setIsConverging] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    loadReplicaSnapshot().then((s) => setSnapshot(s));
    const unsub = subscribeToMeshState((state, snap) => {
      setMeshState(state);
      if (snap) setSnapshot(snap);
    });
    return () => unsub();
  }, [isOpen]);

  if (!isOpen) return null;

  const handleConvergeNow = async () => {
    setErrorMsg(null);
    setStatusNote(null);
    setIsConverging(true);
    try {
      const merged = await convergeWithMesh(userRole);
      const cloudWrites = firebase?.firebaseUser ? await firebase.pushCloudNow(merged || undefined) : 0;
      if (merged) {
        setSnapshot(merged);
        onConverged(merged);
        setStatusNote(
          firebase?.firebaseUser
            ? `✓ Converged ${merged.events.length} true-log events across Mesh & Cloud Firestore (+${cloudWrites} cloud sync updates).`
            : `✓ Converged ${merged.events.length} true-log events across mesh peers.`
        );
      } else if (cloudWrites > 0) {
        setStatusNote(`✓ Pushed ${cloudWrites} updated records directly to Cloud Firestore.`);
      } else {
        setStatusNote('Device is currently offline. Full canonical log remains stored safely in IndexedDB.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Sync attempt failed.');
    } finally {
      setIsConverging(false);
    }
  };

  const handleExportBundle = async () => {
    setErrorMsg(null);
    const json = await exportReplicaBundleJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shramik_replica_${snapshot?.nodeId || 'node'}_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusNote('✓ Peer replica bundle downloaded. Any peer app can import it offline.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const raw = await file.text();
      const { merged, newEventsCount } = await importAndMergeReplicaBundle(raw);
      setSnapshot(merged);
      onConverged(merged);
      setStatusNote(`✓ Merged peer replica bundle (+${newEventsCount} new events converged).`);
      if (navigator.onLine) {
        await convergeWithMesh(userRole);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid replica bundle file.');
    } finally {
      e.target.value = '';
    }
  };

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  const events = snapshot?.events || [];
  const peers = snapshot?.peerNodes || [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mesh-replica-title"
      className="fixed inset-0 z-50 bg-[#19231F]/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="dossier-card w-full max-w-3xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150">
        <div className="roof-scallops" />

        <div className="p-4 sm:p-5 bg-[#F4EDE0] border-b-2 border-[#232B28] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#1E7587] text-[#FFFDF8] border-2 border-[#232B28] shadow-[2px_2px_0px_#232B28] flex items-center justify-center shrink-0">
              <Server className="w-5 h-5 text-[#E8C547]" />
            </div>
            <div>
              <span className="micro-label text-[#1E7587] block">
                DECENTRALIZED FULL-REPLICA NODE • ZERO CENTRAL SPOF
              </span>
              <h2 id="mesh-replica-title" className="font-display text-lg sm:text-xl font-black text-[#19231F]">
                Mesh Cloud &amp; Canonical True Log
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border-2 border-[#232B28] bg-[#FFFDF8] hover:bg-[#FCE5DF] text-[#19231F] cursor-pointer shadow-[2px_2px_0px_#232B28]"
            aria-label="Close Mesh Replica Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 bg-[#FFFDF8] space-y-4 max-h-[78vh] overflow-y-auto">
          {/* Device Node Identity & Mesh Status Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="metric-card p-3">
              <span className="micro-label text-[#526057] block">THIS DEVICE NODE</span>
              <span className="doc-ref-num font-bold text-[#172B63] break-all">
                {snapshot?.nodeId || meshState?.nodeId || 'NODE-LOCAL'}
              </span>
            </div>

            <div className="metric-card p-3">
              <span className="micro-label text-[#526057] block">MESH LINK</span>
              <span className="text-xs font-black text-[#1B4332] flex items-center gap-1.5 mt-0.5">
                {meshState?.wsConnected ? (
                  <>
                    <span className="w-2.5 h-2.5 rounded-full bg-[#1B4332] animate-pulse" />
                    <span>LIVE REAL-TIME</span>
                  </>
                ) : isOnline ? (
                  <span>HTTP CONVERGE</span>
                ) : (
                  <span className="text-[#826020] flex items-center gap-1">
                    <WifiOff className="w-3.5 h-3.5" /> OFFLINE CLOUD
                  </span>
                )}
              </span>
            </div>

            <div className="metric-card p-3">
              <span className="micro-label text-[#526057] block">TRUE-LOG EVENTS</span>
              <span className="font-mono text-base font-black text-[#19231F]">
                {events.length}
              </span>
            </div>

            <div className="metric-card p-3">
              <span className="micro-label text-[#526057] block">REPLICA RECORDS</span>
              <span className="font-mono text-xs font-bold text-[#19231F]">
                {snapshot?.workers.length || 0} Workers &bull; {snapshot?.logs.length || 0} Logs
              </span>
            </div>
          </div>

          {/* Shared Cloud Firestore Bridge (Web + Android App Sync) */}
          {firebase && (
            <div className="p-3.5 bg-[#F4EDE0] border-2 border-[#232B28] rounded-xl space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-[#172B63]" />
                  <span className="micro-label text-[#172B63]">
                    CLOUD FIRESTORE BRIDGE &bull; PROJECT {firebase.projectId}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                    firebase.firebaseUser
                      ? 'bg-[#E8F5E9] border-[#1B4332] text-[#1B4332]'
                      : 'bg-[#FFF9C4] border-[#826020] text-[#826020]'
                  }`}
                >
                  {firebase.firebaseUser
                    ? `LIVE • ${firebase.cloudStats.activeListeners} LISTENERS • ${firebase.cloudStats.cloudDocsSynced} DOCS`
                    : firebase.cloudReachable
                    ? 'SIGN IN REQUIRED FOR CLOUD SYNC'
                    : 'OFFLINE / LOCAL CACHE'}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-mono text-[11px] text-[#526057] break-all">
                  DB: {firebase.databaseId}
                  {firebase.firebaseUser?.email ? ` • Account: ${firebase.firebaseUser.email}` : ''}
                </div>
                {!firebase.firebaseUser ? (
                  <button
                    type="button"
                    disabled={firebase.isSigningIn || !isOnline}
                    onClick={() => firebase.signInWithGoogle(userRole)}
                    className="min-h-[36px] px-3 py-1 rounded-lg border-2 border-[#232B28] bg-[#172B63] hover:bg-[#1B4332] text-[#FFFFFF] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {firebase.isSigningIn ? 'Connecting...' : 'Connect Google Cloud'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => firebase.signOutGoogle()}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg border border-[#232B28] bg-[#FFFDF8] hover:bg-[#FCE5DF] text-xs font-bold text-[#CB382D] cursor-pointer"
                  >
                    Disconnect Cloud
                  </button>
                )}
              </div>

              {firebase.cloudStats.cloudWarning && (
                <div className="p-2 rounded-lg bg-[#FFF9C4] border border-[#826020] text-[11px] font-bold text-[#826020]">
                  Cloud Rule Notice: {firebase.cloudStats.cloudWarning}
                </div>
              )}
            </div>
          )}

          {statusNote && (
            <div className="p-3 bg-[#E8F5E9] border-2 border-[#1B4332] rounded-xl text-xs font-bold text-[#1B4332] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusNote}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-[#FCE5DF] border-2 border-[#CB382D] rounded-xl text-xs font-bold text-[#CB382D] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Action Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleConvergeNow}
              disabled={isConverging}
              className="civic-btn-primary px-4 py-2 text-xs font-extrabold flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 text-[#E8C547] ${isConverging ? 'animate-spin' : ''}`} />
              <span>{isConverging ? 'Converging...' : 'Converge All Devices Now'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportBundle}
              className="civic-btn-secondary px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4 text-[#1E7587]" />
              <span>Export Replica JSON</span>
            </button>

            <label className="civic-btn-brass px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>Import Peer Bundle (.json)</span>
              <input type="file" accept=".json" onChange={handleImportFile} className="hidden" />
            </label>
          </div>

          {/* Connected & Known Peer Devices */}
          {peers.length > 0 && (
            <div className="comic-inset p-3 space-y-2">
              <div className="micro-label text-[#526057] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#1E7587]" />
                <span>ACTIVE PEER CLOUD NODES ({peers.length})</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {peers.map((p) => (
                  <div
                    key={p.nodeId}
                    className="px-2.5 py-1.5 rounded-lg bg-[#FFFDF8] border border-[#232B28] text-[11px] font-mono font-bold flex items-center gap-1.5"
                  >
                    <span className={`w-2 h-2 rounded-full ${p.online ? 'bg-[#1B4332]' : 'bg-[#826020]'}`} />
                    <span>{p.nodeId}</span>
                    <span className="text-[#526057]">({p.role})</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Canonical True-Log Stream */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="micro-label text-[#19231F]">
                CANONICAL TRUE-LOG EVENT STREAM (LATEST {Math.min(events.length, 25)})
              </span>
              {snapshot?.lastConvergedAt && (
                <span className="doc-ref-num text-[#526057] flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  <span>Converged: {new Date(snapshot.lastConvergedAt).toLocaleTimeString()}</span>
                </span>
              )}
            </div>

            {events.length === 0 ? (
              <div className="vellum-sheet p-5 text-center text-xs font-bold text-[#526057]">
                No replica events recorded yet on this node. Register a worker, sign in, or punch attendance to begin logging.
              </div>
            ) : (
              <div className="border-2 border-[#232B28] rounded-xl overflow-hidden divide-y divide-[#D8CCB9]">
                {events.slice(0, 25).map((ev, idx) => (
                  <div
                    key={ev.eventId}
                    className={`p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      idx % 2 === 0 ? 'bg-[#FFFDF8]' : 'bg-[#F4EDE0]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-1.5 py-0.5 rounded bg-[#172B63] text-[#FFFDF8] font-mono text-[10px] font-bold">
                          {ev.type}
                        </span>
                        <span className="doc-ref-num font-bold text-[#19231F]">
                          #{ev.lamportClock} &bull; {ev.originNodeId}
                        </span>
                        {ev.actorPhone && (
                          <span className="font-mono text-[#1E7587] font-bold">{ev.actorPhone}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#526057] font-mono truncate mt-0.5">
                        Hash: {ev.eventHash.slice(0, 20)}...
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                          ev.syncedToMesh
                            ? 'bg-[#E8F5E9] border-[#1B4332] text-[#1B4332]'
                            : 'bg-[#FFF9C4] border-[#826020] text-[#826020]'
                        }`}
                      >
                        {ev.syncedToMesh ? 'SYNCED MESH' : 'QUEUED LOCAL'}
                      </span>
                      <span className="doc-ref-num text-[#526057]">
                        {new Date(ev.hlcTimestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MeshReplicaModal;
