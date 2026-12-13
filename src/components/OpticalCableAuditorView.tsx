import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  Cable,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  Eye,
  FileCheck2,
  GitBranch,
  Maximize2,
  MessageCircle,
  Minimize2,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Sliders,
  Trash2,
  Wifi,
  Wrench,
  X,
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
import {
  NotificationGatewayStatus,
  dispatchFieldNotifications,
  fetchFieldNotificationStatus,
} from '../utils/fieldNotification';
import {
  DEFAULT_WHATSAPP_GROUP_URL,
  buildOpticalAuditLinkWhatsAppReport,
  buildOpticalAuditSummaryWhatsAppReport,
  buildOpticalSignoffRecordWhatsAppReport,
  buildWhatsAppDirectTextUrl,
  copyFaultReportToClipboard,
  getWhatsAppGroupUrl,
  saveWhatsAppGroupUrl,
} from '../utils/whatsappReport';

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
  onRefreshTelemetry?: () => void;
  onNotify?: (msg: string) => void;
  readOnly?: boolean;
}

type TelemetryRefreshIntervalMs = 0 | 1000 | 3000 | 5000 | 10000 | 30000;

const TELEMETRY_REFRESH_STORAGE_KEY = 'olt_optical_auditor_refresh_ms_v1';

const TELEMETRY_INTERVAL_OPTIONS: ReadonlyArray<{
  ms: TelemetryRefreshIntervalMs;
  label: string;
}> = [
  { ms: 0, label: 'Off' },
  { ms: 1000, label: '1s' },
  { ms: 3000, label: '3s' },
  { ms: 5000, label: '5s' },
  { ms: 10000, label: '10s' },
  { ms: 30000, label: '30s' },
];

function loadSavedTelemetryIntervalMs(): TelemetryRefreshIntervalMs {
  try {
    const raw = Number(localStorage.getItem(TELEMETRY_REFRESH_STORAGE_KEY));
    if (
      raw === 0 ||
      raw === 1000 ||
      raw === 3000 ||
      raw === 5000 ||
      raw === 10000 ||
      raw === 30000
    ) {
      return raw;
    }
  } catch {
    // ignore storage failures
  }
  return 3000;
}

type CoreDistanceFilter = 'all' | 'short' | 'medium' | 'long' | 'gt-3km' | 'mismatch';
type CoreLossFilter = 'all' | 'nominal' | 'elevated' | 'critical' | 'high-span' | 'gt-25db';
type CoreSortMode =
  | 'default'
  | 'dist-desc'
  | 'dist-asc'
  | 'excess-desc'
  | 'excess-asc'
  | 'total-loss-desc'
  | 'total-loss-asc';

function matchesDistanceAndLossFilters(
  link: AuditedCableLink,
  distanceFilter: CoreDistanceFilter,
  lossFilter: CoreLossFilter
): boolean {
  if (distanceFilter === 'short' && link.distanceMeters > 500) return false;
  if (distanceFilter === 'medium' && (link.distanceMeters <= 500 || link.distanceMeters > 1500)) {
    return false;
  }
  if (distanceFilter === 'long' && link.distanceMeters <= 1500) return false;
  if (distanceFilter === 'gt-3km' && link.distanceMeters <= 3000) return false;
  if (distanceFilter === 'mismatch' && link.distanceMismatchMeters <= 120) return false;

  if (lossFilter === 'nominal' && link.excessLossDb > 1.5) return false;
  if (lossFilter === 'elevated' && link.excessLossDb <= 1.5) return false;
  if (lossFilter === 'critical' && link.excessLossDb <= 3.0) return false;
  if (lossFilter === 'high-span' && link.actualTotalLossDb < 24.0) return false;
  if (lossFilter === 'gt-25db' && link.actualTotalLossDb <= 25.0) return false;

  return true;
}

