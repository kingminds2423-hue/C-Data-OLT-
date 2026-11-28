import {
  FiberSplitterRatio,
  FiberSplitterUnit,
  OltPort,
  OnuDevice,
} from '../types/olt';
import { SPLITTER_LOSS_DB } from './opticalPath';

export const SPLITTER_RATIOS: FiberSplitterRatio[] = [
  '1:2',
  '1:4',
  '1:8',
  '1:16',
  '1:32',
  '1:64',
];

export function normalizeSplitterRatio(raw?: string | null): FiberSplitterRatio {
  const cleaned = String(raw || '').trim();
  if ((SPLITTER_RATIOS as string[]).includes(cleaned)) {
    return cleaned as FiberSplitterRatio;
  }
  const match = cleaned.match(/1\s*:\s*(\d+)/);
  if (match) {
    const cap = Number(match[1]);
    if (cap <= 2) return '1:2';
    if (cap <= 4) return '1:4';
    if (cap <= 8) return '1:8';
    if (cap <= 16) return '1:16';
    if (cap <= 32) return '1:32';
    return '1:64';
  }
  return '1:8';
}

export function parseSplitterCapacity(ratio?: string | null): number {
  const match = String(ratio || '').match(/1\s*:\s*(\d+)/);
  const parsed = match ? Number(match[1]) : 8;
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 8;
}

export function getSplitterLossDb(ratio: string): number {
  return SPLITTER_LOSS_DB[ratio] ?? (
    ratio === '1:2'
      ? 3.8
      : ratio === '1:4'
      ? 7.2
      : ratio === '1:8'
      ? 10.5
      : ratio === '1:16'
      ? 13.8
      : ratio === '1:32'
      ? 17.2
      : 20.5
  );
}

/**
 * Derives missing FiberSplitterUnit records from current ONUs so existing field deployments
 * immediately appear inside Splitter Management without duplicating already-mapped splitters.
 */
export function deriveSplittersFromOnus(
  onus: OnuDevice[],
  ponPorts: OltPort[],
  existingSplitters: FiberSplitterUnit[] = []
): FiberSplitterUnit[] {
  const existingById = new Map<string, FiberSplitterUnit>();
  const existingBySignature = new Set<string>();
  for (const sp of existingSplitters) {
    existingById.set(sp.id, sp);
    existingBySignature.add(`${sp.ponPortId}::${sp.name.trim().toLowerCase()}`);
    existingBySignature.add(
      `${sp.ponPortId}::${sp.tgBoxName.trim().toLowerCase()}::${sp.ratio}`
    );
  }

  const ponById = new Map<string, OltPort>();
  for (const p of ponPorts) {
    if (p.group === 'PON') ponById.set(p.id, p);
  }

  const discovered = new Map<string, FiberSplitterUnit>();
  const nowIso = new Date().toISOString();

  for (const onu of onus) {
    const ponPortId = onu.ponPortId || 'PON1';
    const ratio = normalizeSplitterRatio(onu.splitterRatio);
    const capacity = parseSplitterCapacity(ratio);
    const area =
      (onu.location || ponById.get(ponPortId)?.description || ponPortId)
        .split('(')[0]
        .trim() || 'General Zone';
    const tgBoxName =
      onu.fiberRoute?.primaryTjName?.trim() || `TG-${ponPortId} (${area})`;
    const customName = onu.fiberRoute?.splitterName?.trim() || '';
    const splitterId = onu.fiberRoute?.splitterId?.trim() || '';

    if (splitterId && existingById.has(splitterId)) continue;

    const splitterName = customName || `${area} Splitter (${ratio})`;
    const sigByName = `${ponPortId}::${splitterName.toLowerCase()}`;
    const sigByTgRatio = `${ponPortId}::${tgBoxName.toLowerCase()}::${ratio}`;

    if (existingBySignature.has(sigByName) || existingBySignature.has(sigByTgRatio)) {
      continue;
    }

    const key = splitterId || (customName ? sigByName : sigByTgRatio);
    if (!discovered.has(key)) {
      const slug = key
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);
      discovered.set(key, {
        id: splitterId || `spl-auto-${slug || discovered.size + 1}`,
        name: splitterName,
        ponPortId,
        ratio,
        capacity,
        tgBoxName,
        locationArea: area,
        inputSource: `OLT ${ponPortId}`,
        notes: 'Auto-discovered from registered ONU distribution',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  return [...existingSplitters, ...Array.from(discovered.values())];
}

export interface PonSplitterDistributionDatum {
  ponPortId: string;
  ponLabel: string;
  slotPort: string;
  status: string;
  splitterCount: number;
  totalCapacity: number;
  assignedOnus: number;
  utilizationPct: number;
}

/**
 * Computes splitter & fiber distribution across every available PON port
 * for the Recharts distribution bar chart in Splitter Management.
 */
export function buildPonSplitterDistribution(
  ports: OltPort[],
  splitters: FiberSplitterUnit[],
  onus: OnuDevice[]
): PonSplitterDistributionDatum[] {
  const ponMap = new Map<string, OltPort>();
  for (const p of ports) {
    if (p.group === 'PON') ponMap.set(p.id, p);
  }

  const allPonIds = Array.from(
    new Set([
      ...Array.from(ponMap.keys()),
      ...splitters.map((s) => s.ponPortId).filter(Boolean),
      ...onus.map((o) => o.ponPortId).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  return allPonIds.map((ponId) => {
    const port = ponMap.get(ponId);
    const portSplitters = splitters.filter((s) => s.ponPortId === ponId);
    const portOnus = onus.filter((o) => o.ponPortId === ponId);
    const totalCapacity = portSplitters.reduce(
      (sum, s) => sum + Math.max(1, s.capacity || parseSplitterCapacity(s.ratio)),
      0
    );
    const assignedOnus = portOnus.length;
    const utilizationPct =
      totalCapacity > 0 ? Math.round((assignedOnus / totalCapacity) * 100) : 0;

    return {
      ponPortId: ponId,
      ponLabel: port?.label || ponId,
      slotPort: port?.slotPort || ponId,
      status: port?.status || 'Up',
      splitterCount: portSplitters.length,
      totalCapacity,
      assignedOnus,
      utilizationPct,
    };
  });
}
