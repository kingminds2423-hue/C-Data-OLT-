import { OnuDevice, OnuStatus } from '../types/olt';
import {
  deriveSyntheticMacFromSn,
  getDefaultModelForPonTech,
  inferPonTechnology,
} from './ponTechUtils';

export interface OltBulkParseResult {
  onus: OnuDevice[];
  formatDetected: 'json' | 'csv' | 'cdata-table' | 'empty';
  warnings: string[];
}

function normalizeMac(raw: string): string | null {
  const cleaned = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (cleaned.length !== 12) return null;
  return cleaned.match(/.{2}/g)?.join(':') || null;
}

function extractGponSn(raw: string): string | null {
  const vendorSn = raw.match(/\b([A-Z]{4}[0-9A-F]{8})\b/i);
  if (vendorSn) return vendorSn[1].toUpperCase();
  const hex16 = raw.match(/\b([0-9A-F]{16})\b/i);
  if (hex16) return hex16[1].toUpperCase();
  return null;
}

function normalizePonPort(raw: string, fallbackIndex: number): string {
  const m = raw.match(/(?:PON|EPON|GPON|XGPON)?\s*0?\/?0?\/?(1[0-6]|[1-9])\b/i);
  if (m) return `PON${m[1]}`;
  const m2 = raw.match(/\b(?:PON|EPON|GPON)\s*(1[0-6]|[1-9])\b/i);
  if (m2) return `PON${m2[1]}`;
  return `PON${((fallbackIndex % 4) + 1)}`;
}

function normalizeStatus(raw: string, rxPowerDbm: number | null): OnuStatus {
  const lower = raw.trim().toLowerCase();
  if (!lower) {
    if (rxPowerDbm !== null && rxPowerDbm < -29) return 'LOS';
    return rxPowerDbm === null ? 'Offline' : 'Online';
  }
  if (lower.includes('dying') || lower.includes('power') || lower.includes('dgi')) {
    return 'Dying Gasp';
  }
  if (/\blos\b|\bloss\b/i.test(lower)) {
    return 'LOS';
  }
  // Check ALL closed / disabled / deactive / disconnected patterns BEFORE positive ('on'/'active') checks!
  if (
    /\boff\b|offline/i.test(lower) ||
    /\bdown\b/i.test(lower) ||
    lower.includes('inact') ||
    lower.includes('in-act') ||
    lower.includes('deact') ||
    lower.includes('non-act') ||
    lower.includes('not active') ||
    lower.includes('not online') ||
    lower.includes('discon') ||
    lower.includes('disabl') ||
    lower.includes('clos') ||
    lower.includes('susp') ||
    lower.includes('block') ||
    lower.includes('stop') ||
    lower.includes('lock') ||
    lower.includes('cancel') ||
    lower.includes('unreg') ||
    lower.includes('unauth') ||
    lower.includes('বন্ধ') ||
    lower.includes('নিষ্ক্রিয়') ||
    lower.includes('বিচ্ছিন্ন') ||
    /^(0|no|false|n)$/i.test(lower)
  ) {
    return 'Offline';
  }
  if (
    /\b(online|up|active|enabled?|working|running|connected)\b/i.test(lower) ||
    lower === '1' ||
    lower === 'yes' ||
    lower === 'true'
  ) {
    return 'Online';
  }
  if (rxPowerDbm !== null && rxPowerDbm < -29) return 'LOS';
  return rxPowerDbm === null ? 'Offline' : 'Online';
}

function stripHtmlToLines(input: string): string[] {
  if (!/<tr|<td|<table/i.test(input)) {
    return input.split(/\r?\n/);
  }
  // Convert HTML table rows into tab-separated lines
  return input
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .split(/\r?\n/);
}

