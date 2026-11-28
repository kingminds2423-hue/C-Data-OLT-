import {
  CustomerProfile,
  FiberSplitterUnit,
  OltPort,
  OnuDevice,
  OnuStatus,
} from '../types/olt';
import { buildCustomerOnuIndex } from './customerOnuMatcher';
import { buildCustomerOpticalCableTrace } from './fiberCoreMap';
import { getSplitterLossDb, parseSplitterCapacity } from './splitterUtils';

export interface TgCustomerLineNode {
  onu: OnuDevice;
  customer: CustomerProfile | null;
  memberId: string;
  name: string;
  mobile: string;
  mac: string;
  meter: number;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  status: OnuStatus;
  losReason: string;
  faultTagBn: string;
  faultSeverity: 'Healthy' | 'Warning' | 'Critical';
  downloadMbps: number;
  uploadMbps: number;
}

export interface SplitterBranchNode {
  id: string;
  splitterId?: string;
  splitterName?: string;
  ratio: string;
  capacity: number;
  lossDb: number;
  inputDbm: number;
  outputDbm: number;
  maxMeter: number;
  onlineCount: number;
  losCount: number;
  overflowCount: number;
  lines: TgCustomerLineNode[];
}

export interface TgBoxNode {
  id: string;
  tgBox: string;
  areaLabel: string;
  inputDbm: number;
  splitRatioSummary: string;
  feederMeter: number;
  maxMeter: number;
  totalMeter: number;
  online: number;
  los: number;
  strictLos: number;
  massLosAlert: boolean;
  branches: SplitterBranchNode[];
}

export interface PonModuleGraphNode {
  ponPort: string;
  ponLabel: string;
  slotPort: string;
  status: string;
  description: string;
  txPowerDbm: number | null;
  rxPowerDbm: number | null;
  downloadMbps: number;
  uploadMbps: number;
  maxCableMeter: number;
  totalCableMeter: number;
  onlineCount: number;
  losCount: number;
  strictLosCount: number;
  totalOnus: number;
  tgs: TgBoxNode[];
}

function cleanAreaName(onu: OnuDevice, customer?: CustomerProfile | null): string {
  if (customer?.areaZone?.trim()) return customer.areaZone.trim();
  const raw = (onu.location || onu.ponPortId || 'Sadar').split('(')[0].trim();
  return raw || 'General Zone';
}

function normalizeTgLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Unassigned TG';
  return trimmed;
}

/**
 * Pure hierarchical PON -> TG Box -> Branch/Splitter -> Customer List graph builder.
 * Mirrors OLT PON SFP telemetry, feeder TG boxes, explicit & auto-grouped optical splitters,
 * deterministic 1-to-1 customer matching, subscriber drop length (m), RX power (dBm), and Mass LOS detection.
 */
