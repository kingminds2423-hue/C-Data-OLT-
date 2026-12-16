import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  MapPin,
  Network,
  PowerOff,
  RefreshCw,
  Router,
  Search,
  ShieldCheck,
  Square,
  Tag,
  Trash2,
  X,
  ZapOff,
} from 'lucide-react';
import {
  CustomerProfile,
  CustomerRouterConfig,
  OltPort,
  OnuDevice,
  OnuStatus,
  PonThresholdConfig,
  VlanEntry,
} from '../types/olt';
import { PonAttenuationChartModal } from './PonAttenuationChartModal';
import { DEFAULT_PON_THRESHOLDS, getEffectivePonThreshold } from '../utils/ponThresholds';
import { OnuGeographicOverlay, normalizeOnuLocation } from './OnuGeographicOverlay';
import { BulkReauthorizeModal } from './BulkReauthorizeModal';
import { RemoteRouterSetupModal } from './RemoteRouterSetupModal';
import { getPonTechBadgeClass, resolveOnuPonTechnology } from '../utils/ponTechUtils';

interface OnuViewProps {
  onus: OnuDevice[];
  ponPorts?: OltPort[];
  customers?: CustomerProfile[];
  vlans?: VlanEntry[];
  thresholds?: PonThresholdConfig;
  initialFilter?: OnuStatus | 'All' | 'Active' | 'Alarm';
  initialPonFilter?: string;
  initialInspectOnuId?: string | null;
  onConsumeInspectOnuId?: () => void;
  onRebootOnu: (onuId: string) => void;
  onDeleteOnu: (onuId: string) => void;
  onBatchRebootOnus?: (onuIds: string[]) => void;
  onBatchDeleteOnus?: (onuIds: string[]) => void;
  onBatchMigrateVlan?: (onuIds: string[], targetVlanId: number) => void;
  onBatchMoveOnus?: (onuIds: string[], targetPonPortId: string, targetVlanId?: number) => void;
  onBatchRenameOnus?: (updates: Array<{ id: string; name: string }>) => void;
  onUpdateOnu: (onuId: string, patch: Partial<OnuDevice>) => void;
  onUpdateCustomer?: (id: string, patch: Partial<CustomerProfile>) => void;
  onOpenFiberAudit: (onuId: string) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenSyncModal?: () => void;
  oltPortalUrl?: string;
  onReauthorizeOnuResult?: (
    onu: OnuDevice,
    ok: boolean,
    message: string,
    commandsCount: number,
    transport?: string
  ) => void;
  onReauthorizeBatchComplete?: (summary: {
    succeeded: number;
    failed: number;
    total: number;
  }) => void;
  readOnly?: boolean;
}

const OnuStatusIcon: React.FC<{ status: OnuStatus; className?: string }> = ({
  status,
  className = 'w-4 h-4',
}) => {
  if (status === 'Online') {
    return (
      <span title="Online — Optical link active" aria-label="Online" className="inline-flex shrink-0">
        <CheckCircle2 className={`${className} text-emerald-400`} />
      </span>
    );
  }
  if (status === 'LOS') {
    return (
      <span
        title="LOS — Loss of Optical Signal (Fiber/Splitter fault)"
        aria-label="LOS"
        className="inline-flex shrink-0"
      >
        <AlertTriangle className={`${className} text-rose-400 animate-pulse`} />
      </span>
    );
  }
  if (status === 'Dying Gasp') {
    return (
      <span
        title="Dying Gasp — ONU power loss detected"
        aria-label="Dying Gasp"
        className="inline-flex shrink-0"
      >
        <ZapOff className={`${className} text-amber-300`} />
      </span>
    );
  }
  return (
    <span title="Offline — ONU disconnected" aria-label="Offline" className="inline-flex shrink-0">
      <PowerOff className={`${className} text-slate-400`} />
    </span>
  );
};

