import type {
  CustomerProfile,
  CustomerRouterConfig,
  FiberCoreHop,
  OnuDevice,
  OnuFiberRouteConfig,
  OnuLanPort,
  OnuStatus,
  RouterBrandKey,
} from '../types/olt';
import { inferPonTechnology } from './ponTechUtils';

export const QUARANTINE_CHUNK_SEPARATOR = '\n<!--CHUNK-->\n';

const VALID_ONU_STATUSES = new Set<OnuStatus>(['Online', 'Offline', 'Dying Gasp', 'LOS']);
const VALID_BILLING_STATUSES = new Set<CustomerProfile['billingStatus']>([
  'Active',
  'Due',
  'Suspended',
]);

export function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/[^\d.+-]/g, '');
    if (!cleaned || cleaned === '-' || cleaned === '+' || cleaned === '.') return null;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function toBool(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'up') return true;
    if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'down') return false;
  }
  return fallback;
}

export function toCleanString(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return fallback;
}

export function normalizeMacKey(mac: unknown): string {
  if (typeof mac !== 'string') return '';
  const hex = mac.toUpperCase().replace(/[^0-9A-F]/g, '');
  if (hex.length !== 12) return mac.trim().toUpperCase();
  return hex.match(/.{1,2}/g)?.join(':') || '';
}

function normalizeOnuStatus(raw: unknown, activeHint?: unknown, offlineReason?: unknown): OnuStatus {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (VALID_ONU_STATUSES.has(trimmed as OnuStatus)) {
      return trimmed as OnuStatus;
    }
    const lower = trimmed.toLowerCase();
    if (lower.includes('dying') || lower.includes('gasp') || lower.includes('power')) {
      return 'Dying Gasp';
    }
    if (lower.includes('los') || lower.includes('fiber') || lower.includes('cut')) {
      return 'LOS';
    }
    if (lower === 'up' || lower.includes('online') || lower === 'working') {
      return 'Online';
    }
    if (lower === 'down' || lower.includes('offline')) {
      return 'Offline';
    }
  }
  if (typeof offlineReason === 'string') {
    const reasonLower = offlineReason.toLowerCase();
    if (reasonLower.includes('gasp') || reasonLower.includes('power')) return 'Dying Gasp';
    if (reasonLower.includes('los')) return 'LOS';
  }
  return toBool(activeHint, false) ? 'Online' : 'Offline';
}

function normalizeBillingStatus(raw: unknown): CustomerProfile['billingStatus'] {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (VALID_BILLING_STATUSES.has(trimmed as CustomerProfile['billingStatus'])) {
      return trimmed as CustomerProfile['billingStatus'];
    }
    const lower = trimmed.toLowerCase();
    if (
      lower.includes('suspend') ||
      lower.includes('block') ||
      lower.includes('lock') ||
      lower.includes('expir') ||
      lower.includes('inactive')
    ) {
      return 'Suspended';
    }
    if (
      lower.includes('due') ||
      lower.includes('unpaid') ||
      lower.includes('pending') ||
      lower.includes('overdue')
    ) {
      return 'Due';
    }
  }
  return 'Active';
}

function normalizeLanPorts(raw: unknown, onuStatus: OnuStatus): OnuLanPort[] {
  if (Array.isArray(raw) && raw.length > 0) {
    const clean: OnuLanPort[] = [];
    raw.forEach((item, idx) => {
      if (!isPlainRecord(item)) return;
      const portNum = toFiniteNumber(item.port);
      const port = portNum !== null && portNum >= 1 ? Math.round(portNum) : idx + 1;
      const linkRaw = toCleanString(item.link).toLowerCase();
      const link: 'Up' | 'Down' =
        linkRaw === 'up'
          ? 'Up'
          : linkRaw === 'down'
          ? 'Down'
          : onuStatus === 'Online' && idx === 0
          ? 'Up'
          : 'Down';
      const speed = toCleanString(item.speed, link === 'Up' ? '1000M' : 'Down') || '1000M';
      clean.push({ port, link, speed });
    });
    if (clean.length > 0) return clean;
  }
  return [{ port: 1, link: onuStatus === 'Online' ? 'Up' : 'Down', speed: '1000M' }];
}

