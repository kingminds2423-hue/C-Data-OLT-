import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Camera,
  CheckCircle2,
  CheckSquare,
  History,
  Layers,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Square,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { BatchFiberAuditPanel } from './BatchFiberAuditPanel';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { OltPort, OnuDevice } from '../types/olt';
import { analyzeLineOpticalPath, SPLITTER_LOSS_DB } from '../utils/opticalPath';

interface OpticalFiberAuditProps {
  onus: OnuDevice[];
  ponPorts: OltPort[];
  preselectedOnuId?: string | null;
}

interface ChecklistItem {
  id: number;
  task: string;
  checked: boolean;
}

const DEFAULT_CHECKLIST: ChecklistItem[] = [
  {
    id: 1,
    task: 'ফাইবার কোর কালার কোড (Blue, Orange, Green, Brown) সঠিক আছে কি না',
    checked: true,
  },
  {
    id: 2,
    task: 'TJ (Termination Joint) বক্সে ওয়াটারপ্রুফ সিলিং ও হিট-স্লিভ ঠিক আছে কি না',
    checked: false,
  },
  {
    id: 3,
    task: 'ফাইবার বেন্ডিং রেডিয়াস (ন্যূনতম ৩০ মিমি) বজায় রাখা হয়েছে কি না',
    checked: false,
  },
  {
    id: 4,
    task: 'OTDR বা VFL (Visual Fault Locator) দিয়ে লিকেজ টেস্ট করা হয়েছে কি না',
    checked: false,
  },
  {
    id: 5,
    task: 'প্যাচ কর্ড (SC/UPC বা SC/APC) অ্যালকোহল সোয়াব দিয়ে পরিষ্কার করা হয়েছে কি না',
    checked: true,
  },
];

const SPLITTER_LOSS_MAP: Record<string, number> = SPLITTER_LOSS_DB;
const INSTALL_SNAPSHOTS_STORAGE_KEY = 'olt_onu_install_snapshots_v1';

interface InstallBaselineSnapshot {
  onuId: string;
  mac: string;
  capturedAt: string;
  isVerified: boolean;
  rxPowerDbm: number;
  txPowerDbm: number;
  oltRxPowerDbm: number | null;
  oltTxDbm: number;
  distanceMeters: number;
  splitterRatio: string;
  tjCount: number;
  connectorCount: number;
  expectedRxDbm: number;
}

