import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Gauge,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Radio,
  RefreshCw,
  Search,
  Send,
  Server,
  ShieldAlert,
  Sliders,
  Users,
  Wrench,
} from 'lucide-react';
import {
  AutoSyncConfig,
  CustomerProfile,
  FiberHealthAlert,
  FieldWorkOrder,
  NavTab,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';
import {
  buildHighLossSyncedRecords,
  buildSingleCustomerLossWhatsAppText,
  compileHighLossDailyWhatsAppReport,
  DailyPowerLossLogEntry,
  DEFAULT_POWER_LOSS_CONFIG,
  fetchPowerLossDailyConfig,
  formatExactDateAndTime,
  HighLossSyncedRecord,
  loadRemediationMap,
  PowerLossDailyConfig,
  PowerLossRemediationState,
  saveRemediationMap,
  StoredRemediationNote,
  syncAndSendPowerLossDailyReport,
  toCustomerSnapshotSummary,
  updatePowerLossDailyConfig,
} from '../utils/powerLossSyncEngine';
import { isValidWhatsAppGroupUrl } from '../utils/dailyOltReport';
import {
  buildWhatsAppDirectTextUrl,
  copyFaultReportToClipboard,
  DEFAULT_WHATSAPP_GROUP_URL,
  saveWhatsAppGroupUrl,
} from '../utils/whatsappReport';

interface PowerLossSyncPortalViewProps {
  lang: 'en' | 'bn';
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  customers: CustomerProfile[];
  fiberHealthAlerts: FiberHealthAlert[];
  fieldTasks: FieldWorkOrder[];
  autoSyncConfig: AutoSyncConfig;
  autoSyncing: boolean;
  primaryCustomerUrl: string;
  oltPortalUrl: string;
  readOnly?: boolean;
  canViewFinancials?: boolean;
  onTriggerSyncNow: () => void;
  onOpenSyncModal: () => void;
  onInspectLine: (onu: OnuDevice) => void;
  onOpenFiberAudit: (onu: OnuDevice) => void;
  onDispatchToFieldStaff: (onu: OnuDevice, customer?: CustomerProfile | null) => void;
  onUpdateCustomer?: (id: string, patch: Partial<CustomerProfile>) => void;
  onSelectTab: (tab: NavTab) => void;
  onSaveDailyLogToCloud?: (entry: DailyPowerLossLogEntry) => void;
  onNotify?: (msg: string) => void;
}

export const PowerLossSyncPortalView: React.FC<PowerLossSyncPortalViewProps> = ({
  lang,
  systemInfo,
  ports,
  onus,
  customers,
  fiberHealthAlerts,
  fieldTasks,
  autoSyncConfig,
  autoSyncing,
  primaryCustomerUrl,
  oltPortalUrl,
  readOnly = false,
  canViewFinancials = true,
  onTriggerSyncNow,
  onOpenSyncModal,
  onInspectLine,
  onOpenFiberAudit,
  onDispatchToFieldStaff,
  onUpdateCustomer,
  onSelectTab,
  onSaveDailyLogToCloud,
  onNotify,
}) => {
  const isBn = lang === 'bn';

  const [thresholdDbm, setThresholdDbm] = useState<number>(-23);
  const [includeLos, setIncludeLos] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [ponFilter, setPonFilter] = useState<string>('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'los' | 'critical' | 'excess-loss'>('ALL');
  const [billingFilter, setBillingFilter] = useState<'ALL' | 'Active' | 'Due' | 'Suspended' | 'Unlinked'>('ALL');

  const [remediationMap, setRemediationMap] = useState<Record<string, StoredRemediationNote>>(() =>
    loadRemediationMap()
  );
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [linkCustomerId, setLinkCustomerId] = useState<string>('');

  // Daily WhatsApp Config & Date-by-Date Archive
  const [dailyConfig, setDailyConfig] = useState<PowerLossDailyConfig>(DEFAULT_POWER_LOSS_CONFIG);
  const [whatsappConfigured, setWhatsappConfigured] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [sendingDaily, setSendingDaily] = useState(false);
  const [groupUrlDraft, setGroupUrlDraft] = useState(DEFAULT_WHATSAPP_GROUP_URL);
  const [groupUrlError, setGroupUrlError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeChunkIndex, setActiveChunkIndex] = useState(0);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() => formatExactDateAndTime().dateKey);
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);

  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNowClock(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    try {
      const res = await fetchPowerLossDailyConfig();
      if (res.ok && res.config) {
        setDailyConfig(res.config);
        setThresholdDbm(
          Number.isFinite(res.config.thresholdDbm) ? res.config.thresholdDbm : -23
        );
        setIncludeLos(res.config.includeLos !== false);
        setWhatsappConfigured(Boolean(res.whatsappConfigured));
        const resolvedUrl =
          res.config.groupUrl || res.defaultGroupUrl || DEFAULT_WHATSAPP_GROUP_URL;
        setGroupUrlDraft(resolvedUrl);
        saveWhatsAppGroupUrl(resolvedUrl);
      }
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  // All synchronized high-loss records (Billing + OLT)
  const allHighLossRecords = useMemo(
    () =>
      buildHighLossSyncedRecords({
        onus,
        customers,
        ports,
        fiberHealthAlerts,
        fieldTasks,
        remediationMap,
        thresholdDbm,
        includeLos,
        lastSyncedAt: autoSyncConfig.lastSyncedAt,
      }),
    [
      onus,
      customers,
      ports,
      fiberHealthAlerts,
      fieldTasks,
      remediationMap,
      thresholdDbm,
      includeLos,
      autoSyncConfig.lastSyncedAt,
    ]
  );

  // Filtered records for customer-by-customer inspection
  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allHighLossRecords.filter((rec) => {
      if (ponFilter !== 'ALL' && rec.onu.ponPortId !== ponFilter) return false;
      if (severityFilter !== 'ALL' && rec.severity !== severityFilter) return false;
      if (billingFilter !== 'ALL') {
        if (billingFilter === 'Unlinked' && rec.customer !== null) return false;
        if (billingFilter !== 'Unlinked' && rec.customer?.billingStatus !== billingFilter) {
          return false;
        }
      }
      if (q) {
        const hay = [
          rec.customer?.fullName,
          rec.customer?.customerCode,
          rec.customer?.phone,
          rec.customer?.address,
          rec.customer?.areaZone,
          rec.customer?.packageName,
          rec.onu.name,
          rec.onu.mac,
          rec.onu.sn,
          rec.onu.ponPortId,
          rec.onu.location,
          rec.cableTrace.feederTjName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allHighLossRecords, ponFilter, severityFilter, billingFilter, searchQuery]);

  // Keep selected customer synced cleanly
  useEffect(() => {
    if (filteredRecords.length === 0) {
      setSelectedRecordId(null);
      return;
    }
    if (!selectedRecordId || !filteredRecords.some((r) => r.id === selectedRecordId)) {
      setSelectedRecordId(filteredRecords[0].id);
    }
  }, [filteredRecords, selectedRecordId]);

  const selectedRecord = useMemo(
    () => filteredRecords.find((r) => r.id === selectedRecordId) || filteredRecords[0] || null,
    [filteredRecords, selectedRecordId]
  );

  useEffect(() => {
    setLinkCustomerId('');
  }, [selectedRecord?.onu.id]);

  // Live combined WhatsApp report across all flagged customers
  const compiledCombinedReport = useMemo(
    () =>
      compileHighLossDailyWhatsAppReport({
        records: allHighLossRecords,
        systemInfo,
        thresholdDbm,
        groupUrl: dailyConfig.groupUrl || groupUrlDraft,
        generatedAt: nowClock,
      }),
    [allHighLossRecords, systemInfo, thresholdDbm, dailyConfig.groupUrl, groupUrlDraft, nowClock]
  );

  // Auto-update today's date-by-date log automatically when OLT/Billing sync refreshes
  const syncDigest = useMemo(() => {
    return `${thresholdDbm}|${includeLos}|${allHighLossRecords
      .slice(0, 60)
      .map((r) => `${r.onu.id}:${r.rxPowerDbm ?? 'los'}:${r.customer?.id || ''}`)
      .join(',')}`;
  }, [thresholdDbm, includeLos, allHighLossRecords]);

  useEffect(() => {
    if (loadingConfig || !dailyConfig.autoUpdateOnSync) return;
    if (onus.length === 0) return;

    const timer = setTimeout(() => {
      void syncAndSendPowerLossDailyReport({
        trigger: 'auto-sync',
        dispatchWhatsApp: false,
        thresholdDbm,
        includeLos,
        groupUrl: dailyConfig.groupUrl || groupUrlDraft,
        reportText: compiledCombinedReport.reportText,
        metrics: compiledCombinedReport.metrics,
        customersSummary: allHighLossRecords.slice(0, 120).map(toCustomerSnapshotSummary),
      }).then((res) => {
        if (res.ok && res.config) {
          setDailyConfig(res.config);
        }
        if (res.entry && onSaveDailyLogToCloud) {
          onSaveDailyLogToCloud(res.entry);
        }
      });
    }, 1500);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncDigest, dailyConfig.autoUpdateOnSync, loadingConfig]);

  // Available PON ports for filter
  const ponOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of ports) {
      if (p.group === 'PON') set.add(p.id);
    }
    for (const o of onus) {
      if (o.ponPortId) set.add(o.ponPortId);
    }
    return Array.from(set).sort();
  }, [ports, onus]);

  // KPI summary metrics
  const summaryStats = useMemo(() => {
    const total = allHighLossRecords.length;
    const synced = allHighLossRecords.filter((r) => r.customer !== null).length;
    const critical = allHighLossRecords.filter((r) => r.severity === 'critical').length;
    const los = allHighLossRecords.filter((r) => r.severity === 'los').length;
    const excessOnly = allHighLossRecords.filter((r) => r.severity === 'excess-loss').length;
    const dueCount = allHighLossRecords.filter(
      (r) => r.customer && r.customer.billingStatus !== 'Active'
    ).length;
    const resolvedCount = allHighLossRecords.filter(
      (r) => r.remediationState === 'resolved'
    ).length;
    return { total, synced, critical, los, excessOnly, dueCount, resolvedCount };
  }, [allHighLossRecords]);

  // Group daily logs date-by-date
  const dateKeysAvailable = useMemo(() => {
    const todayKey = formatExactDateAndTime(nowClock).dateKey;
    const map = new Map<string, DailyPowerLossLogEntry[]>();
    for (const log of dailyConfig.dailyLogs) {
      const arr = map.get(log.dateKey) || [];
      arr.push(log);
      map.set(log.dateKey, arr);
    }
    if (!map.has(todayKey)) {
      map.set(todayKey, []);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [dailyConfig.dailyLogs, nowClock]);

  const logsForSelectedDate = useMemo(() => {
    const found = dateKeysAvailable.find(([k]) => k === selectedDateKey);
    return found ? found[1] : [];
  }, [dateKeysAvailable, selectedDateKey]);

  const selectedArchivedLog = useMemo(() => {
    if (!selectedLogId) return null;
    return dailyConfig.dailyLogs.find((l) => l.id === selectedLogId) || null;
  }, [dailyConfig.dailyLogs, selectedLogId]);

  const activeMessageChunks = useMemo(() => {
    if (selectedArchivedLog) {
      return [selectedArchivedLog.reportText];
    }
    return compiledCombinedReport.chunks;
  }, [selectedArchivedLog, compiledCombinedReport.chunks]);

  const currentChunkText =
    activeMessageChunks[Math.min(activeChunkIndex, Math.max(0, activeMessageChunks.length - 1))] ||
    compiledCombinedReport.reportText;

  const handleCopyText = async (text: string, key: string, messageBn: string) => {
    const ok = await copyFaultReportToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2500);
      onNotify?.(messageBn);
    }
  };

  const handlePatchDailyConfig = async (
    patch: Parameters<typeof updatePowerLossDailyConfig>[0],
    msg?: string
  ) => {
    setSavingConfig(true);
    try {
      const res = await updatePowerLossDailyConfig({
        timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
        ...patch,
      });
      if (res.ok && res.config) {
        setDailyConfig(res.config);
        setWhatsappConfigured(Boolean(res.whatsappConfigured));
        if (patch.groupUrl) {
          saveWhatsAppGroupUrl(res.config.groupUrl);
        }
        if (msg) onNotify?.(msg);
      } else if (res.error) {
        onNotify?.(res.error);
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveGroupUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = groupUrlDraft.trim();
    if (!isValidWhatsAppGroupUrl(trimmed)) {
      setGroupUrlError(
        isBn
          ? 'সঠিক https://chat.whatsapp.com/... গ্রুপ ইনভাইট লিংক দিন।'
          : 'Enter a valid https://chat.whatsapp.com/... invite URL.'
      );
      return;
    }
    setGroupUrlError(null);
    await handlePatchDailyConfig(
      { groupUrl: trimmed },
      isBn ? 'পাওয়ার লস WhatsApp গ্রুপ লিংক সেভ হয়েছে।' : 'WhatsApp group URL saved.'
    );
  };

  const handleSendAllToWhatsApp = async () => {
    setSendingDaily(true);
    setSelectedLogId(null);
    try {
      const nowCompile = compileHighLossDailyWhatsAppReport({
        records: allHighLossRecords,
        systemInfo,
        thresholdDbm,
        groupUrl: dailyConfig.groupUrl || groupUrlDraft,
        generatedAt: new Date(),
      });

      await copyFaultReportToClipboard(nowCompile.reportText);
      setCopiedKey('combined');
      setTimeout(() => setCopiedKey(null), 3000);

      const res = await syncAndSendPowerLossDailyReport({
        trigger: 'manual',
        dispatchWhatsApp: true,
        thresholdDbm,
        includeLos,
        groupUrl: dailyConfig.groupUrl || groupUrlDraft,
        reportText: nowCompile.reportText,
        metrics: nowCompile.metrics,
        customersSummary: allHighLossRecords.slice(0, 120).map(toCustomerSnapshotSummary),
      });

      if (res.ok && res.config) {
        setDailyConfig(res.config);
        setSelectedDateKey(nowCompile.dateKey);
      }
      if (res.entry && onSaveDailyLogToCloud) {
        onSaveDailyLogToCloud(res.entry);
      }

      if (res.entry?.status === 'sent') {
        onNotify?.(
          isBn
            ? `${nowCompile.dateLabel} ${nowCompile.timeLabel} — ${allHighLossRecords.length}টি হাই-লস গ্রাহকের বিস্তারিত তথ্য একত্রে WhatsApp-এ পাঠানো হয়েছে!`
            : `Sent consolidated high-loss report (${allHighLossRecords.length} lines) to WhatsApp.`
        );
      } else {
        onNotify?.(
          isBn
            ? `সব তথ্য তারিখ ও সময়সহ কপি ও সেভ হয়েছে! WhatsApp বাটনে ক্লিক করে সরাসরি গ্রুপে পেস্ট/সেন্ড করুন।`
            : `Report compiled & copied with timestamp! Click Share/Open Group to send directly on WhatsApp.`
        );
      }
    } finally {
      setSendingDaily(false);
    }
  };

  const handleSetRemediationState = (onuId: string, state: PowerLossRemediationState) => {
    if (readOnly) {
      onNotify?.(isBn ? 'Read-Only মোড: স্ট্যাটাস পরিবর্তন বন্ধ।' : 'Read-Only mode.');
      return;
    }
    const next = {
      ...remediationMap,
      [onuId]: {
        state,
        updatedAt: new Date().toISOString(),
      },
    };
    setRemediationMap(next);
    saveRemediationMap(next);
  };

  const handleLinkUnmatchedCustomer = (onu: OnuDevice) => {
    if (readOnly || !onUpdateCustomer || !linkCustomerId) return;
    onUpdateCustomer(linkCustomerId, {
      linkedOnuId: onu.id,
      routerMac: onu.mac,
      onuPortHint: `${onu.ponPortId}/#${onu.onuIndex}`,
    });
    setLinkCustomerId('');
    onNotify?.(
      isBn
        ? `${onu.ponPortId}/#${onu.onuIndex} (${onu.mac}) গ্রাহকের সাথে লিংক করা হয়েছে।`
        : `Linked ${onu.mac} to selected customer.`
    );
  };

  const handleExportCsv = () => {
    const header = [
      'Date',
      'Time',
      'Severity',
      'Customer_Code',
      'Customer_Name',
      'Phone',
      'Area_Zone',
      'Address',
      'Billing_Status',
      'Package',
      'Monthly_Fee_BDT',
      'OLT_Port',
      'ONU_Index',
      'ONU_Status',
      'ONU_MAC',
      'RX_Power_dBm',
      'Expected_RX_dBm',
      'Excess_Loss_dB',
      'TX_Power_dBm',
      'Distance_m',
      'Splitter_Ratio',
      'Feeder_TJ',
      'Core_Route',
      'Recommended_Fix',
    ];
    const dt = formatExactDateAndTime(nowClock);
    const rows = filteredRecords.map((r) =>
      [
        dt.dateLabel,
        dt.timeLabel,
        r.severity,
        r.customer?.customerCode || 'UNLINKED',
        r.customer?.fullName || r.onu.name,
        r.customer?.phone || '',
        r.customer?.areaZone || '',
        r.customer?.address || r.onu.location || '',
        r.customer?.billingStatus || 'Unlinked',
        r.customer?.packageName || r.onu.lineProfile || '',
        canViewFinancials ? String(r.customer?.monthlyFeeBdt ?? '') : 'Hidden',
        r.onu.ponPortId,
        String(r.onu.onuIndex),
        r.onu.status,
        r.onu.mac,
        r.rxPowerDbm !== null ? r.rxPowerDbm.toFixed(2) : 'LOS',
        r.expectedRxDbm.toFixed(2),
        r.excessLossDb.toFixed(2),
        r.txPowerDbm !== null ? r.txPowerDbm.toFixed(2) : '',
        String(r.distanceMeters),
        r.onu.splitterRatio || '1:8',
        r.cableTrace.feederTjName,
        r.cableTrace.coreToCoreSummary,
        r.recommendedFixBn,
      ]
        .map((cell) => `"${String(cell || '').replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `high_loss_olt_billing_sync_${dt.dateKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const dtNow = formatExactDateAndTime(nowClock);

  return (
    <div className="space-y-5 pb-16">
      {/* Header Command Bar */}
      <section className="rounded-2xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
              <span className="text-rose-300 font-semibold">
                {isBn ? 'পাওয়ার লস পোর্টাল' : 'Power Loss Remediation Portal'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Threshold ≤ {thresholdDbm} dBm</span>
              <span aria-hidden="true">·</span>
              <span>{dtNow.fullDateTimeLabel}</span>
              <span aria-hidden="true">·</span>
              <span>
                Last Sync:{' '}
                {autoSyncConfig.lastSyncedAt
                  ? formatExactDateAndTime(autoSyncConfig.lastSyncedAt).timeLabel
                  : isBn
                  ? 'লাইভ'
                  : 'Live'}
              </span>
            </div>

            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white">
              {isBn
                ? 'অতিরিক্ত পাওয়ার লস (-২৩ dBm+) ও Billing-OLT সিনক্রোনাইজড পোর্টাল'
                : 'Excess Power Loss (≤ -23 dBm) & Billing-OLT Synchronized Portal'}
            </h1>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              {isBn
                ? 'OLT পোর্টাল ও বিলিং পোর্টালের তথ্য অটো-সিনক্রোনাইজ করে -২৩ dBm-এর বেশি লস হওয়া প্রতিটি গ্রাহকের আলাদা বিস্তারিত দেখায় এবং তারিখ ও সময়সহ সব তথ্য একত্রে Daily WhatsApp-এ পাঠায়।'
                : 'Synchronizes OLT optical telemetry and Billing subscriber records to isolate ONUs with > -23 dBm loss per customer and auto-dispatches timestamped daily reports to WhatsApp.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!readOnly && (
              <button
                type="button"
                onClick={onTriggerSyncNow}
                disabled={autoSyncing}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-sky-200 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
                <span>{isBn ? 'OLT + Billing সিঙ্ক' : 'Sync OLT + Billing'}</span>
              </button>
            )}

            {!readOnly && (
              <button
                type="button"
                onClick={onOpenSyncModal}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Sliders className="w-3.5 h-3.5 text-cyan-300" />
                <span>{isBn ? 'সিঙ্ক সেটআপ' : 'Sync Setup'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={sendingDaily}
              onClick={() => void handleSendAllToWhatsApp()}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {sendingDaily ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {isBn
                  ? `সব তথ্য একত্রে WhatsApp-এ পাঠান (${allHighLossRecords.length})`
                  : `Send All to WhatsApp (${allHighLossRecords.length})`}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* 4-Column Responsive Summary KPIs */}
      <section
        aria-label="Power Loss Portal Summary Metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3"
      >
        <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-rose-300">
              {isBn ? `অতিরিক্ত লস (≤ ${thresholdDbm} dBm)` : `High Loss (≤ ${thresholdDbm} dBm)`}
            </span>
            <Gauge className="w-4 h-4 text-rose-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {summaryStats.total}
            <span className="text-xs font-normal text-slate-400 ml-1.5">
              / {onus.length} ONUs
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            Critical ≤-27: <strong className="text-rose-300">{summaryStats.critical}</strong> ·
            Loss ≤{thresholdDbm}: <strong className="text-amber-300">{summaryStats.excessOnly}</strong>
          </div>
        </div>

        <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-sky-300">
              {isBn ? 'Billing + OLT ম্যাচড গ্রাহক' : 'Billing + OLT Matched'}
            </span>
            <Users className="w-4 h-4 text-sky-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {summaryStats.synced}
            <span className="text-xs font-normal text-slate-400 ml-1.5">
              {isBn ? 'জন গ্রাহক' : 'Subscribers'}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            Due/Susp: <strong className="text-amber-300">{summaryStats.dueCount}</strong> · Unlinked:{' '}
            <strong className="text-slate-200">{summaryStats.total - summaryStats.synced}</strong>
          </div>
        </div>

        <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-amber-300">
              {isBn ? 'জরুরি LOS / স্প্লাইস ফিক্স' : 'Urgent LOS & Field Fixes'}
            </span>
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {summaryStats.los}
            <span className="text-xs font-normal text-slate-400 ml-1.5">LOS</span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            Fixed Tagged: <strong className="text-emerald-300">{summaryStats.resolvedCount}</strong>{' '}
            · Pending:{' '}
            <strong className="text-rose-300">
              {Math.max(0, summaryStats.total - summaryStats.resolvedCount)}
            </strong>
          </div>
        </div>

        <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-emerald-300">
              {isBn ? 'Daily WhatsApp অটো আপডেট' : 'Daily WhatsApp Auto-Sync'}
            </span>
            <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {dailyConfig.enabled ? dailyConfig.scheduleTime : 'Paused'}
            <span className="text-xs font-normal text-emerald-300 ml-1.5">
              {dailyConfig.enabled ? 'Daily' : ''}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
            {dailyConfig.lastSentAt
              ? `Sent: ${formatExactDateAndTime(dailyConfig.lastSentAt).fullDateTimeLabel}`
              : dailyConfig.lastAutoSyncAt
              ? `Updated: ${formatExactDateAndTime(dailyConfig.lastAutoSyncAt).timeLabel}`
              : isBn
              ? 'দৈনিক সিডিউল প্রস্তুত'
              : 'Ready for daily run'}
          </div>
        </div>
      </section>

      {/* Threshold & Multi-Criteria Filter Toolbar */}
      <section className="rounded-xl bg-[#0D1426] border border-slate-800 p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
          <div className="lg:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isBn
                  ? 'গ্রাহকের নাম, CID, মোবাইল, MAC বা এলাকা খুঁজুন...'
                  : 'Search customer, CID, mobile, MAC, area...'
              }
              className="w-full min-h-[38px] rounded-lg bg-[#0A101F] border border-slate-700/80 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="lg:col-span-2">
            <select
              aria-label="Optical Power Loss Threshold"
              value={thresholdDbm}
              onChange={(e) => {
                const val = Number(e.target.value);
                setThresholdDbm(val);
                if (!readOnly) {
                  void handlePatchDailyConfig({ thresholdDbm: val });
                }
              }}
              className="w-full min-h-[38px] rounded-lg bg-[#0A101F] border border-slate-700/80 px-2.5 py-1.5 text-xs font-mono text-rose-200 focus:outline-none focus:border-sky-400"
            >
              <option value={-22}>≤ -22.0 dBm</option>
              <option value={-23}>≤ -23.0 dBm (Default)</option>
              <option value={-24}>≤ -24.0 dBm</option>
              <option value={-25}>≤ -25.0 dBm</option>
              <option value={-27}>≤ -27.0 dBm (Critical)</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              aria-label="Filter by PON Port"
              value={ponFilter}
              onChange={(e) => setPonFilter(e.target.value)}
              className="w-full min-h-[38px] rounded-lg bg-[#0A101F] border border-slate-700/80 px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-400"
            >
              <option value="ALL">{isBn ? 'সব PON পোর্ট' : 'All PON Ports'}</option>
              {ponOptions.map((pon) => (
                <option key={pon} value={pon}>
                  {pon}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              aria-label="Filter by Billing Status"
              value={billingFilter}
              onChange={(e) =>
                setBillingFilter(
                  e.target.value as 'ALL' | 'Active' | 'Due' | 'Suspended' | 'Unlinked'
                )
              }
              className="w-full min-h-[38px] rounded-lg bg-[#0A101F] border border-slate-700/80 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-400"
            >
              <option value="ALL">{isBn ? 'সব বিলিং স্ট্যাটাস' : 'All Billing'}</option>
              <option value="Active">Billing Active</option>
              <option value="Due">Billing Due</option>
              <option value="Suspended">Billing Suspended</option>
              <option value="Unlinked">OLT Only (Unlinked)</option>
            </select>
          </div>

          <div className="lg:col-span-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A101F] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>CSV Export</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: isBn ? `সব (${summaryStats.total})` : `All (${summaryStats.total})` },
                { id: 'critical', label: isBn ? `ক্রিটিক্যাল ≤-27 (${summaryStats.critical})` : `Critical (${summaryStats.critical})` },
                { id: 'excess-loss', label: isBn ? `হাই লস ≤${thresholdDbm} (${summaryStats.excessOnly})` : `High Loss (${summaryStats.excessOnly})` },
                { id: 'los', label: isBn ? `LOS / নো সিগন্যাল (${summaryStats.los})` : `LOS (${summaryStats.los})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSeverityFilter(tab.id)}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  severityFilter === tab.id
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'bg-[#0A101F] text-slate-300 hover:text-white border border-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeLos}
              onChange={(e) => {
                const next = e.target.checked;
                setIncludeLos(next);
                if (!readOnly) {
                  void handlePatchDailyConfig({ includeLos: next });
                }
              }}
              className="rounded border-slate-600 bg-[#0A101F]"
            />
            <span>
              {isBn ? 'LOS / অফলাইন লাইনও একত্রে দেখান' : 'Include LOS / No-Signal lines'}
            </span>
          </label>
        </div>
      </section>

      {/* Main Split Master-Detail Customer View: Separate Customer Details (Billing + OLT Synced) */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Customer Queue List */}
        <div className="xl:col-span-5 rounded-xl bg-[#0D1426] border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                {isBn
                  ? `কাস্টমার অনুযায়ী তালিকা (${filteredRecords.length})`
                  : `Per-Customer High-Loss Queue (${filteredRecords.length})`}
              </h2>
              <p className="text-[11px] text-slate-400">
                {isBn
                  ? 'সর্বোচ্চ পাওয়ার লস অনুযায়ী সাজানো — ক্লিক করে বিস্তারিত দেখুন'
                  : 'Sorted by worst attenuation — select a customer to inspect'}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {filteredRecords.length} lines
            </span>
          </div>

          {filteredRecords.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
              <div className="text-sm font-semibold text-white">
                {isBn
                  ? `বর্তমানে ${thresholdDbm} dBm-এর বেশি লস কোনো ONU নেই`
                  : `No ONUs exceeding ${thresholdDbm} dBm loss`}
              </div>
              <p className="text-xs text-slate-400">
                {isBn
                  ? 'ফিল্টার পরিবর্তন করুন অথবা OLT + Billing সিঙ্ক রিফ্রেশ করুন।'
                  : 'Adjust filters above or run OLT + Billing sync to refresh telemetry.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80 max-h-[680px] overflow-y-auto">
              {filteredRecords.map((rec, index) => {
                const isSelected = selectedRecord?.id === rec.id;
                const rxText =
                  rec.rxPowerDbm !== null ? `${rec.rxPowerDbm.toFixed(2)} dBm` : 'LOS';
                const sevClass =
                  rec.severity === 'los'
                    ? 'text-rose-300'
                    : rec.severity === 'critical'
                    ? 'text-rose-400'
                    : 'text-amber-300';

                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => setSelectedRecordId(rec.id)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer space-y-1.5 ${
                      isSelected ? 'bg-[#131F3A]' : 'hover:bg-[#0A101F]/80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                            #{index + 1}
                          </span>
                          <span className="text-xs sm:text-sm font-semibold text-white truncate">
                            {rec.customer?.fullName || rec.onu.name}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate mt-0.5">
                          {rec.customer ? `CID: ${rec.customer.customerCode}` : 'Unlinked OLT ONU'}{' '}
                          · {rec.onu.ponPortId}/#{rec.onu.onuIndex} · {rec.onu.mac}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className={`text-sm font-bold font-mono tabular-nums ${sevClass}`}>
                          {rxText}
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                          +{rec.excessLossDb.toFixed(1)} dB loss
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="truncate">
                        {rec.customer?.phone || 'No Phone'} ·{' '}
                        {rec.customer?.areaZone || rec.onu.location || 'Bhola'}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {rec.customer ? rec.customer.billingStatus : 'Unlinked'} ·{' '}
                        {rec.remediationState === 'resolved'
                          ? 'Fixed'
                          : rec.remediationState === 'in-field'
                          ? 'In Field'
                          : 'Needs Fix'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Synchronized Per-Customer Detail Workspace */}
        <div className="xl:col-span-7 space-y-4">
          {!selectedRecord ? (
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-8 text-center text-xs text-slate-400">
              {isBn
                ? 'বিস্তারিত দেখার জন্য বাম তালিকা থেকে একটি কাস্টমার বাছাই করুন।'
                : 'Select a customer from the queue to inspect synchronized Billing and OLT telemetry.'}
            </div>
          ) : (
            <div className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 space-y-4">
              {/* Customer Detail Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-slate-800">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                    <span
                      className={
                        selectedRecord.severity === 'los'
                          ? 'text-rose-300 font-semibold'
                          : selectedRecord.severity === 'critical'
                          ? 'text-rose-400 font-semibold'
                          : 'text-amber-300 font-semibold'
                      }
                    >
                      {selectedRecord.severity === 'los'
                        ? 'LOS / NO SIGNAL'
                        : selectedRecord.severity === 'critical'
                        ? 'CRITICAL LOSS (≤ -27 dBm)'
                        : `EXCESS LOSS (≤ ${selectedRecord.thresholdDbm} dBm)`}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-400">
                      Sync Match:{' '}
                      {selectedRecord.syncMatchType === 'linked-id'
                        ? 'Direct ID'
                        : selectedRecord.syncMatchType === 'mac-match'
                        ? 'MAC Verified'
                        : selectedRecord.syncMatchType === 'hint-match'
                        ? 'Port/Code Hint'
                        : 'OLT Only'}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-400">{selectedRecord.lastSyncedLabel}</span>
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-white truncate">
                    {selectedRecord.customer?.fullName || selectedRecord.onu.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {selectedRecord.customer?.address || selectedRecord.onu.location || 'N/A'}
                    {selectedRecord.customer?.areaZone
                      ? ` · ${selectedRecord.customer.areaZone}`
                      : ''}
                  </p>
                </div>

                <div className="text-left sm:text-right shrink-0">
                  <div className="text-[11px] text-slate-400">
                    {isBn ? 'লাইভ অপটিক্যাল RX' : 'Live Optical RX'}
                  </div>
                  <div
                    className={`text-xl font-bold font-mono tabular-nums ${
                      selectedRecord.severity === 'excess-loss'
                        ? 'text-amber-300'
                        : 'text-rose-300'
                    }`}
                  >
                    {selectedRecord.rxPowerDbm !== null
                      ? `${selectedRecord.rxPowerDbm.toFixed(2)} dBm`
                      : 'LOS (No Signal)'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                    Expected {selectedRecord.expectedRxDbm.toFixed(2)} · Δ +
                    {selectedRecord.excessLossDb.toFixed(2)} dB
                  </div>
                </div>
              </div>

              {/* Dual Portal Side-by-Side Sync Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* 1. Billing Portal Card */}
                <div className="rounded-xl bg-[#0A101F] border border-slate-800 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                      <Users className="w-3.5 h-3.5" />
                      <span>{isBn ? 'Billing পোর্টাল তথ্য' : 'Billing Portal Info'}</span>
                    </span>
                    <a
                      href={selectedRecord.customer?.portalUrl || primaryCustomerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:underline"
                    >
                      <span>{isBn ? 'পোর্টাল খুলুন' : 'Open Billing'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {selectedRecord.customer ? (
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                      <div>
                        <dt className="text-[10.5px] text-slate-400">CID / Code</dt>
                        <dd className="font-mono font-semibold text-white tabular-nums">
                          {selectedRecord.customer.customerCode}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-slate-400">
                          {isBn ? 'বিলিং স্ট্যাটাস' : 'Billing Status'}
                        </dt>
                        <dd
                          className={`font-semibold ${
                            selectedRecord.customer.billingStatus === 'Active'
                              ? 'text-emerald-300'
                              : selectedRecord.customer.billingStatus === 'Due'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                          }`}
                        >
                          {selectedRecord.customer.billingStatus}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-slate-400">
                          {isBn ? 'মোবাইল নম্বর' : 'Mobile'}
                        </dt>
                        <dd className="font-mono text-sky-200 tabular-nums">
                          {selectedRecord.customer.phone ? (
                            <a
                              href={`tel:${selectedRecord.customer.phone}`}
                              className="inline-flex items-center gap-1 hover:underline"
                            >
                              <Phone className="w-3 h-3" />
                              <span>{selectedRecord.customer.phone}</span>
                            </a>
                          ) : (
                            'N/A'
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-slate-400">
                          {isBn ? 'প্যাকেজ ও বিল' : 'Package'}
                        </dt>
                        <dd className="font-mono text-white tabular-nums">
                          {selectedRecord.customer.packageName}
                          {canViewFinancials && selectedRecord.customer.monthlyFeeBdt
                            ? ` · ৳${selectedRecord.customer.monthlyFeeBdt}`
                            : ''}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-slate-400">Session IP / NAS</dt>
                        <dd className="font-mono text-slate-200 truncate">
                          {selectedRecord.customer.sessionIp || 'Auto / PPPoE'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] text-slate-400">
                          {isBn ? 'মেয়াদ / কানেকশন' : 'Expiry / Conn'}
                        </dt>
                        <dd className="font-mono text-slate-200 truncate">
                          {selectedRecord.customer.expiryDate ||
                            selectedRecord.customer.connectionStatus ||
                            'Synced'}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      <p className="text-amber-200">
                        {isBn
                          ? 'এই ONU-এর MAC এখনো কোনো বিলিং গ্রাহকের সাথে লিংক করা নেই।'
                          : 'This ONU MAC is not linked to a billing subscriber yet.'}
                      </p>
                      {!readOnly && onUpdateCustomer && customers.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={linkCustomerId}
                            onChange={(e) => setLinkCustomerId(e.target.value)}
                            className="flex-1 min-w-[160px] min-h-[34px] rounded-lg bg-[#0F172A] border border-slate-700 px-2 py-1 text-xs text-white"
                          >
                            <option value="">
                              {isBn ? 'গ্রাহক নির্বাচন করুন...' : 'Select subscriber...'}
                            </option>
                            {customers.slice(0, 250).map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.customerCode} · {c.fullName} ({c.phone})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!linkCustomerId}
                            onClick={() => handleLinkUnmatchedCustomer(selectedRecord.onu)}
                            className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>{isBn ? 'লিংক করুন' : 'Link'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. OLT Portal Card */}
                <div className="rounded-xl bg-[#0A101F] border border-slate-800 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <Server className="w-3.5 h-3.5" />
                      <span>{isBn ? 'OLT পোর্টাল তথ্য' : 'OLT Portal Telemetry'}</span>
                    </span>
                    <a
                      href={oltPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:underline"
                    >
                      <span>{isBn ? 'OLT খুলুন' : 'Open OLT'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    <div>
                      <dt className="text-[10.5px] text-slate-400">PON / ONU #</dt>
                      <dd className="font-mono font-semibold text-white tabular-nums">
                        {selectedRecord.onu.ponPortId} · #{selectedRecord.onu.onuIndex} (
                        {selectedRecord.onu.status})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10.5px] text-slate-400">ONU MAC / Model</dt>
                      <dd className="font-mono text-slate-200 truncate">
                        {selectedRecord.onu.mac}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10.5px] text-slate-400">TX / OLT RX Power</dt>
                      <dd className="font-mono text-slate-200 tabular-nums">
                        {selectedRecord.txPowerDbm !== null
                          ? `${selectedRecord.txPowerDbm.toFixed(2)}`
                          : 'N/A'}{' '}
                        /{' '}
                        {selectedRecord.oltRxPowerDbm !== null
                          ? `${selectedRecord.oltRxPowerDbm.toFixed(2)}`
                          : 'N/A'}{' '}
                        dBm
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10.5px] text-slate-400">
                        {isBn ? 'দূরত্ব ও স্প্লিটার' : 'Distance & Splitter'}
                      </dt>
                      <dd className="font-mono text-slate-200 tabular-nums">
                        {selectedRecord.distanceMeters}m · {selectedRecord.onu.splitterRatio} ·{' '}
                        {selectedRecord.onu.tjCount} TJ
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10.5px] text-slate-400">
                        {isBn ? 'ফিডার TJ ও কোর' : 'Feeder TJ & Core'}
                      </dt>
                      <dd className="font-mono text-cyan-200 truncate">
                        {selectedRecord.cableTrace.feederTjName} · Core #
                        {selectedRecord.cableTrace.dropCoreNumber} (
                        {selectedRecord.cableTrace.dropCoreColor.nameBn})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10.5px] text-slate-400">CRC / Loss / Traffic</dt>
                      <dd className="font-mono text-slate-200 tabular-nums">
                        {selectedRecord.onu.crcErrors} / {selectedRecord.onu.packetLossPct}% · ↓
                        {selectedRecord.onu.rxMbps.toFixed(1)}M
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              {/* Root Cause & Remediation Action Plan */}
              <div className="rounded-xl bg-[#0A101F] border border-slate-800 p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-amber-300">
                    {isBn ? 'শনাক্তকৃত সমস্যা ও সমাধান নির্দেশনা' : 'Diagnosis & Resolution Plan'}
                  </span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'pending', label: isBn ? 'পেন্ডিং' : 'Pending' },
                        { id: 'in-field', label: isBn ? 'ফিল্ডে কাজ চলছে' : 'In Field' },
                        { id: 'resolved', label: isBn ? 'সমাধান হয়েছে' : 'Resolved' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => handleSetRemediationState(selectedRecord.onu.id, st.id)}
                        className={`min-h-[28px] px-2.5 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                          selectedRecord.remediationState === st.id
                            ? st.id === 'resolved'
                              ? 'bg-emerald-500 text-slate-950 font-semibold'
                              : st.id === 'in-field'
                              ? 'bg-sky-500 text-slate-950 font-semibold'
                              : 'bg-amber-500 text-slate-950 font-semibold'
                            : 'bg-[#0F172A] text-slate-400 hover:text-white border border-slate-800'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-slate-200">
                  <strong className="text-slate-400">{isBn ? 'কারণ:' : 'Cause:'}</strong>{' '}
                  {selectedRecord.likelyCauseBn}
                </p>
                <p className="text-emerald-200">
                  <strong className="text-slate-400">{isBn ? 'করণীয়:' : 'Action:'}</strong>{' '}
                  {selectedRecord.recommendedFixBn}
                </p>
                <p className="text-[11px] font-mono text-slate-400">
                  <MapPin className="w-3 h-3 inline mr-1 text-cyan-300" />
                  {selectedRecord.cableTrace.coreToCoreSummary} ·{' '}
                  {selectedRecord.cableTrace.whereLineRuns}
                </p>
              </div>

              {/* Per-Customer Quick Action Bar */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onInspectLine(selectedRecord.onu)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-sky-200 cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>{isBn ? 'লাইন পাওয়ার টেস্ট' : 'Inspect Line'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenFiberAudit(selectedRecord.onu)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-cyan-200 cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>{isBn ? 'OTDR ফাইবার অডিট' : 'OTDR Audit'}</span>
                </button>

                {!readOnly && (
                  <button
                    type="button"
                    onClick={() =>
                      onDispatchToFieldStaff(selectedRecord.onu, selectedRecord.customer)
                    }
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-xs font-semibold text-amber-200 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>{isBn ? 'ফিল্ড স্টাফ ডিসপ্যাচ' : 'Dispatch Field Team'}</span>
                  </button>
                )}

                <a
                  href={buildWhatsAppDirectTextUrl(
                    buildSingleCustomerLossWhatsAppText(selectedRecord, systemInfo, nowClock)
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    void handleCopyText(
                      buildSingleCustomerLossWhatsAppText(selectedRecord, systemInfo, nowClock),
                      'single',
                      isBn
                        ? 'গ্রাহকের বিস্তারিত WhatsApp মেসেজ কপি হয়েছে!'
                        : 'Customer report copied for WhatsApp!'
                    )
                  }
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-500/40 text-xs font-semibold text-emerald-200"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>
                    {copiedKey === 'single'
                      ? isBn
                        ? 'কপি হয়েছে!'
                        : 'Copied!'
                      : isBn
                      ? 'এই গ্রাহক WhatsApp-এ পাঠান'
                      : 'Send This Customer'}
                  </span>
                </a>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Automated Daily Date-by-Date WhatsApp Report & Sync Schedule Section */}
      <section className="rounded-2xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-slate-800">
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                {isBn
                  ? 'Daily Date-by-Date অটো-আপডেট ও সমন্বিত WhatsApp রিপোর্ট'
                  : 'Daily Date-by-Date Auto-Update & Consolidated WhatsApp Dispatch'}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              {isBn
                ? 'প্রতিদিন নির্দিষ্ট সময়ে এবং প্রতিটি OLT + Billing সিঙ্কে তারিখ ও সময়সহ সব -২৩ dBm+ গ্রাহকের তথ্য একত্রে আপডেট ও WhatsApp-এ পাঠানো হয়।'
                : 'Auto-updates daily and on every OLT + Billing sync, recording timestamped date-by-date archives and sending consolidated reports to WhatsApp.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={dailyConfig.enabled}
              disabled={readOnly || savingConfig || loadingConfig}
              onClick={() =>
                void handlePatchDailyConfig(
                  { enabled: !dailyConfig.enabled },
                  !dailyConfig.enabled
                    ? isBn
                      ? 'দৈনিক পাওয়ার লস অটো WhatsApp চালু হয়েছে।'
                      : 'Daily WhatsApp auto-dispatch enabled.'
                    : isBn
                    ? 'দৈনিক পাওয়ার লস অটো WhatsApp বন্ধ করা হয়েছে।'
                    : 'Daily WhatsApp auto-dispatch paused.'
                )
              }
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                dailyConfig.enabled
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#0A101F] border-slate-700 text-slate-300'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>
                {dailyConfig.enabled
                  ? isBn
                    ? `Daily অটো: চালু (${dailyConfig.scheduleTime})`
                    : `Auto Daily: ON (${dailyConfig.scheduleTime})`
                  : isBn
                  ? 'Daily অটো: বন্ধ'
                  : 'Auto Daily: OFF'}
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={dailyConfig.autoUpdateOnSync}
              disabled={readOnly || savingConfig || loadingConfig}
              onClick={() =>
                void handlePatchDailyConfig(
                  { autoUpdateOnSync: !dailyConfig.autoUpdateOnSync },
                  isBn ? 'অটো সিঙ্ক আপডেট সেটিং সেভ হয়েছে।' : 'Auto-update on sync updated.'
                )
              }
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                dailyConfig.autoUpdateOnSync
                  ? 'bg-sky-500/15 border-sky-400/50 text-sky-200'
                  : 'bg-[#0A101F] border-slate-700 text-slate-300'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>
                {isBn
                  ? dailyConfig.autoUpdateOnSync
                    ? 'Auto-Update: চালু'
                    : 'Auto-Update: বন্ধ'
                  : dailyConfig.autoUpdateOnSync
                  ? 'Sync Auto-Update: ON'
                  : 'Sync Auto-Update: OFF'}
              </span>
            </button>
          </div>
        </div>

        {/* Schedule Time & WhatsApp Group Config Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end rounded-xl bg-[#0A101F] border border-slate-800 p-3.5 text-xs">
          <div className="lg:col-span-3">
            <label className="block text-slate-400 mb-1">
              {isBn ? 'দৈনিক পাঠানোর সময় (Daily Time)' : 'Daily Send Time'}
            </label>
            <input
              type="time"
              value={dailyConfig.scheduleTime}
              disabled={readOnly || savingConfig}
              onChange={(e) => {
                const val = e.target.value;
                if (/^([01]\d|2[0-3]):[0-5]\d$/.test(val)) {
                  void handlePatchDailyConfig({ scheduleTime: val });
                }
              }}
              className="w-full min-h-[38px] rounded-lg bg-[#0F172A] border border-slate-700/80 px-3 py-1.5 font-mono text-white tabular-nums focus:outline-none focus:border-sky-400"
            />
          </div>

          <form
            onSubmit={(e) => void handleSaveGroupUrl(e)}
            className="lg:col-span-9 flex flex-wrap items-end gap-2"
          >
            <div className="flex-1 min-w-[220px]">
              <label className="block text-slate-400 mb-1">
                {isBn ? 'কনফিগার করা WhatsApp Group URL' : 'Configured WhatsApp Group URL'} (
                {whatsappConfigured ? 'Webhook Connected' : 'Direct Share + Group URL'})
              </label>
              <input
                type="url"
                value={groupUrlDraft}
                disabled={readOnly || savingConfig}
                onChange={(e) => {
                  setGroupUrlDraft(e.target.value);
                  if (groupUrlError) setGroupUrlError(null);
                }}
                placeholder={DEFAULT_WHATSAPP_GROUP_URL}
                className="w-full min-h-[38px] rounded-lg bg-[#0F172A] border border-slate-700/80 px-3 py-1.5 font-mono text-[11px] text-sky-200 focus:outline-none focus:border-sky-400"
              />
            </div>
            {!readOnly && (
              <button
                type="submit"
                disabled={savingConfig}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-white font-semibold cursor-pointer whitespace-nowrap"
              >
                {isBn ? 'গ্রুপ সেভ' : 'Save Group'}
              </button>
            )}
          </form>

          {groupUrlError && (
            <div className="lg:col-span-12 text-[11px] text-rose-300 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{groupUrlError}</span>
            </div>
          )}
        </div>

        {/* Consolidated Preview + Date-by-Date Archive Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Live Consolidated WhatsApp Report Preview */}
          <div className="xl:col-span-7 rounded-xl bg-[#0A101F] border border-slate-800 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-white">
                  {selectedArchivedLog
                    ? `${selectedArchivedLog.dateLabel} ${selectedArchivedLog.timeLabel} · Archived Report`
                    : isBn
                    ? `লাইভ সমন্বিত WhatsApp রিপোর্ট (${dtNow.dateLabel} · ${dtNow.timeLabel})`
                    : `Live Consolidated Report (${dtNow.dateLabel} · ${dtNow.timeLabel})`}
                </div>
                {activeMessageChunks.length > 1 && (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <span>
                      {isBn
                        ? `দীর্ঘ তালিকা (${activeMessageChunks.length}টি অংশ):`
                        : `Split into ${activeMessageChunks.length} parts:`}
                    </span>
                    {activeMessageChunks.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActiveChunkIndex(idx)}
                        className={`px-2 py-0.5 rounded font-mono cursor-pointer ${
                          activeChunkIndex === idx
                            ? 'bg-sky-500 text-slate-950 font-bold'
                            : 'bg-[#0F172A] text-slate-300 border border-slate-700'
                        }`}
                      >
                        P{idx + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {selectedArchivedLog && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLogId(null);
                      setActiveChunkIndex(0);
                    }}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#0F172A] border border-slate-700 text-[11px] text-sky-300 cursor-pointer"
                  >
                    {isBn ? 'লাইভ প্রিভিউ' : 'Live View'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      currentChunkText,
                      'combined',
                      isBn
                        ? 'তারিখ ও সময়সহ সম্পূর্ণ রিপোর্ট কপি হয়েছে!'
                        : 'Full timestamped report copied!'
                    )
                  }
                  className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                >
                  {copiedKey === 'combined' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  <span>{copiedKey === 'combined' ? (isBn ? 'কপি হয়েছে' : 'Copied') : isBn ? 'সব কপি' : 'Copy'}</span>
                </button>

                <a
                  href={buildWhatsAppDirectTextUrl(currentChunkText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{isBn ? 'WhatsApp Share' : 'Share'}</span>
                </a>

                <a
                  href={dailyConfig.groupUrl || DEFAULT_WHATSAPP_GROUP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    void handleCopyText(
                      currentChunkText,
                      'combined',
                      isBn ? 'রিপোর্ট কপি করে WhatsApp Group খোলা হয়েছে।' : 'Copied & opening WhatsApp Group.'
                    )
                  }
                  className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-emerald-300"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{isBn ? 'গ্রুপ খুলুন' : 'Group'}</span>
                </a>
              </div>
            </div>

            <pre className="rounded-lg bg-[#060A14] border border-slate-800 p-3 font-mono text-[11px] text-slate-200 whitespace-pre-wrap break-words max-h-[310px] overflow-y-auto leading-relaxed">
              {currentChunkText}
            </pre>
          </div>

          {/* Date-by-Date Daily Archive & Time-Stamped History */}
          <div className="xl:col-span-5 rounded-xl bg-[#0A101F] border border-slate-800 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                <Calendar className="w-3.5 h-3.5 text-cyan-300" />
                <span>
                  {isBn
                    ? `তারিখ অনুযায়ী দৈনিক লগ (${dailyConfig.dailyLogs.length})`
                    : `Date-by-Date Daily Logs (${dailyConfig.dailyLogs.length})`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void loadConfig()}
                className="min-h-[30px] inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0F172A] border border-slate-700 text-[11px] text-slate-300 hover:text-white cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${loadingConfig ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Date Selector Strip */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {dateKeysAvailable.map(([dateKey, list]) => {
                const isActive = selectedDateKey === dateKey;
                const isToday = dateKey === dtNow.dateKey;
                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => {
                      setSelectedDateKey(dateKey);
                      setSelectedLogId(null);
                    }}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-cyan-500 text-slate-950 font-bold'
                        : 'bg-[#0F172A] text-slate-300 border border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    {isToday ? (isBn ? `আজ (${dateKey.slice(5)})` : `Today (${dateKey.slice(5)})`) : dateKey}{' '}
                    ({list.length})
                  </button>
                );
              })}
            </div>

            {/* Time-Stamped Entries for Selected Date */}
            {logsForSelectedDate.length === 0 ? (
              <div className="rounded-lg bg-[#060A14] border border-slate-800 px-3 py-8 text-center text-xs text-slate-400">
                {isBn
                  ? `${selectedDateKey} তারিখে এখনো কোনো ডেলিভারি রেকর্ড নেই। "সব তথ্য একত্রে WhatsApp-এ পাঠান" বাটনে ক্লিক করলে তারিখ ও সময়সহ সংরক্ষণ হবে।`
                  : `No logs recorded for ${selectedDateKey} yet. Click "Send All to WhatsApp" or enable Auto-Update.`}
              </div>
            ) : (
              <div className="space-y-2 max-h-[250px] overflow-y-auto pr-0.5">
                {logsForSelectedDate.map((entry) => {
                  const isSel = selectedLogId === entry.id;
                  const statusLabel =
                    entry.status === 'sent'
                      ? isBn
                        ? 'Sent'
                        : 'Sent'
                      : entry.status === 'prepared-auto'
                      ? isBn
                        ? 'Auto Updated'
                        : 'Auto Updated'
                      : entry.status === 'webhook-unconfigured'
                      ? isBn
                        ? 'Prepared'
                        : 'Prepared'
                      : 'Failed';
                  const statusTone =
                    entry.status === 'sent'
                      ? 'text-emerald-300'
                      : entry.status === 'failed'
                      ? 'text-rose-300'
                      : 'text-sky-300';

                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        setSelectedLogId(isSel ? null : entry.id);
                        setActiveChunkIndex(0);
                      }}
                      className={`w-full text-left rounded-lg border p-2.5 space-y-1 transition-colors cursor-pointer ${
                        isSel
                          ? 'bg-[#131F3A] border-cyan-400/60'
                          : 'bg-[#060A14] border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                        <span className="text-white font-semibold">
                          {entry.dateLabel} · {entry.timeLabel}
                        </span>
                        <span className={statusTone}>
                          {entry.trigger.toUpperCase()} · {statusLabel}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                        Flagged: <strong className="text-rose-300">{entry.totalFlagged}</strong> ·
                        Synced: <strong className="text-sky-300">{entry.syncedCustomerCount}</strong>{' '}
                        · Crit: {entry.criticalCount} · LOS: {entry.losCount}
                      </div>
                      {entry.error && (
                        <div className="text-[10.5px] text-rose-300 truncate">{entry.error}</div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
              <button
                type="button"
                onClick={() => onSelectTab('live-olt')}
                className="inline-flex items-center gap-1 text-cyan-300 hover:underline cursor-pointer"
              >
                <span>{isBn ? 'সকল পোর্টাল ম্যাট্রিক্স দেখুন' : 'Open Portals Hub'}</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('customers')}
                className="inline-flex items-center gap-1 text-sky-300 hover:underline cursor-pointer"
              >
                <span>{isBn ? 'গ্রাহক CRM' : 'Customers CRM'}</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