function normalizeFiberRoute(raw: unknown): OnuFiberRouteConfig | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const route: OnuFiberRouteConfig = {};
  if (typeof raw.cableType === 'string') route.cableType = raw.cableType;
  if (typeof raw.feederArea === 'string') route.feederArea = raw.feederArea;
  if (typeof raw.primaryTjName === 'string') route.primaryTjName = raw.primaryTjName;
  if (typeof raw.splitterName === 'string') route.splitterName = raw.splitterName;
  const sc = toFiniteNumber(raw.splitterCoreNumber);
  if (sc !== null) route.splitterCoreNumber = Math.max(1, Math.round(sc));
  const tc = toFiniteNumber(raw.tubeColorNumber);
  if (tc !== null) route.tubeColorNumber = Math.max(1, Math.round(tc));
  if (typeof raw.updatedAt === 'string') route.updatedAt = raw.updatedAt;
  if (Array.isArray(raw.hops)) {
    const hops: FiberCoreHop[] = [];
    raw.hops.forEach((hop, idx) => {
      if (!isPlainRecord(hop)) return;
      const fromCore = toFiniteNumber(hop.fromCoreNumber);
      const toCore = toFiniteNumber(hop.toCoreNumber);
      const dist = toFiniteNumber(hop.distanceMeters);
      hops.push({
        id: toCleanString(hop.id, `hop-${idx + 1}`),
        segmentLabel: toCleanString(hop.segmentLabel, `Segment ${idx + 1}`),
        fromLocation: toCleanString(hop.fromLocation, 'OLT'),
        tjBoxName: toCleanString(hop.tjBoxName, 'TJ Box'),
        cableSpec: toCleanString(hop.cableSpec, '12 Core'),
        fromCoreNumber: fromCore !== null ? Math.max(1, Math.round(fromCore)) : 1,
        toCoreNumber: toCore !== null ? Math.max(1, Math.round(toCore)) : 1,
        ...(dist !== null && dist >= 0 ? { distanceMeters: dist } : {}),
        ...(typeof hop.note === 'string' && hop.note.trim() ? { note: hop.note.trim() } : {}),
      });
    });
    route.hops = hops;
  }
  return Object.keys(route).length > 0 ? route : undefined;
}