export function buildPonTgGraphData(
  onus: OnuDevice[] = [],
  ponPorts: OltPort[] = [],
  customers: CustomerProfile[] = [],
  fiberSplitters: FiberSplitterUnit[] = []
): PonModuleGraphNode[] {
  const customerIndex = buildCustomerOnuIndex(onus, customers);

  interface WorkingBranch {
    key: string;
    splitterId?: string;
    splitterName?: string;
    ratio: string;
    capacity: number;
    lossDb: number;
    inputDbms: number[];
    maxMeter: number;
    onlineCount: number;
    losCount: number;
    lines: TgCustomerLineNode[];
  }

  interface WorkingTg {
    tgBox: string;
    areaLabel: string;
    inputDbms: number[];
    feederMeters: number[];
    maxMeter: number;
    totalMeter: number;
    online: number;
    los: number;
    strictLos: number;
    branches: Map<string, WorkingBranch>;
  }

  interface WorkingPon {
    portObj?: OltPort;
    ponPort: string;
    ponLabel: string;
    slotPort: string;
    status: string;
    description: string;
    txPowerDbm: number | null;
    rxPowerDbm: number | null;
    downloadMbps: number;
    uploadMbps: number;
    maxCableMeter: number;
    totalCableMeter: number;
    onlineCount: number;
    losCount: number;
    strictLosCount: number;
    totalOnus: number;
    areaToTgCode: Map<string, string>;
    tgs: Map<string, WorkingTg>;
  }

  const ponMap = new Map<string, WorkingPon>();

  const ensurePon = (ponId: string): WorkingPon => {
    if (!ponMap.has(ponId)) {
      ponMap.set(ponId, {
        ponPort: ponId,
        ponLabel: ponId,
        slotPort: '0/0/1',
        status: 'Up',
        description: `${ponId} Optical Bus`,
        txPowerDbm: 4.5,
        rxPowerDbm: null,
        downloadMbps: 0,
        uploadMbps: 0,
        maxCableMeter: 0,
        totalCableMeter: 0,
        onlineCount: 0,
        losCount: 0,
        strictLosCount: 0,
        totalOnus: 0,
        areaToTgCode: new Map(),
        tgs: new Map(),
      });
    }
    return ponMap.get(ponId)!;
  };

  // 1. Seed PON modules from OLT port list
  for (const p of ponPorts) {
    if (p.group !== 'PON') continue;
    ponMap.set(p.id, {
      portObj: p,
      ponPort: p.id,
      ponLabel: p.label,
      slotPort: p.slotPort,
      status: p.status,
      description: p.description,
      txPowerDbm: p.txPowerDbm,
      rxPowerDbm: p.rxPowerDbm,
      downloadMbps: Number(p.rxMbps || 0),
      uploadMbps: Number(p.txMbps || 0),
      maxCableMeter: Number(p.measuredCableLengthMeters || 0),
      totalCableMeter: 0,
      onlineCount: 0,
      losCount: 0,
      strictLosCount: 0,
      totalOnus: 0,
      areaToTgCode: new Map(),
      tgs: new Map(),
    });
  }

  // 2. Seed persisted FiberSplitterUnit definitions so empty or mapped splitters render accurately
  const splitterById = new Map<string, FiberSplitterUnit>();
  const splitterByPonName = new Map<string, FiberSplitterUnit>();
  const splitterByPonTgRatio = new Map<string, FiberSplitterUnit>();

  for (const sp of fiberSplitters) {
    splitterById.set(sp.id, sp);
    splitterByPonName.set(`${sp.ponPortId}::${sp.name.trim().toLowerCase()}`, sp);
    const tgKey = normalizeTgLabel(sp.tgBoxName || sp.locationArea || sp.name);
    const ponTgRatioKey = `${sp.ponPortId}::${tgKey.toLowerCase()}::${sp.ratio}`;
    if (!splitterByPonTgRatio.has(ponTgRatioKey)) {
      splitterByPonTgRatio.set(ponTgRatioKey, sp);
    }

    const ponObj = ensurePon(sp.ponPortId || 'PON1');
    const areaLabel = sp.locationArea?.trim() || sp.tgBoxName?.trim() || ponObj.description;
    if (!ponObj.tgs.has(tgKey)) {
      ponObj.tgs.set(tgKey, {
        tgBox: tgKey,
        areaLabel,
        inputDbms: [],
        feederMeters: [],
        maxMeter: 0,
        totalMeter: 0,
        online: 0,
        los: 0,
        strictLos: 0,
        branches: new Map(),
      });
    }
    const tgObj = ponObj.tgs.get(tgKey)!;
    const capacity = Math.max(1, sp.capacity || parseSplitterCapacity(sp.ratio));
    const lossDb = getSplitterLossDb(sp.ratio);
    tgObj.branches.set(`unit:${sp.id}`, {
      key: `unit:${sp.id}`,
      splitterId: sp.id,
      splitterName: sp.name,
      ratio: sp.ratio,
      capacity,
      lossDb,
      inputDbms: [],
      maxMeter: 0,
      onlineCount: 0,
      losCount: 0,
      lines: [],
    });
  }

  // 3. Populate ONUs and deterministically matched customers into PON -> TG Box -> Splitter Branch -> Lines
  for (const onu of onus) {
    const explicitSplitter =
      (onu.fiberRoute?.splitterId
        ? splitterById.get(onu.fiberRoute.splitterId)
        : undefined) ||
      (onu.fiberRoute?.splitterName
        ? splitterByPonName.get(
            `${onu.ponPortId || 'PON1'}::${onu.fiberRoute.splitterName.trim().toLowerCase()}`
          )
        : undefined);

    const ponId = explicitSplitter?.ponPortId || onu.ponPortId || 'PON1';
    const ponObj = ensurePon(ponId);
    const customer = customerIndex.getCustomerForOnu(onu);
    const trace = buildCustomerOpticalCableTrace(onu, ponObj.portObj, customer);
    const meter = Math.max(10, Math.round(onu.distanceKm * 1000));
    const isOnline = onu.status === 'Online';
    const isStrictLos = onu.status === 'LOS';

    ponObj.totalOnus += 1;
    if (meter > ponObj.maxCableMeter) ponObj.maxCableMeter = meter;
    ponObj.totalCableMeter += meter;
    if (isOnline) ponObj.onlineCount += 1;
    else ponObj.losCount += 1;
    if (isStrictLos) ponObj.strictLosCount += 1;

    if (!ponObj.portObj || (ponObj.portObj.rxMbps === 0 && ponObj.portObj.txMbps === 0)) {
      ponObj.downloadMbps = +(ponObj.downloadMbps + Number(onu.rxMbps || 0)).toFixed(1);
      ponObj.uploadMbps = +(ponObj.uploadMbps + Number(onu.txMbps || 0)).toFixed(1);
    }

    const area = explicitSplitter?.locationArea?.trim() || cleanAreaName(onu, customer);
    let tgName: string;
    if (explicitSplitter?.tgBoxName?.trim()) {
      tgName = normalizeTgLabel(explicitSplitter.tgBoxName);
    } else if (onu.fiberRoute?.primaryTjName?.trim()) {
      tgName = normalizeTgLabel(onu.fiberRoute.primaryTjName);
    } else if (/^TG[-_\s]?\d+/i.test(area)) {
      tgName = normalizeTgLabel(area);
    } else {
      if (!ponObj.areaToTgCode.has(area)) {
        const nextIdx = ponObj.areaToTgCode.size + 1;
        const padded = String(nextIdx).padStart(2, '0');
        ponObj.areaToTgCode.set(area, `TG-${padded} Box (${area})`);
      }
      tgName = ponObj.areaToTgCode.get(area)!;
    }

    if (!ponObj.tgs.has(tgName)) {
      ponObj.tgs.set(tgName, {
        tgBox: tgName,
        areaLabel: area,
        inputDbms: [],
        feederMeters: [],
        maxMeter: 0,
        totalMeter: 0,
        online: 0,
        los: 0,
        strictLos: 0,
        branches: new Map(),
      });
    }

    const tgObj = ponObj.tgs.get(tgName)!;
    const firstHop = trace.hops[0];
    const tgInDbm =
      firstHop?.inPowerDbm ??
      (ponObj.txPowerDbm !== null ? +(ponObj.txPowerDbm - 0.8).toFixed(2) : 3.8);
    const feederDist = firstHop?.distanceMeters ?? Math.round(meter * 0.45);

    tgObj.inputDbms.push(tgInDbm);
    tgObj.feederMeters.push(feederDist);
    if (meter > tgObj.maxMeter) tgObj.maxMeter = meter;
    tgObj.totalMeter += meter;
    if (isOnline) tgObj.online += 1;
    else tgObj.los += 1;
    if (isStrictLos) tgObj.strictLos += 1;

    const rawRatio = explicitSplitter?.ratio || (onu.splitterRatio || '1:8').trim() || '1:8';
    const customName = onu.fiberRoute?.splitterName?.trim() || '';
    const fallbackSplitter =
      !explicitSplitter && !customName
        ? splitterByPonTgRatio.get(`${ponId}::${tgName.toLowerCase()}::${rawRatio}`)
        : undefined;
    const resolvedSplitter = explicitSplitter || fallbackSplitter;

    const branchKey = resolvedSplitter
      ? `unit:${resolvedSplitter.id}`
      : customName
      ? `named:${customName.toLowerCase()}::${rawRatio}`
      : `ratio:${rawRatio}`;

    if (!tgObj.branches.has(branchKey)) {
      const cap = resolvedSplitter
        ? Math.max(1, resolvedSplitter.capacity || parseSplitterCapacity(resolvedSplitter.ratio))
        : parseSplitterCapacity(rawRatio);
      tgObj.branches.set(branchKey, {
        key: branchKey,
        splitterId: resolvedSplitter?.id,
        splitterName: resolvedSplitter?.name || customName || undefined,
        ratio: resolvedSplitter?.ratio || rawRatio,
        capacity: cap,
        lossDb: getSplitterLossDb(resolvedSplitter?.ratio || rawRatio),
        inputDbms: [],
        maxMeter: 0,
        onlineCount: 0,
        losCount: 0,
        lines: [],
      });
    }

    const branchObj = tgObj.branches.get(branchKey)!;
    const splitterStageIn =
      trace.opticalAnalysis.splitterStages[0]?.inPowerDbm ?? tgInDbm;
    branchObj.inputDbms.push(splitterStageIn);
    if (meter > branchObj.maxMeter) branchObj.maxMeter = meter;
    if (isOnline) branchObj.onlineCount += 1;
    else branchObj.losCount += 1;

    const losReason = isOnline
      ? 'Normal'
      : onu.offlineReason
      ? `${onu.status} (${onu.offlineReason})`
      : trace.faultTagBn || onu.status;

    branchObj.lines.push({
      onu,
      customer,
      memberId: customer?.customerCode || `${onu.ponPortId}/#${onu.onuIndex}`,
      name: customer?.fullName || onu.name,
      mobile: customer?.phone || '-',
      mac: onu.mac,
      meter,
      rxPowerDbm: onu.rxPowerDbm,
      txPowerDbm: onu.txPowerDbm,
      status: onu.status,
      losReason,
      faultTagBn: trace.faultTagBn,
      faultSeverity: trace.faultSeverity,
      downloadMbps: Number(onu.rxMbps || 0),
      uploadMbps: Number(onu.txMbps || 0),
    });
  }

  // 4. Convert working maps into sorted renderable array
  return Array.from(ponMap.values())
    .sort((a, b) => a.ponPort.localeCompare(b.ponPort, undefined, { numeric: true }))
    .map((pon) => {
      const tgs: TgBoxNode[] = Array.from(pon.tgs.values()).map((tg, idx) => {
        const avgInDbm =
          tg.inputDbms.length > 0
            ? +(tg.inputDbms.reduce((s, v) => s + v, 0) / tg.inputDbms.length).toFixed(2)
            : pon.txPowerDbm !== null
            ? +(pon.txPowerDbm - 0.8).toFixed(2)
            : 3.5;

        const avgFeederMeter =
          tg.feederMeters.length > 0
            ? Math.round(tg.feederMeters.reduce((s, v) => s + v, 0) / tg.feederMeters.length)
            : 0;

        const branches: SplitterBranchNode[] = Array.from(tg.branches.values())
          .sort((a, b) => {
            if (a.capacity !== b.capacity) return a.capacity - b.capacity;
            return (a.splitterName || a.ratio).localeCompare(b.splitterName || b.ratio);
          })
          .map((br) => {
            const brIn =
              br.inputDbms.length > 0
                ? +(br.inputDbms.reduce((s, v) => s + v, 0) / br.inputDbms.length).toFixed(2)
                : avgInDbm;
            const brOut = +(brIn - br.lossDb).toFixed(2);
            const sortedLines = [...br.lines].sort((a, b) => {
              const rank = (st: OnuStatus) =>
                st === 'LOS' ? 0 : st === 'Offline' ? 1 : st === 'Dying Gasp' ? 2 : 3;
              if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
              return b.meter - a.meter;
            });

            return {
              id: br.splitterId || `${pon.ponPort}-${tg.tgBox}-${br.key}`,
              splitterId: br.splitterId,
              splitterName: br.splitterName,
              ratio: br.ratio,
              capacity: br.capacity,
              lossDb: br.lossDb,
              inputDbm: brIn,
              outputDbm: brOut,
              maxMeter: br.maxMeter,
              onlineCount: br.onlineCount,
              losCount: br.losCount,
              overflowCount: Math.max(0, sortedLines.length - br.capacity),
              lines: sortedLines,
            };
          });

        const totalLines = tg.online + tg.los;
        return {
          id: `${pon.ponPort}-tg-${idx + 1}`,
          tgBox: tg.tgBox,
          areaLabel: tg.areaLabel,
          inputDbm: avgInDbm,
          splitRatioSummary: branches.map((b) => b.ratio).join(' + ') || '1:8',
          feederMeter: avgFeederMeter,
          maxMeter: tg.maxMeter,
          totalMeter: tg.totalMeter,
          online: tg.online,
          los: tg.los,
          strictLos: tg.strictLos,
          massLosAlert: totalLines > 0 && tg.online === 0,
          branches,
        };
      });

      return {
        ponPort: pon.ponPort,
        ponLabel: pon.ponLabel,
        slotPort: pon.slotPort,
        status: pon.status,
        description: pon.description,
        txPowerDbm: pon.txPowerDbm,
        rxPowerDbm: pon.rxPowerDbm,
        downloadMbps: +pon.downloadMbps.toFixed(1),
        uploadMbps: +pon.uploadMbps.toFixed(1),
        maxCableMeter: pon.maxCableMeter,
        totalCableMeter: pon.totalCableMeter,
        onlineCount: pon.onlineCount,
        losCount: pon.losCount,
        strictLosCount: pon.strictLosCount,
        totalOnus: pon.totalOnus,
        tgs,
      };
    });
}