function compareAuditedLinks(
  a: AuditedCableLink,
  b: AuditedCableLink,
  sortBy: CoreSortMode
): number {
  switch (sortBy) {
    case 'dist-desc':
      return b.distanceMeters - a.distanceMeters;
    case 'dist-asc':
      return a.distanceMeters - b.distanceMeters;
    case 'excess-desc':
      return b.excessLossDb - a.excessLossDb;
    case 'excess-asc':
      return a.excessLossDb - b.excessLossDb;
    case 'total-loss-desc':
      return b.actualTotalLossDb - a.actualTotalLossDb;
    case 'total-loss-asc':
      return a.actualTotalLossDb - b.actualTotalLossDb;
    default:
      return a.traceNumber - b.traceNumber;
  }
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
  onRefreshTelemetry,
  onNotify,
  readOnly = false,
}: OpticalCableAuditorViewProps) => {
  const isBn = lang === 'bn';

  const [wavelengthNm, setWavelengthNm] = useState<AuditWavelengthNm>('1490');
  const [ponFilter, setPonFilter] = useState<string>('All');
  const [verdictFilter, setVerdictFilter] = useState<'All' | AuditVerdict | 'Conflicts' | 'Unmapped'>('All');
  const [distanceFilter, setDistanceFilter] = useState<CoreDistanceFilter>('all');
  const [lossFilter, setLossFilter] = useState<CoreLossFilter>('all');
  const [coreSortBy, setCoreSortBy] = useState<CoreSortMode>('default');
  const [coreFilterMenuOpen, setCoreFilterMenuOpen] = useState<boolean>(false);
  const coreFilterDropdownRef = React.useRef<HTMLDivElement | null>(null);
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
  const [traceZoomFault, setTraceZoomFault] = useState<boolean>(false);
  const [showIdealBaseline, setShowIdealBaseline] = useState<boolean>(true);
  const [showEventMarkers, setShowEventMarkers] = useState<boolean>(true);
  const [scanningProgress, setScanningProgress] = useState<number | null>(null);
  const [refreshIntervalMs, setRefreshIntervalMs] = useState<TelemetryRefreshIntervalMs>(() =>
    loadSavedTelemetryIntervalMs()
  );
  const lastNonZeroIntervalRef = React.useRef<Exclude<TelemetryRefreshIntervalMs, 0>>(
    loadSavedTelemetryIntervalMs() || 3000
  );
  const [lastTelemetryAt, setLastTelemetryAt] = useState<number>(() => Date.now());
  const [nextRefreshInSec, setNextRefreshInSec] = useState<number>(() => {
    const initial = loadSavedTelemetryIntervalMs();
    return initial > 0 ? Math.round(initial / 1000) : 0;
  });
  const [isRefreshingPulse, setIsRefreshingPulse] = useState<boolean>(false);
  const [sweepTick, setSweepTick] = useState<number>(0);
  const liveSweepActive = refreshIntervalMs > 0;
  const [signoffNote, setSignoffNote] = useState<string>('');
  const [auditRecords, setAuditRecords] = useState<CableAuditSignoffRecord[]>(() =>
    loadCableAuditRecords()
  );

  // WhatsApp Group Dispatch & Preview Modal States
  const [waModalOpen, setWaModalOpen] = useState<boolean>(false);
  const [waReportMode, setWaReportMode] = useState<'trace' | 'summary' | 'record'>('trace');
  const [waTargetLink, setWaTargetLink] = useState<AuditedCableLink | null>(null);
  const [waTargetRecord, setWaTargetRecord] = useState<CableAuditSignoffRecord | null>(null);
  const [waGroupUrl, setWaGroupUrl] = useState<string>(() => getWhatsAppGroupUrl());
  const [waGroupInput, setWaGroupInput] = useState<string>(() => getWhatsAppGroupUrl());
  const [waCustomDraft, setWaCustomDraft] = useState<string>('');
  const [waCopied, setWaCopied] = useState<boolean>(false);
  const [waSendingWebhook, setWaSendingWebhook] = useState<boolean>(false);
  const [waDispatchFeedback, setWaDispatchFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [notifStatus, setNotifStatus] = useState<NotificationGatewayStatus | null>(null);

  useEffect(() => {
    let active = true;
    void fetchFieldNotificationStatus().then((st) => {
      if (active) setNotifStatus(st);
    });
    return () => {
      active = false;
    };
  }, []);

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

  const triggerTelemetrySample = React.useCallback(() => {
    setSweepTick((t) => (t + 1) % 10000);
    setLastTelemetryAt(Date.now());
    setIsRefreshingPulse(true);
    onRefreshTelemetry?.();
  }, [onRefreshTelemetry]);

  useEffect(() => {
    if (!isRefreshingPulse) return;
    const t = window.setTimeout(() => setIsRefreshingPulse(false), 380);
    return () => window.clearTimeout(t);
  }, [isRefreshingPulse]);

  const handleSelectRefreshInterval = React.useCallback(
    (ms: TelemetryRefreshIntervalMs) => {
      setRefreshIntervalMs(ms);
      if (ms !== 0) {
        lastNonZeroIntervalRef.current = ms;
        setNextRefreshInSec(Math.round(ms / 1000));
        triggerTelemetrySample();
      } else {
        setNextRefreshInSec(0);
      }
      try {
        localStorage.setItem(TELEMETRY_REFRESH_STORAGE_KEY, String(ms));
      } catch {
        // ignore storage failures
      }
    },
    [triggerTelemetrySample]
  );

  // Live telemetry refresh scheduler & 1s countdown aligned with selected header interval
  useEffect(() => {
    if (refreshIntervalMs <= 0) {
      setNextRefreshInSec(0);
      return;
    }
    const intervalSec = Math.max(1, Math.round(refreshIntervalMs / 1000));
    let remaining = intervalSec;
    setNextRefreshInSec(remaining);

    const timer = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        remaining = intervalSec;
        triggerTelemetrySample();
      }
      setNextRefreshInSec(remaining);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [refreshIntervalMs, triggerTelemetrySample]);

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

  useEffect(() => {
    if (!coreFilterMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        coreFilterDropdownRef.current &&
        !coreFilterDropdownRef.current.contains(event.target as Node)
      ) {
        setCoreFilterMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCoreFilterMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [coreFilterMenuOpen]);

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = report.links.filter((link) => {
      if (ponFilter !== 'All' && link.onu.ponPortId !== ponFilter) return false;
      if (verdictFilter === 'Conflicts' && !link.hasCoreConflict) return false;
      if (verdictFilter === 'Unmapped' && !link.needsRouteDocumentation) return false;
      if (
        (verdictFilter === 'PASS' || verdictFilter === 'WARN' || verdictFilter === 'FAIL') &&
        link.verdict !== verdictFilter
      ) {
        return false;
      }
      if (!matchesDistanceAndLossFilters(link, distanceFilter, lossFilter)) return false;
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
    return coreSortBy === 'default'
      ? matched
      : [...matched].sort((a, b) => compareAuditedLinks(a, b, coreSortBy));
  }, [report.links, ponFilter, verdictFilter, distanceFilter, lossFilter, coreSortBy, searchQuery]);

  const hasActiveCoreDistLossFilter =
    distanceFilter !== 'all' || lossFilter !== 'all' || coreSortBy !== 'default';

  const { highLoss25Count, longDist3kmCount } = useMemo(() => {
    let highLoss = 0;
    let longDist = 0;
    for (const link of report.links) {
      if (ponFilter !== 'All' && link.onu.ponPortId !== ponFilter) continue;
      if (link.actualTotalLossDb > 25.0) highLoss += 1;
      if (link.distanceMeters > 3000) longDist += 1;
    }
    return { highLoss25Count: highLoss, longDist3kmCount: longDist };
  }, [report.links, ponFilter]);

  const filteredPonSummaries = useMemo(() => {
    const hasFilter = distanceFilter !== 'all' || lossFilter !== 'all';
    return report.ponSummaries
      .filter((ps) => ponFilter === 'All' || ps.ponPortId === ponFilter)
      .map((pon) => {
        const nextSlots = pon.coreSlots
          .map((slot) => {
            const matchingLinks = hasFilter
              ? slot.assignedLinks.filter((l) =>
                  matchesDistanceAndLossFilters(l, distanceFilter, lossFilter)
                )
              : slot.assignedLinks;
            return {
              ...slot,
              assignedLinks: matchingLinks,
            };
          })
          .filter((slot) => (!hasFilter ? true : slot.assignedLinks.length > 0));

        if (coreSortBy === 'default') {
          return { ...pon, coreSlots: nextSlots };
        }

        const sortedSlots = [...nextSlots].sort((a, b) => {
          const aUsed = a.assignedLinks.length > 0;
          const bUsed = b.assignedLinks.length > 0;
          if (aUsed !== bUsed) return aUsed ? -1 : 1;
          if (!aUsed && !bUsed) return a.coreNumber - b.coreNumber;

          const metricFor = (links: AuditedCableLink[]): number => {
            if (coreSortBy === 'dist-desc') return Math.max(...links.map((l) => l.distanceMeters));
            if (coreSortBy === 'dist-asc') return Math.min(...links.map((l) => l.distanceMeters));
            if (coreSortBy === 'excess-desc') return Math.max(...links.map((l) => l.excessLossDb));
            if (coreSortBy === 'excess-asc') return Math.min(...links.map((l) => l.excessLossDb));
            if (coreSortBy === 'total-loss-desc') {
              return Math.max(...links.map((l) => l.actualTotalLossDb));
            }
            return Math.min(...links.map((l) => l.actualTotalLossDb));
          };

          const va = metricFor(a.assignedLinks);
          const vb = metricFor(b.assignedLinks);
          if (
            coreSortBy === 'dist-desc' ||
            coreSortBy === 'excess-desc' ||
            coreSortBy === 'total-loss-desc'
          ) {
            return vb - va;
          }
          return va - vb;
        });

        return { ...pon, coreSlots: sortedSlots };
      });
  }, [report.ponSummaries, ponFilter, distanceFilter, lossFilter, coreSortBy]);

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

  // Apply subtle averaging ripple only when liveSweepActive is toggled on, plus optional fault-focus zoom
  const displayedTracePoints = useMemo(() => {
    const basePoints = !liveSweepActive
      ? activeLink.tracePoints
      : activeLink.tracePoints.map((pt, idx) => {
          const ripple = Number((Math.sin(sweepTick * 0.9 + idx * 0.45) * 0.18).toFixed(2));
          return {
            ...pt,
            db: Math.max(-59.5, Math.min(2, +(pt.db + ripple).toFixed(2))),
          };
        });

    if (!traceZoomFault) return basePoints;

    const focusEv =
      (selectedEventIdx !== null
        ? activeLink.events.find((e) => e.index === selectedEventIdx)
        : null) ||
      activeLink.events.find((e) => e.status === 'FAIL' || e.type === 'Break') ||
      activeLink.events.find((e) => e.status === 'WARN') ||
      activeLink.events[activeLink.events.length - 1];

    if (!focusEv) return basePoints;
    const windowRadiusKm = Math.max(0.25, activeLink.distanceKm * 0.28);
    const minKm = Math.max(0, focusEv.distanceKm - windowRadiusKm);
    const maxKm = Math.min(activeLink.distanceKm + 0.05, focusEv.distanceKm + windowRadiusKm);
    const zoomed = basePoints.filter((pt) => pt.distanceKm >= minKm && pt.distanceKm <= maxKm);
    return zoomed.length >= 3 ? zoomed : basePoints;
  }, [
    activeLink.tracePoints,
    activeLink.events,
    activeLink.distanceKm,
    liveSweepActive,
    sweepTick,
    traceZoomFault,
    selectedEventIdx,
  ]);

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

  const generatedWaMessage = useMemo(() => {
    if (waReportMode === 'record' && waTargetRecord) {
      return buildOpticalSignoffRecordWhatsAppReport(waTargetRecord);
    }
    if (waReportMode === 'summary') {
      return buildOpticalAuditSummaryWhatsAppReport({
        report,
        filteredLinks,
        ponFilter,
        verdictFilter,
        operatorName,
      });
    }
    const target = waTargetLink || activeLink;
    const isBench = !waTargetLink && manualMode;
    return buildOpticalAuditLinkWhatsAppReport({
      link: target,
      operatorName,
      signoffNote,
      isManualBench: isBench,
    });
  }, [
    waReportMode,
    waTargetRecord,
    waTargetLink,
    activeLink,
    manualMode,
    report,
    filteredLinks,
    ponFilter,
    verdictFilter,
    operatorName,
    signoffNote,
  ]);

  useEffect(() => {
    if (waModalOpen) {
      setWaCustomDraft(generatedWaMessage);
    }
  }, [waModalOpen, generatedWaMessage]);

  const effectiveWaMessage = waCustomDraft.trim() ? waCustomDraft : generatedWaMessage;
  const waDirectShareUrl = useMemo(
    () => buildWhatsAppDirectTextUrl(effectiveWaMessage),
    [effectiveWaMessage]
  );

  const openWhatsAppTraceModal = (link?: AuditedCableLink) => {
    setWaTargetRecord(null);
    setWaTargetLink(link || null);
    setWaReportMode('trace');
    setWaDispatchFeedback(null);
    setWaCopied(false);
    setWaModalOpen(true);
  };

  const openWhatsAppSummaryModal = () => {
    setWaTargetRecord(null);
    setWaTargetLink(null);
    setWaReportMode('summary');
    setWaDispatchFeedback(null);
    setWaCopied(false);
    setWaModalOpen(true);
  };

  const openWhatsAppRecordModal = (rec: CableAuditSignoffRecord) => {
    setWaTargetLink(null);
    setWaTargetRecord(rec);
    setWaReportMode('record');
    setWaDispatchFeedback(null);
    setWaCopied(false);
    setWaModalOpen(true);
  };

  const handleSaveWaGroupUrl = (nextUrl?: string) => {
    const saved = saveWhatsAppGroupUrl(nextUrl ?? waGroupInput);
    setWaGroupUrl(saved);
    setWaGroupInput(saved);
    setWaDispatchFeedback({
      type: 'success',
      text: isBn ? 'WhatsApp Group লিংক সংরক্ষণ করা হয়েছে।' : 'WhatsApp Group URL saved.',
    });
  };

  const handleCopyWaMessage = () => {
    void copyFaultReportToClipboard(effectiveWaMessage).then((ok) => {
      if (ok) {
        setWaCopied(true);
        window.setTimeout(() => setWaCopied(false), 3000);
        onNotify?.(
          isBn
            ? 'Optical Fiber Auditor রেজাল্ট কপি হয়েছে! WhatsApp Group-এ Paste করে Send করুন।'
            : 'Optical Fiber Auditor report copied! Paste & Send in WhatsApp Group.'
        );
      }
    });
  };

  const handleSendViaWaWebhook = async () => {
    if (waSendingWebhook) return;
    setWaSendingWebhook(true);
    setWaDispatchFeedback(null);
    const target = waTargetLink || activeLink;
    const res = await dispatchFieldNotifications({
      staffPhones: [],
      staffNames: [operatorName || 'Network Engineer'],
      smsMessage: effectiveWaMessage.slice(0, 1000),
      whatsappMessage: effectiveWaMessage,
      sendSms: false,
      sendWhatsApp: true,
      groupUrl: waGroupUrl,
      meta: {
        ponPortId:
          waReportMode === 'record'
            ? waTargetRecord?.ponPortId
            : waReportMode === 'summary'
            ? ponFilter
            : target.onu.ponPortId,
        customerName:
          waReportMode === 'record'
            ? waTargetRecord?.onuName
            : waReportMode === 'summary'
            ? 'Optical Audit Summary'
            : target.customer?.fullName || target.onu.name,
        customerPhone: waReportMode === 'trace' ? target.customer?.phone : undefined,
        address:
          waReportMode === 'trace'
            ? target.customer?.address || target.onu.location
            : undefined,
        priority:
          waReportMode === 'record'
            ? waTargetRecord?.verdict === 'FAIL'
              ? 'high'
              : 'medium'
            : waReportMode === 'summary'
            ? report.kpis.failCount > 0
              ? 'high'
              : 'normal'
            : target.verdict === 'FAIL'
            ? 'high'
            : 'medium',
      },
    });
    setWaSendingWebhook(false);

    if (res.ok && res.whatsapp?.sent) {
      const msg = isBn
        ? 'WhatsApp Group Webhook-এর মাধ্যমে অডিট রেজাল্ট পাঠানো হয়েছে!'
        : 'Optical Audit report sent to WhatsApp Group via webhook!';
      setWaDispatchFeedback({ type: 'success', text: msg });
      onNotify?.(msg);
      return;
    }

    const fallbackMsg = res.whatsapp?.configured
      ? res.whatsapp.error || (isBn ? 'Webhook সেন্ড ব্যর্থ হয়েছে।' : 'Webhook send failed.')
      : isBn
      ? 'সার্ভারে WHATSAPP_WEBHOOK_URL সেট করা নেই — নিচের "Copy & Open Group" বা "Direct Share" ব্যবহার করুন।'
      : 'Server WhatsApp webhook is not configured — use "Copy & Open Group" or "Direct Share" below.';
    setWaDispatchFeedback({ type: 'error', text: fallbackMsg });
  };

  const passPct =
    report.kpis.totalLinks > 0
      ? ((report.kpis.passCount / report.kpis.totalLinks) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="optical-fiber-auditor-container space-y-4">
      {/* Top Bar: Precision Title + Live Telemetry Refresh Interval Controller + Actions */}
      <div className="rounded-xl bg-[#0D1426] border border-[#232B59] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tracking-wider uppercase text-cyan-300/90">
            <span>
              ERP OLT · {isBn ? 'অপটিক্যাল ক্যাবল অডিটর' : 'Optical Fiber Auditor'} · OTDR-5500 PRO
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="normal-case tracking-normal text-slate-400 tabular-nums">
              {refreshIntervalMs > 0
                ? isBn
                  ? `লাইভ ${Math.round(refreshIntervalMs / 1000)}s · আপডেট ${new Date(lastTelemetryAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                  : `Live ${Math.round(refreshIntervalMs / 1000)}s · Updated ${new Date(lastTelemetryAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                : isBn
                ? `রিফ্রেশ বন্ধ · শেষ আপডেট ${new Date(lastTelemetryAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                : `Refresh paused · Last ${new Date(lastTelemetryAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`}
            </span>
          </div>
          <h1 className="text-base sm:text-lg font-display font-bold text-white truncate">
            {isBn
              ? 'অনলাইন অপটিক্যাল ক্যাবল ও OTDR-5500 ডিজিটাল অডিটর'
              : 'Digital Optical Fiber & OTDR-5500 Auditor Console'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Live Telemetry Refresh Interval Controller */}
          <div
            role="group"
            aria-label={isBn ? 'লাইভ টেলিমেট্রি রিফ্রেশ ইন্টারভাল' : 'Live telemetry refresh interval'}
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0A101F] border border-[#232B59] shrink-0"
          >
            <span
              className={`inline-flex items-center gap-1.5 px-1.5 text-[10.5px] font-mono font-semibold uppercase tracking-wider whitespace-nowrap ${
                liveSweepActive ? 'text-cyan-300' : 'text-slate-400'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  liveSweepActive ? 'bg-cyan-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span>{isBn ? 'লাইভ' : 'Live'}</span>
            </span>

            <div className="inline-flex items-center gap-0.5">
              {TELEMETRY_INTERVAL_OPTIONS.map((opt) => {
                const isSelected = refreshIntervalMs === opt.ms;
                return (
                  <button
                    key={opt.ms}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectRefreshInterval(opt.ms)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-cyan-600 text-white font-bold'
                        : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <span aria-hidden="true" className="h-4 w-px bg-[#232B59] mx-0.5" />

            <button
              type="button"
              onClick={() => {
                triggerTelemetrySample();
                if (refreshIntervalMs > 0) {
                  setNextRefreshInSec(Math.round(refreshIntervalMs / 1000));
                }
              }}
              title={
                isBn
                  ? 'এখনই লাইভ টেলিমেট্রি রিফ্রেশ করুন'
                  : 'Refresh live telemetry now'
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono tabular-nums text-cyan-300 hover:text-white hover:bg-white/[0.06] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <RefreshCw
                className={`w-3 h-3 ${isRefreshingPulse ? 'animate-spin' : ''}`}
              />
              <span>
                {refreshIntervalMs > 0
                  ? `${nextRefreshInSec}s`
                  : isBn
                  ? 'রিফ্রেশ'
                  : 'Sync'}
              </span>
            </button>
          </div>

          <select
            aria-label="Audit Wavelength"
            value={wavelengthNm}
            onChange={(e) => setWavelengthNm(e.target.value as AuditWavelengthNm)}
            className="rounded-lg bg-[#0A101F] border border-[#232B59] px-2.5 py-1.5 text-xs font-mono text-cyan-200 focus:outline-none focus:border-cyan-400"
          >
            <option value="1490">λ 1490nm (PON Down · 0.25 dB/km)</option>
            <option value="1310">λ 1310nm (Upstream · 0.35 dB/km)</option>
            <option value="1550">λ 1550nm (Overlay · 0.20 dB/km)</option>
          </select>

          <select
            aria-label="PON Filter"
            value={ponFilter}
            onChange={(e) => setPonFilter(e.target.value)}
            className="rounded-lg bg-[#0A101F] border border-[#232B59] px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{isBn ? 'OTDR স্ক্যান' : 'Run OTDR Scan'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportAuditCsv}
            disabled={report.links.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A101F] hover:bg-[#19255A] disabled:opacity-45 border border-[#232B59] text-slate-100 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-cyan-300" />
            <span>{isBn ? 'CSV রিপোর্ট' : 'Export CSV'}</span>
          </button>

          <button
            type="button"
            onClick={openWhatsAppSummaryModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/50 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>{isBn ? 'WhatsApp গ্রুপ রিপোর্ট' : 'WhatsApp Group'}</span>
          </button>
        </div>
      </div>

      {/* 4-Cell Precision Digital Fleet Audit KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl bg-[#0D1426] border border-[#232B59] divide-y lg:divide-y-0 lg:divide-x divide-[#232B59] overflow-hidden">
        <div className="px-4 py-3.5 space-y-1">
          <div className="text-[11px] font-medium tracking-wider uppercase text-slate-400">
            {isBn ? 'অডিটকৃত অপটিক্যাল লিংক' : 'Audited Cable Links'}
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-mono font-bold text-white tabular-nums">
              {report.kpis.totalLinks}
            </span>
            <span className="text-[11px] font-mono uppercase text-slate-400">
              {isBn ? 'টি লিংক' : 'links'}
            </span>
          </div>
          <div className="text-[11px] font-mono text-cyan-300/90 tabular-nums">
            {isBn
              ? `${report.kpis.unmappedRouteCount} টি রুট বাকি · গড় Rx ${report.kpis.avgRxDbm ?? '--'} dBm`
              : `${report.kpis.unmappedRouteCount} unmapped · Avg Rx ${report.kpis.avgRxDbm ?? '--'} dBm`}
          </div>
        </div>

        <div className="px-4 py-3.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium tracking-wider uppercase text-[#4ADE80]">
            <span>{isBn ? 'PASS · স্বাভাবিক' : 'PASS · Optimal'}</span>
            <span className="font-mono tabular-nums text-slate-300">{passPct}%</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-mono font-bold text-[#4ADE80] tabular-nums">
              {report.kpis.passCount}
            </span>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              / {report.kpis.totalLinks}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-800/80 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-300"
              style={{ width: `${Math.min(100, Number(passPct) || 0)}%` }}
            />
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
            {isBn ? `গড় অতিরিক্ত লস +${report.kpis.avgExcessLossDb} dB` : `Avg Excess +${report.kpis.avgExcessLossDb} dB`}
          </div>
        </div>

        <div className="px-4 py-3.5 space-y-1">
          <div className="text-[11px] font-medium tracking-wider uppercase text-[#FBBF24]">
            {isBn ? 'WARN · অতিরিক্ত লস' : 'WARN · Attenuation'}
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-mono font-bold text-[#FBBF24] tabular-nums">
              {report.kpis.warnCount}
            </span>
            <span className="text-[11px] font-mono uppercase text-slate-400">
              {isBn ? 'সতর্কতা' : 'alerts'}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400 tabular-nums flex flex-wrap items-center gap-1.5">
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

        <div className="px-4 py-3.5 space-y-1">
          <div className="text-[11px] font-medium tracking-wider uppercase text-[#F87171]">
            {isBn ? 'FAIL · কাট / কনফ্লিক্ট' : 'FAIL · Cuts / Conflicts'}
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-mono font-bold text-[#F87171] tabular-nums">
              {report.kpis.failCount}
            </span>
            <span className="text-[11px] font-mono uppercase text-slate-400">
              {isBn ? 'ক্রিটিক্যাল' : 'critical'}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            {report.kpis.coreConflictCount > 0
              ? isBn
                ? `${conflictedLinkCount}টি গ্রাহক লিংক একই কোরে কনফ্লিক্ট করছে`
                : `${conflictedLinkCount} link(s) sharing duplicate cores`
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
          className="rounded-xl bg-[#DC2626]/12 border border-[#DC2626]/55 px-4 py-3.5 space-y-2.5"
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
                className="px-3 py-1.5 rounded-lg bg-[#0A101F] hover:bg-[#19255A] border border-[#DC2626]/50 text-[#FCA5A5] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {isBn ? 'TIA-598 ম্যাট্রিক্স খুলুন' : 'Inspect TIA-598 Matrix'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {report.conflicts.slice(0, 4).map((c) => (
              <div
                key={c.id}
                className="rounded-lg bg-[#0A101F] border border-[#DC2626]/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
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
                      className="px-2 py-1 rounded bg-[#0D1426] hover:bg-cyan-600/25 border border-[#232B59] hover:border-cyan-400 text-[10.5px] font-mono text-cyan-200 cursor-pointer whitespace-nowrap"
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

      {/* SLEEK DIGITAL OTDR-5500 PRO · OPTICAL FIBER ANALYZER DISPLAY */}
      <section
        aria-label="OTDR-5500 PRO Digital Optical Fiber Analyzer"
        className="preserve-dark-surface rounded-2xl bg-[#080D1A] border border-cyan-500/35 shadow-2xl p-3 sm:p-4 space-y-3"
      >
        {/* Top Precision Instrument Bezel Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span className="font-display text-sm sm:text-base font-extrabold tracking-tight text-white">
              OTDR-5500 PRO
            </span>
            <span aria-hidden="true" className="text-slate-500">·</span>
            <span className="font-mono text-[11px] font-semibold tracking-wider text-cyan-300 uppercase">
              {isBn ? 'ডিজিটাল অপটিক্যাল অ্যানালাইজার' : 'Digital Optical Analyzer'}
            </span>
            <span aria-hidden="true" className="hidden sm:inline text-slate-500">·</span>
            <span className="hidden sm:inline font-mono text-[11px] text-slate-400 tabular-nums">
              λ {wavelengthNm}nm · {activeLink.attenuationDbPerKm} dB/km · IOR 1.4677
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Target ONU Selector */}
            {!manualMode && report.links.length > 0 && (
              <select
                aria-label="Select Cable Trace"
                value={activeLink.id}
                onChange={(e) => {
                  handleLoadTrace(e.target.value);
                  setTraceZoomFault(false);
                }}
                className="rounded-lg bg-[#040811] border border-slate-700/90 px-2.5 py-1.5 text-[11px] font-mono text-cyan-200 max-w-[260px] focus:outline-none focus:border-cyan-400"
              >
                {report.links.map((l) => (
                  <option key={l.id} value={l.id}>
                    TRACE {String(l.traceNumber).padStart(2, '0')} · {l.onu.ponPortId} ·{' '}
                    {l.customer?.fullName || l.onu.name} ({l.verdict})
                  </option>
                ))}
              </select>
            )}

            {/* Sleek Segmented Analyzer Source Switcher */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#040811] border border-slate-800 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setManualMode(false)}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  !manualMode
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {isBn ? 'লাইভ ONU' : 'Live ONU'}
              </button>
              <button
                type="button"
                onClick={() => setManualMode(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  manualMode
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sliders className="w-3 h-3" />
                <span>{isBn ? 'ম্যানুয়াল বেঞ্চ' : 'Manual Bench'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Optional Manual Bench Controls inside Chassis */}
        {manualMode && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 rounded-xl bg-[#10151E] border border-slate-700/80 p-3 text-[11px]">
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">OLT Tx (dBm)</span>
              <input
                type="number"
                step="0.1"
                value={manualOltTxDbm}
                onChange={(e) => setManualOltTxDbm(Number(e.target.value) || 0)}
                className="w-full rounded-lg bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white tabular-nums focus:outline-none focus:border-cyan-400"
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
                className="w-full rounded-lg bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white tabular-nums focus:outline-none focus:border-cyan-400"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">Splitter</span>
              <select
                value={manualSplitterRatio}
                onChange={(e) => setManualSplitterRatio(e.target.value)}
                className="w-full rounded-lg bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white focus:outline-none focus:border-cyan-400"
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
                className="w-full rounded-lg bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white tabular-nums focus:outline-none focus:border-cyan-400"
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
                className="w-full rounded-lg bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-white tabular-nums focus:outline-none focus:border-cyan-400"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-slate-400">Measured Rx (dBm)</span>
              <input
                type="number"
                step="0.1"
                value={manualActualRxDbm}
                onChange={(e) => setManualActualRxDbm(Number(e.target.value) || -35)}
                className="w-full rounded-lg bg-[#070B12] border border-slate-700 px-2 py-1 font-mono text-cyan-300 tabular-nums focus:outline-none focus:border-cyan-400"
              />
            </label>
          </div>
        )}

        {/* High-Contrast Digital OLED Analyzer Screen */}
        <div className="rounded-xl bg-[#060C18] border border-[#1E2A44] overflow-hidden">
          {/* Screen Top Telemetry Ribbon */}
          <div className="bg-[#0B1324] border-b border-[#1E2A44] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-white font-bold">
                TRACE {String(activeLink.traceNumber).padStart(2, '0')} · SM-G.652D
              </span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="text-cyan-300 truncate max-w-[300px] font-semibold">
                {activeLink.customer?.fullName || activeLink.onu.name}
              </span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="text-slate-300 tabular-nums">
                {activeLink.onu.ponPortId} / {activeLink.onu.mac}
              </span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="text-slate-300 tabular-nums">
                {activeLink.distanceMeters} m ({activeLink.distanceKm.toFixed(2)} km)
              </span>
            </div>

            <div className="flex items-center gap-3 text-[11px] shrink-0 tabular-nums">
              {scanningProgress !== null ? (
                <span className="text-cyan-300 font-bold">
                  SCANNING {scanningProgress}%
                </span>
              ) : liveSweepActive ? (
                <span className="inline-flex items-center gap-1.5 text-cyan-300 font-semibold">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                  <span>LIVE · {Math.round(refreshIntervalMs / 1000)}s</span>
                </span>
              ) : (
                <span className="text-slate-300">SC/APC · PAUSED</span>
              )}
              <Wifi className="w-3.5 h-3.5 text-cyan-300" />
              <BatteryCharging className="w-3.5 h-3.5 text-[#4ADE80]" />
            </div>
          </div>

          {scanningProgress !== null && (
            <div className="h-1 bg-[#0B1324]">
              <div
                className="h-full bg-cyan-400 transition-all duration-75"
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
                      className="px-2 py-0.5 rounded bg-[#070B12] hover:bg-orange-600/30 border border-[#DC2626]/60 text-[#FCA5A5] cursor-pointer"
                    >
                      {isBn ? `তুলনা: ${peer.customerName}` : `Compare: ${peer.customerName}`}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* 4-Channel Precision Digital Readout Strip + 12-Segment LED Optical Budget Meter */}
          {(() => {
            const liveSampleOffset =
              liveSweepActive && activeLink.actualRxDbm !== null && !manualMode
                ? Number((Math.sin(sweepTick * 1.15 + activeLink.traceNumber) * 0.05).toFixed(2))
                : 0;
            const rxVal =
              activeLink.actualRxDbm !== null
                ? Number((activeLink.actualRxDbm + liveSampleOffset).toFixed(2))
                : null;
            const rxNormalized =
              rxVal === null ? 0 : Math.max(0, Math.min(100, ((rxVal - -32) / (-8 - -32)) * 100));
            const litSegments = rxVal === null ? 0 : Math.max(1, Math.round((rxNormalized / 100) * 12));
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#1B253B] border-b border-[#1E2A44] bg-[#040811]">
                {/* Channel 1: Optical Rx & 12-Segment LED Power Budget Meter */}
                <div className="px-3.5 py-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase tracking-wider text-slate-400">
                    <span>{isBn ? 'অপটিক্যাল RX পাওয়ার' : 'OPTICAL RX POWER'}</span>
                    <span className="text-slate-300 tabular-nums">
                      Exp {activeLink.expectedRxDbm.toFixed(2)} dBm
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className={`text-2xl sm:text-3xl font-bold tracking-tight ${verdictStyle.text}`}>
                      {rxVal !== null ? rxVal.toFixed(2) : 'LOS'}
                    </span>
                    {rxVal !== null && (
                      <span className="text-xs text-slate-400 uppercase">dBm</span>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div
                      className="grid grid-cols-12 gap-1"
                      aria-label={`Signal meter ${litSegments} of 12 segments`}
                    >
                      {Array.from({ length: 12 }).map((_, idx) => {
                        const isLit = idx < litSegments;
                        const segColor = !isLit
                          ? 'bg-slate-800/80'
                          : idx < 3
                          ? 'bg-rose-500'
                          : idx < 6
                          ? 'bg-amber-400'
                          : 'bg-cyan-400';
                        return (
                          <span
                            key={idx}
                            className={`h-1.5 rounded-[2px] transition-colors ${segColor}`}
                          />
                        );
                      })}
                    </div>
                    <div className="flex justify-between text-[9.5px] font-mono text-slate-500 tabular-nums">
                      <span>-32 LOS</span>
                      <span>-25 WARN</span>
                      <span>-8 MAX</span>
                    </div>
                  </div>
                </div>

                {/* Channel 2: Span Attenuation & Excess Loss */}
                <div className="px-3.5 py-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase tracking-wider text-slate-400">
                    <span>{isBn ? 'মোট স্প্যান লস' : 'TOTAL SPAN LOSS'}</span>
                    <span className="text-slate-300 tabular-nums">
                      Tx +{activeLink.oltTxDbm.toFixed(1)} dBm
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                      {activeLink.actualTotalLossDb.toFixed(2)}
                    </span>
                    <span className="text-xs text-slate-400 uppercase">dB</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-slate-400">
                      Exp {activeLink.totalExpectedLossDb.toFixed(2)} dB
                    </span>
                    <span
                      className={
                        activeLink.excessLossDb > 3
                          ? 'text-[#F87171] font-bold'
                          : activeLink.excessLossDb > 1.5
                          ? 'text-[#FBBF24] font-bold'
                          : 'text-[#4ADE80] font-semibold'
                      }
                    >
                      Δ +{activeLink.excessLossDb.toFixed(2)} dB
                    </span>
                  </div>
                </div>

                {/* Channel 3: Optical Distance & Link Margin */}
                <div className="px-3.5 py-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase tracking-wider text-slate-400">
                    <span>{isBn ? 'ফাইবার দূরত্ব ও মার্জিন' : 'DISTANCE & MARGIN'}</span>
                    <span className="text-cyan-300 tabular-nums">
                      {activeLink.splitterRatio} · {activeLink.tjCount} TJ
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2 font-mono tabular-nums">
                    <span className="text-2xl sm:text-3xl font-bold tracking-tight text-cyan-300">
                      {activeLink.distanceMeters}
                    </span>
                    <span className="text-xs text-slate-400 uppercase">m</span>
                    <span className="text-xs text-slate-400">
                      ({activeLink.distanceKm.toFixed(2)} km)
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-slate-400">
                      Margin:{' '}
                      <span className={activeLink.linkMarginDb >= 2 ? 'text-cyan-300' : 'text-[#F87171]'}>
                        {activeLink.linkMarginDb >= 0
                          ? `+${activeLink.linkMarginDb.toFixed(2)}`
                          : activeLink.linkMarginDb.toFixed(2)}{' '}
                        dB
                      </span>
                    </span>
                    {activeLink.distanceMismatchMeters > 120 && (
                      <span className="text-[#FBBF24]">
                        Mismatch Δ{activeLink.distanceMismatchMeters}m
                      </span>
                    )}
                  </div>
                </div>

                {/* Channel 4: Digital Verdict & TIA-598 Core Path */}
                <div className={`px-3.5 py-3 space-y-1.5 ${verdictStyle.bg}`}>
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase tracking-wider text-slate-300">
                    <span>{isBn ? 'অডিট স্ট্যাটাস ও কোর' : 'VERDICT & CORE ROUTE'}</span>
                    <span className="text-slate-200 truncate max-w-[130px]">
                      {activeLink.cableTrace.feederTjName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span className={`text-2xl sm:text-3xl font-extrabold tracking-wide ${verdictStyle.text}`}>
                      {activeLink.verdict}
                    </span>
                    <span className="text-[11px] font-semibold text-white truncate">
                      {activeLink.faultCategory}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-slate-200">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/60 shrink-0"
                        style={{ backgroundColor: activeLink.cableTrace.oltCoreColor.hex }}
                      />
                      <span>#{activeLink.cableTrace.oltCoreNumber}</span>
                      <span className="text-slate-400">→</span>
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/60 shrink-0"
                        style={{ backgroundColor: activeLink.cableTrace.dropCoreColor.hex }}
                      />
                      <span>#{activeLink.cableTrace.dropCoreNumber}</span>
                    </span>
                    {activeLink.hasCoreConflict ? (
                      <span className="text-[#FCA5A5] font-bold">CONFLICT</span>
                    ) : (
                      <span className="text-slate-300">
                        {isBn
                          ? activeLink.cableTrace.dropCoreColor.nameBn
                          : activeLink.cableTrace.dropCoreColor.nameEn}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Interactive Digital Optical Span Schematic (SVG) */}
          <div className="bg-[#050A15] border-b border-[#1E2A44] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-[10.5px] font-mono text-slate-400">
              <span className="uppercase tracking-wider text-cyan-300/90 font-semibold">
                {isBn
                  ? 'ডিজিটাল অপটিক্যাল পাথ স্কিম্যাটিক (যেকোনো ইভেন্ট পয়েন্টে ক্লিক করুন)'
                  : 'Digital Optical Span Schematic (Click any OTDR event node to inspect)'}
              </span>
              <span className="tabular-nums text-slate-300">
                OLT #{activeLink.cableTrace.oltCoreNumber} ({activeLink.cableTrace.oltCoreColor.nameEn}) →{' '}
                {activeLink.splitterRatio} → Drop #{activeLink.cableTrace.dropCoreNumber} (
                {activeLink.cableTrace.dropCoreColor.nameEn})
              </span>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox="0 0 860 94"
                className="w-full min-w-[620px] h-[90px] select-none"
                role="img"
                aria-label="Interactive Digital Optical Path Schematic"
              >
                {/* Calibrated span tick marks */}
                {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
                  const tx = 85 + pct * 685;
                  const distVal = Math.round(activeLink.distanceMeters * pct);
                  return (
                    <g key={pct}>
                      <line x1={tx} y1="36" x2={tx} y2="48" stroke="#1E293B" strokeWidth="1" />
                      <text x={tx} y="88" textAnchor="middle" fill="#475569" fontSize="8.5" fontFamily="monospace">
                        {distVal}m
                      </text>
                    </g>
                  );
                })}

                {/* Background calibrated conduit */}
                <line x1="60" y1="42" x2="800" y2="42" stroke="#1E293B" strokeWidth="6" strokeLinecap="round" />
                {/* Active TIA-598 Optical Fiber Core Trace */}
                <line
                  x1="60"
                  y1="42"
                  x2={
                    activeLink.faultDistanceKm && activeLink.verdict === 'FAIL'
                      ? Math.max(
                          110,
                          Math.min(
                            780,
                            60 + (activeLink.faultDistanceKm / Math.max(0.1, activeLink.distanceKm)) * 740
                          )
                        )
                      : 800
                  }
                  y2="42"
                  stroke={activeLink.cableTrace.dropCoreColor.hex || '#38BDF8'}
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                {/* Broken / attenuated trailing segment if FAIL */}
                {activeLink.faultDistanceKm && activeLink.verdict === 'FAIL' && (
                  <line
                    x1={Math.max(
                      110,
                      Math.min(
                        780,
                        60 + (activeLink.faultDistanceKm / Math.max(0.1, activeLink.distanceKm)) * 740
                      )
                    )}
                    y1="42"
                    x2="800"
                    y2="42"
                    stroke="#EF4444"
                    strokeWidth="2.5"
                    strokeDasharray="6 5"
                  />
                )}

                {/* OLT Source Endpoint */}
                <g>
                  <rect x="8" y="22" width="66" height="40" rx="6" fill="#0B1324" stroke="#0EA5E9" strokeWidth="1.5" />
                  <text x="41" y="38" textAnchor="middle" fill="#E2E8F0" fontSize="10" fontFamily="monospace" fontWeight="bold">
                    OLT TX
                  </text>
                  <text x="41" y="53" textAnchor="middle" fill="#38BDF8" fontSize="9.5" fontFamily="monospace">
                    +{activeLink.oltTxDbm.toFixed(1)}dBm
                  </text>
                </g>

                {/* ONU / End Terminal Endpoint */}
                <g>
                  <rect
                    x="786"
                    y="22"
                    width="68"
                    height="40"
                    rx="6"
                    fill="#0B1324"
                    stroke={
                      activeLink.verdict === 'FAIL'
                        ? '#EF4444'
                        : activeLink.verdict === 'WARN'
                        ? '#F59E0B'
                        : '#10B981'
                    }
                    strokeWidth="1.5"
                  />
                  <text x="820" y="38" textAnchor="middle" fill="#E2E8F0" fontSize="10" fontFamily="monospace" fontWeight="bold">
                    ONU RX
                  </text>
                  <text
                    x="820"
                    y="53"
                    textAnchor="middle"
                    fill={
                      activeLink.verdict === 'FAIL'
                        ? '#F87171'
                        : activeLink.verdict === 'WARN'
                        ? '#FBBF24'
                        : '#4ADE80'
                    }
                    fontSize="9.5"
                    fontFamily="monospace"
                  >
                    {activeLink.actualRxDbm !== null ? `${activeLink.actualRxDbm.toFixed(1)}dBm` : 'LOS'}
                  </text>
                </g>

                {/* Interactive OTDR Event Nodes Along Span */}
                {activeLink.events
                  .filter((ev) => ev.index > 0)
                  .map((ev) => {
                    const ratio = Math.max(
                      0.08,
                      Math.min(0.92, ev.distanceKm / Math.max(0.1, activeLink.distanceKm))
                    );
                    const cx = 85 + ratio * 685;
                    const isSel = selectedEventIdx === ev.index;
                    const nodeColor =
                      ev.type === 'Break' || ev.status === 'FAIL'
                        ? '#EF4444'
                        : ev.status === 'WARN'
                        ? '#FACC15'
                        : ev.type === 'Splitter'
                        ? '#A78BFA'
                        : '#38BDF8';
                    return (
                      <g
                        key={ev.index}
                        onClick={() =>
                          setSelectedEventIdx((prev) => (prev === ev.index ? null : ev.index))
                        }
                        className="cursor-pointer"
                      >
                        <circle
                          cx={cx}
                          cy={42}
                          r={isSel ? 11 : 8}
                          fill="#060C18"
                          stroke={isSel ? '#FFFFFF' : nodeColor}
                          strokeWidth={isSel ? 2.5 : 1.8}
                        />
                        <text
                          x={cx}
                          y={45.5}
                          textAnchor="middle"
                          fill={isSel ? '#FFFFFF' : nodeColor}
                          fontSize="9"
                          fontFamily="monospace"
                          fontWeight="bold"
                        >
                          {ev.index}
                        </text>
                        <text
                          x={cx}
                          y={18}
                          textAnchor="middle"
                          fill={isSel ? '#FFFFFF' : nodeColor}
                          fontSize="9.5"
                          fontFamily="monospace"
                          fontWeight={isSel ? 'bold' : 'normal'}
                        >
                          {ev.type}
                        </text>
                        <text
                          x={cx}
                          y={71}
                          textAnchor="middle"
                          fill="#94A3B8"
                          fontSize="9"
                          fontFamily="monospace"
                        >
                          {ev.distanceMeters}m ({ev.eventLossDb.toFixed(1)}dB)
                        </text>
                      </g>
                    );
                  })}
              </svg>
            </div>
          </div>

          {/* Split Screen: Left OTDR Backscatter Graph (7 cols) + Right Event Table & Diagnostic Readout (5 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#1E2A44]">
            {/* LEFT 7 COLS: OTDR Backscatter Trace Graph */}
            <div className="lg:col-span-7 p-3 sm:p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <div className="flex items-center gap-2">
                  <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
                  <span>dB (Backscatter Loss / Distance km)</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="tabular-nums text-cyan-300 mr-1">
                    {activeLink.attenuationDbPerKm} dB/km · {activeLink.splitterRatio} · {activeLink.tjCount} TJ
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowIdealBaseline((v) => !v)}
                    className={`px-2 py-0.5 rounded border text-[10.5px] cursor-pointer transition-colors ${
                      showIdealBaseline
                        ? 'bg-slate-800 border-slate-500 text-slate-100'
                        : 'bg-[#0B1324] border-[#1E2A44] text-slate-400 hover:text-white'
                    }`}
                  >
                    {isBn ? 'আদর্শ লাইন' : 'G.652D Ref'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEventMarkers((v) => !v)}
                    className={`px-2 py-0.5 rounded border text-[10.5px] cursor-pointer transition-colors ${
                      showEventMarkers
                        ? 'bg-cyan-600/20 border-cyan-500/50 text-cyan-200'
                        : 'bg-[#0B1324] border-[#1E2A44] text-slate-400 hover:text-white'
                    }`}
                  >
                    {isBn ? 'মার্কার' : 'Markers'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTraceZoomFault((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10.5px] cursor-pointer transition-colors ${
                      traceZoomFault
                        ? 'bg-cyan-600/30 border-cyan-400 text-cyan-200'
                        : 'bg-[#0B1324] border-[#1E2A44] text-slate-300 hover:text-white'
                    }`}
                  >
                    {traceZoomFault ? (
                      <>
                        <Minimize2 className="w-3 h-3" />
                        <span>{isBn ? 'ফুল স্প্যান' : 'Full Span'}</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3 h-3" />
                        <span>{isBn ? 'ইভেন্ট জুম' : 'Focus Event'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="h-64 sm:h-72 w-full bg-[#040811] border border-[#1B253B] rounded-lg p-2 cursor-crosshair">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={displayedTracePoints}
                    margin={{ top: 14, right: 14, left: -12, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="otdrBackscatterFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.38} />
                        <stop offset="95%" stopColor="#0284C7" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#132038" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="distanceKm"
                      type="number"
                      domain={['dataMin', 'dataMax']}
                      tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'monospace' }}
                      tickFormatter={(v: number) => `${v.toFixed(2)}`}
                    />
                    <YAxis
                      domain={[-60, 4]}
                      ticks={[0, -10, -20, -30, -40, -50, -60]}
                      tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'monospace' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0A1020',
                        borderColor: '#1E293B',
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
                    {showEventMarkers &&
                      activeLink.events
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
                    {showIdealBaseline && (
                      <Line
                        type="monotone"
                        dataKey="expectedDb"
                        stroke="#475569"
                        strokeWidth={1.2}
                        strokeDasharray="4 4"
                        dot={false}
                        isAnimationActive={false}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="db"
                      stroke="#22D3EE"
                      strokeWidth={2}
                      fill="url(#otdrBackscatterFill)"
                      dot={false}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {/* Digital Marker & Event Inspector Strip */}
              <div className="rounded-lg bg-[#040811] border border-[#1B253B] px-3 py-2 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2">
                {selectedEvent ? (
                  <>
                    <span className="text-cyan-200 tabular-nums">
                      Event #{selectedEvent.index} ({selectedEvent.type}) @ {selectedEvent.distanceKm.toFixed(2)} km ({selectedEvent.distanceMeters}m) · Loss {selectedEvent.eventLossDb.toFixed(2)} dB
                    </span>
                    <div className="flex items-center gap-2">
                      <span className={VERDICT_META[selectedEvent.status].text}>
                        {isBn ? selectedEvent.noteBn : selectedEvent.noteEn}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEventIdx(null);
                          setTraceZoomFault(false);
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#0B1324] border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                      >
                        {isBn ? 'রিসেট' : 'Clear'}
                      </button>
                    </div>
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

            {/* RIGHT 5 COLS: Digital Event Table + Diagnosis & Field Action Readout */}
            <div className="lg:col-span-5 p-3 sm:p-4 flex flex-col justify-between gap-3">
              {/* Event Table */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                  <span className="font-bold text-white">
                    {isBn ? `অপটিক্যাল ইভেন্ট টেবিল (${activeLink.events.length})` : `Event Table (${activeLink.events.length})`}
                  </span>
                  <span className="text-slate-400">
                    {isBn ? 'ইভেন্ট ক্লিক করে মার্কার দেখুন' : 'Click row to highlight marker'}
                  </span>
                </div>

                <div className="max-h-56 overflow-y-auto rounded-lg border border-[#1E2A44] bg-[#040811]">
                  <table className="w-full text-left border-collapse text-[11px] font-mono">
                    <thead>
                      <tr className="border-b border-[#1E2A44] text-slate-400 bg-[#080F1E]">
                        <th className="py-1.5 px-2">#</th>
                        <th className="py-1.5 px-2">Type</th>
                        <th className="py-1.5 px-2 text-right">Dist</th>
                        <th className="py-1.5 px-2 text-right">Loss</th>
                        <th className="py-1.5 px-2 text-right">Cumul</th>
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
                            <td className="py-1.5 px-2 text-right text-slate-300 tabular-nums">
                              {ev.cumulativeDb.toFixed(1)}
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

              {/* Digital Diagnostic & Recommended Action Box */}
              <div className="rounded-lg bg-[#040811] border border-[#1E2A44] p-3 space-y-2 text-[11px] font-mono">
                <div className="flex items-center justify-between gap-2 border-b border-[#131C30] pb-1.5">
                  <span className="text-cyan-300 font-bold uppercase tracking-wider">
                    {isBn ? 'ডিজিটাল অডিট ডায়াগনসিস' : 'DIGITAL AUDIT DIAGNOSTICS'}
                  </span>
                  <span className={`font-bold ${verdictStyle.text}`}>
                    {activeLink.verdict} · {activeLink.faultCategory}
                  </span>
                </div>
                <div className="text-slate-200 leading-relaxed">
                  {isBn ? activeLink.diagnosisBn : activeLink.diagnosisEn}
                </div>
                <div className="pt-1 border-t border-[#131C30] text-cyan-300">
                  {isBn ? 'করণীয়: ' : 'Action: '}
                  {isBn ? activeLink.recommendedActionBn : activeLink.recommendedActionEn}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Physical Function Keys (F1-F5, WhatsApp, Ticket) + Hardware Status */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunAutoScan}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161F33] hover:bg-[#1F2C47] border border-slate-700 text-xs font-mono text-white cursor-pointer whitespace-nowrap transition-colors"
            >
              <Play className="w-3.5 h-3.5 text-cyan-400" />
              <span>F1 · Auto Scan</span>
            </button>

            <button
              type="button"
              onClick={() => {
                handleStepTrace(-1);
                setTraceZoomFault(false);
              }}
              disabled={filteredLinks.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161F33] hover:bg-[#1F2C47] disabled:opacity-45 border border-slate-700 text-xs font-mono text-slate-200 cursor-pointer whitespace-nowrap transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>F2 · Prev</span>
            </button>

            <button
              type="button"
              onClick={() => {
                handleStepTrace(1);
                setTraceZoomFault(false);
              }}
              disabled={filteredLinks.length === 0}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#161F33] hover:bg-[#1F2C47] disabled:opacity-45 border border-slate-700 text-xs font-mono text-slate-200 cursor-pointer whitespace-nowrap transition-colors"
            >
              <span>F3 · Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() =>
                handleSelectRefreshInterval(
                  liveSweepActive ? 0 : lastNonZeroIntervalRef.current
                )
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono cursor-pointer whitespace-nowrap transition-colors ${
                liveSweepActive
                  ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                  : 'bg-[#161F33] hover:bg-[#1F2C47] border-slate-700 text-slate-200'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>
                F4 · {liveSweepActive ? `Live (${Math.round(refreshIntervalMs / 1000)}s)` : 'Live Paused'}
              </span>
            </button>

            {!readOnly && (
              <>
                <input
                  type="text"
                  value={signoffNote}
                  onChange={(e) => setSignoffNote(e.target.value)}
                  placeholder={isBn ? 'অডিট নোট লিখুন...' : 'Technician note...'}
                  className="w-40 sm:w-48 rounded-lg bg-[#070B12] border border-slate-700 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />

                <button
                  type="button"
                  onClick={() => handleSaveSignoff(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-mono font-semibold cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>F5 · Save Sign-off</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => openWhatsAppTraceModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/50 text-white text-xs font-mono font-semibold cursor-pointer whitespace-nowrap transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>{isBn ? 'WhatsApp-এ পাঠান' : 'Send WhatsApp'}</span>
            </button>

            {!readOnly && onDispatchToFieldStaff && !manualMode && (
              <button
                type="button"
                onClick={() => {
                  onDispatchToFieldStaff(activeLink.onu, activeLink.customer);
                  handleSaveSignoff(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161F33] hover:bg-rose-600/30 border border-rose-500/50 text-rose-200 text-xs font-mono font-semibold cursor-pointer whitespace-nowrap transition-colors"
              >
                <Send className="w-3.5 h-3.5 text-rose-400" />
                <span>{isBn ? 'ফিল্ড টিকেট পাঠান' : 'Dispatch Ticket'}</span>
              </button>
            )}
          </div>

          {/* Real Instrument State Readout */}
          <div className="flex items-center gap-3 text-[10.5px] font-mono text-slate-300 px-2">
            <span className="text-sky-400">PWR: OK</span>
            <span aria-hidden="true" className="text-slate-600">/</span>
            <span className={activeLink.verdict === 'FAIL' ? 'text-rose-400' : 'text-emerald-400'}>
              {activeLink.verdict === 'FAIL' ? 'LINK: FAULT' : 'LINK: SYNC'}
            </span>
          </div>
        </div>
      </section>

      {/* Workspace Sub-Tabs Below OTDR Instrument */}
      <div className="rounded-xl bg-[#0D1426] border border-[#232B59]">
        <div className="rounded-t-xl px-4 py-3 bg-[#0A101F] border-b border-[#232B59] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#080D1A] border border-[#232B59]">
            <button
              type="button"
              onClick={() => setWorkspaceTab('matrix')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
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

          <div className="flex flex-wrap items-center gap-2">
            {workspaceTab !== 'history' && (
              <div ref={coreFilterDropdownRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={coreFilterMenuOpen}
                  onClick={() => setCoreFilterMenuOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono cursor-pointer whitespace-nowrap transition-colors ${
                    hasActiveCoreDistLossFilter
                      ? 'bg-cyan-600/20 border-cyan-400 text-cyan-200 font-semibold'
                      : 'bg-[#0A101F] hover:bg-[#19255A] border-[#232B59] text-slate-200'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span className="max-w-[240px] truncate">
                    {!hasActiveCoreDistLossFilter
                      ? isBn
                        ? 'দূরত্ব ও লস ফিল্টার / সর্ট'
                        : 'Filter & Sort: Distance / Loss'
                      : [
                          distanceFilter !== 'all'
                            ? distanceFilter === 'short'
                              ? '≤500m'
                              : distanceFilter === 'medium'
                              ? '500–1500m'
                              : distanceFilter === 'long'
                              ? '>1500m'
                              : distanceFilter === 'gt-3km'
                              ? '>3 km'
                              : 'Mismatch >120m'
                            : null,
                          lossFilter !== 'all'
                            ? lossFilter === 'nominal'
                              ? '≤1.5dB Δ'
                              : lossFilter === 'elevated'
                              ? '>1.5dB Δ'
                              : lossFilter === 'critical'
                              ? '>3dB Δ'
                              : lossFilter === 'gt-25db'
                              ? '>25 dB'
                              : 'Span ≥24dB'
                            : null,
                          coreSortBy !== 'default'
                            ? coreSortBy === 'dist-desc'
                              ? 'Dist ↓'
                              : coreSortBy === 'dist-asc'
                              ? 'Dist ↑'
                              : coreSortBy === 'excess-desc'
                              ? 'Excess Δ ↓'
                              : coreSortBy === 'excess-asc'
                              ? 'Excess Δ ↑'
                              : coreSortBy === 'total-loss-desc'
                              ? 'Span Loss ↓'
                              : 'Span Loss ↑'
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                      coreFilterMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {coreFilterMenuOpen && (
                  <div
                    role="dialog"
                    aria-label={
                      isBn
                        ? 'দূরত্ব ও অ্যাটেনুয়েশন লস অনুযায়ী অপটিক্যাল কোর সর্ট ও ফিল্টার'
                        : 'Sort and filter optical cores by physical distance and attenuation loss'
                    }
                    className="absolute right-0 mt-1.5 z-40 w-[320px] sm:w-[372px] rounded-xl bg-[#0D1426] border border-[#232B59] shadow-2xl p-3.5 space-y-3"
                  >
                    <div className="space-y-1.5">
                      <div className="text-[10.5px] font-mono font-semibold uppercase tracking-wider text-cyan-300">
                        {isBn ? 'সর্ট অর্ডার (দূরত্ব / লস)' : 'Sort Order (Distance / Attenuation)'}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'default', label: isBn ? 'ডিফল্ট অর্ডার' : 'Default Order' },
                            { id: 'dist-desc', label: isBn ? 'দূরত্ব ↓ (দীর্ঘতম)' : 'Distance ↓ Longest' },
                            { id: 'dist-asc', label: isBn ? 'দূরত্ব ↑ (নিকটতম)' : 'Distance ↑ Shortest' },
                            { id: 'excess-desc', label: isBn ? 'অতিরিক্ত লস ↓' : 'Excess Δ ↓ Highest' },
                            { id: 'excess-asc', label: isBn ? 'অতিরিক্ত লস ↑' : 'Excess Δ ↑ Lowest' },
                            { id: 'total-loss-desc', label: isBn ? 'মোট স্প্যান লস ↓' : 'Total Loss ↓ Highest' },
                            { id: 'total-loss-asc', label: isBn ? 'মোট স্প্যান লস ↑' : 'Total Loss ↑ Lowest' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setCoreSortBy(opt.id)}
                            className={`px-2 py-1.5 rounded-md border text-[11px] font-mono text-left cursor-pointer whitespace-nowrap truncate transition-colors ${
                              coreSortBy === opt.id
                                ? 'bg-cyan-600 border-cyan-400 text-white font-semibold'
                                : 'bg-[#0A101F] border-[#232B59] text-slate-300 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-[#1E293B]">
                      <div className="text-[10.5px] font-mono font-semibold uppercase tracking-wider text-cyan-300">
                        {isBn ? 'ফিজিক্যাল দূরত্ব ফিল্টার' : 'Physical Distance Filter'}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'all', label: isBn ? 'সব দূরত্ব' : 'All Spans' },
                            { id: 'short', label: '≤ 500 m' },
                            { id: 'medium', label: '500–1500 m' },
                            { id: 'long', label: '> 1500 m' },
                            { id: 'gt-3km', label: '> 3 km' },
                            { id: 'mismatch', label: isBn ? 'অমিল > 120m' : 'Mismatch > 120m' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDistanceFilter(opt.id)}
                            className={`px-2 py-1 rounded-md border text-[11px] font-mono tabular-nums cursor-pointer whitespace-nowrap transition-colors ${
                              distanceFilter === opt.id
                                ? 'bg-cyan-600 border-cyan-400 text-white font-semibold'
                                : 'bg-[#0A101F] border-[#232B59] text-slate-300 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-[#1E293B]">
                      <div className="text-[10.5px] font-mono font-semibold uppercase tracking-wider text-cyan-300">
                        {isBn ? 'অ্যাটেনুয়েশন লস ফিল্টার' : 'Attenuation Loss Filter'}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'all', label: isBn ? 'সব লস লেভেল' : 'All Loss' },
                            { id: 'nominal', label: 'Optimal ≤ 1.5 dB Δ' },
                            { id: 'elevated', label: 'Elevated > 1.5 dB Δ' },
                            { id: 'critical', label: 'Critical > 3.0 dB Δ' },
                            { id: 'high-span', label: 'Total Span ≥ 24 dB' },
                            { id: 'gt-25db', label: 'High Loss > 25 dB' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setLossFilter(opt.id)}
                            className={`px-2 py-1 rounded-md border text-[11px] font-mono tabular-nums cursor-pointer whitespace-nowrap transition-colors ${
                              lossFilter === opt.id
                                ? 'bg-cyan-600 border-cyan-400 text-white font-semibold'
                                : 'bg-[#0A101F] border-[#232B59] text-slate-300 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E293B] text-[11px] font-mono">
                      <span className="text-slate-400 tabular-nums">
                        {isBn
                          ? `${filteredLinks.length}টি কোর মিলেছে`
                          : `${filteredLinks.length} matching core(s)`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {hasActiveCoreDistLossFilter && (
                          <button
                            type="button"
                            onClick={() => {
                              setDistanceFilter('all');
                              setLossFilter('all');
                              setCoreSortBy('default');
                            }}
                            className="px-2 py-1 rounded-md bg-[#0A101F] border border-[#232B59] text-slate-300 hover:text-white cursor-pointer"
                          >
                            {isBn ? 'রিসেট' : 'Reset'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCoreFilterMenuOpen(false)}
                          className="px-2.5 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                        >
                          {isBn ? 'ঠিক আছে' : 'Apply'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {onOpenRouteDirectory && (
              <button
                type="button"
                onClick={onOpenRouteDirectory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A101F] hover:bg-[#19255A] border border-[#232B59] text-xs text-cyan-200 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>{isBn ? 'TJ ও রুট এডিটর খুলুন' : 'Open TJ & Route Editor'}</span>
              </button>
            )}
          </div>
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
                    className={`px-2.5 py-1 rounded-lg border text-xs font-mono cursor-pointer transition-colors ${
                      verdictFilter === f.id
                        ? f.id === 'Conflicts'
                          ? 'bg-[#DC2626] border-[#F87171] text-white font-semibold'
                          : 'bg-cyan-600 border-cyan-400 text-white font-semibold'
                        : f.id === 'Conflicts' && conflictedLinkCount > 0
                        ? 'bg-[#DC2626]/15 border-[#DC2626]/60 text-[#FCA5A5] hover:bg-[#DC2626]/25 font-semibold'
                        : 'bg-[#0A101F] border-[#232B59] text-slate-300 hover:text-white'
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
                  className="w-64 rounded-lg bg-[#0A101F] border border-[#232B59] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            {/* Quick Preset Filters right above Audited Cores Table */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 pb-1 border-b border-[#1E293B]">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 mr-1">
                  {isBn ? 'দ্রুত প্রিসেট:' : 'Quick Presets:'}
                </span>

                <button
                  type="button"
                  aria-pressed={lossFilter === 'gt-25db'}
                  onClick={() =>
                    setLossFilter((prev) => (prev === 'gt-25db' ? 'all' : 'gt-25db'))
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-mono tabular-nums cursor-pointer whitespace-nowrap transition-colors ${
                    lossFilter === 'gt-25db'
                      ? 'bg-amber-600/25 border-amber-400 text-amber-200 font-semibold'
                      : 'bg-[#0A101F] border-[#232B59] text-slate-300 hover:text-white hover:border-amber-400/50'
                  }`}
                >
                  <span>
                    {isBn
                      ? `উচ্চ লস (>25 dB) (${highLoss25Count})`
                      : `High Attenuation (>25 dB) (${highLoss25Count})`}
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={distanceFilter === 'gt-3km'}
                  onClick={() =>
                    setDistanceFilter((prev) => (prev === 'gt-3km' ? 'all' : 'gt-3km'))
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-mono tabular-nums cursor-pointer whitespace-nowrap transition-colors ${
                    distanceFilter === 'gt-3km'
                      ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200 font-semibold'
                      : 'bg-[#0A101F] border-[#232B59] text-slate-300 hover:text-white hover:border-cyan-400/50'
                  }`}
                >
                  <span>
                    {isBn
                      ? `দীর্ঘ কোর (>3 km) (${longDist3kmCount})`
                      : `Long Distance (>3 km) (${longDist3kmCount})`}
                  </span>
                </button>
              </div>

              {hasActiveCoreDistLossFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setDistanceFilter('all');
                    setLossFilter('all');
                    setCoreSortBy('default');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono text-cyan-300 hover:text-white cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{isBn ? 'প্রিসেট পরিষ্কার' : 'Clear Presets'}</span>
                </button>
              )}
            </div>

            {filteredLinks.length === 0 ? (
              <div className="rounded-lg bg-[#0A101F] border border-dashed border-[#232B59] p-8 text-center space-y-3">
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
                      className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold cursor-pointer"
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
                        setDistanceFilter('all');
                        setLossFilter('all');
                        setCoreSortBy('default');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1426] border border-[#232B59] text-xs text-cyan-200 cursor-pointer"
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
                    <tr className="border-b border-[#232B59] text-slate-400">
                      <th className="py-2.5 px-3 whitespace-nowrap">PON / ONU</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        {isBn ? 'গ্রাহক ও রুট (TJ)' : 'Customer & Feeder Path'}
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">TIA-598 Core</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-right">Dist (m)</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-right">Exp / Actual Rx</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-right">Loss / Excess Δ</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Verdict</th>
                      <th className="py-2.5 px-3 whitespace-nowrap text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]">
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
                                ? 'bg-[#DC2626]/22'
                                : 'bg-[#DC2626]/10 hover:bg-[#DC2626]/18'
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
                            <div
                              className={
                                link.excessLossDb > 3
                                  ? 'text-[#F87171] font-bold'
                                  : link.excessLossDb > 1.5
                                  ? 'text-[#FBBF24] font-semibold'
                                  : 'text-[#4ADE80]'
                              }
                            >
                              +{link.excessLossDb.toFixed(2)} dB
                            </div>
                            <div className="text-[10.5px] text-slate-400">
                              Span {link.actualTotalLossDb.toFixed(1)} dB
                            </div>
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
                                className="px-2.5 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/45 text-[11px] font-mono font-semibold text-cyan-200 cursor-pointer transition-colors"
                              >
                                {isBn ? 'OTDR লোড' : 'Load Trace'}
                              </button>
                              <button
                                type="button"
                                onClick={() => openWhatsAppTraceModal(link)}
                                title={
                                  isBn
                                    ? 'এই লাইনের অডিট রেজাল্ট WhatsApp Group-এ পাঠান'
                                    : 'Send OTDR result to WhatsApp Group'
                                }
                                className="p-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/45 text-emerald-300 cursor-pointer"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </button>
                              {onInspectLine && (
                                <button
                                  type="button"
                                  onClick={() => onInspectLine(link.onu)}
                                  title="Inspect Optical Path"
                                  className="p-1.5 rounded-lg bg-[#0A101F] hover:bg-[#19255A] border border-[#232B59] text-cyan-200 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {onDispatchToFieldStaff && link.verdict !== 'PASS' && (
                                <button
                                  type="button"
                                  onClick={() => onDispatchToFieldStaff(link.onu, link.customer)}
                                  title="Dispatch Field Technician"
                                  className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 cursor-pointer"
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
              <div className="rounded-lg bg-[#DC2626]/12 border border-[#DC2626]/55 p-3.5 space-y-2.5">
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
                            className="px-2.5 py-1 rounded-lg bg-[#0A101F] hover:bg-cyan-600/30 border border-[#232B59] hover:border-cyan-400 text-[11px] font-mono text-cyan-200 cursor-pointer"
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
              {filteredPonSummaries.map((pon) => (
                  <div
                    key={pon.ponPortId}
                    className={`rounded-xl bg-[#0A101F] border p-3.5 space-y-3 ${
                      pon.conflictCount > 0 ? 'border-[#DC2626]/55' : 'border-[#232B59]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[#1E293B] pb-2">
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
                        {!readOnly && onChangePonCableCores && (
                          <select
                            aria-label={`${pon.ponPortId} Core Count`}
                            value={pon.capacity}
                            onChange={(e) =>
                              onChangePonCableCores(
                                pon.ponPortId,
                                Number(e.target.value) as FiberCableCoreCount
                              )
                            }
                            className="rounded bg-[#0D1426] border border-cyan-500/45 px-1.5 py-0.5 text-[10.5px] text-cyan-200 cursor-pointer"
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

                    {pon.coreSlots.length === 0 ? (
                      <div className="rounded-lg bg-[#0D1426] border border-dashed border-[#232B59] px-3 py-4 text-center text-[11px] font-mono text-slate-400">
                        {isBn
                          ? 'বর্তমান দূরত্ব বা লস ফিল্টারের সাথে কোনো কোর মেলেনি।'
                          : 'No cores match current distance/attenuation filter.'}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {pon.coreSlots.map((slot) => {
                          const used = slot.assignedLinks.length > 0;
                          const maxDistM = used
                            ? Math.max(...slot.assignedLinks.map((l) => l.distanceMeters))
                            : 0;
                          const maxLossDb = used
                            ? Math.max(...slot.assignedLinks.map((l) => l.actualTotalLossDb))
                            : 0;
                          const maxExcessDb = used
                            ? Math.max(...slot.assignedLinks.map((l) => l.excessLossDb))
                            : 0;
                          const toneClass = slot.hasConflict
                            ? 'border-[#DC2626] ring-1 ring-[#DC2626]/50 bg-[#DC2626]/16'
                            : slot.hasFault
                            ? 'border-[#D97706]/55 bg-[#D97706]/10'
                            : used
                            ? 'border-[#232B59] bg-[#0D1426]'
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
                              className={`rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors ${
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
                              {used && (
                                <div className="text-[10px] font-mono text-cyan-300/85 tabular-nums truncate mt-0.5">
                                  {maxDistM}m · {maxLossDb.toFixed(1)}dB (+{maxExcessDb.toFixed(1)}Δ)
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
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
                    <tr className="border-b border-[#232B59] text-slate-400">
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
                  <tbody className="divide-y divide-[#1E293B] font-mono tabular-nums">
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
            <div className="space-y-2 pt-3 border-t border-[#232B59]">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white">
                  {isBn
                    ? `সংরক্ষিত অডিট সাইন-অফ লেজার (${auditRecords.length})`
                    : `Saved Technician Audit Sign-Off Ledger (${auditRecords.length})`}
                </div>
                {!readOnly && auditRecords.length > 0 && (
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
                <div className="rounded-lg bg-[#0A101F] border border-[#232B59] p-6 text-center text-xs text-slate-400">
                  {isBn
                    ? 'এখনো কোনো ক্যাবল অডিট সাইন-অফ সংরক্ষিত হয়নি। OTDR কনসোলের "F5 · Save Sign-off" বাটনে চাপ দিয়ে রিপোর্ট সংরক্ষণ করুন।'
                    : 'No saved cable audit sign-offs yet. Select a cable trace above and press "F5 · Save Sign-off" to record verified field inspections.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#232B59] text-slate-400">
                        <th className="py-2 px-3">Timestamp</th>
                        <th className="py-2 px-3">PON / Target</th>
                        <th className="py-2 px-3">Verdict</th>
                        <th className="py-2 px-3 text-right">Rx / Excess</th>
                        <th className="py-2 px-3">Auditor & Notes</th>
                        <th className="py-2 px-3 text-right">Delete</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E293B]">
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
                            <td className="py-2 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openWhatsAppRecordModal(rec)}
                                  title={
                                    isBn
                                      ? 'সংরক্ষিত অডিট WhatsApp Group-এ পাঠান'
                                      : 'Send saved audit to WhatsApp Group'
                                  }
                                  className="p-1 rounded hover:bg-emerald-500/20 text-emerald-300 cursor-pointer"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                </button>
                                {!readOnly && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAuditRecord(rec.id)}
                                    aria-label="Delete audit record"
                                    className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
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
          </div>
        )}
      </div>

      {/* WhatsApp Group Optical Audit Dispatch & Preview Modal */}
      {waModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Optical Fiber Auditor WhatsApp Group Dispatch"
          onClick={() => setWaModalOpen(false)}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl bg-[#0B141A] border border-emerald-500/45 shadow-2xl overflow-hidden text-slate-100"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#1F2C34] border-b border-emerald-500/25">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-4 h-4 text-emerald-300" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-white truncate">
                    {isBn
                      ? 'অপটিক্যাল ফাইবার অডিটর → WhatsApp গ্রুপ'
                      : 'Optical Fiber Auditor → WhatsApp Group'}
                  </div>
                  <div className="text-[11px] text-emerald-300 truncate">
                    {waReportMode === 'record'
                      ? isBn
                        ? 'সংরক্ষিত সাইন-অফ অডিট রিপোর্ট'
                        : 'Saved Audit Sign-Off Report'
                      : waReportMode === 'summary'
                      ? isBn
                        ? 'ফ্লিট / ফিল্টারকৃত ফাইবার অডিট সামারি'
                        : 'Fleet / Filtered Fiber Audit Summary'
                      : isBn
                      ? `সিঙ্গেল OTDR ট্রেস রিপোর্ট · ${(waTargetLink || activeLink).customer?.fullName || (waTargetLink || activeLink).onu.name}`
                      : `Single OTDR Trace Report · ${(waTargetLink || activeLink).customer?.fullName || (waTargetLink || activeLink).onu.name}`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWaModalOpen(false)}
                aria-label="Close WhatsApp Modal"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Report Scope Toggle & Target Group URL */}
            <div className="px-4 py-3 bg-[#111B21] border-b border-white/10 space-y-2.5">
              {waReportMode !== 'record' && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg bg-[#0B141A] border border-white/10 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setWaReportMode('trace')}
                      className={`px-3 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                        waReportMode === 'trace'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {isBn ? 'সিঙ্গেল OTDR ট্রেস' : 'Single OTDR Trace'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setWaReportMode('summary')}
                      className={`px-3 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                        waReportMode === 'summary'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {isBn
                        ? `সারাংশ রিপোর্ট (${filteredLinks.length})`
                        : `Summary Report (${filteredLinks.length})`}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setWaCustomDraft(generatedWaMessage)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-cyan-300 hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{isBn ? 'টেমপ্লেট রিসেট' : 'Reset Draft'}</span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="text-[11px] font-mono text-slate-300 shrink-0">
                  {isBn ? 'টার্গেট গ্রুপ লিংক:' : 'Target Group URL:'}
                </label>
                <input
                  type="url"
                  value={waGroupInput}
                  readOnly={readOnly}
                  onChange={(e) => setWaGroupInput(e.target.value)}
                  placeholder={DEFAULT_WHATSAPP_GROUP_URL}
                  className="flex-1 min-w-[200px] rounded-lg bg-[#0B141A] border border-emerald-500/35 px-2.5 py-1 text-[11px] font-mono text-emerald-200 focus:outline-none focus:border-emerald-400 read-only:opacity-75"
                />
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSaveWaGroupUrl()}
                      className="px-2.5 py-1 rounded-lg bg-[#233138] hover:bg-[#2E4049] border border-white/15 text-[11px] font-medium text-white cursor-pointer"
                    >
                      {isBn ? 'সেভ' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveWaGroupUrl(DEFAULT_WHATSAPP_GROUP_URL)}
                      className="px-2 py-1 rounded-lg bg-[#1A252C] hover:bg-[#233138] border border-white/10 text-[11px] text-slate-300 cursor-pointer"
                    >
                      {isBn ? 'ডিফল্ট' : 'Default'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Editable WhatsApp Chat Bubble */}
            <div className="p-4 bg-[#0B141A] space-y-2.5">
              <textarea
                aria-label="WhatsApp Audit Report Message"
                value={effectiveWaMessage}
                onChange={(e) => setWaCustomDraft(e.target.value)}
                rows={13}
                className="w-full rounded-xl rounded-tl-none bg-[#005C4B]/90 border border-emerald-400/30 p-3.5 text-[12px] leading-relaxed text-[#E9EDEF] font-sans focus:outline-none focus:border-emerald-300 resize-y"
              />

              {waDispatchFeedback && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs font-medium border ${
                    waDispatchFeedback.type === 'success'
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                      : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                  }`}
                >
                  {waDispatchFeedback.text}
                </div>
              )}

              <div className="text-[11px] text-slate-400">
                {notifStatus?.whatsappWebhookConfigured
                  ? isBn
                    ? 'সার্ভার WhatsApp Webhook চালু আছে — "Webhook-এ অটো পাঠান" বাটনে ক্লিক করলে সরাসরি গ্রুপে যাবে, অথবা নিচের বাটনে গ্রুপ খুলে Paste করুন।'
                    : 'Server WhatsApp Webhook is active — send automatically or copy & paste directly into your WhatsApp Group.'
                  : isBn
                  ? 'টিপস: "কপি করে WhatsApp Group খুলুন" বাটনে ক্লিক করলে রিপোর্টটি অটো-কপি হয়ে আপনার WhatsApp Group খুলবে — সেখানে সরাসরি Paste করে Send করুন।'
                  : 'Tip: Clicking "Copy & Open Group" copies the formatted report and opens your WhatsApp Group so you can Paste & Send immediately.'}
              </div>
            </div>

            {/* Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#141E24] border-t border-white/10">
              <div>
                {notifStatus?.whatsappWebhookConfigured && (
                  <button
                    type="button"
                    onClick={handleSendViaWaWebhook}
                    disabled={waSendingWebhook}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {waSendingWebhook
                        ? isBn
                          ? 'পাঠানো হচ্ছে...'
                          : 'Sending...'
                        : isBn
                        ? 'Webhook-এ অটো পাঠান'
                        : 'Auto-Send Webhook'}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyWaMessage}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#233138] hover:bg-[#2E4049] border border-white/15 text-xs font-medium text-slate-100 cursor-pointer"
                >
                  {waCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      <span>{isBn ? 'কপি হয়েছে' : 'Copied'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-cyan-300" />
                      <span>{isBn ? 'টেক্সট কপি' : 'Copy Text'}</span>
                    </>
                  )}
                </button>

                <a
                  href={waDirectShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleCopyWaMessage}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#143B2E] hover:bg-[#194E3D] border border-emerald-500/45 text-xs font-semibold text-emerald-200"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isBn ? 'Direct Share (অটো-টেক্সট)' : 'Direct Share'}</span>
                </a>

                <a
                  href={waGroupUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleCopyWaMessage}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>
                    {isBn ? 'কপি করে WhatsApp Group খুলুন' : 'Copy & Open Group'}
                  </span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