export function normalizeOnuRecord(raw: Record<string, unknown>, fallbackIndex = 0): OnuDevice {
  const normalizedStatus = normalizeOnuStatus(raw.status, raw.active, raw.offlineReason);
  const active =
    raw.active !== undefined
      ? toBool(raw.active, normalizedStatus === 'Online')
      : normalizedStatus === 'Online';
  const hasAlarm =
    raw.hasAlarm !== undefined
      ? toBool(raw.hasAlarm, normalizedStatus === 'LOS' || normalizedStatus === 'Dying Gasp')
      : normalizedStatus === 'LOS' || normalizedStatus === 'Dying Gasp';

  const rxPowerDbm = toFiniteNumber(raw.rxPowerDbm);
  const txPowerDbm = toFiniteNumber(raw.txPowerDbm);
  const oltRxPowerDbm = toFiniteNumber(raw.oltRxPowerDbm);
  const temperatureC = toFiniteNumber(raw.temperatureC);
  const distanceRaw = toFiniteNumber(raw.distanceKm);
  const onuIndexRaw = toFiniteNumber(raw.onuIndex);
  const vlanRaw = toFiniteNumber(raw.vlanId);
  const downLimitRaw = toFiniteNumber(raw.downLimitMbps);
  const upLimitRaw = toFiniteNumber(raw.upLimitMbps);
  const rxMbpsRaw = toFiniteNumber(raw.rxMbps);
  const txMbpsRaw = toFiniteNumber(raw.txMbps);
  const lossRaw = toFiniteNumber(raw.packetLossPct);
  const crcRaw = toFiniteNumber(raw.crcErrors);
  const tjRaw = toFiniteNumber(raw.tjCount);

  const macNorm =
    normalizeMacKey(raw.mac) ||
    `00:00:00:00:00:${String((fallbackIndex + 1) % 99).padStart(2, '0')}`;
  const ponPortId = toCleanString(raw.ponPortId, 'PON1') || 'PON1';
  const onuIndex = onuIndexRaw !== null ? Math.max(0, Math.round(onuIndexRaw)) : fallbackIndex + 1;
  const rxMbps = rxMbpsRaw !== null ? Math.max(0, rxMbpsRaw) : 0;
  const txMbps = txMbpsRaw !== null ? Math.max(0, txMbpsRaw) : 0;

  const clientMacs = Array.isArray(raw.clientMacs)
    ? Array.from(
        new Set(
          raw.clientMacs
            .map((m) => normalizeMacKey(m))
            .filter((m) => Boolean(m))
        )
      )
    : undefined;

  const fiberRoute = normalizeFiberRoute(raw.fiberRoute);
  const voltageV = toFiniteNumber(raw.voltageV);
  const biasMa = toFiniteNumber(raw.biasMa);

  const result: OnuDevice = {
    id:
      toCleanString(raw.id) ||
      `onu-rec-${ponPortId.toLowerCase()}-${macNorm.replace(/:/g, '').toLowerCase() || fallbackIndex + 1}`,
    ponPortId,
    onuIndex,
    name: toCleanString(raw.name) || toCleanString(raw.sn) || `ONU-${ponPortId}-${onuIndex}`,
    model: toCleanString(raw.model, 'EPON/GPON ONU') || 'EPON/GPON ONU',
    mac: macNorm,
    sn: toCleanString(raw.sn, macNorm.replace(/:/g, '').slice(-8)) || macNorm.replace(/:/g, ''),
    ip: toCleanString(raw.ip, '0.0.0.0') || '0.0.0.0',
    status: normalizedStatus,
    active,
    hasAlarm,
    rxPowerDbm: rxPowerDbm !== null && rxPowerDbm >= -60 && rxPowerDbm <= 20 ? rxPowerDbm : null,
    txPowerDbm: txPowerDbm !== null && txPowerDbm >= -40 && txPowerDbm <= 25 ? txPowerDbm : null,
    oltRxPowerDbm:
      oltRxPowerDbm !== null && oltRxPowerDbm >= -60 && oltRxPowerDbm <= 20 ? oltRxPowerDbm : null,
    distanceKm: distanceRaw !== null && distanceRaw >= 0 ? distanceRaw : 0,
    uptime: toCleanString(raw.uptime, normalizedStatus === 'Online' ? '0d 00h' : '0m') || '0m',
    temperatureC:
      temperatureC !== null && temperatureC >= -40 && temperatureC <= 125 ? temperatureC : null,
    vlanId: vlanRaw !== null && vlanRaw >= 0 ? Math.round(vlanRaw) : 100,
    lineProfile: toCleanString(raw.lineProfile, 'Default') || 'Default',
    downLimitMbps: downLimitRaw !== null && downLimitRaw >= 0 ? downLimitRaw : 100,
    upLimitMbps: upLimitRaw !== null && upLimitRaw >= 0 ? upLimitRaw : 100,
    rxMbps,
    txMbps,
    trafficActive:
      raw.trafficActive !== undefined
        ? toBool(raw.trafficActive, normalizedStatus === 'Online' && (rxMbps > 0 || txMbps > 0))
        : normalizedStatus === 'Online' && (rxMbps > 0 || txMbps > 0),
    packetLossPct: lossRaw !== null ? Math.min(100, Math.max(0, lossRaw)) : 0,
    crcErrors: crcRaw !== null && crcRaw >= 0 ? Math.round(crcRaw) : 0,
    splitterRatio: toCleanString(raw.splitterRatio, '1:8') || '1:8',
    tjCount: tjRaw !== null && tjRaw >= 0 ? Math.round(tjRaw) : 1,
    lanPorts: normalizeLanPorts(raw.lanPorts, normalizedStatus),
    lastSeen: toCleanString(raw.lastSeen, new Date().toISOString()) || new Date().toISOString(),
    location: toCleanString(raw.location, 'Unknown') || 'Unknown',
  };

  if (clientMacs && clientMacs.length > 0) result.clientMacs = clientMacs;
  result.ponTechnology = inferPonTechnology({
    ponTechnology: typeof raw.ponTechnology === 'string' ? raw.ponTechnology : undefined,
    model: result.model,
    sn: result.sn,
    ponPortLabel: result.ponPortId,
    location: result.location,
    lineProfile: result.lineProfile,
  });
  if (typeof raw.offlineReason === 'string' && raw.offlineReason.trim()) {
    result.offlineReason = raw.offlineReason.trim();
  }
  if (voltageV !== null) result.voltageV = voltageV;
  if (biasMa !== null) result.biasMa = biasMa;
  if (typeof raw.lastOnlineTime === 'string' && raw.lastOnlineTime.trim()) {
    result.lastOnlineTime = raw.lastOnlineTime.trim();
  }
  if (typeof raw.lastOfflineTime === 'string' && raw.lastOfflineTime.trim()) {
    result.lastOfflineTime = raw.lastOfflineTime.trim();
  }
  if (typeof raw.customerWebUrl === 'string' && raw.customerWebUrl.trim()) {
    result.customerWebUrl = raw.customerWebUrl.trim();
  }
  if (fiberRoute) result.fiberRoute = fiberRoute;
  if (typeof raw.oltHost === 'string' && raw.oltHost.trim()) result.oltHost = raw.oltHost.trim();
  if (typeof raw.oltLabel === 'string' && raw.oltLabel.trim()) {
    result.oltLabel = raw.oltLabel.trim();
  }

  return result;
}

