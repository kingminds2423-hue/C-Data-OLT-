import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  Cable,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileCheck2,
  GitBranch,
  Play,
  Radio,
  RotateCcw,
  Save,
  Search,
  Send,
  Sliders,
  Trash2,
  Wifi,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CustomerProfile,
  FiberCableCoreCount,
  OltPort,
  OnuDevice,
  PonThresholdConfig,
} from '../types/olt';
import { FIBER_CABLE_CORE_OPTIONS } from '../utils/fiberCoreMap';
import {
  AuditVerdict,
  AuditWavelengthNm,
  AuditedCableLink,
  CableAuditSignoffRecord,
  OtdrEvent,
  auditCableInfrastructure,
  auditOnuCableLink,
  loadCableAuditRecords,
  saveCableAuditRecords,
} from '../utils/opticalCableAuditEngine';

interface OpticalCableAuditorViewProps {
  lang: 'en' | 'bn';
  ports: OltPort[];
  onus: OnuDevice[];
  customers: CustomerProfile[];
  thresholds: PonThresholdConfig;
  operatorName: string;
  preselectedOnuId?: string | null;
  onConsumePreselectedOnu?: () => void;
  onChangePonCableCores?: (ponPortId: string, cores: FiberCableCoreCount) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onDispatchToFieldStaff?: (onu: OnuDevice, customer?: CustomerProfile | null) => void;
  onOpenRouteDirectory?: () => void;
  onNotify?: (msg: string) => void;
}

const VERDICT_META: Record<
  AuditVerdict,
  { text: string; bg: string; border: string; led: string }
> = {
  PASS: {
    text: 'text-[#4ADE80]',
    bg: 'bg-[#16A34A]/15',
    border: 'border-[#16A34A]/50',
    led: 'bg-[#16A34A]',
  },
  WARN: {
    text: 'text-[#FBBF24]',
    bg: 'bg-[#D97706]/15',
    border: 'border-[#D97706]/50',
    led: 'bg-[#D97706]',
  },
  FAIL: {
    text: 'text-[#F87171]',
    bg: 'bg-[#DC2626]/15',
    border: 'border-[#DC2626]/50',
    led: 'bg-[#DC2626]',
  },
};

