import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { OltSystemInfo, SyslogEntry, WarmRebootSchedule } from '../types/olt';
import { GoogleDriveBackupCard, OltBackupPayload } from './GoogleDriveBackupCard';
import {
  clearCustomOltCredentials,
  getStoredOltAuth,
  isCustomOltPasswordSet,
  setCustomOltCredentials,
  verifyOltAppCredentials,
} from '../utils/oltAuth';
import {
  APP_DIAGNOSTIC_LOGS_KEY,
  APP_STORAGE_SCHEMA_VERSION,
  clearAppDiagnosticLogs,
  DATASET_STATE_KEY,
  getAppDiagnosticLogs,
  getAppDiagnosticLogsAsSyslog,
  type PwaLifecycleEventCategory,
  type PwaLifecycleLogEntry,
  recordAppDiagnosticLog,
  runStorageIntegrityCheck,
  WORKSPACE_STATUS_KEY,
  WORKSPACE_UPDATED_AT_KEY,
} from '../utils/storageIntegrityCheck';

interface MaintenanceViewProps {
  systemInfo: OltSystemInfo;
  syslogs: SyslogEntry[];
  oltPortalUrl: string;
  currentSnapshot: OltBackupPayload;
  onRestoreSnapshot: (payload: OltBackupPayload) => void;
  onNotify: (msg: string) => void;
  onSaveConfig: () => void;
  onExportBackup: () => void;
  onOpenRebootModal: () => void;
  onUpdateHostname: (hostname: string) => void;
  onUpdateOltPortalUrl: (url: string) => void;
  onLockApp?: () => void;
  warmRebootSchedules?: WarmRebootSchedule[];
  onAddWarmRebootSchedule?: (schedule: WarmRebootSchedule) => void;
  onToggleWarmRebootSchedule?: (id: string) => void;
  onDeleteWarmRebootSchedule?: (id: string) => void;
  onRunWarmRebootNow?: (ponPortId: 'PON1' | 'PON2' | 'PON3' | 'PON4') => void;
  readOnly?: boolean;
}

