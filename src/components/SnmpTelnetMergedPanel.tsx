import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  KeyRound,
  LogIn,
  LogOut,
  Radio,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import { auth, formatFirebaseAuthError } from '../lib/firebase';
import {
  fetchAndSaveMergedToFirestore,
  loginStaffWithEmail,
  logoutStaff,
  OltBillingMergedFirestoreRow,
  OltSyncMetaFirestoreDoc,
  signInFirebaseOperator,
  startAuthGuardedAutoSave,
  subscribeToOltBillingMerged,
} from '../lib/firebaseSyncService';
import {
  getSavedOltBillingApiBase,
  loadCachedIspSyncSnapshot,
  loadMergedOltBilling,
  MergedOltBillingRowDto,
  OltBillingSyncMeta,
  saveOltBillingApiBase,
  triggerOltBillingSync,
} from '../utils/oltBillingClient';

interface SnmpTelnetMergedPanelProps {
  defaultOltIp?: string;
  defaultExpanded?: boolean;
}

export const SnmpTelnetMergedPanel: React.FC<SnmpTelnetMergedPanelProps> = ({
  defaultOltIp = '103.148.72.28',
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [dataSource, setDataSource] = useState<'api' | 'firestore'>('api');
  const [mode, setMode] = useState<'snmp' | 'telnet'>('snmp');
  const [oltIp, setOltIp] = useState(defaultOltIp);
  const [snmpCommunity, setSnmpCommunity] = useState('public');
  const [telnetPort, setTelnetPort] = useState(23);
  const [telnetUser, setTelnetUser] = useState('admin');
  const [telnetPassword, setTelnetPassword] = useState('');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(false);

  // Optional external relay server (e.g. local ISP LAN node server) + in-memory x-api-key
  const [apiBaseInput, setApiBaseInput] = useState<string>(() => getSavedOltBillingApiBase());
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [needsApiKeyPrompt, setNeedsApiKeyPrompt] = useState(false);

  // Query filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [attentionOnly, setAttentionOnly] = useState(false);

  // Live API state (hydrated immediately from localStorage isp_sync_cache for instant render)
  const [rows, setRows] = useState<MergedOltBillingRowDto[]>(
    () => loadCachedIspSyncSnapshot()?.data || []
  );
  const [meta, setMeta] = useState<OltBillingSyncMeta | null>(
    () => loadCachedIspSyncSnapshot()?.meta || null
  );
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Firebase Auth & Firestore Real-Time state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(() => auth.currentUser);
  const [authChecking, setAuthChecking] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [showEmailLogin, setShowEmailLogin] = useState(false);
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [firestoreRows, setFirestoreRows] = useState<OltBillingMergedFirestoreRow[]>([]);
  const [firestoreMeta, setFirestoreMeta] = useState<OltSyncMetaFirestoreDoc | null>(null);
  const [firestoreLoading, setFirestoreLoading] = useState(false);
  const [firestoreSaving, setFirestoreSaving] = useState(false);
  const [autoSaveFirestore, setAutoSaveFirestore] = useState(true);
  const [firestoreNotice, setFirestoreNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(
      auth,
      (u) => {
        setFirebaseUser(u);
        setAuthChecking(false);
      },
      (err) => {
        setAuthChecking(false);
        console.warn('Auth check skipped safely:', formatFirebaseAuthError(err));
      }
    );
    return () => unsub();
  }, []);

  const hasRowsRef = React.useRef(rows.length > 0);
  useEffect(() => {
    hasRowsRef.current = rows.length > 0;
  }, [rows.length]);

  const refreshMerged = useCallback(async () => {
    if (!hasRowsRef.current) {
      setLoading(true);
    }
    setErrorMsg(null);
    try {
      const res = await loadMergedOltBilling({
        search,
        status: statusFilter,
        attentionOnly,
        apiBase: apiBaseInput,
        apiKey: apiKeyInput,
      });
      setRows(res.data || []);
      setMeta(res.meta || null);
      setNeedsApiKeyPrompt(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load merged OLT + Billing data';
      setErrorMsg(msg);
      if (/401|403/.test(msg)) {
        setNeedsApiKeyPrompt(true);
      }
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, attentionOnly, apiBaseInput, apiKeyInput]);

  useEffect(() => {
    if (!expanded || dataSource !== 'api') return;
    void refreshMerged();
  }, [expanded, dataSource, refreshMerged]);

  // Real-time Firestore listener when Firestore mode is active and user is signed in
  useEffect(() => {
    if (!expanded || dataSource !== 'firestore') return;
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setFirestoreRows([]);
      setFirestoreMeta(null);
      setFirestoreLoading(false);
      return;
    }

    setFirestoreLoading(true);
    setErrorMsg(null);
    const unsubscribe = subscribeToOltBillingMerged(
      firebaseUser.uid,
      ({ rows: liveRows, syncMeta }) => {
        setFirestoreRows(liveRows);
        setFirestoreMeta(syncMeta);
        setFirestoreLoading(false);
      },
      (errMessage) => {
        setErrorMsg(errMessage);
        setFirestoreLoading(false);
      }
    );

    return () => unsubscribe();
  }, [expanded, dataSource, firebaseUser]);

  const handleSaveToFirestore = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setErrorMsg('Firestore-এ সেভ করতে প্রথমে Google দিয়ে সাইন-ইন করুন।');
      return;
    }
    setFirestoreSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetchAndSaveMergedToFirestore({
        search: '',
        status: 'ALL',
        attentionOnly: false,
        apiBase: apiBaseInput,
        apiKey: apiKeyInput,
      });
      setRows(res.rows);
      setMeta(res.meta);
      setFirestoreNotice(
        `${res.savedCount}টি রেকর্ড Firestore-এ সেভ হয়েছে (${new Date(res.persistedAt).toLocaleTimeString()})`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Firestore sync failed';
      setErrorMsg(msg);
      if (/401|403/.test(msg)) {
        setNeedsApiKeyPrompt(true);
      }
    } finally {
      setFirestoreSaving(false);
    }
  }, [firebaseUser, apiBaseInput, apiKeyInput]);

  // Auth-guarded 15-minute background diff-only auto-save to Firestore (conserves daily free quota)
  useEffect(() => {
    if (!expanded || !autoSaveFirestore) return;
    return startAuthGuardedAutoSave({
      apiBase: apiBaseInput,
      apiKey: apiKeyInput,
      intervalMs: 15 * 60_000,
      onRowsSaved: (res) => {
        setRows(res.rows);
        setMeta(res.meta);
        setFirestoreNotice(
          res.savedCount > 0
            ? `Auto-Save: পরিবর্তিত ${res.savedCount}টি রেকর্ড Firestore-এ সেভ হয়েছে (${new Date(res.persistedAt).toLocaleTimeString()})`
            : `Auto-Save: কোনো নতুন পরিবর্তন নেই (${new Date(res.persistedAt).toLocaleTimeString()})`
        );
      },
      onAuthRequired: () => {
        setFirestoreNotice('সাইন-ইন নেই — Firestore Auto-Save স্থগিত আছে।');
      },
      onError: (msg) => {
        setErrorMsg(msg);
      },
    });
  }, [expanded, autoSaveFirestore, apiBaseInput, apiKeyInput]);

  const handleFirebaseSignIn = async () => {
    setAuthBusy(true);
    setErrorMsg(null);
    try {
      await signInFirebaseOperator();
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffEmail.trim() || !staffPassword) return;
    setAuthBusy(true);
    setErrorMsg(null);
    try {
      const user = await loginStaffWithEmail(staffEmail, staffPassword);
      setStaffPassword('');
      setShowEmailLogin(false);
      if (!user.emailVerified) {
        setErrorMsg(
          'ইমেইল ভেরিফাইড নয় — Firestore নিরাপত্তার জন্য ইমেইল ভেরিফাই করুন অথবা Google Sign-In ব্যবহার করুন।'
        );
      }
    } catch (err) {
      setErrorMsg(`লগইন ব্যর্থ: ${formatFirebaseAuthError(err)}`);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleFirebaseSignOut = async () => {
    setAuthBusy(true);
    try {
      await logoutStaff();
      setAutoSaveFirestore(false);
      setFirestoreNotice('সাইন-আউট সম্পন্ন — Firestore Auto-Save বন্ধ হয়েছে।');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      saveOltBillingApiBase(apiBaseInput);
      const res = await triggerOltBillingSync(
        {
          oltIp: oltIp.trim(),
          mode,
          snmpCommunity: snmpCommunity.trim() || 'public',
          telnetPort: Number(telnetPort) || 23,
          telnetUsername: telnetUser.trim(),
          telnetPassword,
          enabled: autoSyncEnabled,
          intervalMs: 60_000,
        },
        apiBaseInput,
        apiKeyInput
      );
      setMeta(res.meta || null);
      setNeedsApiKeyPrompt(false);
      await refreshMerged();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SNMP/Telnet sync failed';
      setErrorMsg(msg);
      if (/401|403/.test(msg)) {
        setNeedsApiKeyPrompt(true);
      }
    } finally {
      setSyncing(false);
    }
  };

  const filteredFirestoreRows = useMemo(() => {
    const qText = search.trim().toLowerCase();
    return firestoreRows.filter((r) => {
      if (attentionOnly && !r.needsAttention) return false;
      if (statusFilter !== 'ALL') {
        const s = statusFilter.toUpperCase();
        const matchOlt = (r.oltStatus || '').toUpperCase() === s;
        const matchBill = (r.billingStatus || '').toUpperCase() === s;
        if (!matchOlt && !matchBill) return false;
      }
      if (!qText) return true;
      const hay = [
        r.customerId,
        r.name,
        r.phone,
        r.pppoeUser,
        r.onuMac,
        r.ponPort,
        r.packageName,
        r.oltIp,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(qText);
    });
  }, [firestoreRows, search, statusFilter, attentionOnly]);

  const activeRows: MergedOltBillingRowDto[] =
    dataSource === 'firestore' ? filteredFirestoreRows : rows;

  const summary = useMemo(() => {
    const baseList = dataSource === 'firestore' ? firestoreRows : rows;
    const total = baseList.length;
    const online = baseList.filter((r) => (r.oltStatus || '').toUpperCase() === 'ONLINE').length;
    const attention = baseList.filter((r) => Boolean(r.needsAttention)).length;
    const dueCount = baseList.filter((r) => {
      const bill = (r.billingStatus || '').toUpperCase();
      return Number(r.dueAmount || 0) > 0 || bill === 'DUE' || bill === 'OVERDUE';
    }).length;
    return { total, online, attention, dueCount };
  }, [dataSource, firestoreRows, rows]);

  const isTableLoading = dataSource === 'firestore' ? firestoreLoading : loading;

  return (
    <div className="rounded-xl bg-[#110C2E] border border-cyan-500/40 overflow-hidden text-xs">
      <div className="px-4 py-3 bg-[#17113F] border-b border-[#2B2264] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center shrink-0">
            {mode === 'telnet' ? (
              <Terminal className="w-3.5 h-3.5 text-amber-300" />
            ) : (
              <Radio className="w-3.5 h-3.5 text-cyan-300" />
            )}
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-white truncate">
              SNMP / Telnet OLT Auto-Sync Engine &amp; Firestore Real-Time Table
            </div>
            <div className="text-[11px] text-[#9E97C8] truncate">
              UDP 161 SNMP / TCP 23 Telnet (`{oltIp}`) + `/api/olt-billing/merged` + Live Firestore Sync
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/25 hover:bg-cyan-600/40 border border-cyan-400/45 text-cyan-100 font-semibold cursor-pointer shrink-0"
        >
          <Server className="w-3.5 h-3.5" />
          <span>{expanded ? 'Hide SNMP/Telnet Panel' : 'Open SNMP / Telnet Sync'}</span>
        </button>
      </div>

      {expanded && (
        <div className="p-4 space-y-3.5">
          {/* Source Switcher + Firestore Cloud Controls */}
          <div className="rounded-lg bg-[#181242] border border-[#2D2468] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex rounded-lg bg-[#110C2E] p-0.5 border border-[#342B75]">
              <button
                type="button"
                onClick={() => setDataSource('api')}
                className={`px-3 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  dataSource === 'api'
                    ? 'bg-cyan-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                Live API (`/api/olt-billing/merged`)
              </button>
              <button
                type="button"
                onClick={() => setDataSource('firestore')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  dataSource === 'firestore'
                    ? 'bg-violet-600 text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                <Database className="w-3 h-3" />
                <span>Firestore Real-Time (`onSnapshot`)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {authChecking ? (
                <span className="text-[11px] text-[#9E97C8]">অথেনটিকেশন যাচাই হচ্ছে...</span>
              ) : firebaseUser && firebaseUser.emailVerified ? (
                <>
                  <span className="text-[10.5px] text-emerald-300 font-medium hidden sm:inline">
                    সক্রিয়: {firebaseUser.email || firebaseUser.uid.slice(0, 8)}
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-violet-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSaveFirestore}
                      onChange={(e) => setAutoSaveFirestore(e.target.checked)}
                    />
                    <span>60s Auto-Save Cloud</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleSaveToFirestore()}
                    disabled={firestoreSaving}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white font-semibold cursor-pointer"
                  >
                    <CloudUpload className={`w-3.5 h-3.5 ${firestoreSaving ? 'animate-pulse' : ''}`} />
                    <span>{firestoreSaving ? 'সিঙ্ক হচ্ছে...' : 'এখনই Sync ও Save করুন'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleFirebaseSignOut()}
                    disabled={authBusy}
                    title="Sign out from Firebase"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>সাইন-আউট</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleFirebaseSignIn()}
                    disabled={authBusy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white font-semibold cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{authBusy ? 'Signing in...' : 'Google Sign-In for Firestore'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEmailLogin((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
                  >
                    <span>{showEmailLogin ? 'Hide Email Login' : 'Staff Email Login'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {showEmailLogin && (!firebaseUser || !firebaseUser.emailVerified) && (
            <form
              onSubmit={(e) => void handleEmailSignIn(e)}
              className="rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2.5 flex flex-wrap items-center gap-2"
            >
              <input
                type="email"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                placeholder="স্টাফ ইমেইল (Email)"
                required
                className="flex-1 min-w-[180px] rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
              />
              <input
                type="password"
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                placeholder="পাসওয়ার্ড (Password)"
                required
                className="flex-1 min-w-[150px] rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
              />
              <button
                type="submit"
                disabled={authBusy}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold cursor-pointer"
              >
                {authBusy ? 'Logging in...' : 'সাইন-ইন ও Auto-Save চালু'}
              </button>
            </form>
          )}

          {firestoreNotice && (
            <div className="rounded-lg bg-violet-500/15 border border-violet-400/40 px-3 py-1.5 text-[11px] text-violet-200 flex items-center justify-between gap-2">
              <span>{firestoreNotice}</span>
              {firestoreMeta?.persistedAt && (
                <span className="font-mono text-[10px] text-violet-300">
                  Cloud Rows: {firestoreMeta.totalRows} · Attention: {firestoreMeta.attentionCount ?? 0}
                </span>
              )}
            </div>
          )}

          {/* Mode + Target + Credentials */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-2">
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">Poll Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value === 'telnet' ? 'telnet' : 'snmp')}
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white font-semibold"
              >
                <option value="snmp">SNMP v2c (161)</option>
                <option value="telnet">Telnet CLI (23)</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">OLT IP</label>
              <input
                type="text"
                value={oltIp}
                onChange={(e) => setOltIp(e.target.value)}
                placeholder="103.148.72.28"
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white"
              />
            </div>

            {mode === 'snmp' ? (
              <div className="md:col-span-3">
                <label className="block text-[10.5px] text-[#9E97C8] mb-1">SNMP Community</label>
                <input
                  type="text"
                  value={snmpCommunity}
                  onChange={(e) => setSnmpCommunity(e.target.value)}
                  placeholder="public"
                  className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white"
                />
              </div>
            ) : (
              <>
                <div className="md:col-span-1">
                  <label className="block text-[10.5px] text-[#9E97C8] mb-1">Port</label>
                  <input
                    type="number"
                    value={telnetPort}
                    onChange={(e) => setTelnetPort(Number(e.target.value) || 23)}
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[10.5px] text-[#9E97C8] mb-1">Telnet User</label>
                  <input
                    type="text"
                    value={telnetUser}
                    onChange={(e) => setTelnetUser(e.target.value)}
                    placeholder="admin"
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[10.5px] text-[#9E97C8] mb-1">Telnet Pass</label>
                  <input
                    type="password"
                    value={telnetPassword}
                    onChange={(e) => setTelnetPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white"
                  />
                </div>
              </>
            )}

            <div className="md:col-span-4 flex items-end gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-200 cursor-pointer pb-1.5">
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                />
                <span>60s Auto Loop</span>
              </label>

              <button
                type="button"
                onClick={() => void handleSyncNow()}
                disabled={syncing}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white font-semibold cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Polling OLT...' : 'Sync SNMP/Telnet'}</span>
              </button>
            </div>
          </div>

          {/* Optional External LAN Relay API_BASE & In-Memory x-api-key */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                Optional Local/Custom Relay API_BASE (ফাঁকা রাখলে বিল্ট-ইন সার্ভার চলবে)
              </label>
              <input
                type="text"
                value={apiBaseInput}
                onChange={(e) => setApiBaseInput(e.target.value)}
                placeholder="Empty = built-in server (or http://localhost:8080)"
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-[11px] text-white placeholder:text-[#7870A6]"
              />
            </div>
            <div>
              <label className="block text-[10.5px] text-[#9E97C8] mb-1 flex items-center gap-1">
                <KeyRound className="w-3 h-3 text-amber-300" />
                <span>
                  x-api-key Header (শুধু OLT_API_KEY সেট করা থাকলে দিন — মেমোরিতে থাকবে)
                </span>
              </label>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={needsApiKeyPrompt ? 'Server requires x-api-key...' : 'Optional x-api-key'}
                className={`w-full rounded-lg bg-[#181242] border px-2.5 py-1.5 font-mono text-[11px] text-white placeholder:text-[#7870A6] ${
                  needsApiKeyPrompt ? 'border-amber-400' : 'border-[#342B75]'
                }`}
              />
            </div>
          </div>

          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-lg bg-[#181242] border border-[#2D2468] px-3 py-2">
              <div className="text-[10.5px] text-[#9E97C8]">মোট কাস্টমার</div>
              <div className="text-sm font-bold text-white tabular-nums">{summary.total}</div>
            </div>
            <div className="rounded-lg bg-[#181242] border border-emerald-500/35 px-3 py-2">
              <div className="text-[10.5px] text-emerald-300">Online</div>
              <div className="text-sm font-bold text-emerald-300 tabular-nums">{summary.online}</div>
            </div>
            <div className="rounded-lg bg-[#181242] border border-amber-500/35 px-3 py-2">
              <div className="text-[10.5px] text-amber-300">Due</div>
              <div className="text-sm font-bold text-amber-300 tabular-nums">{summary.dueCount}</div>
            </div>
            <div className="rounded-lg bg-[#181242] border border-rose-500/35 px-3 py-2">
              <div className="text-[10.5px] text-rose-300">Needs Attention</div>
              <div className="text-sm font-bold text-rose-300 tabular-nums">{summary.attention}</div>
            </div>
          </div>

          {/* Sync Meta Status */}
          {meta && dataSource === 'api' && (
            <div className="rounded-lg bg-[#181242] border border-[#2D2468] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                {meta.lastPollReachable ? (
                  <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Live {meta.lastPollSource.toUpperCase()} Connected ({meta.totalPolledOnus} ONUs)</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      Using Workspace OLT+Billing Cache
                      {meta.lastError ? ` · Direct ${meta.mode.toUpperCase()} error: ${meta.lastError}` : ''}
                    </span>
                  </span>
                )}
              </div>
              <div className="font-mono text-[#9E97C8] tabular-nums">
                Rows: <strong className="text-white">{meta.totalRows}</strong> · Attention:{' '}
                <strong className={meta.attentionCount > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                  {meta.attentionCount}
                </strong>
                {meta.lastSyncedAt ? ` · ${new Date(meta.lastSyncedAt).toLocaleTimeString()}` : ''}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg bg-rose-500/15 border border-rose-400/45 px-3 py-2 text-[11px] text-rose-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-cyan-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Name, Phone, PPPoE, MAC, PON Port..."
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] pl-8 pr-3 py-1.5 text-white placeholder:text-[#7870A6]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white"
            >
              <option value="ALL">Status: ALL</option>
              <option value="ONLINE">OLT: ONLINE</option>
              <option value="OFFLINE">OLT: OFFLINE</option>
              <option value="LOS">OLT: LOS</option>
              <option value="PAID">Billing: PAID</option>
              <option value="DUE">Billing: DUE</option>
              <option value="OVERDUE">Billing: OVERDUE</option>
            </select>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#181242] border border-[#342B75] text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={attentionOnly}
                onChange={(e) => setAttentionOnly(e.target.checked)}
              />
              <span>Needs Attention Only</span>
            </label>

            {dataSource === 'api' && (
              <button
                type="button"
                onClick={() => void refreshMerged()}
                disabled={loading}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                <span>Filter</span>
              </button>
            )}
          </div>

          {/* Merged Data Preview Table */}
          <div className="max-h-60 overflow-auto rounded-lg border border-[#2C2366]">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-[#181242] text-[#9E97C8] sticky top-0">
                <tr>
                  <th className="px-2.5 py-2">Customer / PPPoE</th>
                  <th className="px-2.5 py-2">PON / ONU MAC</th>
                  <th className="px-2.5 py-2">OLT Status</th>
                  <th className="px-2.5 py-2">Rx Power</th>
                  <th className="px-2.5 py-2">Package / Due</th>
                  <th className="px-2.5 py-2">Attention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#251E58]">
                {dataSource === 'firestore' && (!firebaseUser || !firebaseUser.emailVerified) ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-5 text-center text-amber-200">
                      Firestore Real-Time টেবিল দেখতে উপরের &quot;Google Sign-In for Firestore&quot; বাটনে ক্লিক করে সাইন-ইন করুন।
                    </td>
                  </tr>
                ) : activeRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-[#8B83B8]">
                      {isTableLoading
                        ? 'লোড হচ্ছে...'
                        : dataSource === 'firestore'
                        ? 'Firestore-এ এখনো কোনো রেকর্ড নেই — উপরের "এখনই Sync ও Save করুন" বাটনে ক্লিক করুন।'
                        : 'কোনো ম্যাচিং কাস্টমার পাওয়া যায়নি।'}
                    </td>
                  </tr>
                ) : (
                  activeRows.slice(0, 100).map((r) => (
                    <tr
                      key={r.customerId}
                      className={r.needsAttention ? 'bg-rose-500/8' : 'hover:bg-white/[0.02]'}
                    >
                      <td className="px-2.5 py-1.5">
                        <div className="font-semibold text-white">{r.name}</div>
                        <div className="font-mono text-[10px] text-cyan-300">
                          {r.pppoeUser} · {r.phone}
                        </div>
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-200">
                        <div>{r.ponPort || '--'}</div>
                        <div className="text-[10px] text-[#9E97C8]">{r.onuMac || '--'}</div>
                      </td>
                      <td className="px-2.5 py-1.5 font-mono">
                        <span
                          className={
                            r.oltStatus === 'ONLINE'
                              ? 'text-emerald-300 font-semibold'
                              : r.oltStatus === 'UNKNOWN'
                              ? 'text-slate-400'
                              : 'text-rose-300 font-semibold'
                          }
                        >
                          {r.oltStatus}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 font-mono tabular-nums">
                        <span
                          className={
                            r.rxPowerDbm === null
                              ? 'text-slate-400'
                              : r.rxPowerDbm < -27
                              ? 'text-rose-300 font-semibold'
                              : 'text-emerald-300'
                          }
                        >
                          {r.rxPowerDbm !== null ? `${r.rxPowerDbm.toFixed(2)} dBm` : '--'}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 font-mono">
                        <div className="text-white">{r.packageName}</div>
                        <div className="text-[10px] text-amber-300">
                          ৳{r.dueAmount} · {r.billingStatus}
                        </div>
                      </td>
                      <td className="px-2.5 py-1.5 font-semibold">
                        {r.needsAttention ? (
                          <span className="text-rose-300">Needs Attention</span>
                        ) : (
                          <span className="text-emerald-300">OK</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