const VALID_ROUTER_BRANDS = new Set<RouterBrandKey>([
  'tp-link',
  'tenda',
  'mercusys',
  'mikrotik',
  'huawei',
  'cdata',
  'totolink',
  'dlink',
  'netis',
  'other',
]);

function normalizeRemoteRouter(raw: unknown): CustomerRouterConfig | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const brandRaw = toCleanString(raw.brand, 'other').toLowerCase() as RouterBrandKey;
  const brand: RouterBrandKey = VALID_ROUTER_BRANDS.has(brandRaw) ? brandRaw : 'other';
  const protocol = toCleanString(raw.protocol).toLowerCase() === 'https' ? 'https' : 'http';
  const portRaw = toFiniteNumber(raw.managementPort);
  const managementPort =
    portRaw !== null && portRaw >= 1 && portRaw <= 65535 ? Math.round(portRaw) : 8080;
  const wanRaw = toCleanString(raw.wanMode);
  const wanMode: CustomerRouterConfig['wanMode'] =
    wanRaw === 'nat-isp-lan' ||
    wanRaw === 'cgnat-mikrotik-nat' ||
    wanRaw === 'bridge-onu' ||
    wanRaw === 'public-pppoe'
      ? wanRaw
      : 'public-pppoe';
  const setupRaw = toCleanString(raw.setupStatus);
  const setupStatus: CustomerRouterConfig['setupStatus'] =
    setupRaw === 'ready' || setupRaw === 'guide-pending' || setupRaw === 'not-configured'
      ? setupRaw
      : toCleanString(raw.accessHost)
      ? 'guide-pending'
      : 'not-configured';

  const cfg: CustomerRouterConfig = {
    brand,
    protocol,
    accessHost: toCleanString(raw.accessHost),
    managementPort,
    wanMode,
    remoteMgmtEnabled: toBool(raw.remoteMgmtEnabled, false),
    adminUsername: toCleanString(raw.adminUsername, 'admin') || 'admin',
    setupStatus,
  };

  if (typeof raw.model === 'string' && raw.model.trim()) cfg.model = raw.model.trim();
  if (raw.tr069Enabled !== undefined) cfg.tr069Enabled = toBool(raw.tr069Enabled, false);
  if (typeof raw.passwordHint === 'string' && raw.passwordHint.trim()) {
    cfg.passwordHint = raw.passwordHint.trim();
  }
  if (raw.hasSavedPassword !== undefined) {
    cfg.hasSavedPassword = toBool(raw.hasSavedPassword, false);
  }
  if (typeof raw.wifiSsid === 'string' && raw.wifiSsid.trim()) {
    cfg.wifiSsid = raw.wifiSsid.trim();
  }
  if (typeof raw.lanIp === 'string' && raw.lanIp.trim()) cfg.lanIp = raw.lanIp.trim();
  if (typeof raw.lastProbedAt === 'string' && raw.lastProbedAt.trim()) {
    cfg.lastProbedAt = raw.lastProbedAt.trim();
  }
  if (raw.lastReachable !== undefined) cfg.lastReachable = toBool(raw.lastReachable, false);
  const latMs = toFiniteNumber(raw.lastLatencyMs);
  if (latMs !== null && latMs >= 0) cfg.lastLatencyMs = Math.round(latMs);
  if (typeof raw.lastDetectedTitle === 'string' && raw.lastDetectedTitle.trim()) {
    cfg.lastDetectedTitle = raw.lastDetectedTitle.trim();
  }
  if (typeof raw.lastProbeMessage === 'string' && raw.lastProbeMessage.trim()) {
    cfg.lastProbeMessage = raw.lastProbeMessage.trim();
  }
  if (typeof raw.notes === 'string' && raw.notes.trim()) cfg.notes = raw.notes.trim();
  if (typeof raw.updatedAt === 'string' && raw.updatedAt.trim()) cfg.updatedAt = raw.updatedAt.trim();

  return cfg;
}