export const OpticalCableAuditorView: React.FC<OpticalCableAuditorViewProps> = ({
  lang,
  ports,
  onus,
  customers,
  thresholds,
  operatorName,
  preselectedOnuId = null,
  onConsumePreselectedOnu,
  onChangePonCableCores,
  onInspectLine,
  onDispatchToFieldStaff,
  onOpenRouteDirectory,
  onNotify,
}) => {
  const isBn = lang === 'bn';

  const [wavelengthNm, setWavelengthNm] = useState<AuditWavelengthNm>('1490');
  const [ponFilter, setPonFilter] = useState<string>('All');
  const [verdictFilter, setVerdictFilter] = useState<'All' | AuditVerdict | 'Conflicts' | 'Unmapped'>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [workspaceTab, setWorkspaceTab] = useState<'matrix' | 'cores' | 'history'>('matrix');

  // Selected ONU or Manual OTDR mode
  const [selectedOnuId, setSelectedOnuId] = useState<string>(() => preselectedOnuId || onus[0]?.id || '');
  const [manualMode, setManualMode] = useState<boolean>(() => onus.length === 0);
  const [manualOltTxDbm, setManualOltTxDbm] = useState<number>(5.2);
  const [manualDistanceM, setManualDistanceM] = useState<number>(1250);
  const [manualSplitterRatio, setManualSplitterRatio] = useState<string>('1:8');
  const [manualTjCount, setManualTjCount] = useState<number>(3);
  const [manualConnectorCount, setManualConnectorCount] = useState<number>(2);
  const [manualActualRxDbm, setManualActualRxDbm] = useState<number>(-18.6);

  // Interactive OTDR Hardware States
  const [selectedEventIdx, setSelectedEventIdx] = useState<number | null>(null);
  const [scanningProgress, setScanningProgress] = useState<number | null>(null);
  const [liveSweepActive, setLiveSweepActive] = useState<boolean>(false);
  const [sweepTick, setSweepTick] = useState<number>(0);
  const [signoffNote, setSignoffNote] = useState<string>('');
  const [auditRecords, setAuditRecords] = useState<CableAuditSignoffRecord[]>(() =>
    loadCableAuditRecords()
  );

  // Consume deep-link ONU selection if provided
  useEffect(() => {
    if (preselectedOnuId) {
      const exists = onus.some((o) => o.id === preselectedOnuId);
      if (exists) {
        setManualMode(false);
        setSelectedOnuId(preselectedOnuId);
        setSelectedEventIdx(null);
      }
      onConsumePreselectedOnu?.();
    }
  }, [preselectedOnuId, onus, onConsumePreselectedOnu]);

  // Keep selectedOnuId valid when onus list updates
  useEffect(() => {
    if (manualMode) return;
    if (onus.length === 0) {
      setManualMode(true);
      setSelectedOnuId('');
      return;
    }
    if (!onus.some((o) => o.id === selectedOnuId)) {
      setSelectedOnuId(onus[0].id);
    }
  }, [onus, selectedOnuId, manualMode]);

  // Live continuous trace sweep timer (F4)
  useEffect(() => {
    if (!liveSweepActive) return;
    const id = window.setInterval(() => {
      setSweepTick((t) => (t + 1) % 10000);
    }, 1400);
    return () => window.clearInterval(id);
  }, [liveSweepActive]);

  const report = useMemo(
    () => auditCableInfrastructure(ports, onus, customers, thresholds, wavelengthNm),
    [ports, onus, customers, thresholds, wavelengthNm]
  );

  const ponOptions = useMemo(() => {
    const p = ports.filter((pt) => pt.group === 'PON');
    return p.length > 0 ? p : ports;
  }, [ports]);

  const conflictedLinkCount = useMemo(
    () => report.links.filter((l) => l.hasCoreConflict).length,
    [report.links]
  );

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return report.links.filter((link) => {
      if (ponFilter !== 'All' && link.onu.ponPortId !== ponFilter) return false;
      if (verdictFilter === 'Conflicts' && !link.hasCoreConflict) return false;
      if (verdictFilter === 'Unmapped' && !link.needsRouteDocumentation) return false;
      if (
        (verdictFilter === 'PASS' || verdictFilter === 'WARN' || verdictFilter === 'FAIL') &&
        link.verdict !== verdictFilter
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        link.onu.name,
        link.onu.mac,
        link.onu.sn,
        link.onu.ponPortId,
        link.customer?.fullName || '',
        link.customer?.customerCode || '',
        link.cableTrace.feederTjName,
        link.cableTrace.feederArea,
        link.cableTrace.dropCoreColor.nameEn,
        link.cableTrace.dropCoreColor.nameBn,
        link.faultCategory,
        ...link.coreConflicts.flatMap((c) => [c.scope, c.tjBoxName, ...c.affectedLabels]),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [report.links, ponFilter, verdictFilter, searchQuery]);

  // Active OTDR trace link (either selected live ONU or custom manual test target)
  const activeLink: AuditedCableLink = useMemo(() => {
    if (!manualMode && selectedOnuId) {
      const found = report.links.find((l) => l.id === selectedOnuId);
      if (found) return found;
    }

    const syntheticOnu: OnuDevice = {
      id: 'manual-otdr-target',
      ponPortId: ponFilter !== 'All' ? ponFilter : ponOptions[0]?.id || 'PON1',
      onuIndex: 0,
      name: isBn ? 'ম্যানুয়াল OTDR কেবল টেস্ট' : 'Manual Bench Fiber Span',
      model: 'OTDR-TEST',
      mac: '00:00:00:00:00:00',
      sn: 'MANUAL-SPAN',
      ip: '192.168.81.254',
      status: manualActualRxDbm < -30 ? 'LOS' : 'Online',
      active: manualActualRxDbm >= -30,
      hasAlarm: manualActualRxDbm < -27,
      rxPowerDbm: manualActualRxDbm,
      txPowerDbm: 2.2,
      oltRxPowerDbm: +(manualActualRxDbm - 1.3).toFixed(2),
      distanceKm: +(Math.max(50, manualDistanceM) / 1000).toFixed(3),
      uptime: '0d',
      temperatureC: 40,
      vlanId: 201,
      lineProfile: 'LP-FTTH-100M',
      downLimitMbps: 100,
      upLimitMbps: 50,
      rxMbps: 0,
      txMbps: 0,
      trafficActive: true,
      packetLossPct: 0,
      crcErrors: 0,
      splitterRatio: manualSplitterRatio,
      tjCount: manualTjCount,
      lanPorts: [],
      lastSeen: '',
      location: 'OTDR-5500 Test Bench',
    };

    const refPort = ponOptions.find((p) => p.id === syntheticOnu.ponPortId) || null;
    return auditOnuCableLink(syntheticOnu, refPort, null, 0, {
      wavelengthNm,
      thresholds,
      manualOverride: {
        oltTxDbm: manualOltTxDbm,
        distanceMeters: manualDistanceM,
        splitterRatio: manualSplitterRatio,
        tjCount: manualTjCount,
        connectorCount: manualConnectorCount,
        actualRxDbm: manualActualRxDbm,
      },
    });
  }, [
    manualMode,
    selectedOnuId,
    report.links,
    ponFilter,
    ponOptions,
    isBn,
    manualActualRxDbm,
    manualDistanceM,
    manualSplitterRatio,
    manualTjCount,
    wavelengthNm,
    thresholds,
    manualOltTxDbm,
    manualConnectorCount,
  ]);

  // Apply subtle averaging ripple only when liveSweepActive is toggled on
  const displayedTracePoints = useMemo(() => {
    if (!liveSweepActive) return activeLink.tracePoints;
    return activeLink.tracePoints.map((pt, idx) => {
      const ripple = Number((Math.sin(sweepTick * 0.9 + idx * 0.45) * 0.18).toFixed(2));
      return {
        ...pt,
        db: Math.max(-59.5, Math.min(2, +(pt.db + ripple).toFixed(2))),
      };
    });
  }, [activeLink.tracePoints, liveSweepActive, sweepTick]);

  const activeIndexInFiltered = useMemo(
    () => filteredLinks.findIndex((l) => l.id === activeLink.id),
    [filteredLinks, activeLink.id]
  );

  const handleLoadTrace = (onuId: string) => {
    setManualMode(false);
    setSelectedOnuId(onuId);
    setSelectedEventIdx(null);
  };

  const handleStepTrace = (dir: -1 | 1) => {
    if (filteredLinks.length === 0) return;
    setManualMode(false);
    const cur = activeIndexInFiltered >= 0 ? activeIndexInFiltered : 0;
    const nextIdx = (cur + dir + filteredLinks.length) % filteredLinks.length;
    setSelectedOnuId(filteredLinks[nextIdx].id);
    setSelectedEventIdx(null);
  };

  const handleRunAutoScan = () => {
    if (scanningProgress !== null) return;
    setScanningProgress(8);
    let pct = 8;
    const timer = window.setInterval(() => {
      pct += 23;
      if (pct >= 100) {
        window.clearInterval(timer);
        setScanningProgress(null);
        setSweepTick((t) => t + 1);
        onNotify?.(
          isBn
            ? `OTDR-5500 স্ক্যান সম্পন্ন: ${activeLink.onu.name} (${activeLink.verdict})`
            : `OTDR-5500 scan completed: ${activeLink.onu.name} (${activeLink.verdict})`
        );
      } else {
        setScanningProgress(pct);
      }
    }, 90);
  };

  const handleSaveSignoff = (dispatchedTicket = false) => {
    const rec: CableAuditSignoffRecord = {
      id: `aud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      onuId: activeLink.onu.id,
      onuName: activeLink.customer?.fullName || activeLink.onu.name,
      mac: activeLink.onu.mac,
      ponPortId: activeLink.onu.ponPortId,
      wavelengthNm,
      verdict: activeLink.verdict,
      measuredRxDbm: activeLink.actualRxDbm,
      expectedRxDbm: activeLink.expectedRxDbm,
      excessLossDb: activeLink.excessLossDb,
      distanceKm: activeLink.distanceKm,
      faultCategory: activeLink.faultCategory,
      auditorName: operatorName || 'Operator',
      notes: signoffNote.trim() || activeLink.diagnosisEn,
      auditedAtIso: new Date().toISOString(),
      dispatchedTicket,
    };
    const next = [rec, ...auditRecords].slice(0, 80);
    setAuditRecords(next);
    saveCableAuditRecords(next);
    setSignoffNote('');
    onNotify?.(
      isBn
        ? `অডিট রিপোর্ট সংরক্ষিত হয়েছে (${rec.onuName} · ${rec.verdict})`
        : `Audit sign-off saved (${rec.onuName} · ${rec.verdict})`
    );
  };

  const handleDeleteAuditRecord = (id: string) => {
    const next = auditRecords.filter((r) => r.id !== id);
    setAuditRecords(next);
    saveCableAuditRecords(next);
  };

  const handleExportAuditCsv = () => {
    const rows = filteredLinks.length > 0 ? filteredLinks : report.links;
    if (rows.length === 0) return;
    const headers = [
      'Trace #',
      'PON Port',
      'ONU Index',
      'Customer / ONU',
      'MAC',
      'Feeder TJ',
      'OLT Core',
      'Drop Core',
      'Splitter',
      'TJs',
      'Distance (m)',
      'Expected Rx (dBm)',
      'Actual Rx (dBm)',
      'Excess Loss (dB)',
      'Link Margin (dB)',
      'Verdict',
      'Core Conflict',
      'Fault Category',
      'Diagnosis',
    ];
    const csvRows = rows.map((l) => [
      l.traceNumber,
      l.onu.ponPortId,
      l.onu.onuIndex,
      `"${(l.customer?.fullName || l.onu.name).replace(/"/g, '""')}"`,
      l.onu.mac,
      `"${l.cableTrace.feederTjName.replace(/"/g, '""')}"`,
      `#${l.cableTrace.oltCoreNumber} ${l.cableTrace.oltCoreColor.nameEn}`,
      `#${l.cableTrace.dropCoreNumber} ${l.cableTrace.dropCoreColor.nameEn}`,
      l.splitterRatio,
      l.tjCount,
      l.distanceMeters,
      l.expectedRxDbm,
      l.actualRxDbm ?? 'LOS',
      l.excessLossDb,
      l.linkMarginDb,
      l.verdict,
      l.hasCoreConflict
        ? `"${l.coreConflicts.map((c) => `${c.scope} #${c.coreNumber} @ ${c.tjBoxName}`).join(' | ').replace(/"/g, '""')}"`
        : 'None',
      `"${l.faultCategory}"`,
      `"${l.diagnosisEn.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `optical_cable_audit_${wavelengthNm}nm_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const verdictStyle = VERDICT_META[activeLink.verdict];
  const selectedEvent: OtdrEvent | null =
    selectedEventIdx !== null
      ? activeLink.events.find((e) => e.index === selectedEventIdx) || null
      : null;

  const passPct =
    report.kpis.totalLinks > 0
      ? ((report.kpis.passCount / report.kpis.totalLinks) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="space-y-4">
      {/* Top Bar: Breadcrumb / Title on left, primary actions on right */}
      <div className="rounded-xl bg-[#0D1330] border border-[#25305C] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-mono text-cyan-300/90">
            ERP OLT · {isBn ? 'অপটিক্যাল ক্যাবল অডিটর' : 'Optical Cable Auditor System'} · OTDR-5500 PRO
          </div>
          <h1 className="text-base sm:text-lg font-bold text-white truncate">
            {isBn
              ? 'অনলাইন অপটিক্যাল ক্যাবল ও OTDR-5500 অডিটর সিস্টেম'
              : 'Online Optical Cable & OTDR-5500 Auditor System'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Audit Wavelength"
            value={wavelengthNm}
            onChange={(e) => setWavelengthNm(e.target.value as AuditWavelengthNm)}
            className="rounded-lg bg-[#080D24] border border-[#2D396B] px-2.5 py-1.5 text-xs font-mono text-cyan-200 focus:outline-none focus:border-cyan-400"
          >
            <option value="1490">λ 1490nm (PON Down · 0.25 dB/km)</option>
            <option value="1310">λ 1310nm (Upstream · 0.35 dB/km)</option>
            <option value="1550">λ 1550nm (Overlay · 0.20 dB/km)</option>
          </select>

          <select
            aria-label="PON Filter"
            value={ponFilter}
            onChange={(e) => setPonFilter(e.target.value)}
            className="rounded-lg bg-[#080D24] border border-[#2D396B] px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
          >
            <option value="All">
              {isBn ? `সব PON পোর্ট (${report.kpis.totalLinks})` : `All PONs (${report.kpis.totalLinks})`}
            </option>
            {ponOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({onus.filter((o) => o.ponPortId === p.id).length})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleRunAutoScan}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{isBn ? 'OTDR স্ক্যান' : 'Run OTDR Scan'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportAuditCsv}
            disabled={report.links.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141D47] hover:bg-[#1C275C] disabled:opacity-45 border border-[#313E78] text-slate-100 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-cyan-300" />
            <span>{isBn ? 'CSV রিপোর্ট' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {/* 4-Cell Flat Fleet Audit KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl bg-[#0D1330] border border-[#25305C] divide-y lg:divide-y-0 lg:divide-x divide-[#25305C] overflow-hidden">
        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-400">
            {isBn ? 'অডিটকৃত অপটিক্যাল লিংক' : 'Audited Cable Links'}
          </div>
          <div className="text-xl font-mono font-bold text-white tabular-nums mt-0.5">
            {report.kpis.totalLinks}
          </div>
          <div className="text-[11px] font-mono text-cyan-300/85 tabular-nums mt-0.5">
            {isBn
              ? `${report.kpis.unmappedRouteCount} টি রুট ডকুমেন্টেশন বাকি`
              : `${report.kpis.unmappedRouteCount} unmapped · Avg Rx ${report.kpis.avgRxDbm ?? '--'} dBm`}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-[#4ADE80]">
            {isBn ? 'PASS · স্বাভাবিক ক্যাবল' : 'PASS · Optimal Links'}
          </div>
          <div className="text-xl font-mono font-bold text-[#4ADE80] tabular-nums mt-0.5">
            {report.kpis.passCount}{' '}
            <span className="text-xs font-normal text-slate-300">({passPct}%)</span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
            {isBn ? `গড় অতিরিক্ত লস +${report.kpis.avgExcessLossDb} dB` : `Avg Excess +${report.kpis.avgExcessLossDb} dB`}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-[#FBBF24]">
            {isBn ? 'WARN · অতিরিক্ত লস / কোর দ্বন্দ্ব' : 'WARN · Excess Attenuation'}
          </div>
          <div className="text-xl font-mono font-bold text-[#FBBF24] tabular-nums mt-0.5">
            {report.kpis.warnCount}
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5 flex flex-wrap items-center gap-1.5">
            {report.kpis.coreConflictCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setWorkspaceTab('matrix');
                  setVerdictFilter('Conflicts');
                }}
                className="text-[#F87171] font-bold hover:underline cursor-pointer"
              >
                {isBn
                  ? `${report.kpis.coreConflictCount} কোর কনফ্লিক্ট`
                  : `${report.kpis.coreConflictCount} core conflict(s)`}
              </button>
            ) : (
              <span>{isBn ? '0 কোর কনফ্লিক্ট' : '0 core conflicts'}</span>
            )}
            <span>·</span>
            <span>
              {isBn
                ? `${report.kpis.distanceMismatchCount} দূরত্ব অমিল`
                : `${report.kpis.distanceMismatchCount} dist mismatches`}
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-[#F87171]">
            {isBn ? 'FAIL · ক্যাবল কাটা / কনফ্লিক্ট' : 'FAIL · Cuts / Core Conflicts'}
          </div>
          <div className="text-xl font-mono font-bold text-[#F87171] tabular-nums mt-0.5">
            {report.kpis.failCount}
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
            {report.kpis.coreConflictCount > 0
              ? isBn
                ? `${conflictedLinkCount}টি গ্রাহক লিংক একই কোরে কনফ্লিক্ট করছে`
                : `${conflictedLinkCount} link(s) sharing duplicate fiber cores`
              : isBn
              ? 'তাৎক্ষণিক OTDR ও ফিল্ড টিম প্রয়োজন'
              : 'Requires OTDR trace & field dispatch'}
          </div>
        </div>
      </div>

      {/* PERSISTENT FIBER CORE CONFLICT ALERT BANNER */}
      {report.conflicts.length > 0 && (
        <div
          role="alert"
          className="rounded-xl bg-[#DC2626]/14 border-2 border-[#DC2626]/65 px-4 py-3.5 space-y-2.5 shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-1.5 rounded-lg bg-[#DC2626]/25 border border-[#DC2626]/60 text-[#F87171] shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-bold text-[#FCA5A5]">
                  {isBn
                    ? `সতর্কতা: ${report.conflicts.length}টি ফাইবার কোর কনফ্লিক্ট (${conflictedLinkCount} জন গ্রাহক একই কোরে যুক্ত)`
                    : `Fiber Core Conflict Alert: ${report.conflicts.length} Conflict(s) Across ${conflictedLinkCount} Customer Link(s)`}
                </div>
                <div className="text-[11px] text-slate-200/90">
                  {isBn
                    ? 'দুই বা ততোধিক গ্রাহক একই ফিজিক্যাল ফাইবার কোরে বরাদ্দ রয়েছে। নিচের লিংকগুলো পরীক্ষা করে আলাদা কোরে সরান।'
                    : 'Two or more customers are assigned to the exact same physical fiber core. Inspect the highlighted links below and reassign one customer to a free core.'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceTab('matrix');
                  setVerdictFilter('Conflicts');
                }}
                className="px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {isBn
                  ? `কনফ্লিক্ট লিংক দেখুন (${conflictedLinkCount})`
                  : `Filter Conflicted Links (${conflictedLinkCount})`}
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceTab('cores')}
                className="px-3 py-1.5 rounded-lg bg-[#141D47] hover:bg-[#1C275C] border border-[#DC2626]/50 text-[#FCA5A5] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {isBn ? 'TIA-598 ম্যাট্রিক্স খুলুন' : 'Inspect TIA-598 Matrix'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {report.conflicts.slice(0, 4).map((c) => (
              <div
                key={c.id}
                className="rounded-lg bg-[#090E26]/90 border border-[#DC2626]/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                    <span className="px-1.5 py-0.5 rounded bg-[#DC2626]/25 border border-[#DC2626]/60 text-[#FCA5A5] font-bold">
                      {c.scope}
                    </span>
                    <span className="text-cyan-300 font-semibold">{c.ponPortId}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-white font-semibold truncate">{c.tjBoxName}</span>
                    <span className="inline-flex items-center gap-1 text-white font-bold">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/60 inline-block"
                        style={{ backgroundColor: c.color.hex }}
                      />
                      #{c.coreNumber} ({isBn ? c.color.nameBn : c.color.nameEn})
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300 truncate">
                    {isBn ? c.reasonBn : c.reasonEn}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  {c.affectedCustomers.map((ac) => (
                    <button
                      key={ac.onuId}
                      type="button"
                      onClick={() => handleLoadTrace(ac.onuId)}
                      className="px-2 py-1 rounded bg-[#141D47] hover:bg-orange-600/30 border border-[#313E78] hover:border-orange-400 text-[10.5px] font-mono text-cyan-200 cursor-pointer whitespace-nowrap"
                    >
                      {ac.customerName}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {report.conflicts.length > 4 && (
            <div className="text-[11px] font-mono text-[#FCA5A5]">
              {isBn
                ? `+ আরও ${report.conflicts.length - 4}টি কনফ্লিক্ট TIA-598 ম্যাট্রিক্স ট্যাবে দেখুন`
                : `+ ${report.conflicts.length - 4} more conflict(s) shown in TIA-598 Cores & Conflicts tab`}
            </div>
          )}
        </div>
      )}

      {/* HARDWARE-AUTHENTIC OTDR-5500 PRO · OPTICAL FIBER AUDITOR CONSOLE */}
      <section
        aria-label="OTDR-5500 PRO Optical Fiber Auditor Console"
        className="preserve-dark-surface rounded-2xl bg-[#1A1F29] border-2 border-[#EA580C]/70 shadow-2xl p-3 sm:p-4 space-y-3"
      >
        {/* Top Metallic Chassis Bezel Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-mono text-xs sm:text-sm font-extrabold tracking-wider text-white">
              OTDR-5500 PRO
            </span>
            <span className="text-slate-500">·</span>
            <span className="font-mono text-[11px] sm:text-xs font-semibold tracking-widest text-orange-400 uppercase">
              OPTICAL FIBER AUDITOR
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Target ONU Selector or Manual Bench Toggle */}
            {!manualMode && report.links.length > 0 && (
              <select
                aria-label="Select Cable Trace"
                value={activeLink.id}
                onChange={(e) => handleLoadTrace(e.target.value)}
                className="rounded bg-[#0D1118] border border-slate-700 px-2.5 py-1 text-[11px] font-mono text-cyan-200 max-w-[260px] focus:outline-none focus:border-orange-400"
              >
                {report.links.map((l) => (
                  <option key={l.id} value={l.id}>
                    TRACE {String(l.traceNumber).padStart(2, '0')} · {l.onu.ponPortId} ·{' '}
                    {l.customer?.fullName || l.onu.name} ({l.verdict})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setManualMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono font-semibold border cursor-pointer whitespace-nowrap ${
                manualMode
                  ? 'bg-orange-600 text-white border-orange-400'
                  : 'bg-[#0D1118] text-slate-300 border-slate-700 hover:text-white'
              }`}
            >
              <Sliders className="w-3 h-3" />
              <span>{manualMode ? (isBn ? 'ম্যানুয়াল বেঞ্চ চালু' : 'Manual Bench ON') : (isBn ? 'ম্যানুয়াল টেস্ট' : 'Manual Bench')}</span>
            </button>
          </div>
        </div>

        {/* Optional Manual Bench Controls inside Chassis */}
        {manualMode && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 rounded-lg bg-[#10151E] border border-slate-700/80 p-2.5 text-[11px]">
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">OLT Tx (dBm)</span>
              <input
                type="number"
                step="0.1"
                value={manualOltTxDbm}
                onChange={(e) => setManualOltTxDbm(Number(e.target.value) || 0)}
                className="w-full rounded bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">Distance (m)</span>
              <input
                type="number"
                step="10"
                min={50}
                value={manualDistanceM}
                onChange={(e) => setManualDistanceM(Math.max(50, Number(e.target.value) || 50))}
                className="w-full rounded bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">Splitter</span>
              <select
                value={manualSplitterRatio}
                onChange={(e) => setManualSplitterRatio(e.target.value)}
                className="w-full rounded bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white"
              >
                {['None', '1:2', '1:4', '1:8', '1:16', '1:32', '1:64'].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">TJ Splices</span>
              <input
                type="number"
                min={1}
                max={24}
                value={manualTjCount}
                onChange={(e) => setManualTjCount(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">Connectors</span>
              <input
                type="number"
                min={1}
                max={8}
                value={manualConnectorCount}
                onChange={(e) => setManualConnectorCount(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">Measured Rx (dBm)</span>
              <input
                type="number"
                step="0.1"
                value={manualActualRxDbm}
                onChange={(e) => setManualActualRxDbm(Number(e.target.value) || -35)}
                className="w-full rounded bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-cyan-300 tabular-nums"
              />
            </label>
          </div>
        )}

        {/* High-Contrast Instrument OLED Display Screen */}
        <div className="rounded-xl bg-[#060C18] border-2 border-[#2A354D] overflow-hidden">
          {/* Screen Top Telemetry Strip */}
          <div className="bg-[#0B1324] border-b border-[#1E2A44] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-white font-bold">
                TRACE {String(activeLink.traceNumber).padStart(2, '0')}: SM-A ({activeLink.distanceKm.toFixed(2)} km)
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-cyan-300 truncate max-w-[320px]">
                {activeLink.customer?.fullName || activeLink.onu.name} · {activeLink.onu.ponPortId}
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-300 tabular-nums">λ {wavelengthNm}nm</span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400 tabular-nums">IOR 1.4677</span>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-slate-300 shrink-0 tabular-nums">
              {scanningProgress !== null ? (
                <span className="text-orange-400 font-bold">
                  SCANNING {scanningProgress}%...
                </span>
              ) : liveSweepActive ? (
                <span className="text-cyan-300 font-semibold">AVERAGING LIVE</span>
              ) : (
                <span className="text-slate-400">SC/APC · READY</span>
              )}
              <Wifi className="w-3.5 h-3.5 text-cyan-300" />
              <BatteryCharging className="w-3.5 h-3.5 text-[#4ADE80]" />
            </div>
          </div>

          {scanningProgress !== null && (
            <div className="h-1 bg-[#0B1324]">
              <div
                className="h-full bg-orange-500 transition-all duration-75"
                style={{ width: `${scanningProgress}%` }}
              />
            </div>
          )}

          {activeLink.hasCoreConflict && activeLink.coreConflicts.length > 0 && (
            <div className="bg-[#DC2626]/18 border-b border-[#DC2626]/55 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <div className="flex items-center gap-2 text-[#FCA5A5] font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-[#F87171] shrink-0" />
                <span>
                  {isBn ? 'কোর কনফ্লিক্ট শনাক্ত:' : 'CORE CONFLICT:'}{' '}
                  {activeLink.coreConflicts
                    .map((c) => `${c.scope} #${c.coreNumber} (${c.color.nameEn}) @ ${c.tjBoxName}`)
                    .join(' · ')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {activeLink.coreConflicts
                  .flatMap((c) => c.affectedCustomers)
                  .filter((ac, idx, arr) => ac.onuId !== activeLink.onu.id && arr.findIndex((x) => x.onuId === ac.onuId) === idx)
                  .map((peer) => (
                    <button
                      key={peer.onuId}
                      type="button"
                      onClick={() => handleLoadTrace(peer.onuId)}
                      className="px-2 py-0.5 rounded bg-[#090E26] hover:bg-orange-600/30 border border-[#DC2626]/60 text-[#FCA5A5] cursor-pointer"
                    >
                      {isBn ? `তুলনা: ${peer.customerName}` : `Compare: ${peer.customerName}`}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Split Screen: Left OTDR Backscatter Graph (7 cols) + Right Event Table & Status (5 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#1E2A44]">
            {/* LEFT 7 COLS: OTDR Backscatter Trace Graph */}
            <div className="lg:col-span-7 p-3 sm:p-4 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>dB (Relative Loss / Distance km)</span>
                <span className="tabular-nums text-cyan-300">
                  {activeLink.attenuationDbPerKm} dB/km · {activeLink.splitterRatio} Split · {activeLink.tjCount} TJ
                </span>
              </div>

              <div className="h-64 sm:h-72 w-full bg-[#040811] border border-[#1B253B] rounded-lg p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={displayedTracePoints}
                    margin={{ top: 12, right: 14, left: -12, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="otdrBackscatterFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0EA5E9" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#0284C7" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#17233B" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="distanceKm"
                      type="number"
                      domain={[0, 'dataMax']}
                      tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'monospace' }}
                      tickFormatter={(v: number) => `${v.toFixed(1)}`}
                    />
                    <YAxis
                      domain={[-60, 4]}
                      ticks={[0, -10, -20, -30, -40, -50, -60]}
                      tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'monospace' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0A1020',
                        borderColor: '#334155',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                      }}
                      formatter={(val, name) => [
                        `${Number(val ?? 0).toFixed(2)} dB`,
                        name === 'db' ? 'OTDR Trace' : 'G.652D Ideal',
                      ]}
                      labelFormatter={(km: unknown) =>
                        `Distance: ${Number(km).toFixed(3)} km (${Math.round(Number(km) * 1000)}m)`
                      }
                    />
                    {activeLink.events
                      .filter((ev) => ev.index > 0)
                      .map((ev) => {
                        const strokeColor =
                          ev.index === selectedEventIdx
                            ? '#FFFFFF'
                            : ev.type === 'Break' || ev.status === 'FAIL'
                            ? '#EF4444'
                            : ev.type === 'Splice' || ev.status === 'WARN'
                            ? '#FACC15'
                            : ev.type === 'Splitter'
                            ? '#A78BFA'
                            : '#38BDF8';
                        return (
                          <ReferenceLine
                            key={ev.index}
                            x={ev.distanceKm}
                            stroke={strokeColor}
                            strokeDasharray="3 3"
                            strokeWidth={ev.index === selectedEventIdx ? 2 : 1}
                            label={{
                              value: `${ev.index}:${ev.type}`,
                              position: 'top',
                              fill: strokeColor,
                              fontSize: 9,
                              fontFamily: 'monospace',
                            }}
                          />
                        );
                      })}
                    <Line
                      type="monotone"
                      dataKey="expectedDb"
                      stroke="#475569"
                      strokeWidth={1.2}
                      strokeDasharray="4 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="db"
                      stroke="#38BDF8"
                      strokeWidth={2}
                      fill="url(#otdrBackscatterFill)"
                      dot={false}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {/* Event marker details strip */}
              <div className="rounded bg-[#0A1120] border border-[#1B253B] px-3 py-2 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2">
                {selectedEvent ? (
                  <>
                    <span className="text-cyan-200">
                      Event #{selectedEvent.index} ({selectedEvent.type}) @ {selectedEvent.distanceKm} km ({selectedEvent.distanceMeters}m)
                    </span>
                    <span className={VERDICT_META[selectedEvent.status].text}>
                      {isBn ? selectedEvent.noteBn : selectedEvent.noteEn}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-slate-300">
                      {isBn ? activeLink.diagnosisBn : activeLink.diagnosisEn}
                    </span>
                    <span className="text-cyan-300">
                      {isBn ? activeLink.recommendedActionBn : activeLink.recommendedActionEn}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* RIGHT 5 COLS: Event Table + STATUS: PASS/WARN/FAIL Segmented Display */}
            <div className="lg:col-span-5 p-3 sm:p-4 flex flex-col justify-between gap-3">
              {/* Event Table */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                  <span className="font-bold text-white">Event Table ({activeLink.events.length})</span>
                  <span className="text-slate-400">
                    {isBn ? 'ইভেন্ট ক্লিক করে মার্কার দেখুন' : 'Click row to highlight marker'}
                  </span>
                </div>

                <div className="max-h-44 overflow-y-auto rounded border border-[#1E2A44] bg-[#040811]">
                  <table className="w-full text-left border-collapse text-[11px] font-mono">
                    <thead>
                      <tr className="border-b border-[#1E2A44] text-slate-400">
                        <th className="py-1.5 px-2">#</th>
                        <th className="py-1.5 px-2">Type</th>
                        <th className="py-1.5 px-2 text-right">Dist</th>
                        <th className="py-1.5 px-2 text-right">Loss</th>
                        <th className="py-1.5 px-2 text-right">Refl</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#131C30]">
                      {activeLink.events.map((ev) => {
                        const isSel = selectedEventIdx === ev.index;
                        const evTone = VERDICT_META[ev.status].text;
                        return (
                          <tr
                            key={ev.index}
                            onClick={() =>
                              setSelectedEventIdx((prev) => (prev === ev.index ? null : ev.index))
                            }
                            className={`cursor-pointer transition-colors ${
                              isSel ? 'bg-cyan-500/20' : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            <td className="py-1.5 px-2 text-slate-400 tabular-nums">{ev.index}</td>
                            <td className={`py-1.5 px-2 font-semibold ${evTone}`}>{ev.type}</td>
                            <td className="py-1.5 px-2 text-right text-slate-200 tabular-nums">
                              {ev.distanceKm.toFixed(2)}km
                            </td>
                            <td className={`py-1.5 px-2 text-right tabular-nums ${evTone}`}>
                              {ev.eventLossDb.toFixed(2)}dB
                            </td>
                            <td className="py-1.5 px-2 text-right text-slate-400 tabular-nums">
                              {ev.reflectanceDb !== null ? `${ev.reflectanceDb.toFixed(1)}` : '--'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Hardware Segmented Verdict & Telemetry Readout */}
              <div className={`rounded-lg border p-3 space-y-2 ${verdictStyle.bg} ${verdictStyle.border}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono text-sm sm:text-base font-extrabold tracking-wide text-white">
                    STATUS:{' '}
                    <span className={verdictStyle.text}>{activeLink.verdict}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-200 tabular-nums">
                    {activeLink.faultCategory}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums pt-1 border-t border-white/10">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Actual Rx:</span>
                    <span className={`font-bold ${verdictStyle.text}`}>
                      {activeLink.actualRxDbm !== null ? `${activeLink.actualRxDbm.toFixed(2)} dBm` : 'LOS'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Expected Rx:</span>
                    <span className="text-slate-100">{activeLink.expectedRxDbm.toFixed(2)} dBm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Total Loss:</span>
                    <span className="text-slate-100">{activeLink.actualTotalLossDb.toFixed(2)} dB</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Excess Δ:</span>
                    <span className={activeLink.excessLossDb > 1.5 ? 'text-[#FBBF24] font-bold' : 'text-[#4ADE80]'}>
                      +{activeLink.excessLossDb.toFixed(2)} dB
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Link Margin:</span>
                    <span className="text-cyan-300">
                      {activeLink.linkMarginDb >= 0 ? `+${activeLink.linkMarginDb.toFixed(2)}` : activeLink.linkMarginDb.toFixed(2)} dB
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-400">Core Path:</span>
                    <span
                      className={
                        activeLink.hasCoreConflict
                          ? 'text-[#FCA5A5] font-bold flex items-center gap-1.5'
                          : 'text-slate-100'
                      }
                    >
                      #{activeLink.cableTrace.oltCoreNumber} → #{activeLink.cableTrace.dropCoreNumber}
                      {activeLink.hasCoreConflict && (
                        <span className="px-1.5 py-0.5 rounded bg-[#DC2626]/30 border border-[#DC2626]/70 text-[9.5px] text-[#FCA5A5]">
                          CONFLICT
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Physical Function Keys (F1-F5, Ticket) + Hardware LEDs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunAutoScan}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#272F3F] hover:bg-[#343E52] border border-slate-600 text-xs font-mono text-white cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 text-orange-400" />
              <span>F1 · Auto Scan</span>
            </button>

            <button
              type="button"
              onClick={() => handleStepTrace(-1)}
              disabled={filteredLinks.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#272F3F] hover:bg-[#343E52] disabled:opacity-45 border border-slate-600 text-xs font-mono text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>F2 · Prev</span>
            </button>

            <button
              type="button"
              onClick={() => handleStepTrace(1)}
              disabled={filteredLinks.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#272F3F] hover:bg-[#343E52] disabled:opacity-45 border border-slate-600 text-xs font-mono text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <span>F3 · Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setLiveSweepActive((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs font-mono cursor-pointer whitespace-nowrap ${
                liveSweepActive
                  ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                  : 'bg-[#272F3F] hover:bg-[#343E52] border-slate-600 text-slate-200'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>F4 · {liveSweepActive ? 'Live ON' : 'Live Sweep'}</span>
            </button>

            <input
              type="text"
              value={signoffNote}
              onChange={(e) => setSignoffNote(e.target.value)}
              placeholder={isBn ? 'অডিট নোট লিখুন...' : 'Technician note...'}
              className="w-40 sm:w-48 rounded bg-[#0D1118] border border-slate-700 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />

            <button
              type="button"
              onClick={() => handleSaveSignoff(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-mono font-semibold cursor-pointer whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>F5 · Save Sign-off</span>
            </button>

            {onDispatchToFieldStaff && !manualMode && (
              <button
                type="button"
                onClick={() => {
                  onDispatchToFieldStaff(activeLink.onu, activeLink.customer);
                  handleSaveSignoff(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#272F3F] hover:bg-rose-600/30 border border-rose-500/50 text-rose-200 text-xs font-mono font-semibold cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5 text-rose-400" />
                <span>{isBn ? 'ফিল্ড টিকেট পাঠান' : 'Dispatch Ticket'}</span>
              </button>
            )}
          </div>

          {/* Hardware Chassis LEDs */}
          <div className="flex items-center gap-4 text-[10.5px] font-mono text-slate-300 px-2">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-400" />
              <span>PWR</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  activeLink.verdict === 'FAIL' ? 'bg-slate-600' : 'bg-[#16A34A]'
                }`}
              />
              <span>LINK/ACT</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  activeLink.verdict === 'FAIL'
                    ? 'bg-[#DC2626]'
                    : activeLink.verdict === 'WARN'
                    ? 'bg-[#D97706]'
                    : 'bg-slate-600'
                }`}
              />
              <span>FAIL</span>
            </span>
          </div>
        </div>
      </section>

      {/* Workspace Sub-Tabs Below OTDR Instrument */}
      <div className="rounded-xl bg-[#0D1330] border border-[#25305C] overflow-hidden">
        <div className="px-4 py-3 bg-[#090E26] border-b border-[#25305C] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setWorkspaceTab('matrix')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                workspaceTab === 'matrix'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-300 hover:bg-white/[0.05]'
              }`}
            >
              <Cable className="w-3.5 h-3.5" />
              <span>
                {isBn
                  ? `ক্যাবল লিংক অডিট (${filteredLinks.length})`
                  : `Cable Link Audit (${filteredLinks.length})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceTab('cores')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                workspaceTab === 'cores'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-300 hover:bg-white/[0.05]'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>
                {isBn
                  ? `TIA-598 কোর ও কনফ্লিক্ট (${report.kpis.coreConflictCount})`
                  : `TIA-598 Cores & Conflicts (${report.kpis.coreConflictCount})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceTab('history')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                workspaceTab === 'history'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-300 hover:bg-white/[0.05]'
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>
                {isBn
                  ? `PON ট্রাংক ও অডিট লগ (${auditRecords.length})`
                  : `PON Trunks & Audit History (${auditRecords.length})`}
              </span>
            </button>
          </div>

          {onOpenRouteDirectory && (
            <button
              type="button"
              onClick={onOpenRouteDirectory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141D47] hover:bg-[#1C275C] border border-[#313E78] text-xs text-cyan-200 cursor-pointer whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>{isBn ? 'TJ ও রুট এডিটর খুলুন' : 'Open TJ & Route Editor'}</span>
            </button>
          )}
        </div>

        {/* TAB 1: CABLE LINK AUDIT MATRIX */}
        {workspaceTab === 'matrix' && (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    { id: 'All', label: isBn ? `সব (${report.kpis.totalLinks})` : `All (${report.kpis.totalLinks})` },
                    { id: 'FAIL', label: `FAIL (${report.kpis.failCount})` },
                    { id: 'WARN', label: `WARN (${report.kpis.warnCount})` },
                    { id: 'PASS', label: `PASS (${report.kpis.passCount})` },
                    {
                      id: 'Conflicts',
                      label: isBn
                        ? `কনফ্লিক্ট (${conflictedLinkCount})`
                        : `Conflicts (${conflictedLinkCount})`,
                    },
                    {
                      id: 'Unmapped',
                      label: isBn
                        ? `রুট অসম্পূর্ণ (${report.kpis.unmappedRouteCount})`
                        : `Unmapped (${report.kpis.unmappedRouteCount})`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setVerdictFilter(f.id)}
                    className={`px-2.5 py-1 rounded border text-xs font-mono cursor-pointer ${
                      verdictFilter === f.id
                        ? f.id === 'Conflicts'
                          ? 'bg-[#DC2626] border-[#F87171] text-white font-semibold'
                          : 'bg-cyan-600 border-cyan-400 text-white font-semibold'
                        : f.id === 'Conflicts' && conflictedLinkCount > 0
                        ? 'bg-[#DC2626]/15 border-[#DC2626]/60 text-[#FCA5A5] hover:bg-[#DC2626]/25 font-semibold'
                        : 'bg-[#080D24] border-[#283363] text-slate-300 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isBn ? 'নাম, MAC, TJ বক্স বা কালার খুঁজুন...' : 'Search ONU, MAC, TJ box, color...'}
                  className="w-64 rounded-lg bg-[#080D24] border border-[#2D396B] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            {filteredLinks.length === 0 ? (
              <div className="rounded-lg bg-[#080D24] border border-dashed border-[#2D396B] p-8 text-center space-y-3">
                <Radio className="w-6 h-6 text-cyan-400 mx-auto" />
                <div className="text-sm font-semibold text-white">
                  {onus.length === 0
                    ? isBn
                      ? 'কোনো রেজিস্টার্ড ONU পাওয়া যায়নি'
                      : 'No Registered ONUs Loaded'
                    : isBn
                    ? 'ফিল্টারের সাথে কোনো অপটিক্যাল লিংক মেলেনি'
                    : 'No Optical Cable Links Match Current Filters'}
                </div>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  {onus.length === 0
                    ? isBn
                      ? 'উপরে থাকা "Manual Bench" চালু করে সরাসরি দূরত্ব, স্প্লিটার ও Rx পাওয়ার দিয়ে OTDR-5500 পরীক্ষা চালাতে পারেন।'
                      : 'Use "Manual Bench" in the OTDR-5500 PRO console above to audit any arbitrary span, splitter, and splice count.'
                    : isBn
                    ? 'সার্চ বা ফিল্টার রিসেট করুন।'
                    : 'Reset search or verdict filters to view all cable links.'}
                </p>
                <div className="flex justify-center gap-2">
                  {onus.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setManualMode(true)}
                      className="px-3.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      {isBn ? 'ম্যানুয়াল OTDR বেঞ্চ চালু করুন' : 'Open Manual OTDR Bench'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setVerdictFilter('All');
                        setPonFilter('All');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#141D47] border border-[#313E78] text-xs text-cyan-200 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isBn ? 'ফিল্টার রিসেট' : 'Reset Filters'}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#25305C] text-slate-400">
                      <th className="py-2.5 px-3 whitespace-nowrap">PON / ONU</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        {isBn ? 'গ্রাহক ও রুট (TJ)' : 'Customer & Feeder Path'}
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">TIA-598 Core</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-right">Dist (m)</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-right">Exp / Actual Rx</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-right">Excess Δ</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Verdict</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C254B]">
                    {filteredLinks.map((link) => {
                      const isActive = !manualMode && activeLink.id === link.id;
                      const vm = VERDICT_META[link.verdict];
                      const collidingCustomers = Array.from(
                        new Set(
                          link.coreConflicts.flatMap((c) =>
                            c.affectedCustomers
                              .filter((ac) => ac.onuId !== link.onu.id)
                              .map((ac) => ac.customerName)
                          )
                        )
                      );
                      return (
                        <tr
                          key={link.id}
                          className={`transition-colors ${
                            link.hasCoreConflict
                              ? isActive
                                ? 'bg-[#DC2626]/22 border-l-2 border-l-[#F87171]'
                                : 'bg-[#DC2626]/10 border-l-2 border-l-[#DC2626] hover:bg-[#DC2626]/18'
                              : isActive
                              ? 'bg-cyan-500/12'
                              : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <td className="py-2.5 px-3 font-mono text-cyan-300 whitespace-nowrap tabular-nums">
                            {link.onu.ponPortId} / #{link.onu.onuIndex}
                          </td>
                          <td className="py-2.5 px-3 min-w-[200px]">
                            <div className="font-semibold text-white flex flex-wrap items-center gap-1.5">
                              <span>{link.customer?.fullName || link.onu.name}</span>
                              {link.hasCoreConflict && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#DC2626]/25 border border-[#DC2626]/65 text-[10px] font-mono font-bold text-[#FCA5A5]">
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  {isBn ? 'কোর কনফ্লিক্ট' : 'CORE CONFLICT'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 truncate max-w-[280px]">
                              {link.onu.mac} · {link.cableTrace.feederTjName} · {link.splitterRatio} ({link.tjCount} TJ)
                            </div>
                            {link.hasCoreConflict && collidingCustomers.length > 0 && (
                              <div className="text-[10.5px] font-mono text-[#FCA5A5] truncate max-w-[280px] mt-0.5">
                                {isBn ? 'একই কোরে:' : 'Shared with:'} {collidingCustomers.join(', ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px]">
                            <div className="flex items-center gap-1.5 text-slate-200">
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-white/50 shrink-0"
                                style={{ backgroundColor: link.cableTrace.dropCoreColor.hex }}
                              />
                              <span className={link.hasCoreConflict ? 'text-[#FCA5A5] font-bold' : ''}>
                                #{link.cableTrace.dropCoreNumber}{' '}
                                {isBn ? link.cableTrace.dropCoreColor.nameBn : link.cableTrace.dropCoreColor.nameEn}
                              </span>
                            </div>
                            <div className="text-[10.5px] text-slate-400">
                              OLT #{link.cableTrace.oltCoreNumber} → Drop #{link.cableTrace.dropCoreNumber}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-200 whitespace-nowrap tabular-nums">
                            <div>{link.distanceMeters} m</div>
                            {link.distanceMismatchMeters > 120 && (
                              <div className="text-[10.5px] text-[#FBBF24]">
                                Δ {link.distanceMismatchMeters}m
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                            <div className={`font-semibold ${vm.text}`}>
                              {link.actualRxDbm !== null ? `${link.actualRxDbm.toFixed(2)} dBm` : 'LOS'}
                            </div>
                            <div className="text-[10.5px] text-slate-400">
                              Exp {link.expectedRxDbm.toFixed(2)} dBm
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                            <span
                              className={
                                link.excessLossDb > 3
                                  ? 'text-[#F87171] font-bold'
                                  : link.excessLossDb > 1.5
                                  ? 'text-[#FBBF24] font-semibold'
                                  : 'text-[#4ADE80]'
                              }
                            >
                              +{link.excessLossDb.toFixed(2)} dB
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className={`inline-flex items-center gap-1 font-mono font-bold ${vm.text}`}>
                              {link.verdict === 'PASS' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : link.verdict === 'WARN' ? (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" />
                              )}
                              <span>{link.verdict}</span>
                            </div>
                            <div
                              className={`text-[10.5px] ${
                                link.hasCoreConflict ? 'text-[#FCA5A5] font-semibold' : 'text-slate-400'
                              }`}
                            >
                              {link.faultCategory}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleLoadTrace(link.id)}
                                className="px-2.5 py-1 rounded bg-orange-600/20 hover:bg-orange-600/35 border border-orange-500/45 text-[11px] font-mono font-semibold text-orange-200 cursor-pointer"
                              >
                                {isBn ? 'OTDR লোড' : 'Load Trace'}
                              </button>
                              {onInspectLine && (
                                <button
                                  type="button"
                                  onClick={() => onInspectLine(link.onu)}
                                  title="Inspect Optical Path"
                                  className="p-1.5 rounded bg-[#141D47] hover:bg-[#1E2B66] border border-[#313E78] text-cyan-200 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {onDispatchToFieldStaff && link.verdict !== 'PASS' && (
                                <button
                                  type="button"
                                  onClick={() => onDispatchToFieldStaff(link.onu, link.customer)}
                                  title="Dispatch Field Technician"
                                  className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: TIA-598 CORE UTILIZATION & CONFLICT AUDITOR */}
        {workspaceTab === 'cores' && (
          <div className="p-4 space-y-4">
            {report.conflicts.length > 0 && (
              <div className="rounded-lg bg-[#DC2626]/12 border-2 border-[#DC2626]/55 p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-[#FCA5A5] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#F87171] shrink-0" />
                  <span>
                    {isBn
                      ? `${report.conflicts.length} টি ডুপ্লিকেট ফাইবার কোর কনফ্লিক্ট শনাক্ত হয়েছে`
                      : `${report.conflicts.length} Fiber Core Assignment Conflict(s) Detected`}
                  </span>
                </div>
                <div className="divide-y divide-[#DC2626]/25 text-xs">
                  {report.conflicts.map((c) => (
                    <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-white flex flex-wrap items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-[#DC2626]/30 border border-[#DC2626]/65 text-[10px] font-mono text-[#FCA5A5]">
                            {c.scope}
                          </span>
                          <span>
                            {c.ponPortId} · {c.tjBoxName} · Core #{c.coreNumber}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-200">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/60 inline-block"
                              style={{ backgroundColor: c.color.hex }}
                            />
                            ({isBn ? c.color.nameBn : c.color.nameEn})
                          </span>
                        </div>
                        <div className="text-slate-300 text-[11px]">
                          {isBn ? c.reasonBn : c.reasonEn} — {c.affectedLabels.join(' · ')}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {c.affectedCustomers.map((ac) => (
                          <button
                            key={ac.onuId}
                            type="button"
                            onClick={() => handleLoadTrace(ac.onuId)}
                            className="px-2.5 py-1 rounded bg-[#141D47] hover:bg-orange-600/30 border border-[#313E78] hover:border-orange-400 text-[11px] font-mono text-cyan-200 cursor-pointer"
                          >
                            {isBn ? `ট্রেস: ${ac.customerName}` : `Inspect: ${ac.customerName}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {report.ponSummaries
                .filter((ps) => ponFilter === 'All' || ps.ponPortId === ponFilter)
                .map((pon) => (
                  <div
                    key={pon.ponPortId}
                    className={`rounded-lg bg-[#080D24] border p-3.5 space-y-3 ${
                      pon.conflictCount > 0 ? 'border-[#DC2626]/55' : 'border-[#25305C]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[#1D2750] pb-2">
                      <div>
                        <div className="text-sm font-bold text-white font-mono flex items-center gap-2">
                          <span>
                            {pon.label} ({pon.slotPort})
                          </span>
                          {pon.conflictCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[#DC2626]/25 border border-[#DC2626]/65 text-[10px] text-[#FCA5A5]">
                              {pon.conflictCount} {isBn ? 'কনফ্লিক্ট' : 'CONFLICT'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                          Tx +{pon.txPowerDbm.toFixed(1)} dBm · {pon.usedCores}/{pon.capacity} Cores Used
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 font-mono text-[11px] tabular-nums">
                        {onChangePonCableCores && (
                          <select
                            aria-label={`${pon.ponPortId} Core Count`}
                            value={pon.capacity}
                            onChange={(e) =>
                              onChangePonCableCores(
                                pon.ponPortId,
                                Number(e.target.value) as FiberCableCoreCount
                              )
                            }
                            className="rounded bg-[#0F173B] border border-cyan-500/45 px-1.5 py-0.5 text-[10.5px] text-cyan-200 cursor-pointer"
                          >
                            {FIBER_CABLE_CORE_OPTIONS.map((c) => (
                              <option key={c} value={c}>
                                {isBn ? `${c} কোর (${c}F)` : `${c}-Core (${c}F)`}
                              </option>
                            ))}
                          </select>
                        )}
                        <div>
                          <span className="text-[#4ADE80]">{pon.passCount} PASS</span>
                          {' · '}
                          <span className="text-[#FBBF24]">{pon.warnCount} WARN</span>
                          {' · '}
                          <span className="text-[#F87171]">{pon.failCount} FAIL</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {pon.coreSlots.map((slot) => {
                        const used = slot.assignedLinks.length > 0;
                        const toneClass = slot.hasConflict
                          ? 'border-[#DC2626] ring-1 ring-[#DC2626]/50 bg-[#DC2626]/16'
                          : slot.hasFault
                          ? 'border-[#D97706]/55 bg-[#D97706]/10'
                          : used
                          ? 'border-[#2D3B73] bg-[#0F173B]'
                          : 'border-[#16A34A]/35 bg-[#16A34A]/5';
                        return (
                          <button
                            key={slot.coreNumber}
                            type="button"
                            disabled={!used}
                            onClick={() => {
                              const firstTarget =
                                slot.assignedLinks.find((l) => l.hasCoreConflict) ||
                                slot.assignedLinks[0];
                              if (firstTarget) {
                                handleLoadTrace(firstTarget.id);
                              }
                            }}
                            className={`rounded border px-2.5 py-2 text-left text-[11px] transition-colors ${
                              used ? 'cursor-pointer hover:border-cyan-400' : 'cursor-default'
                            } ${toneClass}`}
                          >
                            <div className="flex items-center justify-between gap-1 font-mono">
                              <span className="inline-flex items-center gap-1.5 text-white font-semibold">
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-white/50 shrink-0"
                                  style={{ backgroundColor: slot.color.hex }}
                                />
                                #{slot.coreNumber} {isBn ? slot.color.nameBn : slot.color.nameEn}
                              </span>
                              {slot.hasConflict ? (
                                <span className="px-1 py-0.5 rounded bg-[#DC2626] text-[9px] font-bold text-white">
                                  CONFLICT
                                </span>
                              ) : (
                                <span
                                  className={
                                    used ? 'text-cyan-300 tabular-nums' : 'text-[#4ADE80]'
                                  }
                                >
                                  {used ? `${slot.assignedLinks.length}` : 'Free'}
                                </span>
                              )}
                            </div>
                            <div
                              className={`text-[10.5px] truncate mt-0.5 ${
                                slot.hasConflict ? 'text-[#FCA5A5]' : 'text-slate-400'
                              }`}
                            >
                              {used
                                ? slot.assignedLinks
                                    .map((l) => l.customer?.fullName || l.onu.name)
                                    .join(', ')
                                : isBn
                                ? 'ফ্রি কোর'
                                : 'Available core'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* TAB 3: PON TRUNK HEALTH & SAVED AUDIT HISTORY */}
        {workspaceTab === 'history' && (
          <div className="p-4 space-y-5">
            {/* Per-PON Trunk Optical Health Table */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-white">
                {isBn ? 'PON ট্রাংক অপটিক্যাল বাজেট সারাংশ' : 'PON Trunk Optical Budget Summary'}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#25305C] text-slate-400">
                      <th className="py-2 px-3">PON Port</th>
                      <th className="py-2 px-3 text-right">OLT Tx</th>
                      <th className="py-2 px-3 text-right">Links</th>
                      <th className="py-2 px-3 text-right">PASS / WARN / FAIL</th>
                      <th className="py-2 px-3 text-right">Avg Rx</th>
                      <th className="py-2 px-3 text-right">Max Excess Δ</th>
                      <th className="py-2 px-3 text-right">Conflicts</th>
                      <th className="py-2 px-3 text-right">Core Usage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C254B] font-mono tabular-nums">
                    {report.ponSummaries.map((ps) => (
                      <tr key={ps.ponPortId} className="hover:bg-white/[0.03]">
                        <td className="py-2 px-3 text-cyan-300 font-semibold">
                          {ps.label} ({ps.slotPort})
                        </td>
                        <td className="py-2 px-3 text-right text-slate-200">
                          +{ps.txPowerDbm.toFixed(2)} dBm
                        </td>
                        <td className="py-2 px-3 text-right text-white">{ps.totalLinks}</td>
                        <td className="py-2 px-3 text-right">
                          <span className="text-[#4ADE80]">{ps.passCount}</span> /{' '}
                          <span className="text-[#FBBF24]">{ps.warnCount}</span> /{' '}
                          <span className="text-[#F87171]">{ps.failCount}</span>
                        </td>
                        <td className="py-2 px-3 text-right text-slate-200">
                          {ps.avgRxDbm !== null ? `${ps.avgRxDbm.toFixed(2)} dBm` : '--'}
                        </td>
                        <td
                          className={`py-2 px-3 text-right ${
                            ps.maxExcessLossDb > 3
                              ? 'text-[#F87171]'
                              : ps.maxExcessLossDb > 1.5
                              ? 'text-[#FBBF24]'
                              : 'text-[#4ADE80]'
                          }`}
                        >
                          +{ps.maxExcessLossDb.toFixed(2)} dB
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-semibold ${
                            ps.conflictCount > 0 ? 'text-[#F87171]' : 'text-[#4ADE80]'
                          }`}
                        >
                          {ps.conflictCount}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-200">
                          {ps.usedCores}/{ps.capacity}F
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Technician Audit Sign-off Ledger */}
            <div className="space-y-2 pt-3 border-t border-[#25305C]">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white">
                  {isBn
                    ? `সংরক্ষিত অডিট সাইন-অফ লেজার (${auditRecords.length})`
                    : `Saved Technician Audit Sign-Off Ledger (${auditRecords.length})`}
                </div>
                {auditRecords.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditRecords([]);
                      saveCableAuditRecords([]);
                    }}
                    className="text-[11px] font-mono text-rose-300 hover:underline cursor-pointer"
                  >
                    {isBn ? 'সব মুছুন' : 'Clear Ledger'}
                  </button>
                )}
              </div>

              {auditRecords.length === 0 ? (
                <div className="rounded-lg bg-[#080D24] border border-[#25305C] p-6 text-center text-xs text-slate-400">
                  {isBn
                    ? 'এখনো কোনো ক্যাবল অডিট সাইন-অফ সংরক্ষিত হয়নি। OTDR কনসোলের "F5 · Save Sign-off" বাটনে চাপ দিয়ে রিপোর্ট সংরক্ষণ করুন।'
                    : 'No saved cable audit sign-offs yet. Select a cable trace above and press "F5 · Save Sign-off" to record verified field inspections.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#25305C] text-slate-400">
                        <th className="py-2 px-3">Timestamp</th>
                        <th className="py-2 px-3">PON / Target</th>
                        <th className="py-2 px-3">Verdict</th>
                        <th className="py-2 px-3 text-right">Rx / Excess</th>
                        <th className="py-2 px-3">Auditor & Notes</th>
                        <th className="py-2 px-3 text-right">Delete</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1C254B]">
                      {auditRecords.map((rec) => {
                        const vm = VERDICT_META[rec.verdict];
                        return (
                          <tr key={rec.id} className="hover:bg-white/[0.03]">
                            <td className="py-2 px-3 font-mono text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                              {new Date(rec.auditedAtIso).toLocaleString('en-GB', {
                                month: 'short',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-white">
                                {rec.ponPortId} · {rec.onuName}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400">
                                {rec.mac} · {rec.distanceKm.toFixed(2)} km · {rec.wavelengthNm}nm
                              </div>
                            </td>
                            <td className={`py-2 px-3 font-mono font-bold whitespace-nowrap ${vm.text}`}>
                              {rec.verdict}
                              {rec.dispatchedTicket ? ' · Ticketed' : ''}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="text-slate-200">
                                {rec.measuredRxDbm !== null ? `${rec.measuredRxDbm.toFixed(2)} dBm` : 'LOS'}
                              </div>
                              <div className="text-[10.5px] text-slate-400">
                                +{rec.excessLossDb.toFixed(2)} dB Δ
                              </div>
                            </td>
                            <td className="py-2 px-3 text-slate-300 max-w-[260px]">
                              <div className="text-[11px] font-mono text-cyan-300">{rec.auditorName}</div>
                              <div className="text-[11px] truncate">{rec.notes}</div>
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteAuditRecord(rec.id)}
                                aria-label="Delete audit record"
                                className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
