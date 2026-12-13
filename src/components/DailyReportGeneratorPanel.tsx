import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  AlarmEntry,
  FiberHealthAlert,
  FieldWorkOrder,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';
import {
  compileDailyOltReportClientPreview,
  DailyReportConfig,
  DEFAULT_DAILY_REPORT_CONFIG,
  fetchDailyReportConfig,
  generateAndSendDailyReport,
  isValidWhatsAppGroupUrl,
  updateDailyReportConfig,
} from '../utils/dailyOltReport';
import { OltSmsAlertLogEntry } from '../utils/oltSmsAlerts';
import {
  copyFaultReportToClipboard,
  DEFAULT_WHATSAPP_GROUP_URL,
  getWhatsAppGroupUrl,
  saveWhatsAppGroupUrl,
} from '../utils/whatsappReport';

interface DailyReportGeneratorPanelProps {
  lang?: 'en' | 'bn';
  canEditConfig?: boolean;
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  alarms?: AlarmEntry[];
  fiberHealthAlerts?: FiberHealthAlert[];
  tasks: FieldWorkOrder[];
  recentSmsAlerts?: OltSmsAlertLogEntry[];
  onNotify?: (msg: string) => void;
  externalGroupUrl?: string;
  onGroupUrlSynced?: (nextUrl: string) => void;
}