export function normalizeCustomerRecord(
  raw: Record<string, unknown>,
  fallbackIndex = 0
): CustomerProfile {
  const customerCode =
    toCleanString(raw.customerCode) ||
    toCleanString(raw.pppoeUser) ||
    toCleanString(raw.username) ||
    toCleanString(raw.cid) ||
    `CUST-${String(fallbackIndex + 1).padStart(4, '0')}`;
  const fullName =
    toCleanString(raw.fullName) ||
    toCleanString(raw.name) ||
    customerCode;
  const monthlyFeeRaw = toFiniteNumber(raw.monthlyFeeBdt ?? raw.monthlyFee ?? raw.packagePrice);
  const billingStatus = normalizeBillingStatus(
    raw.billingStatus ?? raw.status ?? raw.portalStatusLabel
  );

  const connRaw = toCleanString(raw.connectionStatus).toLowerCase();
  const connectionStatus: CustomerProfile['connectionStatus'] | undefined =
    connRaw === 'online' || connRaw === 'up'
      ? 'Online'
      : connRaw === 'offline' || connRaw === 'down'
      ? 'Offline'
      : undefined;

  const result: CustomerProfile = {
    id:
      toCleanString(raw.id) ||
      `cust-rec-${customerCode.toLowerCase().replace(/[^a-z0-9_-]/g, '') || fallbackIndex + 1}`,
    customerCode,
    fullName,
    phone: toCleanString(raw.phone, '') || toCleanString(raw.mobile, ''),
    address: toCleanString(raw.address, 'Bhola Sadar') || 'Bhola Sadar',
    areaZone: toCleanString(raw.areaZone, 'Bhola Sadar') || 'Bhola Sadar',
    packageName: toCleanString(raw.packageName, 'Standard') || 'Standard',
    monthlyFeeBdt: monthlyFeeRaw !== null && monthlyFeeRaw >= 0 ? monthlyFeeRaw : 0,
    billingStatus,
    installationDate:
      toCleanString(raw.installationDate) || new Date().toISOString().slice(0, 10),
  };

  if (typeof raw.email === 'string' && raw.email.trim()) result.email = raw.email.trim();
  if (typeof raw.portalStatusLabel === 'string' && raw.portalStatusLabel.trim()) {
    result.portalStatusLabel = raw.portalStatusLabel.trim();
  }
  if (connectionStatus) result.connectionStatus = connectionStatus;
  if (typeof raw.portalUrl === 'string' && raw.portalUrl.trim()) {
    result.portalUrl = raw.portalUrl.trim();
  }
  if (typeof raw.linkedOnuId === 'string' && raw.linkedOnuId.trim()) {
    result.linkedOnuId = raw.linkedOnuId.trim();
  } else if (raw.linkedOnuId === null) {
    result.linkedOnuId = null;
  }
  if (typeof raw.notes === 'string' && raw.notes.trim()) result.notes = raw.notes.trim();
  if (typeof raw.routerMac === 'string' && raw.routerMac.trim()) {
    result.routerMac = normalizeMacKey(raw.routerMac) || raw.routerMac.trim();
  }
  if (typeof raw.sessionIp === 'string' && raw.sessionIp.trim()) {
    result.sessionIp = raw.sessionIp.trim();
  }
  if (typeof raw.sessionDuration === 'string' && raw.sessionDuration.trim()) {
    result.sessionDuration = raw.sessionDuration.trim();
  }
  if (typeof raw.nasServer === 'string' && raw.nasServer.trim()) {
    result.nasServer = raw.nasServer.trim();
  }
  if (typeof raw.expiryDate === 'string' && raw.expiryDate.trim()) {
    result.expiryDate = raw.expiryDate.trim();
  }
  if (typeof raw.oltNameHint === 'string' && raw.oltNameHint.trim()) {
    result.oltNameHint = raw.oltNameHint.trim();
  }
  if (typeof raw.onuPortHint === 'string' && raw.onuPortHint.trim()) {
    result.onuPortHint = raw.onuPortHint.trim();
  }
  if (typeof raw.speedTestUrl === 'string' && raw.speedTestUrl.trim()) {
    result.speedTestUrl = raw.speedTestUrl.trim();
  }
  if (raw.autoSpeedTestEnabled !== undefined) {
    result.autoSpeedTestEnabled = toBool(raw.autoSpeedTestEnabled, false);
  }
  if (typeof raw.lastSpeedTestAt === 'string' && raw.lastSpeedTestAt.trim()) {
    result.lastSpeedTestAt = raw.lastSpeedTestAt.trim();
  }
  if (typeof raw.gpsUpdatedAt === 'string' && raw.gpsUpdatedAt.trim()) {
    result.gpsUpdatedAt = raw.gpsUpdatedAt.trim();
  }

  const balanceBdt = toFiniteNumber(raw.balanceBdt);
  if (balanceBdt !== null) result.balanceBdt = balanceBdt;
  const down = toFiniteNumber(raw.lastSpeedDownMbps);
  if (down !== null && down >= 0) result.lastSpeedDownMbps = down;
  const up = toFiniteNumber(raw.lastSpeedUpMbps);
  if (up !== null && up >= 0) result.lastSpeedUpMbps = up;
  const ping = toFiniteNumber(raw.lastSpeedPingMs);
  if (ping !== null && ping >= 0) result.lastSpeedPingMs = ping;
  const lat = toFiniteNumber(raw.latitude);
  if (lat !== null && lat >= -90 && lat <= 90) result.latitude = lat;
  const lng = toFiniteNumber(raw.longitude);
  if (lng !== null && lng >= -180 && lng <= 180) result.longitude = lng;

  const remoteRouter = normalizeRemoteRouter(raw.remoteRouter);
  if (remoteRouter) result.remoteRouter = remoteRouter;

  return result;
}