function makeOnuFromFields(
  partial: {
    ponPortId: string;
    onuIndex: number;
    name: string;
    mac: string;
    clientMacs?: string[];
    sn?: string;
    model?: string;
    status: OnuStatus;
    rxPowerDbm: number | null;
    txPowerDbm: number | null;
    distanceKm: number;
    vlanId?: number;
    downLimitMbps?: number;
    upLimitMbps?: number;
    rxMbps?: number;
    txMbps?: number;
    location?: string;
    ponPortLabel?: string;
    ponTechnology?: string;
    offlineReason?: string;
    uptime?: string;
    temperatureC?: number | null;
    voltageV?: number | null;
    biasMa?: number | null;
    lastOnlineTime?: string;
    lastOfflineTime?: string;
    splitterRatio?: string;
    tjCount?: number;
    oltHost?: string;
    oltLabel?: string;
  },
  seq: number
): OnuDevice {
  const ponNum = Number(partial.ponPortId.replace('PON', '')) || 1;
  const isOnline = partial.status === 'Online';
  const highLoss = partial.rxPowerDbm !== null && partial.rxPowerDbm < -25.5;
  const rxMbps =
    partial.rxMbps !== undefined
      ? partial.rxMbps
      : isOnline
      ? Number((8.5 + ((seq * 13) % 450) / 10).toFixed(1))
      : 0;
  const txMbps =
    partial.txMbps !== undefined
      ? partial.txMbps
      : isOnline
      ? Number((rxMbps * 0.34).toFixed(1))
      : 0;
  const trafficActive = isOnline && rxMbps > 0.05;
  const tech = inferPonTechnology({
    ponTechnology: partial.ponTechnology,
    model: partial.model,
    sn: partial.sn,
    ponPortLabel: partial.ponPortLabel || partial.ponPortId,
    location: partial.location,
  });
  const cleanHost = partial.oltHost?.trim() || undefined;
  const hostSlug = cleanHost ? cleanHost.replace(/[^a-zA-Z0-9]/g, '_') : `s${seq}`;
  const resolvedSplitter =
    partial.splitterRatio && /^(None|1:2|1:4|1:8|1:16|1:32|1:64)$/i.test(partial.splitterRatio.trim())
      ? partial.splitterRatio.trim() === 'none'
        ? 'None'
        : partial.splitterRatio.trim()
      : partial.distanceKm > 2.0
      ? '1:16'
      : '1:8';
  const resolvedTjCount =
    partial.tjCount !== undefined && Number.isFinite(partial.tjCount) && partial.tjCount >= 1
      ? Math.max(1, Math.round(partial.tjCount))
      : Math.max(1, Math.min(8, Math.round(partial.distanceKm * 1.6) || 2));

  return {
    id: `onu-sync-${hostSlug}-${partial.mac.replace(/:/g, '').slice(-6)}-${seq}`,
    ponPortId: partial.ponPortId,
    onuIndex: partial.onuIndex,
    name: partial.name || `${partial.ponPortId}-ONU-${partial.onuIndex}`,
    model: partial.model?.trim() || getDefaultModelForPonTech(tech),
    mac: partial.mac,
    ...(partial.clientMacs && partial.clientMacs.length > 0
      ? { clientMacs: partial.clientMacs }
      : {}),
    sn: partial.sn?.trim() || `CDTC${partial.mac.replace(/:/g, '').slice(-8)}`,
    ip: `192.168.${80 + ponNum}.${10 + (partial.onuIndex % 240)}`,
    status: partial.status,
    active: isOnline,
    hasAlarm: partial.status === 'LOS' || partial.status === 'Dying Gasp' || highLoss,
    rxPowerDbm: partial.rxPowerDbm,
    txPowerDbm: partial.txPowerDbm ?? (isOnline ? 2.1 : null),
    oltRxPowerDbm:
      partial.rxPowerDbm !== null && isOnline
        ? Number((partial.rxPowerDbm - 1.55).toFixed(2))
        : null,
    distanceKm: Number(partial.distanceKm.toFixed(3)),
    uptime: partial.uptime?.trim() || (isOnline ? `${(seq % 5) + 1}d 08h 15m` : '-'),
    temperatureC: partial.temperatureC ?? (isOnline ? 43.2 : null),
    vlanId: partial.vlanId || 200 + ponNum,
    lineProfile: 'LP-FTTH-100M',
    downLimitMbps: partial.downLimitMbps || 100,
    upLimitMbps: partial.upLimitMbps || 50,
    rxMbps,
    txMbps,
    trafficActive,
    packetLossPct: !isOnline ? 100 : highLoss ? 2.4 : 0,
    crcErrors: partial.status === 'LOS' ? 92 : highLoss ? 24 : 0,
    splitterRatio: resolvedSplitter,
    tjCount: resolvedTjCount,
    lanPorts: [
      {
        port: 1,
        link: trafficActive ? 'Up' : 'Down',
        speed: trafficActive ? '1000M' : '-',
      },
    ],
    lastSeen: partial.lastOnlineTime?.trim() || new Date().toISOString().slice(0, 19).replace('T', ' '),
    location: partial.location || `${partial.ponPortId} · ${tech}`,
    ponTechnology: tech,
    offlineReason: partial.offlineReason?.trim() || undefined,
    voltageV: partial.voltageV ?? null,
    biasMa: partial.biasMa ?? null,
    lastOnlineTime: partial.lastOnlineTime?.trim() || undefined,
    lastOfflineTime: partial.lastOfflineTime?.trim() || undefined,
    oltHost: cleanHost,
    oltLabel: partial.oltLabel?.trim() || (cleanHost ? `OLT (${cleanHost})` : undefined),
  };
}

