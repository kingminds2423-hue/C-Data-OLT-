import { OnuDevice, PonBandwidthPoint, PonBandwidthSample, VlanEntry } from '../types/olt';

export interface VlanSeriesMeta {
  id: number;
  name: string;
  type: VlanEntry['type'] | 'Detected';
  color: string;
  onlineOnus: number;
  totalOnus: number;
}

export interface VlanTimelineRow {
  ts: number;
  timeLabel: string;
  values: Record<number, PonBandwidthPoint>;
}

export interface VlanTraffic60mDataset {
  timelineRows: VlanTimelineRow[];
  vlanSeries: VlanSeriesMeta[];
  windowStartMs: number;
  windowEndMs: number;
}

export const SIXTY_MIN_MS = 60 * 60 * 1000;

export const VLAN_PALETTE = [
  '#38BDF8', // Sky 400
  '#34D399', // Emerald 400
  '#A78BFA', // Violet 400
  '#F59E0B', // Amber 500
  '#F472B6', // Pink 400
  '#2DD4BF', // Teal 400
  '#FB7185', // Rose 400
  '#60A5FA', // Blue 400
];

function escapeCsvCell(raw: string | number): string {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function sanitizeColumnSlug(name: string): string {
  return name.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Service';
}

export function buildVlanTraffic60mDataset(
  ponHistory: PonBandwidthSample[],
  vlans: VlanEntry[],
  onus: OnuDevice[]
): VlanTraffic60mDataset {
  const ponToVlanShares = new Map<
    string,
    { totalDown: number; totalUp: number; vlans: Map<number, { down: number; up: number; count: number }> }
  >();

  for (const onu of onus) {
    if (onu.status !== 'Online' || !onu.vlanId) continue;
    let ponEntry = ponToVlanShares.get(onu.ponPortId);
    if (!ponEntry) {
      ponEntry = { totalDown: 0, totalUp: 0, vlans: new Map() };
      ponToVlanShares.set(onu.ponPortId, ponEntry);
    }
    const down = Math.max(0.05, Number(onu.rxMbps || 0));
    const up = Math.max(0.02, Number(onu.txMbps || 0));
    ponEntry.totalDown += down;
    ponEntry.totalUp += up;
    const cur = ponEntry.vlans.get(onu.vlanId) ?? { down: 0, up: 0, count: 0 };
    cur.down += down;
    cur.up += up;
    cur.count += 1;
    ponEntry.vlans.set(onu.vlanId, cur);
  }

  let timelineRows: VlanTimelineRow[] = [];
  let windowStartMs: number;
  let windowEndMs: number;

  if (!ponHistory.length) {
    const now = Date.now();
    windowStartMs = now - SIXTY_MIN_MS;
    windowEndMs = now;
  } else {
    const latestExplicitTs = ponHistory.reduce(
      (maxTs, sample) =>
        typeof sample.timestampMs === 'number' && sample.timestampMs > maxTs ? sample.timestampMs : maxTs,
      0
    );
    const anchorEnd = latestExplicitTs > 0 ? latestExplicitTs : Date.now();
    const n = ponHistory.length;

    const normalized: VlanTimelineRow[] = ponHistory.map((sample, idx) => {
      const fallbackTs = anchorEnd - (n - 1 - idx) * 3500;
      const ts =
        typeof sample.timestampMs === 'number' && Number.isFinite(sample.timestampMs)
          ? sample.timestampMs
          : fallbackTs;

      const values: Record<number, PonBandwidthPoint> = {};
      if (sample.perVlan && Object.keys(sample.perVlan).length > 0) {
        for (const [rawId, pt] of Object.entries(sample.perVlan)) {
          const vid = Number(rawId);
          if (!Number.isFinite(vid) || vid <= 0) continue;
          const down = Number((pt.downMbps || 0).toFixed(2));
          const up = Number((pt.upMbps || 0).toFixed(2));
          values[vid] = {
            downMbps: down,
            upMbps: up,
            totalMbps: Number((pt.totalMbps ?? down + up).toFixed(2)),
          };
        }
      } else if (sample.perPon) {
        for (const [ponId, ponPt] of Object.entries(sample.perPon)) {
          const ponShare = ponToVlanShares.get(ponId);
          if (!ponShare || ponShare.vlans.size === 0) continue;
          for (const [vid, agg] of ponShare.vlans.entries()) {
            const downRatio = ponShare.totalDown > 0 ? agg.down / ponShare.totalDown : 1 / ponShare.vlans.size;
            const upRatio = ponShare.totalUp > 0 ? agg.up / ponShare.totalUp : 1 / ponShare.vlans.size;
            const addDown = Number(ponPt.downMbps || 0) * downRatio;
            const addUp = Number(ponPt.upMbps || 0) * upRatio;
            const prev = values[vid] ?? { downMbps: 0, upMbps: 0, totalMbps: 0 };
            const nextDown = Number((prev.downMbps + addDown).toFixed(2));
            const nextUp = Number((prev.upMbps + addUp).toFixed(2));
            values[vid] = {
              downMbps: nextDown,
              upMbps: nextUp,
              totalMbps: Number((nextDown + nextUp).toFixed(2)),
            };
          }
        }
      }

      const d = new Date(ts);
      const timeLabel =
        sample.time ||
        d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });

      return { ts, timeLabel, values };
    });

    const latestTs = normalized[normalized.length - 1]?.ts ?? anchorEnd;
    const cutoff = latestTs - SIXTY_MIN_MS;
    timelineRows = normalized.filter((row) => row.ts >= cutoff).sort((a, b) => a.ts - b.ts);
    windowStartMs = timelineRows.length > 0 ? Math.min(cutoff, timelineRows[0].ts) : cutoff;
    windowEndMs = latestTs;
  }

  const vlanLookup = new Map<number, VlanEntry>();
  for (const v of vlans) {
    vlanLookup.set(v.id, v);
  }

  const onuCounts = new Map<number, { online: number; total: number }>();
  for (const o of onus) {
    if (!o.vlanId) continue;
    const cur = onuCounts.get(o.vlanId) ?? { online: 0, total: 0 };
    cur.total += 1;
    if (o.status === 'Online') cur.online += 1;
    onuCounts.set(o.vlanId, cur);
  }

  const trafficSeenIds = new Set<number>();
  for (const row of timelineRows) {
    for (const [rawId, pt] of Object.entries(row.values)) {
      const vid = Number(rawId);
      if (Number.isFinite(vid) && vid > 0 && (pt.totalMbps > 0 || pt.downMbps > 0 || pt.upMbps > 0)) {
        trafficSeenIds.add(vid);
      }
    }
  }

  const candidateIds = new Set<number>();
  for (const v of vlans) {
    if (v.id === 1 && !onuCounts.has(1) && !trafficSeenIds.has(1)) continue;
    if (v.type === 'Service' || onuCounts.has(v.id) || trafficSeenIds.has(v.id)) {
      candidateIds.add(v.id);
    }
  }
  for (const vid of onuCounts.keys()) candidateIds.add(vid);
  for (const vid of trafficSeenIds) candidateIds.add(vid);

  const vlanSeries: VlanSeriesMeta[] = Array.from(candidateIds)
    .sort((a, b) => a - b)
    .map((vid, idx) => {
      const entry = vlanLookup.get(vid);
      const counts = onuCounts.get(vid) ?? { online: 0, total: 0 };
      return {
        id: vid,
        name: entry?.name || `VLAN-${vid}`,
        type: entry?.type || 'Detected',
        color: VLAN_PALETTE[idx % VLAN_PALETTE.length],
        onlineOnus: counts.online,
        totalOnus: counts.total,
      };
    });

  return {
    timelineRows,
    vlanSeries,
    windowStartMs,
    windowEndMs,
  };
}