function tryRepairTrailingObjectFragment(fragment: string): Record<string, unknown> | null {
  const trimmed = fragment.trim();
  if (!trimmed.startsWith('{') || trimmed.length < 10) return null;

  const candidates = [trimmed, `${trimmed}}`];
  let cutPos = trimmed.length;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const slice = trimmed.slice(0, cutPos);
    let inString = false;
    let escaped = false;
    let lastSafeComma = -1;
    for (let i = 0; i < slice.length; i += 1) {
      const ch = slice[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString && ch === ',') {
        lastSafeComma = i;
      }
    }
    if (lastSafeComma <= 1) break;
    const truncated = slice.slice(0, lastSafeComma);
    candidates.push(`${truncated}}`, `${truncated}]}`);
    cutPos = lastSafeComma;
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (isPlainRecord(parsed) && Object.keys(parsed).length >= 2) {
        return parsed;
      }
    } catch {
      // Keep trying shorter valid boundary
    }
  }
  return null;
}

export function extractObjectsFromCorruptJson(rawText: string): Record<string, unknown>[] {
  const results: Record<string, unknown>[] = [];
  const segments = rawText
    .split(QUARANTINE_CHUNK_SEPARATOR)
    .flatMap((s) => s.split(/\n---CHUNK---\n/))
    .map((s) => s.trim())
    .filter(Boolean);

  const pushExtracted = (val: unknown) => {
    if (Array.isArray(val)) {
      val.forEach((item) => {
        if (isPlainRecord(item)) results.push(item);
      });
      return;
    }
    if (isPlainRecord(val)) {
      const wrapperKeys = ['onus', 'customers', 'data', 'items', 'records', 'rows', 'chunk'] as const;
      let extractedFromWrapper = false;
      for (const wk of wrapperKeys) {
        if (Array.isArray(val[wk])) {
          extractedFromWrapper = true;
          (val[wk] as unknown[]).forEach((item) => {
            if (isPlainRecord(item)) results.push(item);
          });
        }
      }
      if (!extractedFromWrapper) {
        results.push(val);
      }
    }
  };

  for (const segment of segments) {
    try {
      const parsed = JSON.parse(segment) as unknown;
      pushExtracted(parsed);
      continue;
    } catch {
      // Fall through to balanced brace scanner
    }

    let inString = false;
    let escaped = false;
    let depth = 0;
    let objStart = -1;
    let lastBalancedEnd = -1;

    for (let i = 0; i < segment.length; i += 1) {
      const ch = segment[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (ch === '{') {
        if (depth === 0) objStart = i;
        depth += 1;
      } else if (ch === '}' && depth > 0) {
        depth -= 1;
        if (depth === 0 && objStart >= 0) {
          const slice = segment.slice(objStart, i + 1);
          try {
            const parsedObj = JSON.parse(slice) as unknown;
            pushExtracted(parsedObj);
            lastBalancedEnd = i + 1;
          } catch {
            const repaired = tryRepairTrailingObjectFragment(slice);
            if (repaired) results.push(repaired);
          }
          objStart = -1;
        }
      }
    }

    if (depth > 0 && objStart >= 0 && objStart >= lastBalancedEnd) {
      const trailing = segment.slice(objStart);
      const salvagedTail = tryRepairTrailingObjectFragment(trailing);
      if (salvagedTail) {
        results.push(salvagedTail);
      }
    }
  }

  return results;
}

export function classifyRecordTarget(
  obj: Record<string, unknown>,
  hint: 'onu' | 'customer' | 'auto'
): 'onu' | 'customer' | null {
  const hasOnuSignal =
    typeof obj.ponPortId === 'string' ||
    typeof obj.mac === 'string' ||
    typeof obj.sn === 'string' ||
    obj.rxPowerDbm !== undefined ||
    obj.txPowerDbm !== undefined ||
    obj.onuIndex !== undefined ||
    Array.isArray(obj.lanPorts);
  const hasCustomerSignal =
    typeof obj.customerCode === 'string' ||
    typeof obj.fullName === 'string' ||
    typeof obj.billingStatus === 'string' ||
    obj.monthlyFeeBdt !== undefined ||
    typeof obj.packageName === 'string' ||
    typeof obj.areaZone === 'string' ||
    typeof obj.pppoeUser === 'string';

  if (hasOnuSignal && !hasCustomerSignal) return 'onu';
  if (hasCustomerSignal && !hasOnuSignal) return 'customer';
  if (hint === 'onu' && (hasOnuSignal || typeof obj.id === 'string' || typeof obj.name === 'string')) {
    return 'onu';
  }
  if (
    hint === 'customer' &&
    (hasCustomerSignal || typeof obj.id === 'string' || typeof obj.phone === 'string')
  ) {
    return 'customer';
  }
  return null;
}

function hasUsableValue(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'number') return Number.isFinite(val);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return (
      trimmed.length > 0 &&
      trimmed.toUpperCase() !== 'N/A' &&
      trimmed !== 'Unknown' &&
      trimmed !== '0.0.0.0'
    );
  }
  if (Array.isArray(val)) return val.length > 0;
  if (isPlainRecord(val)) return Object.keys(val).length > 0;
  return true;
}