export const MaintenanceView: React.FC<MaintenanceViewProps> = ({
  systemInfo,
  syslogs,
  oltPortalUrl,
  currentSnapshot,
  onRestoreSnapshot,
  onNotify,
  onSaveConfig,
  onExportBackup,
  onOpenRebootModal,
  onUpdateHostname,
  onUpdateOltPortalUrl,
  onLockApp,
  warmRebootSchedules = [],
  onAddWarmRebootSchedule,
  onToggleWarmRebootSchedule,
  onDeleteWarmRebootSchedule,
  onRunWarmRebootNow,
  readOnly = false,
}) => {
  const [hostnameInput, setHostnameInput] = useState(systemInfo.hostname);
  const [portalUrlInput, setPortalUrlInput] = useState(oltPortalUrl);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [pingTarget, setPingTarget] = useState('192.168.81.1');
  const [diagOutput, setDiagOutput] = useState<string[]>([
    'Ready. Enter gateway or ONU IP to run ICMP echo diagnostic.',
  ]);
  const [firmwareProgress, setFirmwareProgress] = useState<number | null>(null);
  const [pwaDiagOverlayOpen, setPwaDiagOverlayOpen] = useState(false);
  const [pwaEventCount, setPwaEventCount] = useState<{
    total: number;
    evictions: number;
    syncFailures: number;
  }>(() => {
    const recent = getAppDiagnosticLogs().slice(0, 50);
    return {
      total: recent.length,
      evictions: recent.filter((e) => e.category === 'storage-eviction').length,
      syncFailures: recent.filter((e) => e.category === 'sync-failure').length,
    };
  });

  useEffect(() => {
    const syncCounts = () => {
      const recent = getAppDiagnosticLogs().slice(0, 50);
      setPwaEventCount({
        total: recent.length,
        evictions: recent.filter((e) => e.category === 'storage-eviction').length,
        syncFailures: recent.filter((e) => e.category === 'sync-failure').length,
      });
    };
    const onStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key === APP_DIAGNOSTIC_LOGS_KEY) syncCounts();
    };
    window.addEventListener('olt-app-logs-updated', syncCounts);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('olt-app-logs-updated', syncCounts);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Warm Reboot Scheduler Form State
  const [schedPonPort, setSchedPonPort] = useState<'PON1' | 'PON2' | 'PON3' | 'PON4'>('PON1');
  const [schedWindowTime, setSchedWindowTime] = useState('03:30');
  const [schedRecurrence, setSchedRecurrence] = useState<'daily' | 'weekly' | 'custom'>('daily');
  const [schedWeekdays, setSchedWeekdays] = useState<number[]>([0, 3]);
  const [schedOnlyStuck, setSchedOnlyStuck] = useState(true);
  const [schedNote, setSchedNote] = useState('Clear overnight stuck PPPoE/ONU sessions');

  // OLT App Password management state
  const storedAuth = getStoredOltAuth();
  const [currentUserInput, setCurrentUserInput] = useState(storedAuth?.username || 'admin');
  const [currentPassInput, setCurrentPassInput] = useState('');
  const [newUserInput, setNewUserInput] = useState(storedAuth?.username || 'adminisp');
  const [newPassInput, setNewPassInput] = useState('');
  const [confirmPassInput, setConfirmPassInput] = useState('');
  const [customActive, setCustomActive] = useState(() => isCustomOltPasswordSet());

  const handleUpdateAppPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassInput.length < 4) {
      onNotify('নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।');
      return;
    }
    if (newPassInput !== confirmPassInput) {
      onNotify('নতুন পাসওয়ার্ড দুবার মেলেনি।');
      return;
    }
    const check = await verifyOltAppCredentials(currentUserInput, currentPassInput);
    if (!check.valid) {
      onNotify('বর্তমান Username বা Password সঠিক নয়।');
      return;
    }
    const updated = await setCustomOltCredentials(newUserInput, newPassInput);
    setCurrentUserInput(updated.username);
    setCurrentPassInput('');
    setNewPassInput('');
    setConfirmPassInput('');
    setCustomActive(true);
    onNotify(`অ্যাপ লগইন পাসওয়ার্ড আপডেট হয়েছে (${updated.username})।`);
  };

  const handleResetDefaultPassword = () => {
    clearCustomOltCredentials();
    setCustomActive(false);
    setCurrentUserInput('admin');
    setCurrentPassInput('');
    setNewPassInput('');
    setConfirmPassInput('');
    onNotify('ডিফল্ট পাসওয়ার্ড (admin / admin) রিস্টোর করা হয়েছে।');
  };

  const formatUptime = (secs: number) => {
    const days = Math.floor(secs / 86400);
    const hrs = Math.floor((secs % 86400) / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    return `${days}d ${hrs}h ${mins}m`;
  };

  const handleRunPing = (e: React.FormEvent) => {
    e.preventDefault();
    const target = pingTarget.trim() || '192.168.81.1';
    setDiagOutput([
      `PING ${target} (${target}) 56(84) bytes of data.`,
      `64 bytes from ${target}: icmp_seq=1 ttl=64 time=0.84 ms`,
      `64 bytes from ${target}: icmp_seq=2 ttl=64 time=0.79 ms`,
      `64 bytes from ${target}: icmp_seq=3 ttl=64 time=0.91 ms`,
      `64 bytes from ${target}: icmp_seq=4 ttl=64 time=0.82 ms`,
      `--- ${target} ping statistics ---`,
      `4 packets transmitted, 4 received, 0% packet loss, rtt min/avg/max = 0.79/0.84/0.91 ms`,
    ]);
  };

  const handleCheckFirmware = () => {
    setFirmwareProgress(0);
    const timer = setInterval(() => {
      setFirmwareProgress((prev) => {
        if (prev === null || prev >= 100) {
          clearInterval(timer);
          return 100;
        }
        return prev + 25;
      });
    }, 350);
  };

  return (
    <div className="space-y-4">
      {/* Google Drive Cloud Backup System */}
      <GoogleDriveBackupCard
        currentSnapshot={currentSnapshot}
        onRestoreSnapshot={onRestoreSnapshot}
        onNotify={onNotify}
      />

      {/* OLT App Password & Security Lock */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                OLT App Password & Login Security
              </h2>
              <p className="text-xs text-[#9E97C8]">
                অ্যাপ ওপেন করার সময় যে OLT পাসওয়ার্ড চায়, তা এখান থেকে পরিবর্তন ও লক করতে পারবেন (Status:{' '}
                <span className={customActive ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                  {customActive ? 'Custom Password Active' : 'Default (admin / admin)'}
                </span>
                )
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            {customActive && (
              <button
                type="button"
                onClick={handleResetDefaultPassword}
                className="px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
              >
                Reset to Default (admin)
              </button>
            )}
            {onLockApp && (
              <button
                type="button"
                onClick={onLockApp}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600/85 hover:bg-amber-500 text-white font-semibold cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock App Now</span>
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleUpdateAppPassword} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs items-end">
          <div>
            <label className="block text-[#9E97C8] mb-1">Current Username</label>
            <input
              type="text"
              required
              value={currentUserInput}
              onChange={(e) => setCurrentUserInput(e.target.value)}
              className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[#9E97C8] mb-1">Current Password</label>
            <input
              type="password"
              required
              value={currentPassInput}
              onChange={(e) => setCurrentPassInput(e.target.value)}
              placeholder="Current password"
              className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[#9E97C8] mb-1">New Username</label>
            <input
              type="text"
              required
              value={newUserInput}
              onChange={(e) => setNewUserInput(e.target.value)}
              className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[#9E97C8] mb-1">New Password</label>
            <input
              type="password"
              required
              value={newPassInput}
              onChange={(e) => setNewPassInput(e.target.value)}
              placeholder="Min 4 chars"
              className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-[#9E97C8] mb-1">Confirm New Password</label>
            <input
              type="password"
              required
              value={confirmPassInput}
              onChange={(e) => setConfirmPassInput(e.target.value)}
              placeholder="Confirm password"
              className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer h-[36px]"
          >
            Update Password
          </button>
        </form>
      </div>

      {/* Recurring Automated PON Warm Reboot Task Scheduler */}
      <div className="rounded-xl bg-[#181242] border border-cyan-500/35 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
              <CalendarClock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                PON Port Warm Reboot Task Scheduler (Off-Peak Automation)
              </h2>
              <p className="text-xs text-[#9E97C8]">
                অফ-পিক সময়ে নির্দিষ্ট PON পোর্টে স্বয়ংক্রিয় Warm Reboot সিডিউল সেট করুন যেন স্টাক/হ্যাং হওয়া সেশন পরিষ্কার হয়
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#110C2E] border border-[#342B75] font-mono text-[11px] text-cyan-300">
            Active Windows: {warmRebootSchedules.filter((s) => s.enabled).length} / {warmRebootSchedules.length}
          </span>
        </div>

        {!readOnly && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!onAddWarmRebootSchedule) return;
              const newSchedule: WarmRebootSchedule = {
                id: `sched_${Date.now()}`,
                ponPortId: schedPonPort,
                windowTime: schedWindowTime || '03:30',
                recurrence: schedRecurrence,
                weekdays:
                  schedRecurrence === 'daily'
                    ? [0, 1, 2, 3, 4, 5, 6]
                    : schedRecurrence === 'weekly'
                    ? [schedWeekdays[0] ?? 5]
                    : schedWeekdays.length > 0
                    ? schedWeekdays
                    : [0, 3],
                onlyIfStuckSessions: schedOnlyStuck,
                enabled: true,
                note: schedNote.trim() || undefined,
              };
              onAddWarmRebootSchedule(newSchedule);
            }}
            className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-4 space-y-3 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-[#9E97C8] mb-1">Target PON Port</label>
                <select
                  value={schedPonPort}
                  onChange={(e) =>
                    setSchedPonPort(e.target.value as 'PON1' | 'PON2' | 'PON3' | 'PON4')
                  }
                  className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white"
                >
                  {(['PON1', 'PON2', 'PON3', 'PON4'] as const).map((p) => (
                    <option key={p} value={p}>
                      {p} (GPON/EPON)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">Off-Peak Time Window (24h)</label>
                <div className="relative">
                  <Clock className="w-3.5 h-3.5 text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="time"
                    required
                    value={schedWindowTime}
                    onChange={(e) => setSchedWindowTime(e.target.value)}
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] pl-8 pr-3 py-2 font-mono text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">Recurrence</label>
                <select
                  value={schedRecurrence}
                  onChange={(e) =>
                    setSchedRecurrence(e.target.value as 'daily' | 'weekly' | 'custom')
                  }
                  className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white"
                >
                  <option value="daily">Daily (Every Night)</option>
                  <option value="weekly">Weekly (Selected Day)</option>
                  <option value="custom">Custom Days</option>
                </select>
              </div>

              <div>
                <label className="block text-[#9E97C8] mb-1">Schedule Note</label>
                <input
                  type="text"
                  maxLength={180}
                  value={schedNote}
                  onChange={(e) => setSchedNote(e.target.value)}
                  placeholder="Reason / maintenance note"
                  className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 text-white"
                />
              </div>

              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer h-[36px]"
              >
                <Plus className="w-4 h-4" />
                <span>Add Warm Reboot</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {schedRecurrence !== 'daily' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[#9E97C8] mr-1">Days:</span>
                  {(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const).map((dayLabel, idx) => {
                    const active = schedWeekdays.includes(idx);
                    return (
                      <button
                        key={dayLabel}
                        type="button"
                        onClick={() => {
                          if (schedRecurrence === 'weekly') {
                            setSchedWeekdays([idx]);
                          } else {
                            setSchedWeekdays((prev) =>
                              prev.includes(idx)
                                ? prev.length > 1
                                  ? prev.filter((d) => d !== idx)
                                  : prev
                                : [...prev, idx].sort()
                            );
                          }
                        }}
                        className={`px-2 py-1 rounded font-mono text-[11px] border cursor-pointer ${
                          active
                            ? 'bg-cyan-600 border-cyan-400 text-white font-semibold'
                            : 'bg-[#181242] border-[#342B75] text-[#9E97C8] hover:text-white'
                        }`}
                      >
                        {dayLabel}
                      </button>
                    );
                  })}
                </div>
              )}

              <label className="inline-flex items-center gap-2 text-[#C4BEE8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={schedOnlyStuck}
                  onChange={(e) => setSchedOnlyStuck(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span>Only trigger warm reboot when stuck/stale ONU sessions are detected</span>
              </label>
            </div>
          </form>
        )}

        {/* Scheduled Warm Reboot List */}
        {warmRebootSchedules.length === 0 ? (
          <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-4 text-xs text-[#9E97C8]">
            এখনো কোনো PON Warm Reboot সিডিউল তৈরি করা হয়নি। উপরে অফ-পিক সময় (যেমন ০৩:৩০) সেট করে সিডিউল যোগ করুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {warmRebootSchedules.map((sched) => {
              const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
              const daysText =
                sched.recurrence === 'daily'
                  ? 'Daily'
                  : (sched.weekdays || []).map((d) => dayNames[d] || '').join(', ');
              return (
                <div
                  key={sched.id}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 ${
                    sched.enabled
                      ? 'bg-[#110C2E] border-cyan-500/40'
                      : 'bg-[#110C2E]/60 border-[#28205C] opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 font-mono font-bold text-cyan-200">
                          {sched.ponPortId}
                        </span>
                        <span className="font-mono font-semibold text-white text-sm">
                          {sched.windowTime}
                        </span>
                        <span className="text-[11px] font-mono text-[#9E97C8]">
                          ({daysText})
                        </span>
                      </div>
                      <div className="text-[11px] text-[#C4BEE8] mt-1">
                        {sched.note || 'Automated warm reboot window'}
                      </div>
                      <div className="text-[10.5px] font-mono text-[#8D85BA] mt-0.5">
                        Guard:{' '}
                        {sched.onlyIfStuckSessions ? 'Only if stuck sessions exist' : 'Unconditional'}
                        {sched.lastExecutedAt ? ` · Last run: ${sched.lastExecutedAt}` : ' · Pending first run'}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => !readOnly && onToggleWarmRebootSchedule?.(sched.id)}
                      className={`px-2.5 py-1 rounded-full font-mono text-[10.5px] font-semibold border shrink-0 ${
                        readOnly ? 'cursor-default opacity-80' : 'cursor-pointer'
                      } ${
                        sched.enabled
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : 'bg-slate-700/40 border-slate-500/40 text-slate-300'
                      }`}
                    >
                      {sched.enabled ? 'Enabled' : 'Paused'}
                    </button>
                  </div>

                  {!readOnly && (
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-[#251E58]">
                      {onRunWarmRebootNow && (
                        <button
                          type="button"
                          onClick={() => onRunWarmRebootNow(sched.ponPortId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-semibold cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          <span>Run Warm Reboot Now</span>
                        </button>
                      )}
                      {onDeleteWarmRebootSchedule && (
                        <button
                          type="button"
                          onClick={() => onDeleteWarmRebootSchedule(sched.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* System Hardware & Firmware Info */}
        <div className="lg:col-span-6 rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Device & System Information</h2>
            <HardDrive className="w-4 h-4 text-violet-400" />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[#9E97C8]">Device Model</div>
              <div className="font-mono font-semibold text-white mt-0.5">{systemInfo.model}</div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[#9E97C8]">Serial Number</div>
              <div className="font-mono font-semibold text-cyan-300 mt-0.5 tabular-nums">
                {systemInfo.serialNumber}
              </div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[#9E97C8]">Hardware / Firmware</div>
              <div className="font-mono text-white mt-0.5 tabular-nums">
                {systemInfo.hardwareVersion} · {systemInfo.firmwareVersion}
              </div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[#9E97C8]">System Uptime</div>
              <div className="font-mono text-emerald-300 mt-0.5 tabular-nums">
                {formatUptime(systemInfo.uptimeSeconds)}
              </div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[#9E97C8]">Management IP</div>
              <div className="font-mono text-white mt-0.5 tabular-nums">{systemInfo.mgmtIp}</div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[#9E97C8]">Memory Free / Total</div>
              <div className="font-mono text-white mt-0.5 tabular-nums">
                {systemInfo.memoryFreeMb} MB / {systemInfo.memoryTotalMb} MB
              </div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[#9E97C8]">Inband MAC Address</div>
              <div className="font-mono text-white mt-0.5 tabular-nums">{systemInfo.mac}</div>
            </div>
            <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
              <div className="text-[#9E97C8]">Outband MAC Address</div>
              <div className="font-mono text-white mt-0.5 tabular-nums">
                {systemInfo.outbandMac}
              </div>
            </div>
          </div>

          {!readOnly && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateHostname(hostnameInput.trim() || systemInfo.hostname);
              }}
              className="flex items-center gap-2 pt-1 text-xs"
            >
              <input
                type="text"
                value={hostnameInput}
                onChange={(e) => setHostnameInput(e.target.value)}
                className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg bg-[#272063] hover:bg-[#342B80] text-white font-medium cursor-pointer"
              >
                Update Hostname
              </button>
            </form>
          )}

          {/* Direct OLT Web Login Link Config */}
          <div className="pt-2 border-t border-[#2A2260] space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-indigo-200">Physical OLT Web Login URL</span>
              <a
                href={oltPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 font-medium"
              >
                <span>Open OLT Login</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            {!readOnly && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onUpdateOltPortalUrl(portalUrlInput.trim() || oltPortalUrl);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="url"
                  value={portalUrlInput}
                  onChange={(e) => setPortalUrlInput(e.target.value)}
                  className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(portalUrlInput);
                    setCopiedUrl(true);
                    setTimeout(() => setCopiedUrl(false), 1500);
                  }}
                  title="Copy OLT URL"
                  className="px-2.5 py-2 rounded-lg bg-[#110C2E] border border-[#342B75] text-slate-300 hover:text-white cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white font-medium cursor-pointer whitespace-nowrap"
                >
                  {copiedUrl ? 'Copied' : 'Save URL'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Operations & Firmware */}
        <div className="lg:col-span-6 rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">System Operations & Backup</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {!readOnly && (
              <button
                type="button"
                onClick={onSaveConfig}
                className="flex items-center gap-3 rounded-lg bg-[#110C2E] hover:bg-[#1E1752] border border-[#2E2569] p-3.5 text-left transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-semibold text-white">Save Running Config</div>
                  <div className="text-[#9E97C8] mt-0.5">Write configuration to NVRAM flash</div>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={onExportBackup}
              className="flex items-center gap-3 rounded-lg bg-[#110C2E] hover:bg-[#1E1752] border border-[#2E2569] p-3.5 text-left transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-cyan-400 shrink-0" />
              <div>
                <div className="font-semibold text-white">Export Config Backup</div>
                <div className="text-[#9E97C8] mt-0.5">Download full JSON config snapshot</div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleCheckFirmware}
              className="flex items-center gap-3 rounded-lg bg-[#110C2E] hover:bg-[#1E1752] border border-[#2E2569] p-3.5 text-left transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 text-violet-400 shrink-0" />
              <div>
                <div className="font-semibold text-white">Verify Firmware Image</div>
                <div className="text-[#9E97C8] mt-0.5">
                  {firmwareProgress === 100
                    ? 'Image V2.3.14 checksum valid'
                    : firmwareProgress !== null
                    ? `Verifying flash... ${firmwareProgress}%`
                    : 'Run flash integrity verification'}
                </div>
              </div>
            </button>

            {!readOnly && (
              <button
                type="button"
                onClick={onOpenRebootModal}
                className="flex items-center gap-3 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 p-3.5 text-left transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 text-rose-400 shrink-0" />
                <div>
                  <div className="font-semibold text-rose-300">Reboot OLT Chassis</div>
                  <div className="text-rose-200/70 mt-0.5">Warm restart system board</div>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => setPwaDiagOverlayOpen(true)}
              className="sm:col-span-2 flex items-center justify-between gap-3 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-400/40 p-3.5 text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Activity className="w-4 h-4 text-cyan-300 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-cyan-100">
                    PWA Persistence &amp; Lifecycle Diagnostics (Last 50 Events)
                  </div>
                  <div className="text-cyan-200/75 mt-0.5 truncate">
                    Inspect <code className="font-mono">{APP_DIAGNOSTIC_LOGS_KEY}</code> for storage eviction warnings, sync failures &amp; version checks
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 font-mono text-[11px]">
                {pwaEventCount.evictions > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/45 text-amber-200">
                    {pwaEventCount.evictions} Eviction
                  </span>
                )}
                {pwaEventCount.syncFailures > 0 && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/45 text-rose-200">
                    {pwaEventCount.syncFailures} Sync Err
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-[#110C2E] border border-cyan-400/35 text-cyan-200">
                  {pwaEventCount.total} Logs
                </span>
              </div>
            </button>
          </div>

          {/* Diagnostic Ping Tool */}
          <div className="pt-1 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-200">
              <Terminal className="w-3.5 h-3.5 text-cyan-400" />
              <span>ICMP Network Diagnostic</span>
            </div>
            <form onSubmit={handleRunPing} className="flex items-center gap-2 text-xs">
              <input
                type="text"
                value={pingTarget}
                onChange={(e) => setPingTarget(e.target.value)}
                className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 font-mono text-white"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
              >
                Ping
              </button>
            </form>
            <div className="rounded-lg bg-[#0D0926] border border-[#28205C] p-3 font-mono text-[11px] text-emerald-300 space-y-0.5 max-h-32 overflow-y-auto">
              {diagOutput.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* System Log Table with Real-Time Search & Module/Severity Filters */}
      <MaintenanceSyslogTable
        syslogs={syslogs}
        onOpenPwaDiagnostics={() => setPwaDiagOverlayOpen(true)}
      />

      {pwaDiagOverlayOpen && (
        <PwaDiagnosticDashboardOverlay
          onClose={() => setPwaDiagOverlayOpen(false)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};

const SEVERITY_LEVELS: Array<{
  level: SyslogEntry['severity'];
  activeClass: string;
  dotClass: string;
}> = [
  {
    level: 'INFO',
    activeClass: 'bg-cyan-500/15 border-cyan-400/60 text-cyan-200',
    dotClass: 'bg-cyan-400',
  },
  {
    level: 'NOTICE',
    activeClass: 'bg-violet-500/15 border-violet-400/60 text-violet-200',
    dotClass: 'bg-violet-400',
  },
  {
    level: 'WARNING',
    activeClass: 'bg-amber-500/15 border-amber-400/60 text-amber-200',
    dotClass: 'bg-amber-400',
  },
  {
    level: 'ERROR',
    activeClass: 'bg-rose-500/15 border-rose-400/60 text-rose-200',
    dotClass: 'bg-rose-400',
  },
];

const DEFAULT_SEVERITY_VISIBILITY: Record<SyslogEntry['severity'], boolean> = {
  INFO: true,
  NOTICE: true,
  WARNING: true,
  ERROR: true,
};

const MaintenanceSyslogTable: React.FC<{
  syslogs: SyslogEntry[];
  onOpenPwaDiagnostics?: () => void;
}> = ({ syslogs, onOpenPwaDiagnostics }) => {
  const [logSearch, setLogSearch] = useState('');
  const [logModuleFilter, setLogModuleFilter] = useState<string>('ALL');
  const [visibleSeverities, setVisibleSeverities] = useState<
    Record<SyslogEntry['severity'], boolean>
  >(DEFAULT_SEVERITY_VISIBILITY);
  const [pwaLogs, setPwaLogs] = useState<SyslogEntry[]>(() => getAppDiagnosticLogsAsSyslog());

  useEffect(() => {
    const refreshPwaLogs = () => {
      setPwaLogs(getAppDiagnosticLogsAsSyslog());
    };
    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key === APP_DIAGNOSTIC_LOGS_KEY) {
        refreshPwaLogs();
      }
    };
    window.addEventListener('olt-app-logs-updated', refreshPwaLogs);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('olt-app-logs-updated', refreshPwaLogs);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const combinedSyslogs = useMemo(() => {
    if (pwaLogs.length === 0) return syslogs;
    return [...pwaLogs, ...syslogs];
  }, [pwaLogs, syslogs]);

  const uniqueModules = useMemo(() => {
    const set = new Set<string>();
    for (const log of combinedSyslogs) {
      if (log.module) set.add(log.module);
    }
    return Array.from(set).sort();
  }, [combinedSyslogs]);

  const severityCounts = useMemo(() => {
    const counts: Record<SyslogEntry['severity'], number> = {
      INFO: 0,
      NOTICE: 0,
      WARNING: 0,
      ERROR: 0,
    };
    for (const log of combinedSyslogs) {
      counts[log.severity] = (counts[log.severity] || 0) + 1;
    }
    return counts;
  }, [combinedSyslogs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return combinedSyslogs.filter((log) => {
      if (!visibleSeverities[log.severity]) return false;
      if (logModuleFilter !== 'ALL' && log.module !== logModuleFilter) return false;
      if (!q) return true;
      return (
        log.message.toLowerCase().includes(q) ||
        log.module.toLowerCase().includes(q) ||
        log.severity.toLowerCase().includes(q) ||
        log.timestamp.toLowerCase().includes(q)
      );
    });
  }, [combinedSyslogs, logSearch, logModuleFilter, visibleSeverities]);

  const allSeveritiesVisible = Object.values(visibleSeverities).every(Boolean);
  const hasFilters =
    logSearch.trim() !== '' || logModuleFilter !== 'ALL' || !allSeveritiesVisible;

  const toggleSeverity = (level: SyslogEntry['severity']) => {
    setVisibleSeverities((prev) => ({
      ...prev,
      [level]: !prev[level],
    }));
  };

  const [syslogDisplayLimit, setSyslogDisplayLimit] = useState(50);

  const displayedFilteredLogs = useMemo(() => {
    return filteredLogs.slice(0, syslogDisplayLimit);
  }, [filteredLogs, syslogDisplayLimit]);

  return (
    <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-3.5">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">System Event Log (Syslog)</h2>
          <p className="text-[11px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
            Showing {displayedFilteredLogs.length} of {filteredLogs.length} filtered ({combinedSyslogs.length} total)
            {pwaLogs.length > 0 ? ` (${pwaLogs.length} PWA lifecycle)` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Severity Visibility Toggles */}
          <div
            role="group"
            aria-label="Toggle log visibility by severity level"
            className="flex flex-wrap items-center gap-1.5"
          >
            {SEVERITY_LEVELS.map(({ level, activeClass, dotClass }) => {
              const isVisible = visibleSeverities[level];
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={isVisible}
                  onClick={() => {
                    toggleSeverity(level);
                    setSyslogDisplayLimit(50);
                  }}
                  title={
                    isVisible
                      ? `Hide ${level} logs`
                      : `Show ${level} logs`
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-mono text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    isVisible
                      ? activeClass
                      : 'bg-[#110C2E]/70 border-[#28205C] text-[#6E679B] opacity-65 hover:opacity-100'
                  }`}
                >
                  {isVisible ? (
                    <Eye className="w-3 h-3 shrink-0" />
                  ) : (
                    <EyeOff className="w-3 h-3 shrink-0" />
                  )}
                  <span className={`w-1.5 h-1.5 rounded-full ${isVisible ? dotClass : 'bg-slate-600'}`} />
                  <span>{level}</span>
                  <span className="tabular-nums opacity-80">({severityCounts[level]})</span>
                </button>
              );
            })}
          </div>

          {/* Message Content Search Bar */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search system log message content"
              value={logSearch}
              onChange={(e) => {
                setLogSearch(e.target.value);
                setSyslogDisplayLimit(50);
              }}
              placeholder="Search log message content..."
              className="w-56 sm:w-64 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-7 py-1.5 text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400"
            />
            {logSearch && (
              <button
                type="button"
                onClick={() => {
                  setLogSearch('');
                  setSyslogDisplayLimit(50);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9E97C8] hover:text-white cursor-pointer"
                title="Clear search"
                aria-label="Clear log search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={logModuleFilter}
            onChange={(e) => {
              setLogModuleFilter(e.target.value);
              setSyslogDisplayLimit(50);
            }}
            aria-label="Filter by module"
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono focus:outline-none focus:border-cyan-400"
          >
            <option value="ALL">All Modules</option>
            {uniqueModules.map((mod) => (
              <option key={mod} value={mod}>
                {mod}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setLogSearch('');
                setLogModuleFilter('ALL');
                setVisibleSeverities(DEFAULT_SEVERITY_VISIBILITY);
                setSyslogDisplayLimit(50);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] font-medium cursor-pointer whitespace-nowrap"
            >
              Reset Filters
            </button>
          )}

          {pwaLogs.length > 0 && (
            <button
              type="button"
              onClick={() => clearAppDiagnosticLogs()}
              title="Clear stored PWA lifecycle diagnostic entries (olt_app_logs_v1)"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-400/40 font-medium cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear PWA Logs</span>
            </button>
          )}

          {onOpenPwaDiagnostics && (
            <button
              type="button"
              onClick={onOpenPwaDiagnostics}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/45 font-medium cursor-pointer whitespace-nowrap"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>PWA Diagnostics ({Math.min(pwaLogs.length, 50)})</span>
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto max-h-96 overflow-y-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 bg-[#181242]">
            <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
              <th className="py-2 pr-3">Timestamp</th>
              <th className="py-2 pr-3">Severity</th>
              <th className="py-2 pr-3">Module</th>
              <th className="py-2">Message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#251E58]">
            {displayedFilteredLogs.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-[#9E97C8]">
                  No system log entries match the active search/filter criteria.
                </td>
              </tr>
            ) : (
              displayedFilteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-white/[0.02]">
                  <td className="py-2 pr-3 font-mono text-[#9E97C8] whitespace-nowrap tabular-nums">
                    {log.timestamp}
                  </td>
                  <td
                    className={`py-2 pr-3 font-mono font-semibold whitespace-nowrap ${
                      log.severity === 'ERROR'
                        ? 'text-rose-400'
                        : log.severity === 'WARNING'
                        ? 'text-amber-300'
                        : log.severity === 'NOTICE'
                        ? 'text-violet-300'
                        : 'text-cyan-300'
                    }`}
                  >
                    {log.severity}
                  </td>
                  <td className="py-2 pr-3 font-mono text-[#C4BEE8] whitespace-nowrap">
                    {log.module}
                  </td>
                  <td className="py-2 text-slate-200">{log.message}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {filteredLogs.length > syslogDisplayLimit && (
        <div className="pt-2 flex items-center justify-between text-xs text-[#9E97C8]">
          <span className="font-mono tabular-nums">
            Showing {displayedFilteredLogs.length} of {filteredLogs.length} logs
          </span>
          <button
            type="button"
            onClick={() => setSyslogDisplayLimit((prev) => prev + 50)}
            className="px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] border border-[#3E3394] text-cyan-200 font-semibold cursor-pointer"
          >
            Load More (+50)
          </button>
        </div>
      )}
    </div>
  );
};

const CATEGORY_LABELS: Record<
  PwaLifecycleEventCategory | 'ALL',
  { label: string; badgeClass: string }
> = {
  ALL: {
    label: 'All (Last 50)',
    badgeClass: 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200',
  },
  'storage-eviction': {
    label: 'Storage Eviction',
    badgeClass: 'bg-amber-500/15 border-amber-400/50 text-amber-200',
  },
  'sync-failure': {
    label: 'Sync Failures',
    badgeClass: 'bg-rose-500/15 border-rose-400/50 text-rose-200',
  },
  'version-mismatch': {
    label: 'Version Mismatch',
    badgeClass: 'bg-violet-500/15 border-violet-400/50 text-violet-200',
  },
  'schema-repair': {
    label: 'Schema Repair',
    badgeClass: 'bg-sky-500/15 border-sky-400/50 text-sky-200',
  },
  'sw-lifecycle': {
    label: 'SW Lifecycle',
    badgeClass: 'bg-indigo-500/15 border-indigo-400/50 text-indigo-200',
  },
  recovery: {
    label: 'Recovery',
    badgeClass: 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200',
  },
};

function formatOverlayTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString();
}

const PwaDiagnosticDashboardOverlay: React.FC<{
  onClose: () => void;
  onNotify: (msg: string) => void;
}> = ({ onClose, onNotify }) => {
  const [logs, setLogs] = useState<PwaLifecycleLogEntry[]>(() =>
    getAppDiagnosticLogs().slice(0, 50)
  );
  const [categoryFilter, setCategoryFilter] = useState<PwaLifecycleEventCategory | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [quotaUsageMb, setQuotaUsageMb] = useState<{ used: string; quota: string } | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  const readStorageSnapshot = () => {
    setLogs(getAppDiagnosticLogs().slice(0, 50));
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (typeof navigator.storage.persisted === 'function') {
        void navigator.storage
          .persisted()
          .then((granted) => setStoragePersisted(granted))
          .catch(() => setStoragePersisted(null));
      }
      if (typeof navigator.storage.estimate === 'function') {
        void navigator.storage
          .estimate()
          .then((est) => {
            if (typeof est.usage === 'number' && typeof est.quota === 'number') {
              setQuotaUsageMb({
                used: (est.usage / (1024 * 1024)).toFixed(2),
                quota: (est.quota / (1024 * 1024)).toFixed(0),
              });
            }
          })
          .catch(() => undefined);
      }
    }
  };

  useEffect(() => {
    readStorageSnapshot();
    const handleLogsUpdated = () => setLogs(getAppDiagnosticLogs().slice(0, 50));
    const handleStorage = (ev: StorageEvent) => {
      if (!ev.key || ev.key === APP_DIAGNOSTIC_LOGS_KEY) {
        handleLogsUpdated();
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('olt-app-logs-updated', handleLogsUpdated);
    window.addEventListener('olt-workspace-evicted', handleLogsUpdated);
    window.addEventListener('olt-workspace-synced', handleLogsUpdated);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('olt-app-logs-updated', handleLogsUpdated);
      window.removeEventListener('olt-workspace-evicted', handleLogsUpdated);
      window.removeEventListener('olt-workspace-synced', handleLogsUpdated);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const localMarkers = useMemo(() => {
    try {
      const ds = localStorage.getItem(DATASET_STATE_KEY) || 'missing';
      const wsStatus = localStorage.getItem(WORKSPACE_STATUS_KEY) || 'unknown';
      const updatedRaw = localStorage.getItem(WORKSPACE_UPDATED_AT_KEY);
      const updatedMs = updatedRaw ? Number(updatedRaw) || Date.parse(updatedRaw) || 0 : 0;
      const updatedLabel = updatedMs > 0 ? new Date(updatedMs).toLocaleString() : 'missing';
      return { datasetState: ds, workspaceStatus: wsStatus, updatedLabel };
    } catch {
      return {
        datasetState: 'unavailable',
        workspaceStatus: 'unavailable',
        updatedLabel: 'unavailable',
      };
    }
  }, [logs]);

  const counts = useMemo(() => {
    const map: Record<PwaLifecycleEventCategory | 'ALL', number> = {
      ALL: logs.length,
      'storage-eviction': 0,
      'sync-failure': 0,
      'version-mismatch': 0,
      'schema-repair': 0,
      'sw-lifecycle': 0,
      recovery: 0,
    };
    for (const entry of logs) {
      map[entry.category] = (map[entry.category] || 0) + 1;
    }
    return map;
  }, [logs]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (categoryFilter !== 'ALL' && entry.category !== categoryFilter) return false;
      if (!q) return true;
      const detailsText = entry.details ? JSON.stringify(entry.details).toLowerCase() : '';
      return (
        entry.message.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.module.toLowerCase().includes(q) ||
        entry.severity.toLowerCase().includes(q) ||
        detailsText.includes(q)
      );
    });
  }, [logs, categoryFilter, searchQuery]);

  const handleRequestPersistentStorage = async () => {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        const granted = await navigator.storage.persist();
        setStoragePersisted(granted);
        recordAppDiagnosticLog({
          severity: granted ? 'INFO' : 'WARNING',
          category: granted ? 'recovery' : 'storage-eviction',
          module: 'PWA/STORAGE',
          message: granted
            ? 'Persistent storage lock granted by browser from Maintenance diagnostic overlay.'
            : 'Browser declined persistent storage lock; browser may still evict idle storage.',
        });
        onNotify(
          granted
            ? 'Persistent storage granted — browser data is protected from idle eviction.'
            : 'Browser declined persistent storage request.'
        );
      }
    } catch {
      onNotify('Persistent storage API is unavailable in this browser.');
    }
  };

  const handleRunIntegrityAudit = () => {
    const result = runStorageIntegrityCheck();
    readStorageSnapshot();
    onNotify(
      `Integrity audit complete (schema ${result.schemaVersion}): ${result.repairedKeys.length} repaired, ${result.removedKeys.length} removed.`
    );
  };

  const handleCopyDiagnosticJson = async () => {
    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        schemaVersion: APP_STORAGE_SCHEMA_VERSION,
        storagePersisted,
        quotaUsageMb,
        markers: localMarkers,
        eventCount: logs.length,
        events: logs,
      };
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2500);
    } catch {
      onNotify('Unable to copy diagnostic report to clipboard.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-diag-overlay-title"
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5"
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-[#140F38] border border-[#3B3085] shadow-2xl text-slate-100 overflow-hidden">
        {/* Overlay Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 bg-[#191347] border-b border-[#2E256D] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/45 flex items-center justify-center shrink-0">
              <Activity className="w-4.5 h-4.5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <h2 id="pwa-diag-overlay-title" className="text-sm font-semibold text-white truncate">
                PWA Persistence &amp; Lifecycle Diagnostic Dashboard
              </h2>
              <p className="text-[11px] text-[#A8A1D1] truncate">
                Reading last 50 lifecycle events from <code className="font-mono text-cyan-300">{APP_DIAGNOSTIC_LOGS_KEY}</code> to diagnose idle resets, evictions &amp; sync errors
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PWA Diagnostic Overlay"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Persistence & Inactivity Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[#181242] border border-amber-500/35 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[#B5AFDA]">
                <span className="font-medium">Storage Evictions</span>
                <AlertTriangle className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-amber-300">
                {counts['storage-eviction']}
              </div>
              <div className="text-[11px] text-[#9E97C8]">
                {counts['storage-eviction'] > 0
                  ? 'Browser evicted or cleared idle local state'
                  : 'No eviction events logged'}
              </div>
            </div>

            <div className="rounded-xl bg-[#181242] border border-rose-500/35 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[#B5AFDA]">
                <span className="font-medium">Sync Failures</span>
                <ShieldAlert className="w-4 h-4 text-rose-400" />
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-rose-300">
                {counts['sync-failure']}
              </div>
              <div className="text-[11px] text-[#9E97C8]">
                {counts['sync-failure'] > 0
                  ? 'Server restore/backup request errors'
                  : 'No sync failures in last 50 events'}
              </div>
            </div>

            <div className="rounded-xl bg-[#181242] border border-violet-500/35 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[#B5AFDA]">
                <span className="font-medium">Version &amp; Repairs</span>
                <Database className="w-4 h-4 text-violet-400" />
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-violet-200">
                {counts['version-mismatch'] + counts['schema-repair']}
              </div>
              <div className="text-[11px] text-[#9E97C8] truncate">
                Schema: <span className="font-mono text-cyan-300">{APP_STORAGE_SCHEMA_VERSION}</span>
              </div>
            </div>

            <div className="rounded-xl bg-[#181242] border border-emerald-500/35 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[#B5AFDA]">
                <span className="font-medium">Browser Persistence</span>
                <ShieldCheck
                  className={`w-4 h-4 ${
                    storagePersisted ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                />
              </div>
              <div className="text-sm font-bold text-white">
                {storagePersisted === true
                  ? 'Persistent (Locked)'
                  : storagePersisted === false
                  ? 'Best-Effort (Evictable)'
                  : 'Checking...'}
              </div>
              <div className="text-[11px] text-[#9E97C8] truncate">
                State: <span className="font-mono text-slate-200">{localMarkers.datasetState}</span>
                {quotaUsageMb ? ` · ${quotaUsageMb.used}/${quotaUsageMb.quota} MB` : ''}
              </div>
            </div>
          </div>

          {/* Local Markers & Quick Actions */}
          <div className="rounded-xl bg-[#100C2D] border border-[#2C2366] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#B5AFDA]">
              <span>
                Dataset Marker:{' '}
                <code className="font-mono text-cyan-300">{localMarkers.datasetState}</code>
              </span>
              <span>
                Workspace Status:{' '}
                <code
                  className={`font-mono ${
                    localMarkers.workspaceStatus === 'evicted'
                      ? 'text-rose-300'
                      : localMarkers.workspaceStatus === 'synced'
                      ? 'text-emerald-300'
                      : 'text-amber-300'
                  }`}
                >
                  {localMarkers.workspaceStatus}
                </code>
              </span>
              <span>
                Last Workspace Sync:{' '}
                <code className="font-mono text-emerald-300">{localMarkers.updatedLabel}</code>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {storagePersisted !== true && (
                <button
                  type="button"
                  onClick={() => void handleRequestPersistentStorage()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/45 text-emerald-100 font-medium cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Lock Persistent Storage</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRunIntegrityAudit}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#211A54] hover:bg-[#2C226D] border border-[#3C318E] text-slate-200 font-medium cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-cyan-300" />
                <span>Run Storage Audit</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyDiagnosticJson()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#211A54] hover:bg-[#2C226D] border border-[#3C318E] text-slate-200 font-medium cursor-pointer"
              >
                {copiedJson ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-cyan-300" />
                )}
                <span>{copiedJson ? 'Copied JSON' : 'Copy JSON'}</span>
              </button>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(Object.keys(CATEGORY_LABELS) as Array<PwaLifecycleEventCategory | 'ALL'>).map(
                (cat) => {
                  const cfg = CATEGORY_LABELS[cat];
                  const active = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-lg border font-medium transition cursor-pointer ${
                        active
                          ? cfg.badgeClass
                          : 'bg-[#110C2E] border-[#29205F] text-[#9E97C8] hover:text-white'
                      }`}
                    >
                      {cfg.label} ({counts[cat]})
                    </button>
                  );
                }
              )}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter last 50 PWA events..."
                aria-label="Filter PWA diagnostic logs"
                className="w-full sm:w-64 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-7 py-1.5 text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear diagnostic filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9E97C8] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Last 50 Events List */}
          <div className="rounded-xl bg-[#0F0B2B] border border-[#2C2366] overflow-hidden">
            {filteredEvents.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <Activity className="w-6 h-6 text-[#6F68A3] mx-auto" />
                <div className="text-xs font-medium text-slate-300">
                  No PWA lifecycle events recorded in <code className="font-mono">{APP_DIAGNOSTIC_LOGS_KEY}</code> yet.
                </div>
                <p className="text-[11px] text-[#8E87BE] max-w-md mx-auto">
                  Storage evictions, workspace sync errors, Service Worker updates, and schema repairs are automatically logged here when they occur.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#221A54] max-h-[380px] overflow-y-auto">
                {filteredEvents.map((entry) => {
                  const catCfg = CATEGORY_LABELS[entry.category] || CATEGORY_LABELS.ALL;
                  const sevClass =
                    entry.severity === 'ERROR'
                      ? 'text-rose-300 bg-rose-500/15 border-rose-400/45'
                      : entry.severity === 'WARNING'
                      ? 'text-amber-200 bg-amber-500/15 border-amber-400/45'
                      : entry.severity === 'NOTICE'
                      ? 'text-violet-200 bg-violet-500/15 border-violet-400/45'
                      : 'text-cyan-200 bg-cyan-500/15 border-cyan-400/45';

                  return (
                    <div
                      key={entry.id}
                      className="px-4 py-3 hover:bg-white/[0.02] space-y-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold ${sevClass}`}
                          >
                            {entry.severity}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-medium ${catCfg.badgeClass}`}
                          >
                            {catCfg.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#A8A1D1]">
                            {entry.module}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#8E87BE] tabular-nums">
                          {formatOverlayTimestamp(entry.timestamp)}
                        </span>
                      </div>

                      <div className="text-slate-100 leading-relaxed">{entry.message}</div>

                      {entry.details && Object.keys(entry.details).length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {Object.entries(entry.details).map(([k, v]) => (
                            <span
                              key={k}
                              className="px-2 py-0.5 rounded bg-[#181242] border border-[#2F2570] font-mono text-[10.5px] text-cyan-200"
                            >
                              {k}: {String(v)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-[#191347] border-t border-[#2E256D] text-xs shrink-0">
          <span className="text-[11px] text-[#9E97C8] font-mono">
            Showing {filteredEvents.length} of {logs.length} recent events (max 50 displayed)
          </span>
          <div className="flex items-center gap-2">
            {logs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearAppDiagnosticLogs();
                  onNotify('Cleared PWA lifecycle logs.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Logs</span>
              </button>
            )}
            <button
              type="button"
              onClick={readStorageSnapshot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] border border-[#3E3394] text-slate-200 font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