export interface VlanCsvExportResult {
  exported: boolean;
  rowCount: number;
  vlanCount: number;
  filename: string;
}

export function exportVlanTraffic60mCsv(
  ponHistory: PonBandwidthSample[],
  vlans: VlanEntry[],
  onus: OnuDevice[]
): VlanCsvExportResult {
  const { timelineRows, vlanSeries } = buildVlanTraffic60mDataset(ponHistory, vlans, onus);

  if (timelineRows.length === 0 || vlanSeries.length === 0) {
    return {
      exported: false,
      rowCount: 0,
      vlanCount: vlanSeries.length,
      filename: '',
    };
  }

  const headerCols = [
    'Timestamp_ISO',
    'Clock_Time',
    'Aggregate_Total_Mbps',
    'Aggregate_DL_Mbps',
    'Aggregate_UL_Mbps',
    ...vlanSeries.flatMap((v) => {
      const slug = sanitizeColumnSlug(v.name);
      return [
        `VLAN_${v.id}_${slug}_Total_Mbps`,
        `VLAN_${v.id}_DL_Mbps`,
        `VLAN_${v.id}_UL_Mbps`,
      ];
    }),
  ];

  const rows = timelineRows.map((row) => {
    let aggDown = 0;
    let aggUp = 0;
    let aggTotal = 0;

    const vlanCells = vlanSeries.flatMap((v) => {
      const pt = row.values[v.id];
      const dl = pt?.downMbps ?? 0;
      const ul = pt?.upMbps ?? 0;
      const total = pt?.totalMbps ?? dl + ul;
      aggDown += dl;
      aggUp += ul;
      aggTotal += total;
      return [total.toFixed(2), dl.toFixed(2), ul.toFixed(2)];
    });

    const cols = [
      new Date(row.ts).toISOString(),
      row.timeLabel,
      aggTotal.toFixed(2),
      aggDown.toFixed(2),
      aggUp.toFixed(2),
      ...vlanCells,
    ];
    return cols.map(escapeCsvCell).join(',');
  });

  const csv = `${headerCols.map(escapeCsvCell).join(',')}\n${rows.join('\n')}`;
  const filename = `OLT_VLAN_Traffic_60m_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return {
    exported: true,
    rowCount: timelineRows.length,
    vlanCount: vlanSeries.length,
    filename,
  };
}