function loadInstallSnapshots(): Record<string, InstallBaselineSnapshot> {
  try {
    const raw = localStorage.getItem(INSTALL_SNAPSHOTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, InstallBaselineSnapshot>;
  } catch {
    return {};
  }
}

function persistInstallSnapshots(map: Record<string, InstallBaselineSnapshot>): void {
  try {
    localStorage.setItem(INSTALL_SNAPSHOTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function formatSnapshotTimestamp(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return new Date(t).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const OpticalFiberAudit: React.FC<OpticalFiberAuditProps> = ({
  onus,
  ponPorts,
  preselectedOnuId,
}) => {
  const [auditMode, setAuditMode] = useState<'single' | 'batch'>('single');
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [compareView, setCompareView] = useState<'side-by-side' | 'current' | 'snapshot'>('side-by-side');
  const [savedSnapshots, setSavedSnapshots] = useState<Record<string, InstallBaselineSnapshot>>(() =>
    loadInstallSnapshots()
  );
  const [editingBaselineRx, setEditingBaselineRx] = useState<boolean>(false);
  const [baselineRxDraft, setBaselineRxDraft] = useState<string>('');
  const [snapshotSavedNotice, setSnapshotSavedNotice] = useState<boolean>(false);
  const initialOnu = useMemo(
    () => (preselectedOnuId ? onus.find((o) => o.id === preselectedOnuId) : undefined) || onus[0] || null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const initialPon = initialOnu
    ? ponPorts.find((p) => p.id === initialOnu.ponPortId)
    : undefined;

  const [selectedOnuId, setSelectedOnuId] = useState<string>(initialOnu?.id || '');
  const [macSearch, setMacSearch] = useState<string>('');
  const [oltTxPower, setOltTxPower] = useState<number>(initialPon?.txPowerDbm ?? 5.2);
  const [distanceMeters, setDistanceMeters] = useState<number>(
    initialOnu ? Math.round(initialOnu.distanceKm * 1000) : 840
  );
  const [wavelength, setWavelength] = useState<'1490' | '1310' | '1550'>('1490');
  const [splitterRatio, setSplitterRatio] = useState<string>(initialOnu?.splitterRatio || '1:8');
  const [spliceCount, setSpliceCount] = useState<number>(initialOnu?.tjCount ?? 2);
  const [connectorCount, setConnectorCount] = useState<number>(2);
  const [actualOnuRx, setActualOnuRx] = useState<number>(
    initialOnu ? (initialOnu.rxPowerDbm !== null ? initialOnu.rxPowerDbm : -34.0) : -17.42
  );

  const [checklist, setChecklist] = useState<ChecklistItem[]>(DEFAULT_CHECKLIST);
  const [newTaskText, setNewTaskText] = useState('');

  const applyOnuParameters = (found: OnuDevice) => {
    const pon = ponPorts.find((p) => p.id === found.ponPortId);
    if (pon?.txPowerDbm !== null && pon?.txPowerDbm !== undefined) {
      setOltTxPower(pon.txPowerDbm);
    }
    setDistanceMeters(Math.round(found.distanceKm * 1000));
    setSplitterRatio(found.splitterRatio || '1:8');
    setSpliceCount(found.tjCount ?? 2);
    if (found.rxPowerDbm !== null) {
      setActualOnuRx(found.rxPowerDbm);
    } else {
      setActualOnuRx(-34.0);
    }
  };

  const [manualMode, setManualMode] = useState<boolean>(false);

  useEffect(() => {
    if (preselectedOnuId) {
      const found = onus.find((o) => o.id === preselectedOnuId);
      if (found) {
        setManualMode(false);
        setSelectedOnuId(found.id);
        applyOnuParameters(found);
        return;
      }
    }
    if (onus.length === 0) {
      if (selectedOnuId !== '') setSelectedOnuId('');
      return;
    }
    if (!manualMode) {
      const target = onus.find((o) => o.id === selectedOnuId) || onus[0];
      if (target) {
        if (target.id !== selectedOnuId) {
          setSelectedOnuId(target.id);
        }
        applyOnuParameters(target);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedOnuId, onus, ponPorts]);

  const handleImportOnu = (onuId: string) => {
    if (!onuId) {
      setManualMode(true);
      setSelectedOnuId('');
      return;
    }
    setManualMode(false);
    setSelectedOnuId(onuId);
    const found = onus.find((o) => o.id === onuId);
    if (!found) return;
    applyOnuParameters(found);
  };

  const handleMacSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = macSearch.trim().toLowerCase();
    if (!q) return;
    const match = onus.find(
      (o) =>
        o.mac.toLowerCase().includes(q) ||
        o.name.toLowerCase().includes(q) ||
        o.sn.toLowerCase().includes(q)
    );
    if (match) {
      handleImportOnu(match.id);
    }
  };

  const filteredMacMatches = useMemo(() => {
    const q = macSearch.trim().toLowerCase();
    if (!q) return onus;
    return onus.filter(
      (o) =>
        o.mac.toLowerCase().includes(q) ||
        o.name.toLowerCase().includes(q) ||
        o.sn.toLowerCase().includes(q) ||
        o.ponPortId.toLowerCase().includes(q)
    );
  }, [onus, macSearch]);

  const toggleCheck = (id: number) => {
    setChecklist((prev) =>
      prev.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item))
    );
  };

  const handleAddChecklistItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    setChecklist((prev) => [
      ...prev,
      { id: Date.now(), task: trimmed, checked: false },
    ]);
    setNewTaskText('');
  };

  // Industry Standard ITU-T G.652D Loss Calculations
  const distanceKm = Math.max(0, distanceMeters) / 1000;
  const attenuationPerKm = wavelength === '1310' ? 0.35 : wavelength === '1490' ? 0.25 : 0.2;
  const fiberLoss = +(distanceKm * attenuationPerKm).toFixed(2);
  const splitterLoss = SPLITTER_LOSS_MAP[splitterRatio] ?? 0;
  const spliceLoss = +(Math.max(0, spliceCount) * 0.1).toFixed(2);
  const connectorLoss = +(Math.max(0, connectorCount) * 0.3).toFixed(2);

  const totalExpectedLoss = +(fiberLoss + splitterLoss + spliceLoss + connectorLoss).toFixed(2);
  const expectedRxPower = +(oltTxPower - totalExpectedLoss).toFixed(2);
  const extraLoss = +(expectedRxPower - actualOnuRx).toFixed(2);
  const actualTotalLoss = +(oltTxPower - actualOnuRx).toFixed(2);

  const selectedOnu = useMemo(
    () => onus.find((o) => o.id === selectedOnuId) || null,
    [onus, selectedOnuId]
  );

  const selectedPonPort = useMemo(
    () => (selectedOnu ? ponPorts.find((p) => p.id === selectedOnu.ponPortId) || null : null),
    [selectedOnu, ponPorts]
  );

  const activeSnapshotKey = selectedOnu ? selectedOnu.id : 'manual-target';

  const installSnapshot: InstallBaselineSnapshot = useMemo(() => {
    const existing =
      savedSnapshots[activeSnapshotKey] ||
      (selectedOnu?.mac
        ? Object.values(savedSnapshots).find((s) => s.mac === selectedOnu.mac)
        : undefined);
    if (existing) {
      return existing;
    }

    const identity = selectedOnu ? `${selectedOnu.id}-${selectedOnu.mac}` : 'manual-target';
    let seed = 31;
    for (let i = 0; i < identity.length; i++) {
      seed = (seed * 33 + identity.charCodeAt(i)) % 1000;
    }
    const spliceVarianceDb = +((seed % 40) / 100 - 0.15).toFixed(2);
    const budgetBasedRx = +(expectedRxPower - Math.max(0.15, 0.35 + spliceVarianceDb)).toFixed(2);
    // Keep healthy installations slightly stronger or equal to current clean power
    const derivedInstallRx =
      actualOnuRx > -26.5 && actualOnuRx > budgetBasedRx
        ? +(actualOnuRx + 0.18).toFixed(2)
        : Math.max(-23.8, Math.min(-12.5, budgetBasedRx));
    const daysAgo = 18 + (seed % 75);
    const capturedDate = new Date(Date.now() - daysAgo * 86400_000);
    const baseTx = selectedOnu?.txPowerDbm ?? 2.35;
    const baseOltRx =
      selectedOnu?.oltRxPowerDbm !== null && selectedOnu?.oltRxPowerDbm !== undefined
        ? +(selectedOnu.oltRxPowerDbm + Math.max(0, derivedInstallRx - actualOnuRx) * 0.85).toFixed(2)
        : +(derivedInstallRx - 1.4).toFixed(2);

    return {
      onuId: activeSnapshotKey,
      mac: selectedOnu?.mac || 'MANUAL-TARGET',
      capturedAt: capturedDate.toISOString(),
      isVerified: false,
      rxPowerDbm: derivedInstallRx,
      txPowerDbm: +Math.max(0.5, Math.min(4.8, baseTx)).toFixed(2),
      oltRxPowerDbm: baseOltRx,
      oltTxDbm: oltTxPower,
      distanceMeters,
      splitterRatio,
      tjCount: spliceCount,
      connectorCount,
      expectedRxDbm: expectedRxPower,
    };
  }, [
    savedSnapshots,
    activeSnapshotKey,
    selectedOnu,
    expectedRxPower,
    actualOnuRx,
    oltTxPower,
    distanceMeters,
    splitterRatio,
    spliceCount,
    connectorCount,
  ]);

  const comparisonMetrics = useMemo(() => {
    const rxDegradationDb = +(installSnapshot.rxPowerDbm - actualOnuRx).toFixed(2);
    const rxDeltaDb = +(actualOnuRx - installSnapshot.rxPowerDbm).toFixed(2);
    const currentPathLossDb = +(oltTxPower - actualOnuRx).toFixed(2);
    const installPathLossDb = +(installSnapshot.oltTxDbm - installSnapshot.rxPowerDbm).toFixed(2);
    const pathLossDeltaDb = +(currentPathLossDb - installPathLossDb).toFixed(2);
    const currentTx = selectedOnu?.txPowerDbm ?? 2.1;
    const txDeltaDb = +(currentTx - installSnapshot.txPowerDbm).toFixed(2);
    const currentOltRx = selectedOnu?.oltRxPowerDbm ?? null;
    const oltRxDeltaDb =
      currentOltRx !== null && installSnapshot.oltRxPowerDbm !== null
        ? +(currentOltRx - installSnapshot.oltRxPowerDbm).toFixed(2)
        : null;
    const distanceDeltaM = distanceMeters - installSnapshot.distanceMeters;
    const tjDelta = spliceCount - installSnapshot.tjCount;

    const severity: 'critical' | 'moderate' | 'stable' =
      rxDegradationDb >= 3.0 || actualOnuRx < -27
        ? 'critical'
        : rxDegradationDb >= 1.5
        ? 'moderate'
        : 'stable';

    return {
      rxDegradationDb,
      rxDeltaDb,
      currentPathLossDb,
      installPathLossDb,
      pathLossDeltaDb,
      currentTx,
      txDeltaDb,
      currentOltRx,
      oltRxDeltaDb,
      distanceDeltaM,
      tjDelta,
      severity,
    };
  }, [
    installSnapshot,
    actualOnuRx,
    oltTxPower,
    selectedOnu,
    distanceMeters,
    spliceCount,
  ]);

  const handleCaptureInstallSnapshot = (overrideRx?: number) => {
    const rxVal =
      typeof overrideRx === 'number' && Number.isFinite(overrideRx) ? overrideRx : actualOnuRx;
    const nextSnap: InstallBaselineSnapshot = {
      onuId: activeSnapshotKey,
      mac: selectedOnu?.mac || 'MANUAL-TARGET',
      capturedAt: new Date().toISOString(),
      isVerified: true,
      rxPowerDbm: +rxVal.toFixed(2),
      txPowerDbm: +(selectedOnu?.txPowerDbm ?? 2.2).toFixed(2),
      oltRxPowerDbm:
        selectedOnu?.oltRxPowerDbm !== null && selectedOnu?.oltRxPowerDbm !== undefined
          ? +selectedOnu.oltRxPowerDbm.toFixed(2)
          : +(rxVal - 1.4).toFixed(2),
      oltTxDbm: +oltTxPower.toFixed(2),
      distanceMeters,
      splitterRatio,
      tjCount: spliceCount,
      connectorCount,
      expectedRxDbm: +expectedRxPower.toFixed(2),
    };
    setSavedSnapshots((prev) => {
      const updated = { ...prev, [activeSnapshotKey]: nextSnap };
      persistInstallSnapshots(updated);
      return updated;
    });
    setEditingBaselineRx(false);
    setSnapshotSavedNotice(true);
    window.setTimeout(() => setSnapshotSavedNotice(false), 2400);
  };

  const handleResetInstallSnapshot = () => {
    setSavedSnapshots((prev) => {
      const updated = { ...prev };
      delete updated[activeSnapshotKey];
      persistInstallSnapshots(updated);
      return updated;
    });
    setEditingBaselineRx(false);
  };

  // Segment-by-Segment Loss Pinpointer ("কোথায় কোথায় লস আছে")
  const lossSegments = useMemo(() => {
    const safeExtra = Math.max(0, extraLoss);
    const tjFaultShare = safeExtra > 1.5 ? +(safeExtra * 0.65).toFixed(2) : 0;
    const dropPatchShare = safeExtra > 1.5 ? +(safeExtra - tjFaultShare).toFixed(2) : safeExtra;

    return [
      {
        name: '1. OLT SFP & Feeder Cable',
        detail: `${distanceMeters}m @ ${attenuationPerKm} dB/km`,
        expectedDb: fiberLoss,
        extraDb: 0,
        status: 'normal' as const,
      },
      {
        name: `2. Optical Splitter (${splitterRatio})`,
        detail: splitterRatio === 'None' ? 'Direct P2P Fiber' : `Passive ${splitterRatio} split`,
        expectedDb: splitterLoss,
        extraDb: 0,
        status: 'normal' as const,
      },
      {
        name: `3. TJ Box / Fusion Splices (${spliceCount}x)`,
        detail: `${spliceCount} joints × 0.10 dB standard`,
        expectedDb: spliceLoss,
        extraDb: tjFaultShare,
        status:
          actualOnuRx < -27 || tjFaultShare > 2.0
            ? ('critical' as const)
            : tjFaultShare > 0.8
            ? ('warning' as const)
            : ('normal' as const),
      },
      {
        name: `4. Drop Connectors / Patch Cord (${connectorCount}x)`,
        detail: `${connectorCount} SC/APC-UPC × 0.30 dB`,
        expectedDb: connectorLoss,
        extraDb: dropPatchShare,
        status:
          dropPatchShare > 1.2
            ? ('warning' as const)
            : ('normal' as const),
      },
    ];
  }, [
    distanceMeters,
    attenuationPerKm,
    fiberLoss,
    splitterRatio,
    splitterLoss,
    spliceCount,
    spliceLoss,
    connectorCount,
    connectorLoss,
    extraLoss,
    actualOnuRx,
  ]);

  // 4-Hop Traffic Continuity Auditor ("মাঝখানে ট্রাফিক আছে কিনা")
  const trafficPipeline = useMemo(() => {
    const ponUp = selectedPonPort ? selectedPonPort.status === 'Up' : true;
    const isLos = selectedOnu ? selectedOnu.status === 'LOS' : actualOnuRx < -27;
    const isDyingGasp = selectedOnu?.status === 'Dying Gasp';
    const isOffline = selectedOnu?.status === 'Offline';
    const anyLanUp = selectedOnu
      ? selectedOnu.lanPorts.some((lp) => lp.link === 'Up')
      : true;
    const hasHighLoss = extraLoss > 2.5 || (selectedOnu?.crcErrors ?? 0) > 5;

    const hop1Status = ponUp ? 'ok' : 'fault';
    const hop2Status = isLos && actualOnuRx < -32 ? 'warning' : 'ok';
    const hop3Status = isLos
      ? 'fault'
      : hasHighLoss
      ? 'warning'
      : 'ok';
    const hop4Status =
      isLos || isDyingGasp || isOffline
        ? 'fault'
        : selectedOnu && !selectedOnu.trafficActive
        ? 'idle'
        : 'ok';

    let verdictTitle = 'মাঝখানে ট্রাফিক স্বাভাবিক আছে (End-to-End Traffic Flowing)';
    let verdictTone: 'emerald' | 'amber' | 'rose' = 'emerald';
    let verdictDetail =
      'OLT PON পোর্ট থেকে স্প্লিটার ও TJ হয়ে অনুর MAC পর্যন্ত অপটিক্যাল লিংক এবং ডেটা ট্রাফিক সচল রয়েছে।';

    if (isLos || actualOnuRx < -27) {
      verdictTone = 'rose';
      verdictTitle = 'মাঝপথে ফাইবার বিচ্ছিন্ন / অতিরিক্ত লস — ট্রাফিক বন্ধ (Traffic Blocked)';
      verdictDetail = `অনুর Rx পাওয়ার ${actualOnuRx.toFixed(
        2
      )} dBm (-27 dBm এর নিচে)। TJ জয়েন্ট বা ড্রপ ফাইবারে কাটা/ভাঙন থাকায় OLT থেকে অনুর MAC-এ ট্রাফিক পৌঁছাচ্ছে না।`;
    } else if (isDyingGasp) {
      verdictTone = 'amber';
      verdictTitle = 'গ্রাহকের অনুতে বিদ্যুৎ নেই (Dying Gasp) — ট্রাফিক বন্ধ';
      verdictDetail =
        'OLT থেকে স্প্লিটার ও ড্রপ ফাইবার পর্যন্ত পথ ঠিক ছিল, কিন্তু গ্রাহকের অনু পাওয়ার অফ থাকায় কোনো ট্রাফিক পাস হচ্ছে না।';
    } else if (isOffline) {
      verdictTone = 'rose';
      verdictTitle = 'অনু অফলাইন — মাঝখানে ট্রাফিক পাস হচ্ছে না';
      verdictDetail =
        'OLT রেজিস্ট্রেশনে অনু অফলাইন অবস্থায় আছে। ফাইবার প্যাচ কর্ড অথবা অনু অ্যাডাপ্টার চেক করুন।';
    } else if (selectedOnu && !selectedOnu.trafficActive) {
      verdictTone = 'amber';
      verdictTitle = 'ফাইবার লাইন ও পাওয়ার ঠিক আছে, তবে অনুর LAN-এ ট্রাফিক নেই (0 Mbps)';
      verdictDetail = anyLanUp
        ? 'অনু অনলাইন আছে কিন্তু গ্রাহকের PPPoE সেশন / ইউজার ডেটা চালু নেই।'
        : 'OLT থেকে অনুর MAC পর্যন্ত অপটিক্যাল পাওয়ার স্বাভাবিক, কিন্তু অনুর Ethernet (LAN) পোর্ট Down — গ্রাহকের রাউটার বন্ধ বা LAN ক্যাবল খোলা।';
    } else if (hasHighLoss) {
      verdictTone = 'amber';
      verdictTitle = 'ট্রাফিক চলছে, তবে মাঝখানে অতিরিক্ত লস ও CRC এরর রয়েছে';
      verdictDetail = `অনুতে ${selectedOnu?.rxMbps.toFixed(1) ?? '0'} Mbps ডাউনলোড ও ${
        selectedOnu?.txMbps.toFixed(1) ?? '0'
      } Mbps আপলোড চলছে, কিন্তু ${extraLoss} dB অতিরিক্ত লস এবং ${
        selectedOnu?.crcErrors ?? 0
      } টি CRC এরর থাকায় স্পিড ড্রপ বা প্যাকেট লস (${selectedOnu?.packetLossPct ?? 0}%) হচ্ছে।`;
    } else if (selectedOnu) {
      verdictDetail = `Download ${selectedOnu.rxMbps.toFixed(
        1
      )} Mbps / Upload ${selectedOnu.txMbps.toFixed(1)} Mbps সচল আছে, Packet Loss ${
        selectedOnu.packetLossPct
      }%, CRC ${selectedOnu.crcErrors}।`;
    }

    const hops = [
      {
        title: '1. OLT PON Port',
        sub: selectedPonPort
          ? `${selectedPonPort.label} (${selectedPonPort.slotPort}) · Tx ${oltTxPower} dBm`
          : `OLT Tx ${oltTxPower} dBm`,
        state: hop1Status,
        badge: ponUp ? 'Port Up' : 'Port Down',
      },
      {
        title: '2. Feeder & Splitter',
        sub: `${splitterRatio} Split · -${(fiberLoss + splitterLoss).toFixed(2)} dB`,
        state: hop2Status,
        badge: 'Optical Path OK',
      },
      {
        title: '3. TJ & Drop Fiber',
        sub: `${distanceMeters}m · ${spliceCount} TJ · Extra ${
          extraLoss > 0 ? `-${extraLoss}` : '0.00'
        } dB`,
        state: hop3Status,
        badge:
          hop3Status === 'fault'
            ? 'Fiber Cut / LOS'
            : hop3Status === 'warning'
            ? 'High Loss / CRC'
            : 'Splice Clean',
      },
      {
        title: '4. ONU MAC & LAN',
        sub: selectedOnu
          ? `${selectedOnu.rxMbps.toFixed(1)}↓ / ${selectedOnu.txMbps.toFixed(1)}↑ Mbps`
          : 'Manual Target',
        state: hop4Status,
        badge:
          hop4Status === 'ok'
            ? 'Traffic Active'
            : hop4Status === 'idle'
            ? 'LAN Down / 0 Mbps'
            : selectedOnu?.status || 'Blocked',
      },
    ];

    return { hops, verdictTitle, verdictTone, verdictDetail };
  }, [
    selectedPonPort,
    selectedOnu,
    actualOnuRx,
    extraLoss,
    oltTxPower,
    splitterRatio,
    fiberLoss,
    splitterLoss,
    distanceMeters,
    spliceCount,
  ]);

  const getDiagnosis = () => {
    if (actualOnuRx < -27) {
      return {
        status: 'CRITICAL (LOS Risk)',
        tone: 'rose' as const,
        message: 'সিগন্যাল অত্যন্ত দুর্বল (-27 dBm এর নিচে)। ONU বারবার ডিসকানেক্ট বা LOS হতে পারে।',
        probableCause: 'ফাইবার কোর ভেঙে যাওয়া, অতিরিক্ত বাঁক (Macro-bend) অথবা TJ বক্সে পানি ঢোকা।',
      };
    }
    if (extraLoss > 3.0) {
      return {
        status: 'HIGH LOSS DETECTED',
        tone: 'amber' as const,
        message: `হিসাবের চেয়ে ${extraLoss} dB বেশি লস হচ্ছে!`,
        probableCause: `${spliceCount}টি TJ জয়েন্টের কোনোটিতে দুর্বল ফিউশন (Bad Splice) অথবা কানেক্টরে ধুলা জমেছে।`,
      };
    }
    if (extraLoss > 1.5) {
      return {
        status: 'MODERATE WARNING',
        tone: 'yellow' as const,
        message: `সামান্য অতিরিক্ত লস (${extraLoss} dB) পাওয়া গেছে।`,
        probableCause: 'প্যাচ কর্ড লুজ কানেকশন বা পুরনো স্প্লিটার পোর্ট চেক করুন।',
      };
    }
    return {
      status: 'HEALTHY (OPTIMAL)',
      tone: 'emerald' as const,
      message: 'ফাইবার লাইন ও TJ জয়েন্ট একদম ঠিক আছে।',
      probableCause: 'কোনো ত্রুটি নেই। স্ট্যান্ডার্ড অনুযায়ী পাওয়ার পাওয়া যাচ্ছে।',
    };
  };

  const diagnosis = getDiagnosis();

  // Meter-by-meter breakdown
  const safeDistance = Math.max(0, distanceMeters);
  const stepMeters = safeDistance >= 1000 ? 500 : 200;
  const distanceBreakdown: Array<{ meter: number; loss: number }> = [];
  if (safeDistance > 0) {
    for (let m = stepMeters; m <= safeDistance; m += stepMeters) {
      distanceBreakdown.push({
        meter: m,
        loss: +((m / 1000) * attenuationPerKm).toFixed(2),
      });
    }
  }

  const completedChecks = checklist.filter((c) => c.checked).length;

  // 7-day historical Rx power telemetry derived from selected ONU or manual Rx input
  const rxHistory7Days = useMemo(() => {
    const identityKey = selectedOnu
      ? `${selectedOnu.id}-${selectedOnu.mac}-${selectedOnu.onuIndex}`
      : 'manual-target';
    let seedBase = 17;
    for (let i = 0; i < identityKey.length; i++) {
      seedBase = (seedBase * 31 + identityKey.charCodeAt(i)) % 10000;
    }

    const baseSignal =
      selectedOnu && (selectedOnu.status === 'LOS' || actualOnuRx < -28)
        ? Math.max(-25.5, expectedRxPower - 1.2)
        : actualOnuRx;
    const days: Array<{
      date: string;
      fullDate: string;
      actualRx: number;
      expectedRx: number;
    }> = [];

    const now = new Date();
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(now);
      d.setDate(now.getDate() - offset);
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const label = `${month}-${day}`;
      const fullDate = `${d.getFullYear()}-${month}-${day}`;

      let val: number;
      if (offset === 0) {
        val = actualOnuRx;
      } else if (selectedOnu && selectedOnu.status === 'LOS' && offset <= 2) {
        val = +(baseSignal - (3 - offset) * 2.35).toFixed(2);
      } else if (selectedOnu && selectedOnu.status === 'Dying Gasp' && offset === 1) {
        val = +(baseSignal - 0.65).toFixed(2);
      } else {
        const wave =
          Math.sin((seedBase + offset) * 1.37) * 0.48 +
          Math.cos((seedBase * 0.13 + offset) * 2.1) * 0.28;
        val = +(baseSignal + wave).toFixed(2);
      }

      days.push({
        date: offset === 0 ? 'Today' : label,
        fullDate: offset === 0 ? `Today (${fullDate})` : fullDate,
        actualRx: Math.max(-38, Math.min(-5, val)),
        expectedRx: expectedRxPower,
      });
    }
    return days;
  }, [selectedOnu, actualOnuRx, expectedRxPower]);

  const [liveMode, setLiveMode] = useState<boolean>(false);
  const [wsStatus, setWsStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [liveTelemetry, setLiveTelemetry] = useState<
    Array<{
      date: string;
      fullDate: string;
      actualRx: number;
      expectedRx: number;
    }>
  >([]);

  // Simulated WebSocket stream for real-time optical Rx power updates in Live Mode
  useEffect(() => {
    if (!liveMode) {
      setWsStatus('disconnected');
      return;
    }

    setWsStatus('connecting');
    const formatTime = (d: Date) =>
      d.toTimeString().slice(0, 8);

    const computeSample = (prevVal: number, tickSeed: number): number => {
      const jitterRange = extraLoss > 1.5 || selectedOnu?.status === 'LOS' ? 0.42 : 0.18;
      const drift = (Math.sin(tickSeed * 1.43) * 0.55 + (Math.random() - 0.5) * 0.9) * jitterRange;
      const pulled = prevVal + (actualOnuRx - prevVal) * 0.35 + drift;
      return +Math.max(-38, Math.min(-5, pulled)).toFixed(2);
    };

    const nowMs = Date.now();
    const initialBuffer: Array<{
      date: string;
      fullDate: string;
      actualRx: number;
      expectedRx: number;
    }> = [];
    let runningVal = actualOnuRx;
    for (let i = 9; i >= 0; i--) {
      const sampleDate = new Date(nowMs - i * 1200);
      runningVal = i === 0 ? actualOnuRx : computeSample(runningVal, 10 - i);
      const t = formatTime(sampleDate);
      initialBuffer.push({
        date: t,
        fullDate: `Live WS · ${t}`,
        actualRx: runningVal,
        expectedRx: expectedRxPower,
      });
    }
    setLiveTelemetry(initialBuffer);

    let tick = 11;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const connectTimer = setTimeout(() => {
      setWsStatus('connected');
      intervalId = setInterval(() => {
        tick += 1;
        const ts = formatTime(new Date());
        setLiveTelemetry((prev) => {
          const lastVal = prev.length > 0 ? prev[prev.length - 1].actualRx : actualOnuRx;
          const nextRx = computeSample(lastVal, tick);
          const nextPoint = {
            date: ts,
            fullDate: `Live WS · ${ts}`,
            actualRx: nextRx,
            expectedRx: expectedRxPower,
          };
          const merged = [...prev, nextPoint];
          return merged.length > 20 ? merged.slice(merged.length - 20) : merged;
        });
      }, 1200);
    }, 280);

    return () => {
      clearTimeout(connectTimer);
      if (intervalId) clearInterval(intervalId);
    };
  }, [liveMode, selectedOnuId, selectedOnu?.status, actualOnuRx, expectedRxPower, extraLoss]);

  const activeChartData = liveMode && liveTelemetry.length > 0 ? liveTelemetry : rxHistory7Days;

  const historyStats = useMemo(() => {
    const vals = activeChartData.map((d) => d.actualRx);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((acc, v) => acc + v, 0) / vals.length;
    const delta = +(vals[vals.length - 1] - vals[0]).toFixed(2);
    const latest = vals[vals.length - 1] ?? actualOnuRx;
    return { min, max, avg: +avg.toFixed(2), delta, latest };
  }, [activeChartData, actualOnuRx]);

  // Digital TJ-by-TJ Cascade & Auto-Updating Optical Power Graph
  const [cascadeAutoPulse, setCascadeAutoPulse] = useState(true);
  const [cascadeTick, setCascadeTick] = useState(0);

  useEffect(() => {
    if (!cascadeAutoPulse) return;
    const id = setInterval(() => {
      setCascadeTick((t) => (t + 1) % 10000);
    }, 2500);
    return () => clearInterval(id);
  }, [cascadeAutoPulse]);

  const cascadeAnalysis = useMemo(() => {
    const syntheticOnu: OnuDevice = selectedOnu
      ? {
          ...selectedOnu,
          distanceKm: Math.max(0.05, distanceMeters / 1000),
          rxPowerDbm: actualOnuRx,
          tjCount: Math.max(0, spliceCount),
          splitterRatio,
        }
      : {
          id: 'manual-audit-onu',
          ponPortId: 'PON1',
          onuIndex: 1,
          name: 'Manual Field Audit Target',
          model: 'FD511G-X',
          mac: '00:00:00:00:00:00',
          sn: 'MANUAL-AUDIT',
          ip: '192.168.81.1',
          status: actualOnuRx < -27 ? 'LOS' : 'Online',
          active: actualOnuRx >= -27,
          hasAlarm: actualOnuRx < -27,
          rxPowerDbm: actualOnuRx,
          txPowerDbm: 2.1,
          oltRxPowerDbm: Number((actualOnuRx - 1.5).toFixed(2)),
          distanceKm: Math.max(0.05, distanceMeters / 1000),
          uptime: '0d',
          temperatureC: 42,
          vlanId: 201,
          lineProfile: 'LP-FTTH-100M',
          downLimitMbps: 100,
          upLimitMbps: 50,
          rxMbps: 0,
          txMbps: 0,
          trafficActive: true,
          packetLossPct: 0,
          crcErrors: 0,
          splitterRatio,
          tjCount: Math.max(0, spliceCount),
          lanPorts: [],
          lastSeen: '',
          location: 'Field Audit',
        };
    return analyzeLineOpticalPath(syntheticOnu, selectedPonPort, {
      tjCount: Math.max(0, spliceCount),
      splitterRatio,
      oltTxDbm: oltTxPower,
      distanceMeters,
      actualRxDbm: actualOnuRx,
    });
  }, [selectedOnu, selectedPonPort, distanceMeters, actualOnuRx, spliceCount, splitterRatio, oltTxPower]);

  const liveCascadeGraphPoints = useMemo(() => {
    const jitter = cascadeAutoPulse
      ? Number((Math.sin(cascadeTick * 0.85) * 0.06).toFixed(2))
      : 0;
    return cascadeAnalysis.opticalGraphPoints.map((pt, idx) => ({
      ...pt,
      actualPowerDbm:
        idx === 0
          ? pt.powerDbm
          : Number((pt.powerDbm + jitter * (idx % 2 === 0 ? 1 : -0.5)).toFixed(2)),
      expectedPowerDbm: pt.expectedDbm,
      node: pt.label,
      distanceM: pt.distanceMeters,
      stageLossDb: pt.hopLossDb,
    }));
  }, [cascadeAnalysis.opticalGraphPoints, cascadeAutoPulse, cascadeTick]);

  return (
    <div className="space-y-4">
      {/* Audit Mode Switcher: Single ONU Optical Audit vs. Batch Audit */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
          <button
            type="button"
            onClick={() => setAuditMode('single')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              auditMode === 'single'
                ? 'bg-violet-600 text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Single ONU Audit</span>
          </button>
          <button
            type="button"
            onClick={() => setAuditMode('batch')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              auditMode === 'batch'
                ? 'bg-cyan-600 text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Batch Audit (Multi-ONU Ping / Latency / Signal)</span>
          </button>
        </div>

        <span className="text-[11px] font-mono text-[#9E97C8]">
          {onus.length} Registered ONUs available across 4 PON ports
        </span>
      </div>

      {auditMode === 'batch' ? (
        <BatchFiberAuditPanel
          onus={onus}
          ponPorts={ponPorts}
          onInspectSingleOnu={(onuId) => {
            handleImportOnu(onuId);
            setAuditMode('single');
          }}
        />
      ) : (
        <>
          {/* Top Bar: Direct ONU MAC Lookup & Selector */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-5 py-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-white">
                  ONU MAC Optical Path, Traffic & Loss Auditor
                </h2>
                <p className="text-xs text-[#9E97C8] mt-0.5">
                  অনুর MAC দিয়ে সরাসরি পাওয়ার, ক্যাবল দৈর্ঘ্য (মিটার), আপলোড/ডাউনলোড, মাঝখানের ট্রাফিক ও লস পয়েন্ট অডিট করুন
                </p>
              </div>

          <div className="flex flex-wrap items-center gap-2">
            <form onSubmit={handleMacSearchSubmit} className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={macSearch}
                onChange={(e) => setMacSearch(e.target.value)}
                placeholder="Search MAC (e.g. E0:67:B3:12:01:A4)..."
                className="w-64 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-xs font-mono text-white placeholder:text-[#7870A6] focus:outline-none focus:border-cyan-400"
              />
            </form>

            <select
              id="audit-onu-select"
              value={selectedOnuId}
              onChange={(e) => handleImportOnu(e.target.value)}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-violet-400 max-w-xs"
            >
              <option value="">Manual Input Mode</option>
              {filteredMacMatches.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.mac} · {o.ponPortId}/ONU {o.onuIndex} ({o.name})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setCompareMode((prev) => !prev)}
              aria-pressed={compareMode}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                compareMode
                  ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200'
                  : comparisonMetrics.severity === 'critical'
                  ? 'bg-rose-500/12 border-rose-500/50 text-rose-200 hover:bg-rose-500/20'
                  : comparisonMetrics.severity === 'moderate'
                  ? 'bg-amber-500/12 border-amber-500/50 text-amber-200 hover:bg-amber-500/20'
                  : 'bg-[#110C2E] border-[#342B75] text-slate-200 hover:border-cyan-400/60 hover:text-white'
              }`}
              title="Compare current ONU optical diagnostics against installation baseline snapshot"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>{compareMode ? 'Compare Active' : 'Compare'}</span>
              {comparisonMetrics.severity !== 'stable' && (
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded tabular-nums ${
                    comparisonMetrics.severity === 'critical'
                      ? 'bg-rose-500/30 text-rose-200'
                      : 'bg-amber-500/30 text-amber-200'
                  }`}
                >
                  -{comparisonMetrics.rxDegradationDb.toFixed(1)} dB
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Empty State when 0 ONUs exist and Manual Calculator wasn't explicitly enabled */}
        {!selectedOnu && onus.length === 0 && !manualMode && (
          <div className="rounded-lg bg-[#110C2E] border border-dashed border-[#3B317A] px-4 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="font-semibold text-amber-200">
                কোনো ONU ডেটা পাওয়া যায়নি (০টি ONU) — তাই MAC Audit এখন খালি রয়েছে।
              </div>
              <p className="text-[#9E97C8]">
                আসল তথ্য অডিট করতে প্রথমে উপরে থাকা Sync / Excel বাটনে গিয়ে আপনার OLT বা Excel সিট আপলোড করুন। চাইলে নিচ থেকে ম্যানুয়াল ফিল্ড ক্যালকুলেটর চালু করতে পারেন।
              </p>
            </div>
            <button
              type="button"
              onClick={() => setManualMode(true)}
              className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold whitespace-nowrap cursor-pointer shrink-0"
            >
              Manual Field Calculator চালু করুন
            </button>
          </div>
        )}

        {/* Live ONU MAC Telemetry Strip (switches between Current Diagnostics & Installation Snapshot when toggled) */}
        {selectedOnu && (() => {
          const showingSnapshotOnly = compareMode && compareView === 'snapshot';
          const shownRx = showingSnapshotOnly ? installSnapshot.rxPowerDbm : selectedOnu.rxPowerDbm;
          const shownOltTx = showingSnapshotOnly ? installSnapshot.oltTxDbm : oltTxPower;
          const shownOnuTx = showingSnapshotOnly ? installSnapshot.txPowerDbm : selectedOnu.txPowerDbm;
          const shownDistanceM = showingSnapshotOnly
            ? installSnapshot.distanceMeters
            : Math.round(selectedOnu.distanceKm * 1000);
          const shownTjCount = showingSnapshotOnly ? installSnapshot.tjCount : selectedOnu.tjCount;

          return (
            <div className="space-y-2 pt-2 border-t border-[#28205C]">
              {compareMode && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-[#9E97C8] flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-cyan-400" />
                    {showingSnapshotOnly
                      ? `Viewing Installation Snapshot (${formatSnapshotTimestamp(installSnapshot.capturedAt)})`
                      : 'Viewing Live Current Diagnostics'}
                  </span>
                  <div className="inline-flex items-center rounded-lg bg-[#110C2E] border border-[#342B75] p-0.5">
                    <button
                      type="button"
                      onClick={() => setCompareView('side-by-side')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        compareView === 'side-by-side'
                          ? 'bg-cyan-600 text-white'
                          : 'text-[#9E97C8] hover:text-white'
                      }`}
                    >
                      Side-by-Side
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareView('current')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        compareView === 'current'
                          ? 'bg-violet-600 text-white'
                          : 'text-[#9E97C8] hover:text-white'
                      }`}
                    >
                      Current Diagnostics
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompareView('snapshot')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        compareView === 'snapshot'
                          ? 'bg-indigo-600 text-white'
                          : 'text-[#9E97C8] hover:text-white'
                      }`}
                    >
                      Install Snapshot
                    </button>
                  </div>
                </div>
              )}

              <div
                className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs ${
                  showingSnapshotOnly ? 'ring-1 ring-cyan-500/35 rounded-lg p-1.5 bg-cyan-950/15' : ''
                }`}
              >
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                  <div className="text-[11px] text-[#9E97C8]">
                    {showingSnapshotOnly ? 'Snapshot Target MAC' : 'Target ONU MAC'}
                  </div>
                  <div className="font-mono font-semibold text-cyan-300 tabular-nums mt-0.5 truncate">
                    {selectedOnu.mac}
                  </div>
                  <div className="text-[10.5px] text-[#8D85BA] truncate">
                    {selectedOnu.ponPortId}/ONU {selectedOnu.onuIndex} · {selectedOnu.name}
                  </div>
                </div>

                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                  <div className="text-[11px] text-[#9E97C8]">
                    {showingSnapshotOnly ? 'Install Rx / OLT Tx' : 'ONU Rx / OLT Tx'}
                  </div>
                  <div className="font-mono font-semibold text-white tabular-nums mt-0.5">
                    <span
                      className={
                        shownRx === null || shownRx < -25
                          ? 'text-rose-400'
                          : 'text-emerald-300'
                      }
                    >
                      {shownRx !== null ? `${shownRx.toFixed(2)} dBm` : 'LOS'}
                    </span>{' '}
                    <span className="text-[#8D85BA] text-[11px]">/ +{shownOltTx}</span>
                  </div>
                  <div className="text-[10.5px] text-[#8D85BA]">
                    ONU Tx: {shownOnuTx !== null ? `${shownOnuTx} dBm` : '--'}
                  </div>
                </div>

                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                  <div className="text-[11px] text-[#9E97C8]">Cable Length</div>
                  <div className="font-mono font-semibold text-white tabular-nums mt-0.5">
                    {shownDistanceM.toLocaleString()} m
                  </div>
                  <div className="text-[10.5px] text-[#8D85BA]">
                    {(shownDistanceM / 1000).toFixed(2)} km · {shownTjCount} TJ joints
                  </div>
                </div>

                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                  <div className="text-[11px] text-[#9E97C8]">Download Speed</div>
                  <div className="font-mono font-semibold text-violet-300 tabular-nums mt-0.5 flex items-center gap-1">
                    <ArrowDown className="w-3.5 h-3.5" />
                    {selectedOnu.rxMbps.toFixed(1)} Mbps
                  </div>
                  <div className="text-[10.5px] text-[#8D85BA]">
                    Limit: {selectedOnu.downLimitMbps} Mbps
                  </div>
                </div>

                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                  <div className="text-[11px] text-[#9E97C8]">Upload Speed</div>
                  <div className="font-mono font-semibold text-cyan-300 tabular-nums mt-0.5 flex items-center gap-1">
                    <ArrowUp className="w-3.5 h-3.5" />
                    {selectedOnu.txMbps.toFixed(1)} Mbps
                  </div>
                  <div className="text-[10.5px] text-[#8D85BA]">
                    Limit: {selectedOnu.upLimitMbps} Mbps
                  </div>
                </div>

                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                  <div className="text-[11px] text-[#9E97C8]">
                    {showingSnapshotOnly ? 'Install Path Loss' : 'Link Health / CRC'}
                  </div>
                  {showingSnapshotOnly ? (
                    <>
                      <div className="font-mono font-semibold text-cyan-300 tabular-nums mt-0.5">
                        -{comparisonMetrics.installPathLossDb.toFixed(2)} dB
                      </div>
                      <div className="text-[10.5px] text-[#8D85BA]">
                        Splitter {installSnapshot.splitterRatio}
                      </div>
                    </>
                  ) : (
                    <>
                      <div
                        className={`font-mono font-semibold tabular-nums mt-0.5 ${
                          selectedOnu.status === 'Online' && selectedOnu.crcErrors <= 5
                            ? 'text-emerald-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {selectedOnu.status} · {selectedOnu.packetLossPct}% loss
                      </div>
                      <div className="text-[10.5px] text-[#8D85BA]">
                        CRC Errors: {selectedOnu.crcErrors}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Installation Snapshot vs Current Diagnostics Comparison Panel */}
      {compareMode && (selectedOnu || manualMode) && (
        <div
          className={`rounded-xl bg-[#181242] border p-5 space-y-4 ${
            comparisonMetrics.severity === 'critical'
              ? 'border-rose-500/60'
              : comparisonMetrics.severity === 'moderate'
              ? 'border-amber-500/55'
              : 'border-cyan-500/45'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-cyan-400" />
                  <span>Installation Baseline vs. Current Optical Diagnostics</span>
                </h3>
                <span
                  className={`font-mono text-[10.5px] px-2 py-0.5 rounded border ${
                    installSnapshot.isVerified
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-indigo-500/15 border-indigo-400/40 text-indigo-200'
                  }`}
                >
                  {installSnapshot.isVerified
                    ? `Verified Install Snapshot · ${formatSnapshotTimestamp(installSnapshot.capturedAt)}`
                    : `Estimated Install Baseline · ${formatSnapshotTimestamp(installSnapshot.capturedAt)}`}
                </span>
              </div>
              <p className="text-xs text-[#9E97C8] mt-1">
                ইনস্টলেশনের সময়ের অপটিক্যাল পাওয়ার ও বর্তমান রিডিং পাশাপাশি তুলনা করুন এবং উল্লেখযোগ্য সিগন্যাল ড্রপ (≥ 1.5 dB / ≥ 3.0 dB) শনাক্ত করুন
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!selectedOnu && (
                <div className="inline-flex items-center rounded-lg bg-[#110C2E] border border-[#342B75] p-0.5">
                  <button
                    type="button"
                    onClick={() => setCompareView('side-by-side')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                      compareView === 'side-by-side' ? 'bg-cyan-600 text-white' : 'text-[#9E97C8]'
                    }`}
                  >
                    Side-by-Side
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareView('current')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                      compareView === 'current' ? 'bg-violet-600 text-white' : 'text-[#9E97C8]'
                    }`}
                  >
                    Current
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareView('snapshot')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                      compareView === 'snapshot' ? 'bg-indigo-600 text-white' : 'text-[#9E97C8]'
                    }`}
                  >
                    Install Snapshot
                  </button>
                </div>
              )}

              {editingBaselineRx ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = parseFloat(baselineRxDraft);
                    if (Number.isFinite(parsed)) {
                      handleCaptureInstallSnapshot(Math.max(-38, Math.min(-5, parsed)));
                    }
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="number"
                    step="0.01"
                    min={-38}
                    max={-5}
                    value={baselineRxDraft}
                    onChange={(e) => setBaselineRxDraft(e.target.value)}
                    placeholder="-18.50"
                    className="w-24 rounded-md bg-[#110C2E] border border-cyan-500/60 px-2 py-1 text-xs font-mono text-white tabular-nums focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingBaselineRx(false)}
                    className="px-2 py-1 rounded-md bg-[#110C2E] border border-[#342B75] text-[11px] text-[#9E97C8] cursor-pointer"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setBaselineRxDraft(installSnapshot.rxPowerDbm.toFixed(2));
                      setEditingBaselineRx(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#110C2E] border border-[#342B75] hover:border-cyan-400/60 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 cursor-pointer"
                  >
                    <span>Edit Baseline Rx</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCaptureInstallSnapshot()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{snapshotSavedNotice ? 'Snapshot Saved!' : 'Save Current as Install Snapshot'}</span>
                  </button>
                  {installSnapshot.isVerified && (
                    <button
                      type="button"
                      onClick={handleResetInstallSnapshot}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#110C2E] border border-[#342B75] hover:border-rose-400/50 px-2.5 py-1.5 text-[11px] text-[#B5AFDA] hover:text-white cursor-pointer"
                      title="Revert to estimated installation baseline"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Significant Power Degradation Callout */}
          <div
            className={`rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              comparisonMetrics.severity === 'critical'
                ? 'bg-rose-500/15 border-rose-500/55 text-rose-100'
                : comparisonMetrics.severity === 'moderate'
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-100'
                : 'bg-emerald-500/12 border-emerald-500/40 text-emerald-100'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {comparisonMetrics.severity === 'critical' ? (
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              ) : comparisonMetrics.severity === 'moderate' ? (
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <div className="text-xs font-semibold">
                  {comparisonMetrics.severity === 'critical'
                    ? `Significant Optical Power Degradation Detected (${comparisonMetrics.rxDeltaDb.toFixed(2)} dB since installation)`
                    : comparisonMetrics.severity === 'moderate'
                    ? `Moderate Signal Degradation (${comparisonMetrics.rxDeltaDb.toFixed(2)} dB since installation)`
                    : `Optical Link Within Installation Tolerance (${comparisonMetrics.rxDeltaDb >= 0 ? `+${comparisonMetrics.rxDeltaDb.toFixed(2)}` : comparisonMetrics.rxDeltaDb.toFixed(2)} dB drift)`}
                </div>
                <p className="text-[11.5px] text-slate-200/90">
                  {comparisonMetrics.severity === 'critical'
                    ? 'ইনস্টলেশনের পর থেকে ৩.০ dB-এর বেশি সিগন্যাল কমে গেছে। TJ বক্সে ফিউশন লুজ, ড্রপ ক্যাবলে মাইক্রো-বেন্ড, অথবা কানেক্টরে ধুলা/পানি জমে থাকতে পারে।'
                    : comparisonMetrics.severity === 'moderate'
                    ? 'ইনস্টলেশনের তুলনায় ১.৫–৩.০ dB পাওয়ার ড্রপ হয়েছে। প্যাচ কর্ড পরিষ্কার ও স্প্লিটার পোর্ট চেক করার পরামর্শ দেওয়া হচ্ছে।'
                    : 'ইনস্টলেশনের বেসলাইনের সাথে বর্তমান সিগন্যাল সামঞ্জস্যপূর্ণ রয়েছে — কোনো উল্লেখযোগ্য ক্ষয় পাওয়া যায়নি।'}
                </p>
              </div>
            </div>

            <div className="font-mono text-right shrink-0 tabular-nums">
              <div className="text-[10px] uppercase tracking-wider text-slate-300">Rx Drift (Δ)</div>
              <div
                className={`text-lg font-bold ${
                  comparisonMetrics.severity === 'critical'
                    ? 'text-rose-300'
                    : comparisonMetrics.severity === 'moderate'
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              >
                {comparisonMetrics.rxDeltaDb > 0
                  ? `+${comparisonMetrics.rxDeltaDb.toFixed(2)} dB`
                  : `${comparisonMetrics.rxDeltaDb.toFixed(2)} dB`}
              </div>
            </div>
          </div>

          {/* Comparison Grid / View Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            {[
              {
                label: 'ONU Rx Power',
                installVal: `${installSnapshot.rxPowerDbm.toFixed(2)} dBm`,
                currentVal: `${actualOnuRx.toFixed(2)} dBm`,
                deltaText: `${comparisonMetrics.rxDeltaDb > 0 ? '+' : ''}${comparisonMetrics.rxDeltaDb.toFixed(2)} dB`,
                degraded: comparisonMetrics.severity,
              },
              {
                label: 'Total Path Loss',
                installVal: `-${comparisonMetrics.installPathLossDb.toFixed(2)} dB`,
                currentVal: `-${comparisonMetrics.currentPathLossDb.toFixed(2)} dB`,
                deltaText: `${comparisonMetrics.pathLossDeltaDb > 0 ? `+${comparisonMetrics.pathLossDeltaDb.toFixed(2)}` : comparisonMetrics.pathLossDeltaDb.toFixed(2)} dB loss`,
                degraded:
                  comparisonMetrics.pathLossDeltaDb >= 3.0
                    ? ('critical' as const)
                    : comparisonMetrics.pathLossDeltaDb >= 1.5
                    ? ('moderate' as const)
                    : ('stable' as const),
              },
              {
                label: 'OLT Rx Power',
                installVal:
                  installSnapshot.oltRxPowerDbm !== null
                    ? `${installSnapshot.oltRxPowerDbm.toFixed(2)} dBm`
                    : '--',
                currentVal:
                  comparisonMetrics.currentOltRx !== null
                    ? `${comparisonMetrics.currentOltRx.toFixed(2)} dBm`
                    : '--',
                deltaText:
                  comparisonMetrics.oltRxDeltaDb !== null
                    ? `${comparisonMetrics.oltRxDeltaDb > 0 ? '+' : ''}${comparisonMetrics.oltRxDeltaDb.toFixed(2)} dB`
                    : 'N/A',
                degraded:
                  comparisonMetrics.oltRxDeltaDb !== null && comparisonMetrics.oltRxDeltaDb <= -3.0
                    ? ('critical' as const)
                    : comparisonMetrics.oltRxDeltaDb !== null && comparisonMetrics.oltRxDeltaDb <= -1.5
                    ? ('moderate' as const)
                    : ('stable' as const),
              },
              {
                label: 'ONU Tx Power',
                installVal: `${installSnapshot.txPowerDbm.toFixed(2)} dBm`,
                currentVal: `${comparisonMetrics.currentTx.toFixed(2)} dBm`,
                deltaText: `${comparisonMetrics.txDeltaDb > 0 ? '+' : ''}${comparisonMetrics.txDeltaDb.toFixed(2)} dB`,
                degraded:
                  Math.abs(comparisonMetrics.txDeltaDb) >= 1.5
                    ? ('moderate' as const)
                    : ('stable' as const),
              },
              {
                label: 'Distance & TJ Splices',
                installVal: `${installSnapshot.distanceMeters}m · ${installSnapshot.tjCount} TJ`,
                currentVal: `${distanceMeters}m · ${spliceCount} TJ`,
                deltaText: `${comparisonMetrics.distanceDeltaM >= 0 ? '+' : ''}${comparisonMetrics.distanceDeltaM}m · ${comparisonMetrics.tjDelta >= 0 ? '+' : ''}${comparisonMetrics.tjDelta} TJ`,
                degraded:
                  comparisonMetrics.tjDelta > 0 ? ('moderate' as const) : ('stable' as const),
              },
            ].map((row) => (
              <div
                key={row.label}
                className={`rounded-lg border px-3 py-2.5 space-y-1.5 ${
                  row.degraded === 'critical'
                    ? 'bg-rose-500/10 border-rose-500/50'
                    : row.degraded === 'moderate'
                    ? 'bg-amber-500/10 border-amber-500/45'
                    : 'bg-[#110C2E] border-[#2A2260]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-medium text-[#9E97C8]">{row.label}</span>
                  <span
                    className={`font-mono text-[10.5px] font-semibold tabular-nums ${
                      row.degraded === 'critical'
                        ? 'text-rose-300'
                        : row.degraded === 'moderate'
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {row.deltaText}
                  </span>
                </div>

                {compareView === 'side-by-side' ? (
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#261E56] font-mono tabular-nums">
                    <div>
                      <div className="text-[9.5px] text-[#7F77AE]">At Install</div>
                      <div className="text-xs font-semibold text-cyan-300">{row.installVal}</div>
                    </div>
                    <div>
                      <div className="text-[9.5px] text-[#7F77AE]">Current</div>
                      <div
                        className={`text-xs font-semibold ${
                          row.degraded === 'critical'
                            ? 'text-rose-300'
                            : row.degraded === 'moderate'
                            ? 'text-amber-300'
                            : 'text-white'
                        }`}
                      >
                        {row.currentVal}
                      </div>
                    </div>
                  </div>
                ) : compareView === 'snapshot' ? (
                  <div className="pt-1 border-t border-[#261E56] font-mono tabular-nums">
                    <div className="text-[9.5px] text-cyan-300/80">Installation Snapshot</div>
                    <div className="text-sm font-semibold text-cyan-300">{row.installVal}</div>
                  </div>
                ) : (
                  <div className="pt-1 border-t border-[#261E56] font-mono tabular-nums">
                    <div className="text-[9.5px] text-[#7F77AE]">Current Diagnostics</div>
                    <div
                      className={`text-sm font-semibold ${
                        row.degraded === 'critical'
                          ? 'text-rose-300'
                          : row.degraded === 'moderate'
                          ? 'text-amber-300'
                          : 'text-white'
                      }`}
                    >
                      {row.currentVal}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {(selectedOnu || manualMode) && (
        <>

      {/* 4-Hop Traffic Continuity Auditor ("মাঝখানে ট্রাফিক আছে কিনা") */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">
              End-to-End Traffic Continuity Check (মাঝখানে ট্রাফিক আছে কি না)
            </h3>
            <p className="text-xs text-[#9E97C8]">
              OLT PON পোর্ট → স্প্লিটার → TJ/ড্রপ ফাইবার → অনুর MAC ও LAN পোর্ট পর্যন্ত ধাপে ধাপে সিগন্যাল ও ট্রাফিক পরীক্ষা
            </p>
          </div>
          <span
            className={`text-xs font-semibold ${
              trafficPipeline.verdictTone === 'rose'
                ? 'text-rose-400'
                : trafficPipeline.verdictTone === 'amber'
                ? 'text-amber-300'
                : 'text-emerald-400'
            }`}
          >
            {trafficPipeline.verdictTone === 'emerald'
              ? 'TRAFFIC PASSING'
              : trafficPipeline.verdictTone === 'amber'
              ? 'PARTIAL / IDLE'
              : 'TRAFFIC BLOCKED'}
          </span>
        </div>

        {/* 4-Hop Flow */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {trafficPipeline.hops.map((hop, idx) => {
            const borderCls =
              hop.state === 'fault'
                ? 'border-rose-500/55 bg-rose-500/10'
                : hop.state === 'warning' || hop.state === 'idle'
                ? 'border-amber-500/50 bg-amber-500/10'
                : 'border-emerald-500/40 bg-[#110C2E]';
            const badgeCls =
              hop.state === 'fault'
                ? 'text-rose-300'
                : hop.state === 'warning' || hop.state === 'idle'
                ? 'text-amber-300'
                : 'text-emerald-300';
            return (
              <div key={hop.title} className="relative flex items-center">
                <div className={`w-full rounded-lg border p-3 ${borderCls}`}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">{hop.title}</span>
                    <span className={`font-mono text-[11px] font-semibold ${badgeCls}`}>
                      {hop.badge}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[#B5AFDA] tabular-nums mt-1">
                    {hop.sub}
                  </div>
                </div>
                {idx < 3 && (
                  <ArrowRight className="hidden md:block w-4 h-4 text-[#5E549E] shrink-0 mx-1" />
                )}
              </div>
            );
          })}
        </div>

        <div
          className={`rounded-lg border px-4 py-3 text-xs space-y-1 ${
            trafficPipeline.verdictTone === 'rose'
              ? 'bg-rose-500/10 border-rose-500/40 text-rose-100'
              : trafficPipeline.verdictTone === 'amber'
              ? 'bg-amber-500/10 border-amber-500/40 text-amber-100'
              : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
          }`}
        >
          <div className="font-semibold text-sm">{trafficPipeline.verdictTitle}</div>
          <p className="text-[#DCD7F7] leading-relaxed">{trafficPipeline.verdictDetail}</p>
        </div>
      </div>

      {/* Main 2-Column Audit Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Parameters + Diagnosis + 7d Chart */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5">
            <h3 className="text-sm font-semibold text-indigo-200 mb-4">
              1. Fiber & TJ Parameters
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs text-[#9E97C8] mb-1">
                  OLT Tx Power (dBm)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={oltTxPower}
                  onChange={(e) => setOltTxPower(parseFloat(e.target.value) || 0)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm font-mono text-white tabular-nums focus:outline-none focus:border-violet-400"
                />
              </div>

              <div>
                <label className="block text-xs text-[#9E97C8] mb-1">
                  দূরত্ব / Distance (Meters)
                </label>
                <input
                  type="number"
                  min={0}
                  value={distanceMeters}
                  onChange={(e) => setDistanceMeters(parseInt(e.target.value, 10) || 0)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm font-mono text-white tabular-nums focus:outline-none focus:border-violet-400"
                />
              </div>

              <div>
                <label className="block text-xs text-[#9E97C8] mb-1">Wavelength (nm)</label>
                <select
                  value={wavelength}
                  onChange={(e) => setWavelength(e.target.value as '1490' | '1310' | '1550')}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-400"
                >
                  <option value="1490">1490 nm (Downstream)</option>
                  <option value="1310">1310 nm (Upstream)</option>
                  <option value="1550">1550 nm (CATV/Long)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#9E97C8] mb-1">Splitter Ratio</label>
                <select
                  value={splitterRatio}
                  onChange={(e) => setSplitterRatio(e.target.value)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-400"
                >
                  <option value="None">No Splitter (P2P)</option>
                  <option value="1:2">1:2 (3.5 dB)</option>
                  <option value="1:4">1:4 (7.2 dB)</option>
                  <option value="1:8">1:8 (10.5 dB)</option>
                  <option value="1:16">1:16 (13.8 dB)</option>
                  <option value="1:32">1:32 (17.2 dB)</option>
                  <option value="1:64">1:64 (20.5 dB)</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs text-[#9E97C8]">
                    TJ / Splice সংখ্যা ({spliceCount}টি)
                  </label>
                  <div className="flex items-center gap-1">
                    {[2, 4, 6, 8, 12].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setSpliceCount(n)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                          spliceCount === n
                            ? 'bg-cyan-600 text-white font-semibold'
                            : 'bg-[#110C2E] text-[#9E97C8] border border-[#342B75] hover:text-white'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  max={64}
                  value={spliceCount}
                  onChange={(e) => setSpliceCount(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm font-mono text-white tabular-nums focus:outline-none focus:border-violet-400"
                />
              </div>

              <div>
                <label className="block text-xs text-[#9E97C8] mb-1">
                  Connector / Patch Cord
                </label>
                <input
                  type="number"
                  min={0}
                  value={connectorCount}
                  onChange={(e) => setConnectorCount(parseInt(e.target.value, 10) || 0)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-sm font-mono text-white tabular-nums focus:outline-none focus:border-violet-400"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs text-[#9E97C8] mb-1">
                  Actual ONU Rx Power Measured in Field (dBm)
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={-35}
                    max={-5}
                    step={0.1}
                    value={actualOnuRx}
                    onChange={(e) => setActualOnuRx(parseFloat(e.target.value))}
                    className="flex-1 accent-violet-500 cursor-pointer"
                  />
                  <input
                    type="number"
                    step="0.1"
                    value={actualOnuRx}
                    onChange={(e) => setActualOnuRx(parseFloat(e.target.value) || 0)}
                    className="w-28 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-sm font-mono text-white tabular-nums focus:outline-none focus:border-violet-400"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Fault Diagnosis Result */}
          <div
            className={`rounded-xl bg-[#181242] border p-5 space-y-4 ${
              diagnosis.tone === 'rose'
                ? 'border-rose-500/45'
                : diagnosis.tone === 'amber'
                ? 'border-amber-500/45'
                : diagnosis.tone === 'yellow'
                ? 'border-yellow-500/40'
                : 'border-emerald-500/40'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {diagnosis.tone === 'rose' ? (
                  <XCircle className="w-5 h-5 text-rose-400 shrink-0" />
                ) : diagnosis.tone === 'amber' || diagnosis.tone === 'yellow' ? (
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                )}
                <span
                  className={`text-sm font-semibold ${
                    diagnosis.tone === 'rose'
                      ? 'text-rose-300'
                      : diagnosis.tone === 'amber'
                      ? 'text-amber-300'
                      : diagnosis.tone === 'yellow'
                      ? 'text-yellow-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {diagnosis.status}
                </span>
              </div>
              <span className="text-xs font-mono text-[#9E97C8] tabular-nums">
                Budget: -{totalExpectedLoss} dB · Measured: -{actualTotalLoss} dB
              </span>
            </div>

            <div className="space-y-1">
              <p className="text-sm font-medium text-white">{diagnosis.message}</p>
              <p className="text-xs text-[#C4BEE8]">
                <strong className="text-slate-200">সম্ভাব্য কারণ:</strong> {diagnosis.probableCause}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-1">
              <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3 text-center">
                <div className="text-[11px] text-[#9E97C8]">Expected Rx</div>
                <div className="text-base font-mono font-semibold text-cyan-300 tabular-nums mt-0.5">
                  {expectedRxPower} dBm
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3 text-center">
                <div className="text-[11px] text-[#9E97C8]">Actual Rx</div>
                <div className="text-base font-mono font-semibold text-white tabular-nums mt-0.5">
                  {actualOnuRx.toFixed(2)} dBm
                </div>
              </div>
              <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3 text-center">
                <div className="text-[11px] text-[#9E97C8]">Extra Loss</div>
                <div
                  className={`text-base font-mono font-semibold tabular-nums mt-0.5 ${
                    extraLoss > 1.5 ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {extraLoss > 0 ? `-${extraLoss} dB` : '0.00 dB'}
                </div>
              </div>
            </div>
          </div>

          {/* 7-Day Historical / Live WebSocket Rx Signal Strength Line Chart (Recharts) */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-indigo-200">
                    {liveMode
                      ? 'Live ONU Signal Strength Stream (Rx Power)'
                      : '7-Day ONU Signal Strength History (Rx Power)'}
                  </h3>
                  {liveMode && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-mono border ${
                        wsStatus === 'connected'
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          wsStatus === 'connected'
                            ? 'bg-emerald-400 animate-pulse'
                            : 'bg-amber-400 animate-pulse'
                        }`}
                      />
                      {wsStatus === 'connected' ? 'WS Connected · 1.2s' : 'Connecting WS...'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#9E97C8] mt-0.5">
                  {selectedOnu
                    ? `${selectedOnu.ponPortId}/ONU ${selectedOnu.onuIndex} · ${selectedOnu.mac} (${selectedOnu.name})`
                    : 'Manual Field Audit Target'}{' '}
                  · {liveMode ? 'Real-time simulated WebSocket optical telemetry' : 'Optical dBm trend vs expected budget'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Live Mode Switch (Static 7-Day History vs WebSocket Simulation) */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={liveMode}
                  onClick={() => setLiveMode((prev) => !prev)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    liveMode
                      ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200 hover:bg-emerald-600/30'
                      : 'bg-[#110C2E] border-[#342B75] text-[#C4BEE8] hover:border-cyan-400/60 hover:text-white'
                  }`}
                >
                  <Radio
                    className={`w-3.5 h-3.5 ${
                      liveMode ? 'text-emerald-400 animate-pulse' : 'text-[#8B83B8]'
                    }`}
                  />
                  <span>Live Mode</span>
                  <span
                    className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                      liveMode ? 'bg-emerald-500' : 'bg-[#2C2366]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                        liveMode ? 'translate-x-3.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>

                <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                  {liveMode && (
                    <span className="text-emerald-300">
                      Now: <strong className="text-white">{historyStats.latest.toFixed(2)} dBm</strong>
                    </span>
                  )}
                  <span className="text-[#9E97C8]">
                    Avg: <strong className="text-white">{historyStats.avg} dBm</strong>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      historyStats.delta < -1.0 ? 'text-rose-400' : 'text-emerald-300'
                    }`}
                  >
                    {historyStats.delta < 0 ? (
                      <TrendingDown className="w-3.5 h-3.5" />
                    ) : (
                      <TrendingUp className="w-3.5 h-3.5" />
                    )}
                    {historyStats.delta > 0 ? `+${historyStats.delta}` : historyStats.delta} dB
                  </span>
                </div>
              </div>
            </div>

            <div className="h-56 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                <LineChart
                  data={activeChartData}
                  margin={{ top: 10, right: 16, left: -8, bottom: 0 }}
                >
                  <CartesianGrid stroke="#2D2468" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    stroke="#5D539C"
                    tick={{ fill: '#9E97C8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[-38, -8]}
                    stroke="#5D539C"
                    tick={{ fill: '#9E97C8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                    tickFormatter={(v) => `${v}`}
                    unit=" dBm"
                    width={64}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const point = payload[0]?.payload as {
                        fullDate?: string;
                        date?: string;
                        actualRx?: number;
                        expectedRx?: number;
                      };
                      const rxVal = Number(point?.actualRx ?? payload[0]?.value ?? 0);
                      const expVal = Number(point?.expectedRx ?? payload[1]?.value ?? 0);
                      const variance = +(expVal - rxVal).toFixed(2);
                      return (
                        <div className="rounded-lg bg-[#110C2E] border border-[#3B317A] px-3 py-2 text-xs font-mono tabular-nums shadow-xl space-y-1">
                          <div className="text-white font-semibold">
                            {point?.fullDate || point?.date}
                          </div>
                          <div className="text-emerald-300">Measured Rx: {rxVal.toFixed(2)} dBm</div>
                          <div className="text-cyan-300">Expected Rx: {expVal.toFixed(2)} dBm</div>
                          {compareMode && (
                            <div className="text-amber-300">
                              Install Snapshot: {installSnapshot.rxPowerDbm.toFixed(2)} dBm (
                              {+(rxVal - installSnapshot.rxPowerDbm).toFixed(2) >= 0 ? '+' : ''}
                              {(rxVal - installSnapshot.rxPowerDbm).toFixed(2)} dB)
                            </div>
                          )}
                          <div className={variance > 1.5 ? 'text-amber-300' : 'text-slate-300'}>
                            Variance: {variance > 0 ? `-${variance}` : `+${Math.abs(variance)}`} dB
                          </div>
                        </div>
                      );
                    }}
                  />
                  {compareMode && (
                    <ReferenceLine
                      y={installSnapshot.rxPowerDbm}
                      stroke="#F59E0B"
                      strokeDasharray="6 3"
                      label={{
                        value: `Install (${installSnapshot.rxPowerDbm.toFixed(2)} dBm)`,
                        position: 'insideTopRight',
                        fill: '#FCD34D',
                        fontSize: 10,
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                  )}
                  <ReferenceLine
                    y={-27}
                    stroke="#F43F5E"
                    strokeDasharray="4 4"
                    label={{
                      value: 'LOS (-27 dBm)',
                      position: 'insideBottomLeft',
                      fill: '#FDA4AF',
                      fontSize: 10,
                      fontFamily: 'JetBrains Mono, monospace',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="actualRx"
                    name="Measured Rx"
                    stroke="#22C55E"
                    strokeWidth={2.5}
                    isAnimationActive={!liveMode}
                    dot={{ r: liveMode ? 2.5 : 3.5, fill: '#22C55E', stroke: '#110C2E', strokeWidth: 1.5 }}
                    activeDot={{ r: 5.5, fill: '#34D399', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="expectedRx"
                    name="Expected Rx"
                    stroke="#38BDF8"
                    strokeWidth={1.5}
                    strokeDasharray="5 4"
                    isAnimationActive={false}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#9E97C8] pt-1 border-t border-[#261E56] tabular-nums">
              <div className="flex flex-wrap items-center gap-4">
                <span className="flex items-center gap-1.5 text-slate-200">
                  <span className="w-3 h-0.5 bg-emerald-400" /> Measured Rx (dBm)
                </span>
                <span className="flex items-center gap-1.5 text-cyan-300">
                  <span className="w-3 h-0.5 border-t border-dashed border-cyan-400" /> Expected Rx
                </span>
                {compareMode && (
                  <span className="flex items-center gap-1.5 text-amber-300">
                    <span className="w-3 h-0.5 border-t border-dashed border-amber-400" /> Install Baseline ({installSnapshot.rxPowerDbm.toFixed(2)} dBm)
                  </span>
                )}
                <span className="flex items-center gap-1.5 text-rose-300">
                  <span className="w-3 h-0.5 border-t border-dashed border-rose-500" /> LOS Risk (-27 dBm)
                </span>
              </div>
              <div>
                {liveMode ? 'Live' : '7d'} Min: <span className="text-white">{historyStats.min} dBm</span> · Max:{' '}
                <span className="text-white">{historyStats.max} dBm</span>
                {liveMode ? ` · ${activeChartData.length} samples` : ''}
              </div>
            </div>
          </div>

          {/* All TJ Boxes (>3 Supported) & Splitter Auto-Updating Digital Graph */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Digital Optical Cascade Graph — সকল {cascadeAnalysis.tjBoxes.length}টি TJ ও Splitter ({splitterRatio})
                </h3>
                <p className="text-[11px] text-[#9E97C8] mt-0.5">
                  OLT Tx → সবগুলো TJ বক্স ({cascadeAnalysis.tjBoxes.length}টি) ও {splitterRatio} Splitter-এর ধাপে ধাপে ডিজিটাল পাওয়ার গ্রাফ (অটো আপডেট)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCascadeAutoPulse((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer ${
                  cascadeAutoPulse
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : 'bg-[#110C2E] border-[#342B75] text-[#9E97C8]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    cascadeAutoPulse ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                  }`}
                />
                <span>{cascadeAutoPulse ? 'Auto-Update Live (2.5s)' : 'Auto-Update Paused'}</span>
              </button>
            </div>

            <div className="h-52 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200}>
                <AreaChart
                  data={liveCascadeGraphPoints}
                  margin={{ top: 8, right: 16, left: -10, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="auditCascadeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#2D2468" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="node"
                    stroke="#5D539C"
                    tick={{ fill: '#C4BEE8', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[-38, 10]}
                    stroke="#5D539C"
                    tick={{ fill: '#9E97C8', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                    unit=" dBm"
                    width={64}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const p = payload[0]?.payload as {
                        node: string;
                        distanceM: number;
                        expectedPowerDbm: number;
                        actualPowerDbm: number;
                        stageLossDb: number;
                      };
                      return (
                        <div className="rounded-lg bg-[#110C2E] border border-[#3B317A] px-3 py-2 text-xs font-mono shadow-xl space-y-1">
                          <div className="text-white font-semibold">
                            {p.node} ({p.distanceM} m)
                          </div>
                          <div className="text-emerald-300">Actual: {p.actualPowerDbm.toFixed(2)} dBm</div>
                          <div className="text-cyan-300">Expected: {p.expectedPowerDbm.toFixed(2)} dBm</div>
                          <div className="text-amber-300">Stage Loss: -{p.stageLossDb.toFixed(2)} dB</div>
                        </div>
                      );
                    }}
                  />
                  <ReferenceLine y={-27} stroke="#F43F5E" strokeDasharray="4 4" />
                  <Area
                    type="monotone"
                    dataKey="actualPowerDbm"
                    name="Actual dBm"
                    stroke="#22D3EE"
                    strokeWidth={2}
                    fill="url(#auditCascadeFill)"
                    isAnimationActive={false}
                    dot={{ r: 3, fill: '#22D3EE', stroke: '#110C2E', strokeWidth: 1.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="expectedPowerDbm"
                    name="Expected dBm"
                    stroke="#A855F7"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    dot={false}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {cascadeAnalysis.tjBoxes.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                {cascadeAnalysis.tjBoxes.map((tj) => (
                  <div
                    key={tj.id}
                    className={`rounded-lg border px-2.5 py-2 text-[11px] font-mono ${
                      tj.status === 'Cut / LOS'
                        ? 'bg-rose-500/12 border-rose-500/45'
                        : tj.status === 'High Loss' || tj.status === 'High Power'
                        ? 'bg-amber-500/12 border-amber-500/45'
                        : 'bg-[#110C2E] border-[#28205C]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-white font-semibold">
                      <span className="truncate">{tj.name}</span>
                      <span className="text-cyan-300 shrink-0 ml-1">{tj.distanceMeters}m</span>
                    </div>
                    <div className="flex items-center justify-between mt-1 text-[10.5px]">
                      <span className="text-emerald-300">Out: {tj.outPowerDbm.toFixed(2)} dBm</span>
                      <span className="text-[#9E97C8]">Loss: -{tj.lossDb.toFixed(2)} dB</span>
                    </div>
                    {tj.splitterApplied && (
                      <div className="mt-1 text-[10px] text-amber-200 truncate">
                        ↳ {tj.splitterApplied}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Segment-by-Segment Loss Pinpointer + Meter Breakdown + TJ Checklist */}
        <div className="lg:col-span-5 space-y-4">
          {/* Segment-by-Segment Loss Auditor ("কোথায় কোথায় লস আছে") */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-indigo-200">
                  2. কোথায় কোথায় লস আছে (Segment Loss Auditor)
                </h3>
                <p className="text-[11px] text-[#9E97C8] mt-0.5">
                  Expected vs Extra Fault Loss by Optical Segment
                </p>
              </div>
              <Activity className="w-4 h-4 text-cyan-400" />
            </div>

            <div className="space-y-2">
              {lossSegments.map((seg) => (
                <div
                  key={seg.name}
                  className={`rounded-lg border px-3 py-2.5 text-xs ${
                    seg.status === 'critical'
                      ? 'bg-rose-500/10 border-rose-500/45'
                      : seg.status === 'warning'
                      ? 'bg-amber-500/10 border-amber-500/45'
                      : 'bg-[#110C2E] border-[#28205C]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{seg.name}</span>
                    <span className="font-mono tabular-nums text-white font-semibold">
                      -{seg.expectedDb.toFixed(2)} dB
                      {seg.extraDb > 0 && (
                        <span className="text-rose-400 ml-1.5">
                          (+{seg.extraDb.toFixed(2)} dB Fault!)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9E97C8] mt-0.5">{seg.detail}</div>
                </div>
              ))}
            </div>

            {distanceBreakdown.length > 0 && (
              <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3 mt-2 max-h-40 overflow-y-auto">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#9E97C8] pb-2 border-b border-[#261E56]">
                  <span>কত মিটারে কতটুকু ক্যাবল লস</span>
                  <span>Attenuation ({attenuationPerKm} dB/km)</span>
                </div>
                <div className="divide-y divide-[#1E1747] text-xs">
                  {distanceBreakdown.map((row) => (
                    <div
                      key={row.meter}
                      className="flex items-center justify-between py-1.5 text-slate-200 font-mono tabular-nums"
                    >
                      <span>{row.meter} m</span>
                      <span className="text-cyan-300">-{row.loss} dB</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Factory & TJ Field Checklist */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-indigo-200">
                  3. Fiber Optic Factory & TJ Checklist
                </h3>
                <p className="text-[11px] font-mono text-[#9E97C8] tabular-nums mt-0.5">
                  {completedChecks} / {checklist.length} verified
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChecklist(DEFAULT_CHECKLIST)}
                className="inline-flex items-center gap-1 text-xs text-[#B5AFDA] hover:text-white cursor-pointer"
                title="Reset Checklist"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>

            <div className="divide-y divide-[#271F5A]">
              {checklist.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleCheck(item.id)}
                  className="w-full flex items-start gap-2.5 py-2.5 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  {item.checked ? (
                    <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Square className="w-4 h-4 text-[#7D75A8] shrink-0 mt-0.5" />
                  )}
                  <span
                    className={`text-xs leading-relaxed ${
                      item.checked ? 'line-through text-[#7D75A8]' : 'text-slate-200'
                    }`}
                  >
                    {item.task}
                  </span>
                </button>
              ))}
            </div>

            <form onSubmit={handleAddChecklistItem} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                placeholder="নতুন চেকলিস্ট আইটেম যোগ করুন..."
                className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-xs text-white placeholder:text-[#7870A6] focus:outline-none focus:border-violet-400"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>
        </div>
      </div>
        </>
      )}
        </>
      )}
    </div>
  );
};