export const DailyReportGeneratorPanel: React.FC<DailyReportGeneratorPanelProps> = React.memo(
  ({
    lang = 'bn',
    canEditConfig = true,
    systemInfo,
    ports,
    onus,
    alarms = [],
    fiberHealthAlerts = [],
    tasks,
    recentSmsAlerts = [],
    onNotify,
    externalGroupUrl,
    onGroupUrlSynced,
  }) => {
    const [config, setConfig] = useState<DailyReportConfig>(DEFAULT_DAILY_REPORT_CONFIG);
    const [whatsappConfigured, setWhatsappConfigured] = useState(false);
    const [loadingConfig, setLoadingConfig] = useState(true);
    const [savingConfig, setSavingConfig] = useState(false);
    const [sendingReport, setSendingReport] = useState(false);
    const [groupUrlDraft, setGroupUrlDraft] = useState<string>(() => getWhatsAppGroupUrl());
    const [groupUrlError, setGroupUrlError] = useState<string | null>(null);
    const [copiedBanner, setCopiedBanner] = useState(false);
    const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);

    const loadConfig = useCallback(async () => {
      setLoadingConfig(true);
      try {
        const res = await fetchDailyReportConfig();
        if (res.ok && res.config) {
          setConfig(res.config);
          setWhatsappConfigured(Boolean(res.whatsappConfigured));
          const resolvedUrl = res.config.groupUrl || res.defaultGroupUrl || DEFAULT_WHATSAPP_GROUP_URL;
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

    useEffect(() => {
      if (externalGroupUrl && isValidWhatsAppGroupUrl(externalGroupUrl)) {
        setGroupUrlDraft(externalGroupUrl);
        setConfig((prev) => ({ ...prev, groupUrl: externalGroupUrl }));
      }
    }, [externalGroupUrl]);

    const snapshotPayload = useMemo(
      () => ({
        systemInfo,
        ports,
        onus,
        alarms,
        fiberHealthAlerts,
        tasks,
        recentSmsAlerts,
      }),
      [systemInfo, ports, onus, alarms, fiberHealthAlerts, tasks, recentSmsAlerts]
    );

    const compiledPreview = useMemo(
      () =>
        compileDailyOltReportClientPreview(snapshotPayload, {
          includeOltHealth: config.includeOltHealth,
          includeAlarmLogs: config.includeAlarmLogs,
          includePendingTasks: config.includePendingTasks,
          groupUrl: config.groupUrl || groupUrlDraft,
        }),
      [
        snapshotPayload,
        config.includeOltHealth,
        config.includeAlarmLogs,
        config.includePendingTasks,
        config.groupUrl,
        groupUrlDraft,
      ]
    );

    const selectedHistoryEntry = useMemo(() => {
      if (!selectedHistoryId) return null;
      return config.history.find((h) => h.id === selectedHistoryId) || null;
    }, [config.history, selectedHistoryId]);

    const activePreviewText = selectedHistoryEntry
      ? selectedHistoryEntry.summaryText
      : compiledPreview.reportText;

    const handlePatchConfig = async (
      patch: Partial<
        Pick<
          DailyReportConfig,
          | 'enabled'
          | 'scheduleTime'
          | 'timezoneOffsetMinutes'
          | 'groupUrl'
          | 'includeOltHealth'
          | 'includeAlarmLogs'
          | 'includePendingTasks'
        >
      >,
      successMsg?: string
    ) => {
      setSavingConfig(true);
      try {
        const res = await updateDailyReportConfig({
          timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
          ...patch,
        });
        if (res.ok && res.config) {
          setConfig(res.config);
          setWhatsappConfigured(Boolean(res.whatsappConfigured));
          if (patch.groupUrl) {
            const savedLocal = saveWhatsAppGroupUrl(res.config.groupUrl);
            onGroupUrlSynced?.(savedLocal);
          }
          if (successMsg) onNotify?.(successMsg);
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
          lang === 'bn'
            ? 'সঠিক https://chat.whatsapp.com/... গ্রুপ ইনভাইট লিংক দিন।'
            : 'Enter a valid https://chat.whatsapp.com/... group invite URL.'
        );
        return;
      }
      setGroupUrlError(null);
      await handlePatchConfig(
        { groupUrl: trimmed },
        lang === 'bn'
          ? 'ডেইলি রিপোর্ট WhatsApp গ্রুপ লিংক সংরক্ষণ করা হয়েছে।'
          : 'Daily report WhatsApp group URL saved.'
      );
    };

    const handleCopySummary = async () => {
      const ok = await copyFaultReportToClipboard(activePreviewText);
      if (ok) {
        setCopiedBanner(true);
        setTimeout(() => setCopiedBanner(false), 2500);
        onNotify?.(
          lang === 'bn'
            ? 'ডেইলি OLT রিপোর্ট ক্লিপবোর্ডে কপি হয়েছে।'
            : 'Daily OLT summary copied to clipboard.'
        );
      }
    };

    const handleGenerateAndSend = async () => {
      setSendingReport(true);
      setSelectedHistoryId(null);
      try {
        const targetGroupUrl = isValidWhatsAppGroupUrl(groupUrlDraft.trim())
          ? groupUrlDraft.trim()
          : config.groupUrl;

        const res = await generateAndSendDailyReport({
          previewOnly: false,
          groupUrl: targetGroupUrl,
          snapshot: snapshotPayload,
        });

        if (res.config) {
          setConfig(res.config);
          setWhatsappConfigured(Boolean(res.whatsappConfigured));
        }

        if (res.reportText) {
          await copyFaultReportToClipboard(res.reportText);
          setCopiedBanner(true);
          setTimeout(() => setCopiedBanner(false), 2500);
        }

        if (res.status === 'sent') {
          onNotify?.(
            lang === 'bn'
              ? 'ডেইলি OLT হেলথ, অ্যালার্ম ও পেন্ডিং টাস্ক রিপোর্ট WhatsApp গ্রুপে পাঠানো হয়েছে।'
              : 'Daily OLT health, alarms & tasks summary sent to WhatsApp group.'
          );
        } else if (res.status === 'webhook-unconfigured') {
          onNotify?.(
            lang === 'bn'
              ? 'রিপোর্ট তৈরি ও কপি হয়েছে! স্বয়ংক্রিয় ব্যাকগ্রাউন্ড সেন্ডের জন্য .env-এ WHATSAPP_WEBHOOK_URL যোগ করুন অথবা নিচের WhatsApp Group লিংকে পেস্ট করুন।'
              : 'Report compiled & copied! Add WHATSAPP_WEBHOOK_URL in .env for unattended sends, or paste via the WhatsApp Group button below.'
          );
        } else {
          onNotify?.(
            res.error ||
              (lang === 'bn'
                ? 'WhatsApp ওয়েবহুক ডেলিভারি ব্যর্থ হয়েছে — রিপোর্ট ক্লিপবোর্ডে কপি করা হয়েছে।'
                : 'WhatsApp webhook failed — summary copied to clipboard.')
          );
        }
      } finally {
        setSendingReport(false);
      }
    };

    const m = compiledPreview.metrics;

    return (
      <section className="rounded-2xl bg-[#0D1426] border border-slate-800/90 p-4 sm:p-5 space-y-4">
        {/* Header Row */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3.5">
          <div className="space-y-1 min-w-0">
            <h3 className="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
              <FileText className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                {lang === 'bn'
                  ? 'অটোমেটেড ডেইলি OLT হেলথ, অ্যালার্ম ও টাস্ক রিপোর্ট জেনারেটর'
                  : 'Automated Daily OLT Health, Alarm Logs & Pending Tasks Report'}
              </span>
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {lang === 'bn'
                ? 'প্রতিদিন নির্ধারিত সময়ে OLT হেলথ, অ্যালার্ম লগ এবং পেন্ডিং ফিল্ড টাস্কের সংক্ষিপ্ত সারসংক্ষেপ তৈরি করে কনফিগার করা WhatsApp গ্রুপে পাঠায়।'
                : 'Compiles daily OLT optical/hardware health, active alarm logs, and pending field tasks into a summarized report for the configured WhatsApp group.'}
            </p>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
              <span>
                Schedule: {config.enabled ? `Daily ${config.scheduleTime}` : 'Paused'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {whatsappConfigured
                  ? 'WhatsApp Webhook: Connected'
                  : 'WhatsApp Webhook: Manual / Direct Share Mode'}
              </span>
              {config.lastSentAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Last Run: {new Date(config.lastSentAt).toLocaleString()} (
                    {config.lastStatus || 'done'})
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={config.enabled}
              disabled={!canEditConfig || savingConfig || loadingConfig}
              onClick={() =>
                void handlePatchConfig(
                  { enabled: !config.enabled },
                  !config.enabled
                    ? lang === 'bn'
                      ? 'দৈনিক অটো রিপোর্ট সিডিউল চালু হয়েছে।'
                      : 'Daily automated report schedule enabled.'
                    : lang === 'bn'
                    ? 'দৈনিক অটো রিপোর্ট সিডিউল বন্ধ করা হয়েছে।'
                    : 'Daily automated report schedule paused.'
                )
              }
              className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                config.enabled
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25'
                  : 'bg-[#0F172A] border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>
                {config.enabled
                  ? lang === 'bn'
                    ? 'ডেইলি অটো: চালু'
                    : 'Auto Daily: ON'
                  : lang === 'bn'
                  ? 'ডেইলি অটো: বন্ধ'
                  : 'Auto Daily: OFF'}
              </span>
            </button>

            <button
              type="button"
              disabled={sendingReport}
              onClick={() => void handleGenerateAndSend()}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              {sendingReport ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {lang === 'bn'
                  ? 'রিপোর্ট তৈরি ও WhatsApp গ্রুপে পাঠান'
                  : 'Generate & Send to WhatsApp Group'}
              </span>
            </button>
          </div>
        </div>

        {/* Live Compiled KPI Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl bg-[#0A101F] border border-slate-800/90 px-3.5 py-3 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-sky-300">
                <Activity className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'দৈনিক OLT হেলথ' : 'Daily OLT Health'}
              </span>
              <span className="font-mono tabular-nums">
                {m.temperatureC !== null ? `${m.temperatureC}°C` : 'Temp N/A'}
              </span>
            </div>
            <div className="text-lg font-bold font-mono text-white tabular-nums">
              {m.onusOnline}/{m.onusTotal}{' '}
              <span className="text-xs font-normal text-slate-400">ONUs Online</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              PON Up: {m.ponPortsUp}/{m.ponPortsTotal} · LOS: {m.onusLos} · Weak Rx:{' '}
              {m.weakSignalOnus}
            </div>
          </div>

          <div className="rounded-xl bg-[#0A101F] border border-slate-800/90 px-3.5 py-3 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'অ্যালার্ম ও ফাইবার লগ' : 'Alarm & Fiber Logs'}
              </span>
              <span className="font-mono tabular-nums">
                Crit: {m.criticalAlarms} · Maj: {m.majorAlarms}
              </span>
            </div>
            <div className="text-lg font-bold font-mono text-white tabular-nums">
              {m.alarmsTotal + m.fiberHealthAlertsCount}{' '}
              <span className="text-xs font-normal text-slate-400">Active Alerts</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              OLT Alarms: {m.alarmsTotal} · Fiber Drops: {m.fiberHealthAlertsCount} · SMS Today:{' '}
              {m.smsAlertsTodayCount}
            </div>
          </div>

          <div className="rounded-xl bg-[#0A101F] border border-slate-800/90 px-3.5 py-3 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
                <ClipboardCheck className="w-3.5 h-3.5" />
                {lang === 'bn' ? 'পেন্ডিং ফিল্ড টাস্ক' : 'Pending Field Tasks'}
              </span>
              <span className="font-mono tabular-nums">
                Resolved Today: {m.resolvedTodayCount}
              </span>
            </div>
            <div className="text-lg font-bold font-mono text-white tabular-nums">
              {m.pendingTasksCount + m.inProgressTasksCount + m.failedVerificationCount}{' '}
              <span className="text-xs font-normal text-slate-400">Open Jobs</span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              Pending: {m.pendingTasksCount} · In-Progress: {m.inProgressTasksCount} · Re-check:{' '}
              {m.failedVerificationCount}
            </div>
          </div>
        </div>

        {/* Schedule Time, Section Toggles & Synced WhatsApp Group URL */}
        <div className="rounded-xl bg-[#0A101F] border border-slate-800/90 p-3.5 space-y-3 text-xs">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-3">
              <label className="block text-slate-400 mb-1">
                {lang === 'bn' ? 'দৈনিক পাঠানোর সময় (Daily Time)' : 'Daily Schedule Time'}
              </label>
              <input
                type="time"
                value={config.scheduleTime}
                disabled={!canEditConfig || savingConfig}
                onChange={(e) => {
                  const val = e.target.value;
                  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(val)) {
                    void handlePatchConfig({ scheduleTime: val });
                  }
                }}
                className="w-full min-h-[40px] rounded-lg bg-[#0F172A] border border-slate-700/80 px-3 py-2 font-mono text-white tabular-nums focus:outline-none focus:border-sky-400"
              />
            </div>

            <form
              onSubmit={(e) => void handleSaveGroupUrl(e)}
              className="lg:col-span-9 flex flex-wrap items-end gap-2"
            >
              <div className="flex-1 min-w-[230px]">
                <label className="block text-slate-400 mb-1">
                  {lang === 'bn'
                    ? 'কনফিগার করা WhatsApp Group URL'
                    : 'Configured WhatsApp Group URL'}
                </label>
                <input
                  type="url"
                  value={groupUrlDraft}
                  disabled={!canEditConfig || savingConfig}
                  onChange={(e) => {
                    setGroupUrlDraft(e.target.value);
                    if (groupUrlError) setGroupUrlError(null);
                  }}
                  placeholder={DEFAULT_WHATSAPP_GROUP_URL}
                  className="w-full min-h-[40px] rounded-lg bg-[#0F172A] border border-slate-700/80 px-3 py-2 font-mono text-[11px] text-sky-200 focus:outline-none focus:border-sky-400"
                />
              </div>
              {canEditConfig && (
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-white font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  {lang === 'bn' ? 'গ্রুপ লিংক সেভ' : 'Save Group URL'}
                </button>
              )}
            </form>
          </div>

          {groupUrlError && (
            <div className="text-[11px] text-rose-300 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{groupUrlError}</span>
            </div>
          )}

          {/* Report Sections */}
          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-800/80 text-slate-200">
            <span className="text-[11px] text-slate-400">
              {lang === 'bn' ? 'রিপোর্টে যুক্ত সেকশন:' : 'Included Sections:'}
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeOltHealth}
                disabled={!canEditConfig || savingConfig}
                onChange={(e) =>
                  void handlePatchConfig({ includeOltHealth: e.target.checked })
                }
                className="rounded border-slate-600 bg-[#0F172A]"
              />
              <span>{lang === 'bn' ? 'OLT হেলথ স্ট্যাটাস' : 'Daily OLT Health'}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeAlarmLogs}
                disabled={!canEditConfig || savingConfig}
                onChange={(e) =>
                  void handlePatchConfig({ includeAlarmLogs: e.target.checked })
                }
                className="rounded border-slate-600 bg-[#0F172A]"
              />
              <span>{lang === 'bn' ? 'অ্যালার্ম ও ফাইবার লগ' : 'Alarm Logs'}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includePendingTasks}
                disabled={!canEditConfig || savingConfig}
                onChange={(e) =>
                  void handlePatchConfig({ includePendingTasks: e.target.checked })
                }
                className="rounded border-slate-600 bg-[#0F172A]"
              />
              <span>{lang === 'bn' ? 'পেন্ডিং ফিল্ড টাস্ক' : 'Pending Tasks'}</span>
            </label>
          </div>
        </div>

        {/* Compiled Report Preview & Direct Group Delivery Links */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
          <div className="xl:col-span-7 rounded-xl bg-[#0A101F] border border-slate-800/90 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">
                {selectedHistoryEntry
                  ? `Archived Report (${new Date(
                      selectedHistoryEntry.generatedAt
                    ).toLocaleString()})`
                  : lang === 'bn'
                  ? 'লাইভ সারসংক্ষেপ রিপোর্ট প্রিভিউ (WhatsApp Ready)'
                  : 'Live Summarized Report Preview (WhatsApp Ready)'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {selectedHistoryEntry && (
                  <button
                    type="button"
                    onClick={() => setSelectedHistoryId(null)}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#0F172A] border border-slate-700 text-[11px] text-sky-300 hover:text-white cursor-pointer"
                  >
                    {lang === 'bn' ? 'লাইভ প্রিভিউতে ফিরুন' : 'Back to Live'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-slate-200 cursor-pointer"
                >
                  {copiedBanner ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  <span>
                    {copiedBanner
                      ? lang === 'bn'
                        ? 'কপি হয়েছে'
                        : 'Copied'
                      : lang === 'bn'
                      ? 'রিপোর্ট কপি'
                      : 'Copy Report'}
                  </span>
                </button>
                <a
                  href={compiledPreview.waDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-[11px] font-medium text-emerald-200"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'WhatsApp-এ শেয়ার' : 'Share Text'}</span>
                </a>
                <a
                  href={config.groupUrl || DEFAULT_WHATSAPP_GROUP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-emerald-300"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'গ্রুপ খুলুন' : 'Open Group'}</span>
                </a>
              </div>
            </div>

            <pre className="rounded-lg bg-[#060B17] border border-slate-800/80 p-3 font-mono text-[11px] text-slate-200 whitespace-pre-wrap break-words max-h-[260px] overflow-y-auto leading-relaxed">
              {activePreviewText}
            </pre>
          </div>

          {/* Dispatch History */}
          <div className="xl:col-span-5 rounded-xl bg-[#0A101F] border border-slate-800/90 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">
                {lang === 'bn'
                  ? `অটো রিপোর্ট ডেলিভারি হিস্ট্রি (${config.history.length})`
                  : `Recent Dispatch Log (${config.history.length})`}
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

            {config.history.length === 0 ? (
              <div className="rounded-lg bg-[#060B17] border border-slate-800/80 px-3 py-8 text-center text-xs text-slate-400">
                {lang === 'bn'
                  ? 'এখনো কোনো ডেইলি রিপোর্ট জেনারেট বা পাঠানো হয়নি। উপরের "রিপোর্ট তৈরি ও WhatsApp গ্রুপে পাঠান" বাটনে ক্লিক করে টেস্ট করুন।'
                  : 'No daily summaries dispatched yet. Click "Generate & Send to WhatsApp Group" to trigger the first report.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
                {config.history.slice(0, 12).map((entry) => {
                  const isSelected = selectedHistoryId === entry.id;
                  const statusColor =
                    entry.status === 'sent'
                      ? 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10'
                      : entry.status === 'webhook-unconfigured'
                      ? 'text-amber-200 border-amber-500/40 bg-amber-500/10'
                      : 'text-rose-300 border-rose-500/40 bg-rose-500/10';
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() =>
                        setSelectedHistoryId(isSelected ? null : entry.id)
                      }
                      className={`w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer space-y-1 ${
                        isSelected
                          ? 'bg-[#0F172A] border-sky-400/60'
                          : 'bg-[#060B17] border-slate-800/80 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-slate-300 tabular-nums">
                          {new Date(entry.generatedAt).toLocaleString()} ·{' '}
                          {entry.trigger === 'scheduled' ? 'Auto' : 'Manual'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusColor}`}
                        >
                          {entry.status === 'sent'
                            ? 'Sent'
                            : entry.status === 'webhook-unconfigured'
                            ? 'Prepared'
                            : 'Failed'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                        ONUs: {entry.metrics.onusOnline}/{entry.metrics.onusTotal} · Alarms:{' '}
                        {entry.metrics.alarmsTotal} · Open Tasks:{' '}
                        {entry.metrics.pendingTasksCount + entry.metrics.inProgressTasksCount}
                      </div>
                      {entry.error && (
                        <div className="text-[10.5px] text-rose-300 truncate">
                          {entry.error}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }
);