export function mergePlainRecordChunks(
  base: Record<string, unknown>,
  incoming: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(incoming)) {
    if (v === undefined) continue;
    const prev = merged[k];
    if (!hasUsableValue(prev) && hasUsableValue(v)) {
      merged[k] = v;
      continue;
    }
    if (k === 'lanPorts' && Array.isArray(v) && v.length > 0) {
      const existingArr = Array.isArray(prev) ? prev : [];
      if (v.length >= existingArr.length) {
        merged[k] = v;
      }
      continue;
    }
    if (k === 'clientMacs' && Array.isArray(v)) {
      const existingArr = Array.isArray(prev) ? prev : [];
      merged[k] = Array.from(
        new Set([...existingArr, ...v].filter((x) => typeof x === 'string'))
      );
      continue;
    }
    if ((k === 'fiberRoute' || k === 'remoteRouter') && isPlainRecord(v)) {
      merged[k] = isPlainRecord(prev) ? mergePlainRecordChunks(prev, v) : v;
      continue;
    }
    if (hasUsableValue(v)) {
      if (typeof prev === 'string' && typeof v === 'number' && Number.isFinite(v)) {
        merged[k] = v;
      } else if (typeof prev === 'string' && typeof v === 'boolean') {
        merged[k] = v;
      } else if (
        typeof prev === 'string' &&
        typeof v === 'string' &&
        v.trim().length > prev.trim().length
      ) {
        merged[k] = v;
      }
    }
  }
  return merged;
}