export const OnuView: React.FC<OnuViewProps> = React.memo(({
  onus,
  ponPorts,
  customers = [],
  vlans = [],
  thresholds = DEFAULT_PON_THRESHOLDS,
  initialFilter = 'All',
  initialPonFilter = 'All',
  initialInspectOnuId = null,
  onConsumeInspectOnuId,
  onRebootOnu,
  onDeleteOnu,
  onBatchRebootOnus,
  onBatchDeleteOnus,
  onBatchMigrateVlan,
  onBatchMoveOnus,
  onBatchRenameOnus,
  onUpdateOnu,
  onUpdateCustomer,
  onOpenFiberAudit,
  onInspectLine,
  onOpenSyncModal,
  oltPortalUrl,
  onReauthorizeOnuResult,
  onReauthorizeBatchComplete,
  readOnly = false,
}) => {
  const [statusFilter, setStatusFilter] = useState<OnuStatus | 'All' | 'Active' | 'Alarm'>(
    initialFilter
  );
  const [ponFilter, setPonFilter] = useState<string>(initialPonFilter);
  const [techFilter, setTechFilter] = useState<'All' | 'XPON' | 'EPON' | 'GPON'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [selectedOnu, setSelectedOnu] = useState<OnuDevice | null>(null);
  const [pingResult, setPingResult] = useState<string | null>(null);
  const [attenuationModalOpen, setAttenuationModalOpen] = useState(false);
  const [geoViewOpen, setGeoViewOpen] = useState(false);
  const [locationFilter, setLocationFilter] = useState<string | null>(null);
  const [remoteRouterTarget, setRemoteRouterTarget] = useState<{
    customer: CustomerProfile;
    onu: OnuDevice;
  } | null>(null);

  // Bulk selection & batch operations state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [targetVlanInput, setTargetVlanInput] = useState<number>(201);
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const [renamePanelOpen, setRenamePanelOpen] = useState(false);
  const [renamePattern, setRenamePattern] = useState<string>('{pon}-ONU-{index}');
  const [renameOrderMode, setRenameOrderMode] = useState<'per-pon' | 'sequential' | 'physical'>(
    'per-pon'
  );
  const [renameStartNum, setRenameStartNum] = useState<number>(1);
  const [renamePadDigits, setRenamePadDigits] = useState<1 | 2 | 3>(1);

  // Bulk Move (Target PON / VLAN) + Capacity Safety Validation state
  const [movePanelOpen, setMovePanelOpen] = useState(false);
  const [moveTargetPon, setMoveTargetPon] = useState<string>('PON1');
  const [moveTargetVlan, setMoveTargetVlan] = useState<string>('');
  const [moveOverrideCapacity, setMoveOverrideCapacity] = useState(false);
  const [reauthorizeModalOpen, setReauthorizeModalOpen] = useState(false);

  const [editName, setEditName] = useState('');
  const [editDownLimit, setEditDownLimit] = useState(100);
  const [editUpLimit, setEditUpLimit] = useState(50);
  const [editWebUrl, setEditWebUrl] = useState('');

  const selectedOnusList = useMemo(
    () => onus.filter((o) => selectedIds.has(o.id)),
    [onus, selectedIds]
  );

  const availablePonIds = useMemo(() => {
    if (ponPorts && ponPorts.length > 0) {
      return ponPorts.filter((p) => p.group === 'PON').map((p) => p.id);
    }
    return ['PON1', 'PON2', 'PON3', 'PON4'];
  }, [ponPorts]);

  const openInspector = (onu: OnuDevice) => {
    setSelectedOnu(onu);
    setEditName(onu.name);
    setEditDownLimit(onu.downLimitMbps);
    setEditUpLimit(onu.upLimitMbps);
    setEditWebUrl(onu.customerWebUrl || 'https://admin.bhola.net/index3.jsp');
    setPingResult(null);
  };

  useEffect(() => {
    if (!initialInspectOnuId) return;
    const match = onus.find((o) => o.id === initialInspectOnuId);
    if (match) {
      openInspector(match);
    }
    onConsumeInspectOnuId?.();
  }, [initialInspectOnuId, onus, onConsumeInspectOnuId]);

  const baseFilteredOnus = useMemo(() => {
    return onus.filter((o) => {
      if (ponFilter !== 'All' && o.ponPortId !== ponFilter) return false;
      const tech = resolveOnuPonTechnology(o);
      if (techFilter !== 'All' && tech !== techFilter) return false;
      if (statusFilter === 'Active') {
        if (!o.active) return false;
      } else if (statusFilter === 'Offline') {
        if (o.status === 'Online') return false;
      } else if (statusFilter === 'Alarm') {
        if (!o.hasAlarm && o.status !== 'LOS' && o.status !== 'Dying Gasp') return false;
      } else if (statusFilter !== 'All' && o.status !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          o.name.toLowerCase().includes(q) ||
          o.mac.toLowerCase().includes(q) ||
          o.sn.toLowerCase().includes(q) ||
          o.model.toLowerCase().includes(q) ||
          o.location.toLowerCase().includes(q) ||
          o.ponPortId.toLowerCase().includes(q) ||
          tech.toLowerCase().includes(q) ||
          (o.offlineReason?.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    });
  }, [onus, ponFilter, techFilter, statusFilter, searchQuery]);

  const filteredOnus = useMemo(() => {
    if (!locationFilter) return baseFilteredOnus;
    return baseFilteredOnus.filter((o) => normalizeOnuLocation(o.location) === locationFilter);
  }, [baseFilteredOnus, locationFilter]);

  const effectivePageSize = pageSize <= 0 ? Math.max(1, filteredOnus.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredOnus.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const pagedOnus = useMemo(() => {
    const start = (safePage - 1) * effectivePageSize;
    return filteredOnus.slice(start, start + effectivePageSize);
  }, [filteredOnus, safePage, effectivePageSize]);

  const counts = useMemo(() => {
    let xpon = 0;
    let epon = 0;
    let gpon = 0;
    for (const o of onus) {
      const tech = resolveOnuPonTechnology(o);
      if (tech === 'XPON') xpon++;
      else if (tech === 'GPON') gpon++;
      else epon++;
    }
    return {
      all: onus.length,
      active: onus.filter((o) => o.active).length,
      online: onus.filter((o) => o.status === 'Online').length,
      offline: onus.filter((o) => o.status !== 'Online').length,
      alarm: onus.filter((o) => o.hasAlarm || o.status === 'LOS' || o.status === 'Dying Gasp')
        .length,
      xpon,
      epon,
      gpon,
    };
  }, [onus]);

  const ponBreakdown = useMemo(
    () =>
      availablePonIds.map((ponId) => {
        const list = onus.filter((o) => o.ponPortId === ponId);
        const online = list.filter((o) => o.status === 'Online').length;
        const active = list.filter((o) => o.active).length;
        const offline = Math.max(0, list.length - online);
        const alarm = list.filter(
          (o) => o.hasAlarm || o.status === 'LOS' || o.status === 'Dying Gasp'
        ).length;
        let xponCount = 0;
        let eponCount = 0;
        let gponCount = 0;
        for (const o of list) {
          const tech = resolveOnuPonTechnology(o);
          if (tech === 'XPON') xponCount++;
          else if (tech === 'GPON') gponCount++;
          else eponCount++;
        }
        const onlinePct = list.length > 0 ? (online / list.length) * 100 : 0;
        return {
          ponId,
          total: list.length,
          active,
          online,
          offline,
          alarm,
          xponCount,
          eponCount,
          gponCount,
          onlinePct,
        };
      }),
    [availablePonIds, onus]
  );

  const handleSaveOnuConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOnu) return;
    const cleanedUrl = editWebUrl.trim();
    onUpdateOnu(selectedOnu.id, {
      name: editName.trim() || selectedOnu.name,
      downLimitMbps: Number(editDownLimit) || 50,
      upLimitMbps: Number(editUpLimit) || 25,
      customerWebUrl: cleanedUrl || undefined,
    });
    setSelectedOnu((prev) =>
      prev
        ? {
            ...prev,
            name: editName.trim() || prev.name,
            downLimitMbps: Number(editDownLimit) || 50,
            upLimitMbps: Number(editUpLimit) || 25,
            customerWebUrl: cleanedUrl || undefined,
          }
        : null
    );
  };

  const handlePingOnu = () => {
    if (!selectedOnu) return;
    if (selectedOnu.status !== 'Online') {
      setPingResult(`PING ${selectedOnu.ip}: Request timed out (ONU ${selectedOnu.status})`);
      return;
    }
    const rtt = (1.2 + selectedOnu.distanceKm * 0.45).toFixed(2);
    setPingResult(
      `PING ${selectedOnu.ip}: 4 packets transmitted, 4 received, ${selectedOnu.packetLossPct}% loss, avg ${rtt} ms`
    );
  };

  const customerByOnuId = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    for (const c of customers) {
      if (c.linkedOnuId) map.set(c.linkedOnuId, c);
    }
    return map;
  }, [customers]);

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirmBatchDelete(false);
  };

  const allPageSelected =
    pagedOnus.length > 0 && pagedOnus.every((o) => selectedIds.has(o.id));

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const o of pagedOnus) next.delete(o.id);
      } else {
        for (const o of pagedOnus) next.add(o.id);
      }
      return next;
    });
    setConfirmBatchDelete(false);
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredOnus.map((o) => o.id)));
    setConfirmBatchDelete(false);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setConfirmBatchDelete(false);
    setRenamePanelOpen(false);
  };

  const renamePreview = useMemo(() => {
    if (selectedIds.size === 0) return [];
    const chosen = onus
      .filter((o) => selectedIds.has(o.id))
      .sort((a, b) => {
        if (a.ponPortId !== b.ponPortId) return a.ponPortId.localeCompare(b.ponPortId);
        return a.onuIndex - b.onuIndex;
      });
    const perPonCount: Record<string, number> = {};
    const startVal = Number.isFinite(renameStartNum) ? Math.max(0, Math.floor(renameStartNum)) : 1;
    const rawTemplate = renamePattern.trim() || '{pon}-ONU-{index}';

    return chosen.map((onu, globalIdx) => {
      perPonCount[onu.ponPortId] = (perPonCount[onu.ponPortId] || 0) + 1;
      const perPonNum = startVal + perPonCount[onu.ponPortId] - 1;
      const seqNum = startVal + globalIdx;
      const resolvedIndexNum =
        renameOrderMode === 'physical'
          ? onu.onuIndex
          : renameOrderMode === 'sequential'
          ? seqNum
          : perPonNum;

      const fmt = (n: number) => String(n).padStart(renamePadDigits, '0');
      const ponDigits = onu.ponPortId.replace(/\D/g, '') || '1';
      const mac4 = onu.mac.replace(/:/g, '').slice(-4);
      const tech = resolveOnuPonTechnology(onu);

      const newName = rawTemplate
        .replace(/\{pon\}/gi, onu.ponPortId)
        .replace(/\{ponnum\}|\{port\}/gi, ponDigits)
        .replace(/\{index\}/gi, fmt(resolvedIndexNum))
        .replace(/\{seq\}/gi, fmt(seqNum))
        .replace(/\{onuindex\}|\{id\}/gi, fmt(onu.onuIndex))
        .replace(/\{vlan\}/gi, String(onu.vlanId))
        .replace(/\{mac4\}/gi, mac4)
        .replace(/\{tech\}/gi, tech)
        .trim();

      return {
        id: onu.id,
        ponPortId: onu.ponPortId,
        onuIndex: onu.onuIndex,
        oldName: onu.name,
        newName: newName || onu.name,
      };
    });
  }, [onus, selectedIds, renamePattern, renameOrderMode, renameStartNum, renamePadDigits]);

  const handleBatchRename = () => {
    if (renamePreview.length === 0) return;
    const updates = renamePreview.map(({ id, newName }) => ({ id, name: newName }));
    if (onBatchRenameOnus) {
      onBatchRenameOnus(updates);
    } else {
      for (const u of updates) onUpdateOnu(u.id, { name: u.name });
    }
    clearSelection();
  };

  const handleBatchReboot = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (onBatchRebootOnus) {
      onBatchRebootOnus(ids);
    } else {
      for (const id of ids) onRebootOnu(id);
    }
    clearSelection();
  };

  const handleBatchMigrateVlan = () => {
    const ids = Array.from(selectedIds);
    const vlanNum = Math.max(1, Math.min(4094, Number(targetVlanInput) || 201));
    if (ids.length === 0) return;
    if (onBatchMigrateVlan) {
      onBatchMigrateVlan(ids, vlanNum);
    } else {
      for (const id of ids) onUpdateOnu(id, { vlanId: vlanNum });
    }
    clearSelection();
  };

  const handleBatchDelete = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (onBatchDeleteOnus) {
      onBatchDeleteOnus(ids);
    } else {
      for (const id of ids) onDeleteOnu(id);
    }
    clearSelection();
  };

  // Live capacity safety calculation for Bulk Move (Selected ONUs -> Target PON)
  const moveCapacityCheck = useMemo(() => {
    const selectedList = onus.filter((o) => selectedIds.has(o.id));
    const targetPortObj = ponPorts?.find((p) => p.id === moveTargetPon);
    const limitMbps = getEffectivePonThreshold(thresholds, moveTargetPon).maxMbps;

    const existingOnusRemaining = onus.filter(
      (o) => o.ponPortId === moveTargetPon && !selectedIds.has(o.id)
    );
    const existingOnuSumMbps = existingOnusRemaining.reduce(
      (sum, o) =>
        o.status === 'Online' && o.active ? sum + (o.rxMbps || 0) + (o.txMbps || 0) : sum,
      0
    );

    const movedAwayMbps = onus
      .filter((o) => o.ponPortId === moveTargetPon && selectedIds.has(o.id))
      .reduce(
        (sum, o) =>
          o.status === 'Online' && o.active ? sum + (o.rxMbps || 0) + (o.txMbps || 0) : sum,
        0
      );

    const basePortTotal =
      targetPortObj && targetPortObj.status === 'Up'
        ? Math.max(0, targetPortObj.rxMbps + targetPortObj.txMbps - movedAwayMbps)
        : 0;

    const currentTargetMbps = Number(Math.max(existingOnuSumMbps, basePortTotal).toFixed(1));

    const movingFromOtherPons = selectedList.filter((o) => o.ponPortId !== moveTargetPon);
    const incomingLiveMbps = movingFromOtherPons.reduce((sum, o) => {
      const live = (o.rxMbps || 0) + (o.txMbps || 0);
      // Reserve conservative minimum 8 Mbps per idle-but-active ONU for safety check
      const est = o.active ? Math.max(live, 8) : 0;
      return sum + est;
    }, 0);
    const stayingSamePonMbps = movedAwayMbps;

    const projectedTotalMbps = Number(
      (currentTargetMbps + stayingSamePonMbps + incomingLiveMbps).toFixed(1)
    );
    const remainingHeadroomMbps = Number((limitMbps - projectedTotalMbps).toFixed(1));
    const projectedPct = limitMbps > 0 ? Math.round((projectedTotalMbps / limitMbps) * 100) : 0;
    const isOverCapacity = projectedTotalMbps > limitMbps;
    const isNearCapacity = !isOverCapacity && projectedPct >= 85;

    return {
      selectedCount: selectedList.length,
      movingCrossPonCount: movingFromOtherPons.length,
      existingCountOnTarget: existingOnusRemaining.length,
      limitMbps,
      currentTargetMbps: Number((currentTargetMbps + stayingSamePonMbps).toFixed(1)),
      incomingLiveMbps: Number(incomingLiveMbps.toFixed(1)),
      projectedTotalMbps,
      remainingHeadroomMbps,
      projectedPct,
      isOverCapacity,
      isNearCapacity,
      portDown: targetPortObj?.status === 'Down',
    };
  }, [onus, selectedIds, moveTargetPon, ponPorts, thresholds]);

  const handleConfirmBulkMove = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (moveCapacityCheck.isOverCapacity && !moveOverrideCapacity) return;

    const parsedVlan = Number(moveTargetVlan);
    const nextVlan =
      moveTargetVlan.trim() !== '' && Number.isFinite(parsedVlan) && parsedVlan >= 1
        ? Math.min(4094, Math.floor(parsedVlan))
        : undefined;

    if (onBatchMoveOnus) {
      onBatchMoveOnus(ids, moveTargetPon, nextVlan);
    } else {
      for (const id of ids) {
        onUpdateOnu(id, {
          ponPortId: moveTargetPon,
          ...(nextVlan ? { vlanId: nextVlan } : {}),
        });
      }
    }
    setMovePanelOpen(false);
    setMoveOverrideCapacity(false);
    clearSelection();
  };

  const handleExportCsv = () => {
    const esc = (v: string | number | null | undefined) => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };
    const header =
      'PON,ONU_Index,Tech,Name,MAC,SN,IP,Status,Active,Rx_dBm,Tx_dBm,Length_m,Down_Mbps,Up_Mbps,Packet_Loss_Pct,CRC_Errors,VLAN,Linked_Customer,Billing_Status,Location\n';
    const rows = filteredOnus
      .map((o) => {
        const cust = customerByOnuId.get(o.id);
        return [
          o.ponPortId,
          o.onuIndex,
          resolveOnuPonTechnology(o),
          esc(o.name),
          o.mac,
          o.sn,
          o.ip,
          o.status,
          o.active ? 'Yes' : 'No',
          o.rxPowerDbm !== null ? o.rxPowerDbm.toFixed(2) : '',
          o.txPowerDbm !== null ? o.txPowerDbm.toFixed(2) : '',
          Math.round(o.distanceKm * 1000),
          o.rxMbps.toFixed(1),
          o.txMbps.toFixed(1),
          o.packetLossPct,
          o.crcErrors,
          o.vlanId,
          esc(cust?.fullName || ''),
          esc(cust?.billingStatus || ''),
          esc(o.location),
        ].join(',');
      })
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `OLT_ONUs_${ponFilter}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getTrafficLabel = (onu: OnuDevice) => {
    if (onu.status === 'LOS' || onu.status === 'Offline' || onu.status === 'Dying Gasp') {
      return { text: 'Blocked / Down', cls: 'text-rose-400' };
    }
    if (!onu.trafficActive) {
      return { text: 'No Traffic (Idle)', cls: 'text-amber-300' };
    }
    if (onu.packetLossPct > 1 || onu.crcErrors > 5) {
      return { text: `Active (${onu.packetLossPct}% loss)`, cls: 'text-amber-300' };
    }
    return { text: 'Active Flow', cls: 'text-emerald-400' };
  };

  return (
    <div className="space-y-4">
      {/* PON-by-PON Active, Online, Offline & XPON/EPON Summary Grid */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <h2 className="text-sm font-semibold text-white">
              PON বাই PON Active, Online, Offline ও EPON / GPON / XPON তথ্য
            </h2>
            <p className="text-[11px] text-[#9E97C8]">
              প্রতিটি PON পোর্টের Active, Online, Offline অনু এবং EPON, GPON ও XPON সকল বিস্তারিত (কার্ড চাপলে ফিল্টার হবে)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
            <span className="text-emerald-300 font-semibold">
              EPON: {counts.epon}
            </span>
            <span className="text-[#493E94]" aria-hidden="true">·</span>
            <span className="text-cyan-300 font-semibold">
              GPON: {counts.gpon}
            </span>
            <span className="text-[#493E94]" aria-hidden="true">·</span>
            <span className="text-violet-300 font-semibold">
              XPON: {counts.xpon}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {ponBreakdown.map((pon) => {
            const isSelected = ponFilter === pon.ponId;
            return (
              <button
                key={pon.ponId}
                type="button"
                onClick={() => {
                  setPonFilter((prev) => (prev === pon.ponId ? 'All' : pon.ponId));
                  setPage(1);
                }}
                className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-cyan-500/15 border-cyan-400 shadow-lg shadow-cyan-500/10'
                    : 'bg-[#110C2E] border-[#2C2468] hover:border-indigo-400/55'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-bold text-white">{pon.ponId}</span>
                  <span className="font-mono text-xs font-semibold text-cyan-300 tabular-nums">
                    Active: {pon.active} / {pon.total}
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-3 gap-1.5 text-center font-mono text-[11px] tabular-nums">
                  <div className="rounded bg-emerald-500/15 border border-emerald-500/30 py-1">
                    <div className="text-[9.5px] text-emerald-200">Online</div>
                    <div className="font-bold text-emerald-300">{pon.online}</div>
                  </div>
                  <div className="rounded bg-rose-500/15 border border-rose-500/30 py-1">
                    <div className="text-[9.5px] text-rose-200">Offline</div>
                    <div className="font-bold text-rose-400">{pon.offline}</div>
                  </div>
                  <div className="rounded bg-indigo-500/15 border border-indigo-400/30 py-1">
                    <div className="text-[9.5px] text-indigo-200">Active</div>
                    <div className="font-bold text-cyan-300">{pon.active}</div>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums">
                  <div className="flex items-center gap-1.5">
                    <span className="text-emerald-300 font-semibold">EPON: {pon.eponCount}</span>
                    <span className="text-[#564B9E]">·</span>
                    <span className="text-cyan-300 font-semibold">GPON: {pon.gponCount}</span>
                    <span className="text-[#564B9E]">·</span>
                    <span className="text-violet-300 font-semibold">XPON: {pon.xponCount}</span>
                  </div>
                  <span className="text-[#9E97C8]">{pon.onlinePct.toFixed(0)}%</span>
                </div>

                <div className="mt-2 h-1.5 rounded-full bg-[#1C1548] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                    style={{ width: `${Math.min(100, pon.onlinePct)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
            {(
              [
                { id: 'All', label: `All (${counts.all})` },
                { id: 'Active', label: `Active (${counts.active})` },
                { id: 'Online', label: `Online (${counts.online})` },
                { id: 'Offline', label: `Offline (${counts.offline})` },
                { id: 'Alarm', label: `Alarm (${counts.alarm})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[#2A2166] text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="hidden xl:flex items-center gap-3 px-2.5 py-1.5 rounded-lg bg-[#110C2E] border border-[#2B2261] text-[11px] text-[#B5AFDA]">
            <span className="inline-flex items-center gap-1">
              <OnuStatusIcon status="Online" className="w-3.5 h-3.5" />
              <span>Online</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <OnuStatusIcon status="LOS" className="w-3.5 h-3.5" />
              <span>LOS</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <OnuStatusIcon status="Offline" className="w-3.5 h-3.5" />
              <span>Offline</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <OnuStatusIcon status="Dying Gasp" className="w-3.5 h-3.5" />
              <span>Dying Gasp</span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {locationFilter && (
            <button
              type="button"
              onClick={() => {
                setLocationFilter(null);
                setPage(1);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600/85 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Area: {locationFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setGeoViewOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              geoViewOpen
                ? 'bg-cyan-500/25 border-cyan-300 text-white shadow-lg shadow-cyan-500/15'
                : 'bg-[#251E5D] hover:bg-[#31287A] border-[#3E3394] text-cyan-200'
            }`}
            title="Plot ONU clusters on Google Maps & plan technician maintenance routes"
          >
            <MapPin className="w-3.5 h-3.5 text-cyan-300" />
            <span>Geographic View</span>
            {counts.alarm > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-rose-500/30 text-rose-200 font-mono text-[10px]">
                {counts.alarm}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setAttenuationModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/85 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer"
            title="Compare Rx Power vs Distance (D3.js) across ONUs on a PON port"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Rx vs Distance (D3)</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          {!readOnly && onOpenSyncModal && (
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync / Import OLT</span>
            </button>
          )}
          <select
            value={ponFilter}
            onChange={(e) => {
              setPonFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-xs text-white focus:outline-none focus:border-violet-400"
          >
            <option value="All">All 4 PON Ports</option>
            {availablePonIds.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>

          <select
            value={techFilter}
            onChange={(e) => {
              setTechFilter(e.target.value as 'All' | 'XPON' | 'EPON' | 'GPON');
              setPage(1);
            }}
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-xs font-mono text-cyan-200 focus:outline-none focus:border-violet-400"
          >
            <option value="All">All Tech (EPON / GPON / XPON)</option>
            <option value="EPON">EPON ({counts.epon})</option>
            <option value="GPON">GPON ({counts.gpon})</option>
            <option value="XPON">XPON ({counts.xpon})</option>
          </select>

          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-xs font-mono text-cyan-300"
          >
            <option value={25}>25 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
            <option value={0}>All ({filteredOnus.length})</option>
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search ONU MAC, name, SN, area..."
              className="w-60 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#7870A6] focus:outline-none focus:border-violet-400"
            />
          </div>
        </div>
      </div>

      {/* Google Maps Geographic Cluster & Maintenance Route Overlay */}
      {geoViewOpen && (
        <OnuGeographicOverlay
          onus={baseFilteredOnus}
          customers={customers}
          activeLocationFilter={locationFilter}
          onSelectLocationFilter={(area) => {
            setLocationFilter(area);
            setPage(1);
          }}
          onInspectLine={onInspectLine}
          onOpenFiberAudit={onOpenFiberAudit}
          onClose={() => setGeoViewOpen(false)}
        />
      )}

      {/* Bulk Selection Action Bar */}
      {!readOnly && selectedIds.size > 0 && (
        <div className="rounded-xl bg-[#1E1752] border border-cyan-400/50 px-4 py-3 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono font-semibold text-cyan-300">
                {selectedIds.size} ONU Selected
              </span>
              {selectedIds.size < filteredOnus.length && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="text-violet-300 hover:text-white underline cursor-pointer"
                >
                  Select all {filteredOnus.length} filtered ONUs
                </button>
              )}
              <button
                type="button"
                onClick={clearSelection}
                className="text-[#9E97C8] hover:text-white cursor-pointer"
              >
                Clear selection
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Batch VLAN Migration */}
              <div className="flex items-center gap-1.5 bg-[#110C2E] border border-[#342B75] rounded-lg px-2 py-1">
                <Network className="w-3.5 h-3.5 text-cyan-300" />
                <span className="text-[#9E97C8]">VLAN:</span>
                {vlans.length > 0 ? (
                  <select
                    value={targetVlanInput}
                    onChange={(e) => setTargetVlanInput(Number(e.target.value))}
                    className="bg-transparent font-mono text-white focus:outline-none"
                  >
                    {vlans.map((v) => (
                      <option key={v.id} value={v.id} className="bg-[#181242]">
                        {v.id} ({v.name})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="number"
                    min={1}
                    max={4094}
                    value={targetVlanInput}
                    onChange={(e) => setTargetVlanInput(Number(e.target.value))}
                    className="w-16 bg-transparent font-mono text-white focus:outline-none"
                  />
                )}
                <button
                  type="button"
                  onClick={handleBatchMigrateVlan}
                  className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                >
                  Migrate VLAN
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMovePanelOpen((v) => !v);
                  setMoveOverrideCapacity(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                  movePanelOpen
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border-emerald-400/45'
                }`}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Bulk Move (PON / VLAN)</span>
              </button>

              <button
                type="button"
                onClick={() => setRenamePanelOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                  renamePanelOpen
                    ? 'bg-violet-600 text-white border-violet-400'
                    : 'bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border-violet-400/45'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                <span>Rename Pattern</span>
              </button>

              <button
                type="button"
                onClick={() => setReauthorizeModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/50 font-semibold cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Re-authorize Selected ({selectedIds.size})</span>
              </button>

              <button
                type="button"
                onClick={handleBatchReboot}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/45 font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reboot Selected ({selectedIds.size})</span>
              </button>

              {confirmBatchDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleBatchDelete}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Confirm Delete {selectedIds.size} ONUs</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBatchDelete(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#251E5D] text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmBatchDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/45 font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected</span>
                </button>
              )}
            </div>
          </div>

          {renamePanelOpen && (
            <div className="rounded-lg bg-[#110C2E] border border-violet-400/40 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-violet-200 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-violet-300" />
                  <span>Batch Rename Pattern (পোর্ট বা ক্রমিক নম্বর অনুযায়ী একসাথে নাম পরিবর্তন)</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {['{pon}-ONU-{index}', 'PON1-ONU-{index}', 'FTTH-{pon}-{index}', '{pon}-V{vlan}-{index}'].map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setRenamePattern(preset)}
                        className={`px-2 py-0.5 rounded font-mono text-[10.5px] border cursor-pointer ${
                          renamePattern === preset
                            ? 'bg-violet-600/40 border-violet-400 text-white'
                            : 'bg-[#181242] border-[#342B75] text-[#B5AFDA] hover:text-white'
                        }`}
                      >
                        {preset}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-[#9E97C8] mb-1">
                    Naming Pattern
                  </label>
                  <input
                    type="text"
                    value={renamePattern}
                    onChange={(e) => setRenamePattern(e.target.value)}
                    placeholder="{pon}-ONU-{index}"
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 font-mono text-white focus:outline-none focus:border-violet-400"
                  />
                  <div className="flex flex-wrap items-center gap-1 mt-1.5 text-[10px]">
                    <span className="text-[#8D85BA]">Tokens:</span>
                    {['{pon}', '{index}', '{onuIndex}', '{seq}', '{vlan}', '{mac4}'].map((tok) => (
                      <button
                        key={tok}
                        type="button"
                        onClick={() => setRenamePattern((prev) => `${prev}${tok}`)}
                        className="px-1.5 py-0.5 rounded bg-[#1C154B] hover:bg-[#29206B] font-mono text-cyan-300 border border-[#342B75] cursor-pointer"
                      >
                        {tok}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#9E97C8] mb-1">
                    {'{index}'} Order Mode
                  </label>
                  <select
                    value={renameOrderMode}
                    onChange={(e) =>
                      setRenameOrderMode(e.target.value as 'per-pon' | 'sequential' | 'physical')
                    }
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white focus:outline-none focus:border-violet-400"
                  >
                    <option value="per-pon">Per-PON Sequential (1..N)</option>
                    <option value="sequential">Global Sequential (1..N)</option>
                    <option value="physical">Physical Port ONU Index</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#9E97C8] mb-1">Start #</label>
                    <input
                      type="number"
                      min={0}
                      disabled={renameOrderMode === 'physical'}
                      value={renameStartNum}
                      onChange={(e) => setRenameStartNum(Number(e.target.value))}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white disabled:opacity-45 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9E97C8] mb-1">Digits</label>
                    <select
                      value={renamePadDigits}
                      onChange={(e) => setRenamePadDigits(Number(e.target.value) as 1 | 2 | 3)}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2 py-1.5 font-mono text-white focus:outline-none"
                    >
                      <option value={1}>1 (1, 2)</option>
                      <option value={2}>2 (01, 02)</option>
                      <option value={3}>3 (001, 002)</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2 border-t border-[#251E58]">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span className="text-[#9E97C8]">Preview:</span>
                  {renamePreview.slice(0, 3).map((item) => (
                    <span
                      key={item.id}
                      className="px-2 py-0.5 rounded bg-[#181242] border border-[#2D2468] text-slate-300"
                    >
                      <span className="text-[#8D85BA]">{item.oldName}</span>{' '}
                      <span className="text-cyan-400">→</span>{' '}
                      <span className="text-emerald-300 font-semibold">{item.newName}</span>
                    </span>
                  ))}
                  {renamePreview.length > 3 && (
                    <span className="text-[#9E97C8]">+{renamePreview.length - 3} more</span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setRenamePanelOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!renamePattern.trim()}
                    onClick={handleBatchRename}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white font-semibold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Apply Rename ({selectedIds.size} ONUs)</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {movePanelOpen && (
            <div className="rounded-lg bg-[#110C2E] border border-emerald-400/45 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-emerald-200 flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-300" />
                  <span>
                    Bulk Move Selected ONUs ({selectedIds.size}টি) — Target PON Port & VLAN Capacity Validation
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#9E97C8]">
                  Target Limit: {moveCapacityCheck.limitMbps} Mbps
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-[#9E97C8] mb-1">
                    Target PON Port
                  </label>
                  <select
                    value={moveTargetPon}
                    onChange={(e) => {
                      setMoveTargetPon(e.target.value);
                      setMoveOverrideCapacity(false);
                    }}
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white focus:outline-none focus:border-emerald-400"
                  >
                    {availablePonIds.map((pid) => (
                      <option key={pid} value={pid}>
                        {pid}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#9E97C8] mb-1">
                    Target VLAN (Optional)
                  </label>
                  {vlans.length > 0 ? (
                    <select
                      value={moveTargetVlan}
                      onChange={(e) => setMoveTargetVlan(e.target.value)}
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white focus:outline-none focus:border-emerald-400"
                    >
                      <option value="">Keep Existing VLAN</option>
                      {vlans.map((v) => (
                        <option key={v.id} value={String(v.id)}>
                          VLAN {v.id} ({v.name})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="number"
                      min={1}
                      max={4094}
                      value={moveTargetVlan}
                      onChange={(e) => setMoveTargetVlan(e.target.value)}
                      placeholder="Keep Existing VLAN"
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white placeholder:text-[#7870A6]"
                    />
                  )}
                </div>

                {/* Bandwidth Capacity Safety Validation Card */}
                <div
                  className={`sm:col-span-2 rounded-lg border p-2.5 space-y-1.5 ${
                    moveCapacityCheck.isOverCapacity || moveCapacityCheck.portDown
                      ? 'bg-rose-500/12 border-rose-500/50'
                      : moveCapacityCheck.isNearCapacity
                      ? 'bg-amber-500/12 border-amber-400/50'
                      : 'bg-emerald-500/10 border-emerald-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span
                      className={`font-semibold ${
                        moveCapacityCheck.isOverCapacity || moveCapacityCheck.portDown
                          ? 'text-rose-300'
                          : moveCapacityCheck.isNearCapacity
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {moveCapacityCheck.portDown
                        ? `⚠ ${moveTargetPon} Status DOWN — Port Inactive`
                        : moveCapacityCheck.isOverCapacity
                        ? `Capacity Exceeded (+${Math.abs(moveCapacityCheck.remainingHeadroomMbps)} Mbps Over)`
                        : moveCapacityCheck.isNearCapacity
                        ? `Near Limit (${moveCapacityCheck.projectedPct}% utilized)`
                        : `Safe Headroom (${moveCapacityCheck.remainingHeadroomMbps} Mbps free)`}
                    </span>
                    <span className="text-white tabular-nums">
                      {moveCapacityCheck.projectedTotalMbps} / {moveCapacityCheck.limitMbps} Mbps (
                      {moveCapacityCheck.projectedPct}%)
                    </span>
                  </div>

                  <div className="h-2 w-full rounded-full bg-[#0D0924] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        moveCapacityCheck.isOverCapacity
                          ? 'bg-rose-500'
                          : moveCapacityCheck.isNearCapacity
                          ? 'bg-amber-400'
                          : 'bg-emerald-400'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(4, moveCapacityCheck.projectedPct))}%` }}
                    />
                  </div>

                  <div className="text-[10.5px] font-mono text-[#B5AFDA] tabular-nums">
                    Current {moveTargetPon}: {moveCapacityCheck.currentTargetMbps}M · Incoming (
                    {moveCapacityCheck.movingCrossPonCount} ONUs): +{moveCapacityCheck.incomingLiveMbps}M
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#251E58]">
                <div>
                  {(moveCapacityCheck.isOverCapacity || moveCapacityCheck.portDown) && (
                    <label className="inline-flex items-center gap-2 text-[11px] text-rose-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={moveOverrideCapacity}
                        onChange={(e) => setMoveOverrideCapacity(e.target.checked)}
                        className="accent-rose-500"
                      />
                      <span>
                        Override safety check (জেনে-বুঝে {moveTargetPon}-এ ধারণক্ষমতার বেশি লোড পাঠান)
                      </span>
                    </label>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMovePanelOpen(false);
                      setMoveOverrideCapacity(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      (moveCapacityCheck.isOverCapacity || moveCapacityCheck.portDown) &&
                      !moveOverrideCapacity
                    }
                    onClick={handleConfirmBulkMove}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-semibold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      Move {selectedIds.size} ONUs to {moveTargetPon}
                      {moveTargetVlan ? ` (VLAN ${moveTargetVlan})` : ''}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* High-Density ONU Table with Direct MAC Audit & Bulk Selection */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#2D2468] bg-[#140E38] text-[#B5AFDA]">
                {!readOnly && (
                  <th className="py-3 px-3 w-10 text-center">
                    <button
                      type="button"
                      onClick={toggleSelectPage}
                      title={allPageSelected ? 'Deselect page' : 'Select all on this page'}
                      aria-label={allPageSelected ? 'Deselect page' : 'Select all on this page'}
                      className="inline-flex items-center justify-center text-cyan-300 hover:text-white cursor-pointer"
                    >
                      {allPageSelected ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4 text-[#8D85BA]" />
                      )}
                    </button>
                  </th>
                )}
                <th className="py-3 px-4 whitespace-nowrap">PON / ID</th>
                <th className="py-3 px-4 whitespace-nowrap">ONU Name & Location</th>
                <th className="py-3 px-4 whitespace-nowrap">ONU MAC (Click to Audit)</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">RX Optical</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Cable Length</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Down / Up (Mbps)</th>
                <th className="py-3 px-4 whitespace-nowrap">Traffic</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251E58]">
              {filteredOnus.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-[#9E97C8]">
                    No ONUs match the current filter criteria.
                  </td>
                </tr>
              ) : (
                pagedOnus.map((onu) => {
                  const rxWeak = onu.rxPowerDbm !== null && onu.rxPowerDbm < -25;
                  const traffic = getTrafficLabel(onu);
                  const isChecked = selectedIds.has(onu.id);
                  const linkedCust = customerByOnuId.get(onu.id);
                  return (
                    <tr
                      key={onu.id}
                      onClick={() => openInspector(onu)}
                      className={`transition-colors cursor-pointer ${
                        isChecked ? 'bg-cyan-500/10 hover:bg-cyan-500/15' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      {!readOnly && (
                        <td
                          className="py-2.5 px-3 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectOne(onu.id)}
                            aria-label={`Select ${onu.name}`}
                            className="w-4 h-4 rounded accent-cyan-500 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="py-2.5 px-4 font-mono text-cyan-300 whitespace-nowrap tabular-nums">
                        <div>
                          {onu.ponPortId} / {onu.onuIndex} · <span className="text-[#9E97C8]">V{onu.vlanId}</span>
                        </div>
                        {(() => {
                          const tech = resolveOnuPonTechnology(onu);
                          return (
                            <span
                              className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-semibold border ${getPonTechBadgeClass(
                                tech
                              )}`}
                            >
                              {tech}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-1.5 font-medium text-white">
                          <OnuStatusIcon status={onu.status} className="w-4 h-4" />
                          <span>{onu.name}</span>
                        </div>
                        <div className="text-[11px] text-[#8D85BA] pl-5.5">
                          {onu.location} · {onu.model}
                          {onu.temperatureC !== null ? ` · ${onu.temperatureC}°C` : ''}
                        </div>
                        {linkedCust && (
                          <div className="text-[10.5px] font-mono text-emerald-300 pl-5.5 mt-0.5 truncate max-w-[320px]">
                            #{linkedCust.customerCode} · {linkedCust.fullName} · {linkedCust.phone || '—'} ·{' '}
                            <span className="text-violet-200">{linkedCust.packageName}</span>
                          </div>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-4 font-mono whitespace-nowrap tabular-nums"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => (onInspectLine ? onInspectLine(onu) : onOpenFiberAudit(onu.id))}
                          title="MAC চাপুন: Length, Power, Ping, Down/Up, TJ Power, Fiber ও Splitter সমস্যা দেখুন"
                          className="text-left text-cyan-300 hover:text-cyan-200 hover:underline font-semibold cursor-pointer"
                        >
                          {onu.mac}
                        </button>
                        {onu.clientMacs && onu.clientMacs.length > 0 && (
                          <div className="text-[10px] text-emerald-300">
                            Router MAC: {onu.clientMacs[0]}
                          </div>
                        )}
                        <div className="text-[10.5px] text-[#827AB0]">{onu.sn}</div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div
                          className={`inline-flex items-center gap-1.5 font-medium ${
                            onu.status === 'Online'
                              ? 'text-emerald-400'
                              : onu.status === 'LOS'
                              ? 'text-rose-400'
                              : onu.status === 'Dying Gasp'
                              ? 'text-amber-300'
                              : 'text-slate-400'
                          }`}
                        >
                          <OnuStatusIcon status={onu.status} className="w-3.5 h-3.5" />
                          <span>{onu.status}</span>
                        </div>
                        <div className="text-[10px] font-mono text-[#9E97C8]">
                          {onu.status !== 'Online' && onu.offlineReason
                            ? onu.offlineReason
                            : onu.uptime}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono whitespace-nowrap tabular-nums ${
                          onu.rxPowerDbm === null
                            ? 'text-[#736BA0]'
                            : rxWeak
                            ? 'text-rose-400 font-semibold'
                            : 'text-emerald-300'
                        }`}
                      >
                        {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : '--'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-[#C4BEE8] whitespace-nowrap tabular-nums">
                        <span className="text-white font-semibold">
                          {Math.round(onu.distanceKm * 1000).toLocaleString()} m
                        </span>{' '}
                        <span className="text-[10.5px] text-[#8D85BA]">
                          ({onu.distanceKm.toFixed(2)} km)
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono whitespace-nowrap tabular-nums">
                        <span className="inline-flex items-center gap-0.5 text-violet-300">
                          <ArrowDown className="w-3 h-3" />
                          {onu.rxMbps.toFixed(1)}
                        </span>
                        <span className="text-[#6F669E] mx-1">/</span>
                        <span className="inline-flex items-center gap-0.5 text-cyan-300">
                          <ArrowUp className="w-3 h-3" />
                          {onu.txMbps.toFixed(1)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className={`font-medium ${traffic.cls}`}>{traffic.text}</span>
                      </td>
                      <td
                        className="py-2.5 px-4 text-right whitespace-nowrap space-x-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {linkedCust && (
                          <button
                            type="button"
                            onClick={() =>
                              setRemoteRouterTarget({ customer: linkedCust, onu })
                            }
                            title="Remote Router Login & Setup (দূর থেকে কাস্টমারের রাউটারে লগইন ও সেট-আপ)"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 cursor-pointer"
                          >
                            <Router className="w-3 h-3" />
                            <span>Router</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenFiberAudit(onu.id)}
                          title="Audit Optical Power, Length, Traffic & Loss for this MAC"
                          className="px-2 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 cursor-pointer"
                        >
                          Audit MAC
                        </button>
                        <button
                          type="button"
                          onClick={() => openInspector(onu)}
                          className="text-violet-300 hover:text-white cursor-pointer"
                        >
                          {readOnly ? 'Inspect' : 'Manage'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-[#251E58] text-xs text-[#9E97C8]">
          <div className="font-mono tabular-nums">
            Showing {filteredOnus.length === 0 ? 0 : (safePage - 1) * effectivePageSize + 1}–
            {Math.min(safePage * effectivePageSize, filteredOnus.length)} of{' '}
            <span className="text-white font-semibold">{filteredOnus.length}</span> ONUs
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded bg-[#231C5A] hover:bg-[#31287A] disabled:opacity-40 text-white cursor-pointer"
            >
              Prev
            </button>
            <span className="px-2 font-mono text-white tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded bg-[#231C5A] hover:bg-[#31287A] disabled:opacity-40 text-white cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* ONU Detail & Diagnostics Modal */}
      {selectedOnu && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-xl bg-[#181242] border border-[#332A73] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#2B2363]">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <OnuStatusIcon status={selectedOnu.status} className="w-4 h-4" />
                  <h3 className="text-base font-semibold text-white">
                    {selectedOnu.name} · {selectedOnu.model}
                  </h3>
                  {(() => {
                    const modalTech = resolveOnuPonTechnology(selectedOnu);
                    return (
                      <span
                        className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-semibold border ${getPonTechBadgeClass(
                          modalTech
                        )}`}
                      >
                        {modalTech}
                      </span>
                    );
                  })()}
                </div>
                <p className="text-xs font-mono text-[#9E97C8] tabular-nums mt-0.5">
                  {selectedOnu.ponPortId}/ONU {selectedOnu.onuIndex} · MAC {selectedOnu.mac} · IP{' '}
                  {selectedOnu.ip}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOnu(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Optical & Hardware Telemetry */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                  <div className="text-[#9E97C8]">ONU RX / TX Power</div>
                  <div className="text-sm font-mono font-semibold text-emerald-300 tabular-nums mt-1">
                    {selectedOnu.rxPowerDbm !== null ? `${selectedOnu.rxPowerDbm} dBm` : 'LOS'}{' '}
                    <span className="text-[11px] text-cyan-300">
                      / {selectedOnu.txPowerDbm !== null ? `${selectedOnu.txPowerDbm}` : '--'}
                    </span>
                  </div>
                </div>
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                  <div className="text-[#9E97C8]">Optical Cable Length</div>
                  <div className="text-sm font-mono font-semibold text-white tabular-nums mt-1">
                    {Math.round(selectedOnu.distanceKm * 1000).toLocaleString()} m{' '}
                    <span className="text-xs font-normal text-[#9E97C8]">
                      ({selectedOnu.distanceKm} km)
                    </span>
                  </div>
                </div>
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                  <div className="text-[#9E97C8]">Down / Upload Live</div>
                  <div className="text-sm font-mono font-semibold text-violet-300 tabular-nums mt-1">
                    {selectedOnu.rxMbps.toFixed(1)}↓ / {selectedOnu.txMbps.toFixed(1)}↑ Mbps
                  </div>
                </div>
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-3">
                  <div className="text-[#9E97C8]">Loss / CRC Errors</div>
                  <div
                    className={`text-sm font-mono font-semibold tabular-nums mt-1 ${
                      selectedOnu.crcErrors > 5 || selectedOnu.packetLossPct > 1
                        ? 'text-rose-400'
                        : 'text-emerald-300'
                    }`}
                  >
                    {selectedOnu.packetLossPct}% · {selectedOnu.crcErrors} CRC
                  </div>
                </div>
              </div>

              {/* DDM & Registration Telemetry */}
              <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3.5 py-2.5 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[#C4BEE8]">
                    Splitter: <span className="font-mono text-white">{selectedOnu.splitterRatio}</span>{' '}
                    · TJ Joints: <span className="font-mono text-white">{selectedOnu.tjCount}</span> ·
                    Uptime: <span className="font-mono text-white">{selectedOnu.uptime}</span>
                  </div>
                  <div className={`font-semibold ${getTrafficLabel(selectedOnu).cls}`}>
                    Traffic: {getTrafficLabel(selectedOnu).text}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#9E97C8] tabular-nums">
                  <span>
                    Temp:{' '}
                    <strong className="text-white">
                      {selectedOnu.temperatureC !== null ? `${selectedOnu.temperatureC}°C` : '--'}
                    </strong>
                  </span>
                  {selectedOnu.voltageV !== null && selectedOnu.voltageV !== undefined && (
                    <span>
                      Voltage: <strong className="text-white">{selectedOnu.voltageV} V</strong>
                    </span>
                  )}
                  {selectedOnu.biasMa !== null && selectedOnu.biasMa !== undefined && (
                    <span>
                      Bias: <strong className="text-white">{selectedOnu.biasMa} mA</strong>
                    </span>
                  )}
                  {selectedOnu.offlineReason && (
                    <span className="text-amber-300">
                      Offline Reason: <strong>{selectedOnu.offlineReason}</strong>
                    </span>
                  )}
                  {selectedOnu.lastOnlineTime && (
                    <span>Last On: {selectedOnu.lastOnlineTime}</span>
                  )}
                  {selectedOnu.lastOfflineTime && (
                    <span>Last Off: {selectedOnu.lastOfflineTime}</span>
                  )}
                </div>
              </div>

              {/* LAN Ports */}
              <div>
                <div className="text-xs text-[#B5AFDA] mb-2">ONU Ethernet UNI Ports</div>
                <div className="flex flex-wrap gap-2">
                  {selectedOnu.lanPorts.map((lp) => (
                    <div
                      key={lp.port}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-mono tabular-nums ${
                        lp.link === 'Up'
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                          : 'bg-[#110C2E] border-[#28205C] text-[#8D85BA]'
                      }`}
                    >
                      ETH{lp.port}: {lp.link} {lp.speed !== '-' ? `(${lp.speed})` : ''}
                    </div>
                  ))}
                </div>
              </div>

              {/* Edit Name & Bandwidth Rate Limits */}
              <form
                onSubmit={(e) => {
                  if (readOnly) {
                    e.preventDefault();
                    return;
                  }
                  handleSaveOnuConfig(e);
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
              >
                <div>
                  <label className="block text-[#9E97C8] mb-1">ONU Label</label>
                  <input
                    type="text"
                    readOnly={readOnly}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white read-only:opacity-75"
                  />
                </div>
                <div>
                  <label className="block text-[#9E97C8] mb-1">Download Limit (Mbps)</label>
                  <input
                    type="number"
                    min={1}
                    readOnly={readOnly}
                    value={editDownLimit}
                    onChange={(e) => setEditDownLimit(Number(e.target.value))}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white read-only:opacity-75"
                  />
                </div>
                <div>
                  <label className="block text-[#9E97C8] mb-1">Upload Limit (Mbps)</label>
                  <input
                    type="number"
                    min={1}
                    readOnly={readOnly}
                    value={editUpLimit}
                    onChange={(e) => setEditUpLimit(Number(e.target.value))}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white read-only:opacity-75"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[#9E97C8] mb-1">
                    Customer Web / Billing Portal Link
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly={readOnly}
                      value={editWebUrl}
                      onChange={(e) => setEditWebUrl(e.target.value)}
                      placeholder="https://admin.bhola.net/index3.jsp"
                      className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white read-only:opacity-75"
                    />
                    {editWebUrl.trim() && (
                      <a
                        href={
                          /^https?:\/\//i.test(editWebUrl.trim())
                            ? editWebUrl.trim()
                            : `https://${editWebUrl.trim()}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white font-semibold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open</span>
                      </a>
                    )}
                  </div>
                </div>
                <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePingOnu}
                      className="px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
                    >
                      Ping Diagnostic
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenFiberAudit(selectedOnu.id);
                        setSelectedOnu(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/40 cursor-pointer"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>ONU MAC Path & Loss Audit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const linked = customerByOnuId.get(selectedOnu.id);
                        const fallbackCust: CustomerProfile = linked || {
                          id: `temp-${selectedOnu.id}`,
                          customerCode: `${selectedOnu.ponPortId}/#${selectedOnu.onuIndex}`,
                          fullName: selectedOnu.name,
                          phone: 'N/A',
                          address: selectedOnu.location,
                          areaZone: selectedOnu.location,
                          packageName: `${selectedOnu.downLimitMbps || 40} Mbps Line`,
                          monthlyFeeBdt: 0,
                          billingStatus: selectedOnu.status === 'Online' ? 'Active' : 'Suspended',
                          portalUrl: selectedOnu.customerWebUrl || '',
                          linkedOnuId: selectedOnu.id,
                          sessionIp: selectedOnu.ip || undefined,
                          installationDate: new Date().toISOString().slice(0, 10),
                        };
                        setRemoteRouterTarget({ customer: fallbackCust, onu: selectedOnu });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 cursor-pointer"
                    >
                      <Router className="w-3.5 h-3.5" />
                      <span>Remote Router Login</span>
                    </button>
                    {!readOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onRebootOnu(selectedOnu.id);
                            setSelectedOnu(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Reboot</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteOnu(selectedOnu.id);
                            setSelectedOnu(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>De-register</span>
                        </button>
                      </>
                    )}
                  </div>

                  {!readOnly && (
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                    >
                      Save ONU
                    </button>
                  )}
                </div>
              </form>

              {pingResult && (
                <div className="rounded-lg bg-[#0D0926] border border-[#2B2261] px-3 py-2 font-mono text-xs text-emerald-300">
                  {pingResult}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* D3.js Rx Power vs Distance Attenuation Chart Modal */}
      {attenuationModalOpen && (
        <PonAttenuationChartModal
          onus={onus}
          ponPorts={ponPorts}
          initialPonId={ponFilter !== 'All' ? ponFilter : undefined}
          thresholds={thresholds}
          onInspectLine={onInspectLine}
          onOpenFiberAudit={onOpenFiberAudit}
          onClose={() => setAttenuationModalOpen(false)}
        />
      )}

      {/* Bulk ONU Re-Authorization & Provisioning Queue Modal */}
      {reauthorizeModalOpen && selectedOnusList.length > 0 && (
        <BulkReauthorizeModal
          onus={selectedOnusList}
          oltPortalUrl={oltPortalUrl}
          onRecordResult={onReauthorizeOnuResult}
          onBatchComplete={onReauthorizeBatchComplete}
          onClose={() => setReauthorizeModalOpen(false)}
        />
      )}

      {/* Remote Customer Router Login & Setup Modal */}
      {remoteRouterTarget && (
        <RemoteRouterSetupModal
          customer={
            customers.find((c) => c.id === remoteRouterTarget.customer.id) ||
            remoteRouterTarget.customer
          }
          linkedOnu={remoteRouterTarget.onu}
          readOnly={readOnly}
          onSaveRouterConfig={(customerId: string, config: CustomerRouterConfig) => {
            if (!customerId.startsWith('temp-')) {
              onUpdateCustomer?.(customerId, { remoteRouter: config });
            }
          }}
          onClose={() => setRemoteRouterTarget(null)}
        />
      )}
    </div>
  );
});