export function parseOltBulkText(rawText: string): OltBulkParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { onus: [], formatDetected: 'empty', warnings: ['কোনো ডেটা পাওয়া যায়নি।'] };
  }

  // 1. JSON array support
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed.onus) ? parsed.onus : [];
      if (arr.length > 0) {
        const onus: OnuDevice[] = arr.map((item: Record<string, unknown>, idx: number) => {
          const itemSn = item.sn ? String(item.sn).trim() : '';
          const mac =
            normalizeMac(String(item.mac || '')) ||
            (itemSn ? deriveSyntheticMacFromSn(itemSn) : '') ||
            `E0:67:B3:99:${((idx >> 8) & 0xff).toString(16).padStart(2, '0').toUpperCase()}:${(
              idx & 0xff
            )
              .toString(16)
              .padStart(2, '0')
              .toUpperCase()}`;
          const rx =
            item.rxPowerDbm !== undefined && item.rxPowerDbm !== null
              ? Number(item.rxPowerDbm)
              : null;
          const dist =
            item.distanceKm !== undefined
              ? Number(item.distanceKm)
              : item.distanceMeters !== undefined
              ? Number(item.distanceMeters) / 1000
              : 1.2;
          const rawPonLabel = String(item.ponPortId || item.pon || '');
          const pon = normalizePonPort(rawPonLabel, idx);
          const status = normalizeStatus(String(item.status || ''), rx);
          const clientMacs = Array.isArray(item.clientMacs)
            ? item.clientMacs
                .map((m) => normalizeMac(String(m)))
                .filter((m): m is string => Boolean(m))
            : [];
          return makeOnuFromFields(
            {
              ponPortId: pon,
              ponPortLabel: rawPonLabel,
              onuIndex: Number(item.onuIndex) || idx + 1,
              name: String(item.name || item.description || `ONU-${idx + 1}`),
              mac,
              clientMacs,
              sn: itemSn || undefined,
              model: item.model ? String(item.model) : undefined,
              status,
              rxPowerDbm: Number.isFinite(rx as number) ? rx : null,
              txPowerDbm: item.txPowerDbm !== undefined ? Number(item.txPowerDbm) : null,
              distanceKm: Number.isFinite(dist) ? dist : 1.0,
              vlanId: item.vlanId ? Number(item.vlanId) : undefined,
              rxMbps: item.rxMbps !== undefined ? Number(item.rxMbps) : undefined,
              txMbps: item.txMbps !== undefined ? Number(item.txMbps) : undefined,
              location: item.location ? String(item.location) : undefined,
              ponTechnology: item.ponTechnology ? String(item.ponTechnology) : undefined,
              offlineReason: item.offlineReason ? String(item.offlineReason) : undefined,
              uptime: item.uptime ? String(item.uptime) : undefined,
              temperatureC: item.temperatureC !== undefined && item.temperatureC !== null ? Number(item.temperatureC) : undefined,
              voltageV: item.voltageV !== undefined && item.voltageV !== null ? Number(item.voltageV) : undefined,
              biasMa: item.biasMa !== undefined && item.biasMa !== null ? Number(item.biasMa) : undefined,
              lastOnlineTime: item.lastOnlineTime ? String(item.lastOnlineTime) : undefined,
              lastOfflineTime: item.lastOfflineTime ? String(item.lastOfflineTime) : undefined,
              splitterRatio: item.splitterRatio ? String(item.splitterRatio) : undefined,
              tjCount: item.tjCount !== undefined && item.tjCount !== null ? Number(item.tjCount) : undefined,
              oltHost: item.oltHost ? String(item.oltHost) : undefined,
              oltLabel: item.oltLabel ? String(item.oltLabel) : undefined,
            },
            idx + 1
          );
        });
        return { onus, formatDetected: 'json', warnings: [] };
      }
    } catch {
      // fall through to line parser
    }
  }

  // Preprocess raw C-DATA sidebar tree HTML (subonu1..subonu16 with <li id=... title=ONU1[MAC/SN]> + li2-img1/2.png)
  const sidebarOnus: OnuDevice[] = [];
  if (/subonu([1-9]\d*)/i.test(trimmed) && /<li\b/i.test(trimmed)) {
    const seenSideKeys = new Set<string>();
    const secRe = /id=["']?subonu([1-9]\d*)["']?[^>]*>([\s\S]*?)<\/ul>/gi;
    let secM: RegExpExecArray | null;
    while ((secM = secRe.exec(trimmed)) !== null) {
      const ponPortId = `PON${secM[1]}`;
      const section = secM[2];
      let idx = 1;
      for (const lm of section.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/gi)) {
        const attrs = lm[1];
        const inner = lm[2];
        const combined = `${attrs} ${inner}`;
        const macM = combined.match(/([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}/);
        const rawSn = extractGponSn(combined);
        const mac = macM ? normalizeMac(macM[0]) : rawSn ? deriveSyntheticMacFromSn(rawSn) : null;
        if (!mac) continue;
        const dedupeKey = `${ponPortId}:${mac}`;
        if (seenSideKeys.has(dedupeKey)) continue;
        seenSideKeys.add(dedupeKey);
        const titleM = attrs.match(/\btitle=['"]?([^\n>'"]+)['"]?/i);
        const name = (titleM?.[1] || `ONU${idx}`).replace(/\[[^\]]*\]/g, '').trim();
        const onuIdxM = name.match(/(\d+)$/);
        const onuIndex = onuIdxM ? parseInt(onuIdxM[1], 10) : idx;
        const isUp = /li2-img2\.png/i.test(inner);
        const inferredTech = /\bxpon\b/i.test(combined)
          ? 'XPON'
          : /\bgpon\b/i.test(combined) || (rawSn && !macM)
          ? 'GPON'
          : undefined;
        sidebarOnus.push(
          makeOnuFromFields(
            {
              ponPortId,
              onuIndex,
              name,
              mac,
              sn: rawSn || undefined,
              status: isUp ? 'Online' : 'Offline',
              rxPowerDbm: null,
              txPowerDbm: null,
              distanceKm: 1.1,
              ponTechnology: inferredTech,
            },
            sidebarOnus.length + 1
          )
        );
        idx++;
      }
    }
    if (sidebarOnus.length > 0) {
      return { onus: sidebarOnus, formatDetected: 'cdata-table', warnings: [] };
    }
  }

  const lines = stripHtmlToLines(trimmed)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const parsedOnus: OnuDevice[] = [];
  const seenMacs = new Set<string>();
  const ponCounters: Record<string, number> = { PON1: 0, PON2: 0, PON3: 0, PON4: 0 };
  const warnings: string[] = [];