export function getOnuIdentityKeys(rec: Record<string, unknown>, fallbackIdx: number): string[] {
  const keys: string[] = [];
  const id = toCleanString(rec.id);
  if (id) keys.push(`id:${id}`);
  const mac = normalizeMacKey(rec.mac);
  if (mac && mac !== '00:00:00:00:00:00') keys.push(`mac:${mac}`);
  const sn = toCleanString(rec.sn).toUpperCase();
  if (sn && sn.length >= 6) keys.push(`sn:${sn}`);
  if (keys.length === 0) keys.push(`anon:${fallbackIdx}`);
  return keys;
}

export function getCustomerIdentityKeys(
  rec: Record<string, unknown>,
  fallbackIdx: number
): string[] {
  const keys: string[] = [];
  const id = toCleanString(rec.id);
  if (id) keys.push(`id:${id}`);
  const code = toCleanString(rec.customerCode ?? rec.pppoeUser ?? rec.username).toUpperCase();
  if (code) keys.push(`code:${code}`);
  const name = toCleanString(rec.fullName ?? rec.name).toLowerCase();
  const phone = toCleanString(rec.phone).replace(/\D/g, '');
  if (name && phone) keys.push(`np:${name}|${phone}`);
  if (keys.length === 0) keys.push(`anon:${fallbackIdx}`);
  return keys;
}

export function mergeChunkList(
  chunks: Record<string, unknown>[],
  getKeys: (rec: Record<string, unknown>, idx: number) => string[]
): { merged: Record<string, unknown>[]; mergeCount: number } {
  const bucketList: Record<string, unknown>[] = [];
  const keyToIndex = new Map<string, number>();
  let mergeCount = 0;

  chunks.forEach((rec, idx) => {
    const keys = getKeys(rec, idx);
    let matchedIdx: number | undefined;
    for (const k of keys) {
      const found = keyToIndex.get(k);
      if (found !== undefined) {
        matchedIdx = found;
        break;
      }
    }
    if (matchedIdx !== undefined) {
      bucketList[matchedIdx] = mergePlainRecordChunks(bucketList[matchedIdx], rec);
      mergeCount += 1;
      keys.forEach((k) => keyToIndex.set(k, matchedIdx!));
    } else {
      const nextIdx = bucketList.length;
      bucketList.push({ ...rec });
      keys.forEach((k) => keyToIndex.set(k, nextIdx));
    }
  });

  return { merged: bucketList, mergeCount };
}