function splitDelimitedOltRow(line: string, delim: ',' | '\t'): string[] {
  if (delim === '\t') {
    return line.split('\t').map((c) => c.trim().replace(/^"|"$/g, ''));
  }
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

  // Check if CSV/Excel table with header (scans top 15 lines in case Excel sheet has title banner rows)
  let headerIdx = -1;
  let headerDelim: ',' | '\t' = ',';
  for (let idx = 0; idx < Math.min(15, lines.length); idx++) {
    const line = lines[idx];
    const lower = line.toLowerCase();
    if (
      (lower.includes('mac') ||
        lower.includes('sn') ||
        lower.includes('serial') ||
        (lower.includes('pon') &&
          (lower.includes('rx') || lower.includes('onu') || lower.includes('ont')))) &&
      (line.includes(',') || line.includes('\t'))
    ) {
      const testDelim: ',' | '\t' = line.includes('\t') ? '\t' : ',';
      const cells = splitDelimitedOltRow(line, testDelim);
      if (cells.filter(Boolean).length >= 2) {
        headerIdx = idx;
        headerDelim = testDelim;
        break;
      }
    }
  }

  if (headerIdx >= 0) {
    const headers = splitDelimitedOltRow(lines[headerIdx], headerDelim).map((h) => h.toLowerCase());
    const col = (keys: string[]) => {
      for (const k of keys) {
        const idx = headers.findIndex((h) => h.includes(k));
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const iPon = col(['pon_port', 'pon', 'port']);
    const iId = col(['onu_id', 'ont_id', 'onuid', 'ontid', 'onu index', 'index', 'sl', 'id']);
    const iName = col(['onu_name', 'ont_name', 'name', 'desc', 'label', 'user', 'client', 'customer', 'নাম']);
    const iClientMacs = col(['client_macs', 'client_mac', 'router_mac', 'fdb_mac']);
    const iMac = (() => {
      const exactIdx = headers.findIndex((h, idx) => idx !== iClientMacs && (h === 'mac' || h === 'onu_mac'));
      if (exactIdx >= 0) return exactIdx;
      return headers.findIndex((h, idx) => idx !== iClientMacs && h.includes('mac'));
    })();
    const iSn = col(['ont_sn', 'onu_sn', 'gpon_sn', 'sn', 'serial']);
    const iStatus = col([
      'onu_status',
      'ont_status',
      'oper_status',
      'run_state',
      'online',
      'status',
      'state',
      'link',
      'conn',
      'admin',
      'active',
      'enable',
    ]);
    const iActive = col(['active', 'admin_state', 'admin', 'enable']);
    const iRx = col(['rx_dbm', 'rx power', 'rxpower', 'rx(', 'rx']);
    const iTx = col(['tx_dbm', 'tx power', 'txpower', 'tx(', 'tx']);
    const iLen = col(['length', 'dist', 'meter', 'km']);
    const iVlan = col(['vlan']);
    const iDown = col(['down', 'rx_mbps']);
    const iUp = col(['up', 'tx_mbps']);
    const iLoc = col(['loc', 'area', 'addr']);
    const iTech = col(['pon_tech', 'pon_mode', 'ont_type', 'onu_type', 'tech', 'type', 'mode', 'xpon', 'gpon', 'epon']);
    const iReason = col(['offlinereason', 'offline_reason', 'reason']);
    const iUptime = col(['uptime', 'duration', 'registime']);
    const iTemp = col(['temp_c', 'temp']);
    const iVolt = col(['voltage_v', 'voltage', 'volt']);
    const iBias = col(['bias_ma', 'bias']);
    const iModel = col(['model', 'eqid', 'ont_model', 'onu_model']);
    const iLastOn = col(['last_online', 'lastonline']);
    const iLastOff = col(['last_offline', 'lastoffline']);
    const iSplitter = col(['splitter', 'splitter_ratio']);
    const iTj = col(['tj_count', 'tjcount', 'tj_box', 'splice']);
    const iOltHost = col(['olt_host', 'olthost', 'olt_ip', 'olt']);

    for (let r = headerIdx + 1; r < lines.length; r++) {
      const cells = splitDelimitedOltRow(lines[r], headerDelim);
      if (cells.length < 2) continue;

      const rawMac = iMac >= 0 ? cells[iMac] || '' : lines[r];
      const macMatch = rawMac.match(/([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}|([0-9a-fA-F]{4}\.){2}[0-9a-fA-F]{4}/);
      const rawSnVal = iSn >= 0 ? (cells[iSn] || '').trim() : '';
      const parsedSn = rawSnVal || extractGponSn(lines[r]) || '';
      const mac =
        (macMatch ? normalizeMac(macMatch[0]) : normalizeMac(rawMac)) ||
        (parsedSn ? deriveSyntheticMacFromSn(parsedSn) : null);
      const rowOltHost = iOltHost >= 0 && cells[iOltHost] ? cells[iOltHost].trim() : '';
      const dedupeKey = `${rowOltHost}::${mac || ''}::${parsedSn}`;
      if (!mac || seenMacs.has(dedupeKey)) continue;
      seenMacs.add(dedupeKey);

      const clientMacs =
        iClientMacs >= 0 && cells[iClientMacs]
          ? Array.from(
              new Set(
                cells[iClientMacs]
                  .split(/[;|,\s]+/)
                  .map((tok) => normalizeMac(tok))
                  .filter((m): m is string => Boolean(m && m !== mac))
              )
            )
          : [];

      const rawPonCell = iPon >= 0 ? cells[iPon] || '' : lines[r];
      const ponPortId = normalizePonPort(rawPonCell, parsedOnus.length);
      ponCounters[ponPortId] = (ponCounters[ponPortId] || 0) + 1;

      const rxRaw = iRx >= 0 ? parseFloat((cells[iRx] || '').replace(/[^0-9.-]/g, '')) : NaN;
      // Optical Rx 0.00 / > -1 / < -45 indicates no live fiber signal -> null (Offline)
      const rxPowerDbm = Number.isFinite(rxRaw) && rxRaw <= -1 && rxRaw >= -45 ? rxRaw : null;
      const txRaw = iTx >= 0 ? parseFloat((cells[iTx] || '').replace(/[^0-9.-]/g, '')) : NaN;
      const txPowerDbm = Number.isFinite(txRaw) && txRaw !== 0 ? txRaw : null;

      let distanceKm = 1.1;
      if (iLen >= 0 && cells[iLen]) {
        const lenStr = cells[iLen].toLowerCase();
        const num = parseFloat(lenStr.replace(/[^0-9.]/g, ''));
        if (Number.isFinite(num)) {
          distanceKm = lenStr.includes('km') || (headers[iLen]?.includes('km') && num < 40) ? num : num / 1000;
        }
      }

      const rawStatusCell = iStatus >= 0 ? cells[iStatus] || '' : '';
      const rawActiveCell = iActive >= 0 ? cells[iActive] || '' : '';
      const combinedStatusInput = `${rawStatusCell} ${rawActiveCell}`.trim();
      const status = normalizeStatus(combinedStatusInput, rxPowerDbm);
      const downParsed = iDown >= 0 ? parseFloat((cells[iDown] || '').replace(/[^0-9.]/g, '')) : NaN;
      const upParsed = iUp >= 0 ? parseFloat((cells[iUp] || '').replace(/[^0-9.]/g, '')) : NaN;
      const explicitInactive =
        status !== 'Online' ||
        /^(0|no|false|off|disable|disabled|deactive|closed|বন্ধ)$/i.test(rawActiveCell.trim());
      const onuIndex =
        iId >= 0 && parseInt(cells[iId], 10) > 0
          ? parseInt(cells[iId], 10)
          : ponCounters[ponPortId];

      const tempParsed = iTemp >= 0 ? parseFloat((cells[iTemp] || '').replace(/[^0-9.-]/g, '')) : NaN;
      const voltParsed = iVolt >= 0 ? parseFloat((cells[iVolt] || '').replace(/[^0-9.-]/g, '')) : NaN;
      const biasParsed = iBias >= 0 ? parseFloat((cells[iBias] || '').replace(/[^0-9.-]/g, '')) : NaN;

      parsedOnus.push(
        makeOnuFromFields(
          {
            ponPortId,
            onuIndex,
            name: (iName >= 0 ? cells[iName] : '') || `Line-${ponPortId}-${onuIndex}`,
            mac,
            clientMacs,
            sn: parsedSn || undefined,
            model: iModel >= 0 && cells[iModel] ? cells[iModel] : undefined,
            status,
            rxPowerDbm,
            txPowerDbm,
            distanceKm,
            vlanId: iVlan >= 0 ? parseInt(cells[iVlan], 10) || undefined : undefined,
            rxMbps: explicitInactive ? 0 : Number.isFinite(downParsed) ? downParsed : undefined,
            txMbps: explicitInactive ? 0 : Number.isFinite(upParsed) ? upParsed : undefined,
            location: iLoc >= 0 ? cells[iLoc] : undefined,
            ponPortLabel: iPon >= 0 ? cells[iPon] : undefined,
            ponTechnology: iTech >= 0 && cells[iTech] ? cells[iTech] : undefined,
            offlineReason: iReason >= 0 && cells[iReason] ? cells[iReason] : undefined,
            uptime: iUptime >= 0 && cells[iUptime] ? cells[iUptime] : undefined,
            temperatureC: Number.isFinite(tempParsed) ? tempParsed : undefined,
            voltageV: Number.isFinite(voltParsed) ? voltParsed : undefined,
            biasMa: Number.isFinite(biasParsed) ? biasParsed : undefined,
            lastOnlineTime: iLastOn >= 0 && cells[iLastOn] ? cells[iLastOn] : undefined,
            lastOfflineTime: iLastOff >= 0 && cells[iLastOff] ? cells[iLastOff] : undefined,
            splitterRatio: iSplitter >= 0 && cells[iSplitter] ? cells[iSplitter] : undefined,
            tjCount: iTj >= 0 && parseInt(cells[iTj], 10) > 0 ? parseInt(cells[iTj], 10) : undefined,
            oltHost: rowOltHost || undefined,
          },
          parsedOnus.length + 1
        )
      );
    }

    if (parsedOnus.length > 0) {
      return { onus: parsedOnus, formatDetected: 'csv', warnings };
    }
  }

  // 2. Smart unstructured C-Data Web UI copy-paste / CLI dump parser (supports EPON MAC & GPON SN)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const macMatch = line.match(
      /([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}|([0-9a-fA-F]{4}\.){2}[0-9a-fA-F]{4}/
    );
    const snMatch = !macMatch ? extractGponSn(line) : extractGponSn(line);
    if (!macMatch && !snMatch) continue;

    const mac = macMatch
      ? normalizeMac(macMatch[0])
      : snMatch
      ? deriveSyntheticMacFromSn(snMatch)
      : null;
    if (!mac) continue;
    const dedupeKey = `${mac}::${snMatch || ''}`;
    if (seenMacs.has(dedupeKey)) continue;
    seenMacs.add(dedupeKey);

    const ponMatch = line.match(
      /(?:PON|EPON|GPON|XGPON)?\s*0\/0\/(1[0-6]|[1-9])\b|\b(?:GPON|EPON|PON)\s*(1[0-6]|[1-9])\b/i
    );
    const ponPortId = ponMatch
      ? `PON${ponMatch[1] || ponMatch[2]}`
      : normalizePonPort(line, parsedOnus.length);
    ponCounters[ponPortId] = (ponCounters[ponPortId] || 0) + 1;

    // Extract OLT/ONU index (e.g. 0/0/1:14 or 0/0/1/14)
    const idMatch = line.match(/0\/0\/(?:1[0-6]|[1-9])\s*[:/]\s*(\d+)/) || line.match(/^\s*(\d{1,3})\s+/);
    const onuIndex = idMatch ? parseInt(idMatch[1], 10) : ponCounters[ponPortId];

    // Extract optical powers (-35 to +8 dBm)
    const dbmMatches = [...line.matchAll(/(-\d{1,2}(?:\.\d{1,2})?)\s*(?:dBm)?/gi)].map((m) =>
      parseFloat(m[1])
    );
    const rxPowerDbm =
      dbmMatches.find((n) => n <= -5 && n >= -45) ?? null;

    // Extract distance in meters or km
    let distanceKm = 1.0 + ((parsedOnus.length * 17) % 240) / 100;
    const meterMatch = line.match(/(\d{2,5})\s*m\b/i);
    const kmMatch = line.match(/(\d+(?:\.\d+)?)\s*km\b/i);
    if (kmMatch) {
      distanceKm = parseFloat(kmMatch[1]);
    } else if (meterMatch) {
      distanceKm = parseInt(meterMatch[1], 10) / 1000;
    }

    const techMatch = line.match(/\b(XPON|GPON|GEPON|EPON)\b/i);
    const modelMatch = line.match(
      /\b(FD511G-X|FD514G|FD60\d\w*|F660V?[\d.]*|F601\w*|F670\w*|HG8\d{3}\w*|EG8\d{3}\w*|HG102\w*|245Q|FD10\d\w*|FD20\d\w*)\b/i
    );

    // Extract subscriber / ONU name token (longest alpha-dash token not matching status/mac/pon/sn)
    const tokens = line
      .replace(macMatch?.[0] || '', ' ')
      .replace(snMatch || '', ' ')
      .split(/[\t,|]+|\s{2,}/)
      .map((t) => t.trim())
      .filter(Boolean);

    const candidateName =
      tokens.find(
        (t) =>
          /[a-zA-Z\u0980-\u09FF]{2,}/.test(t) &&
          !/^(online|offline|los|dying|up|down|pon|epon|gpon|xpon|gepon|dbm)$/i.test(t) &&
          !/^0\/0\/\d+/.test(t) &&
          !(modelMatch && t.toLowerCase() === modelMatch[1].toLowerCase())
      ) || `${ponPortId}-ONU-${onuIndex}`;

    // Strip candidate name/location before inferring status so words inside names don't trigger Online
    const statusTextToCheck = tokens
      .filter((t) => t !== candidateName)
      .join(' ');
    const status = normalizeStatus(statusTextToCheck || line, rxPowerDbm);

    parsedOnus.push(
      makeOnuFromFields(
        {
          ponPortId,
          ponPortLabel: ponMatch?.[0] || line,
          onuIndex,
          name: candidateName.slice(0, 40),
          mac,
          sn: snMatch || undefined,
          model: modelMatch?.[1] || undefined,
          ponTechnology: techMatch?.[1] || (!macMatch && snMatch ? 'GPON' : undefined),
          status,
          rxPowerDbm,
          txPowerDbm: status === 'Online' ? 2.1 : null,
          distanceKm,
        },
        parsedOnus.length + 1
      )
    );
  }

  if (parsedOnus.length === 0) {
    warnings.push(
      'কোনো বৈধ MAC অ্যাড্রেস বা ONU টেবিল সারি শনাক্ত করা যায়নি। অনুগ্রহ করে CSV অথবা OLT টেবিল কপি করে পেস্ট করুন।'
    );
  }

  return {
    onus: parsedOnus,
    formatDetected: parsedOnus.length > 0 ? 'cdata-table' : 'empty',
    warnings,
  };
}

export function buildOltCsvTemplate(onus: OnuDevice[]): string {
  const header =
    'PON,ONU_ID,Name,MAC,SN,Status,Rx_dBm,Tx_dBm,Length_m,VLAN,Down_Mbps,Up_Mbps,Location,Tech,OfflineReason,Uptime,Temp_C,Client_MACs';
  const rows = onus.map((o) =>
    [
      o.ponPortId,
      o.onuIndex,
      `"${o.name.replace(/"/g, '""')}"`,
      o.mac,
      o.sn,
      o.status,
      o.rxPowerDbm ?? '',
      o.txPowerDbm ?? '',
      Math.round(o.distanceKm * 1000),
      o.vlanId,
      o.rxMbps,
      o.txMbps,
      `"${o.location.replace(/"/g, '""')}"`,
      `"${(o.ponTechnology || 'EPON').replace(/"/g, '""')}"`,
      `"${(o.offlineReason || '').replace(/"/g, '""')}"`,
      `"${o.uptime.replace(/"/g, '""')}"`,
      o.temperatureC ?? '',
      `"${(o.clientMacs || []).join(';')}"`,
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
