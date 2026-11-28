import snmp from 'net-snmp';
import net from 'node:net';

export type OltPollMode = 'snmp' | 'telnet';

export interface OltPollOids {
  onuMac: string;
  onuStatus: string;
  onuRxPower: string;
  unauthMac?: string;
}

export interface PendingAuthorizationOnuItem {
  id: string;
  ponPortId: string;
  mac: string;
  sn: string;
  model: string;
  distanceKm: number;
  rxPowerDbm: number;
  discoveredAt: string;
  oltIp: string;
  onuIndex: string | null;
  oltStatus: string;
  source: 'snmp-auto' | 'snmp-manual' | 'manual' | 'test-probe';
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface OltPolledOnuItem {
  oltIp: string;
  onuIndex: string | null;
  ponPort: string | null;
  onuMac: string | null;
  status: 'ONLINE' | 'OFFLINE' | 'LOS' | 'UNKNOWN';
  rxPowerDbm: number | null;
  distanceMeters: number | null;
}

export interface SyncCustomerInput {
  id: string;
  name: string;
  phone: string;
  pppoeUser?: string;
  onuMac?: string | null;
  ponPort?: string | null;
}

export interface SyncBillingInput {
  customerId: string;
  packageName: string;
  dueAmount: number;
  status: string;
  lastPaidAt: string | null;
}

export interface MergedOltBillingRow {
  customerId: string;
  name: string;
  phone: string;
  pppoeUser: string;
  oltIp: string;
  ponPort: string | null;
  onuMac: string | null;
  oltStatus: string;
  rxPowerDbm: number | null;
  distanceMeters: number | null;
  packageName: string;
  dueAmount: number;
  billingStatus: string;
  lastPaidAt: string | null;
  needsAttention: boolean;
  updatedAt: string;
}

export interface OltSyncConfig {
  enabled: boolean;
  mode: OltPollMode;
  oltIp: string;
  snmpPort: number;
  snmpCommunity: string;
  oids: OltPollOids;
  telnetPort: number;
  telnetUsername: string;
  telnetPassword: string;
  intervalMs: number;
}

export const DEFAULT_OLT_OIDS: OltPollOids = {
  onuMac: process.env.OID_ONU_MAC || '1.3.6.1.4.1.25355.3.2.6.3.2.1.11',
  onuStatus: process.env.OID_ONU_STATUS || '1.3.6.1.4.1.25355.3.2.6.3.2.1.39',
  onuRxPower: process.env.OID_ONU_RX_POWER || '1.3.6.1.4.1.25355.3.2.6.14.2.1.8',
};

export function sanitizeOltTargetHost(rawHost: string | undefined): string {
  const candidate = String(rawHost || '').trim();
  if (!candidate) {
    throw new Error('OLT target IP or hostname is required.');
  }
  const cleanHost = candidate
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .split(':')[0]
    .trim();

  if (
    !cleanHost ||
    cleanHost.length > 120 ||
    !/^[a-zA-Z0-9.-]+$/.test(cleanHost)
  ) {
    throw new Error('Invalid OLT target IP/hostname format.');
  }

  const lower = cleanHost.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower.startsWith('127.') ||
    lower.startsWith('169.254.') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    throw new Error('Loopback and link-local metadata targets are not permitted.');
  }
  return cleanHost;
}

export function sanitizeOid(oid: string | undefined, fallback: string): string {
  const candidate = String(oid || '').trim();
  if (!candidate) return fallback;
  if (!/^\d+(\.\d+){3,30}$/.test(candidate)) {
    throw new Error(`Invalid SNMP OID format: ${candidate}`);
  }
  return candidate;
}

function stripControlChars(input: string, maxLen = 128): string {
  return String(input || '')
    .replace(/[\r\n\x00-\x1f\x7f]/g, '')
    .slice(0, maxLen);
}

function walkOid(
  session: snmp.SnmpSession,
  oid: string
): Promise<Map<string, string | number>> {
  return new Promise((resolve, reject) => {
    const rows = new Map<string, string | number>();
    session.subtree(
      oid,
      20,
      (varbinds) => {
        const list = Array.isArray(varbinds) ? varbinds : [varbinds];
        for (const varbind of list) {
          if (!varbind || snmp.isVarbindError(varbind)) continue;
          const suffix = varbind.oid.startsWith(`${oid}.`)
            ? varbind.oid.slice(oid.length + 1)
            : varbind.oid;
          let val: string | number = '';

          if (Buffer.isBuffer(varbind.value)) {
            const hex = varbind.value.toString('hex').toUpperCase();
            val =
              hex.length === 12
                ? hex.match(/.{1,2}/g)?.join(':') || hex
                : varbind.value.toString('utf8').trim();
          } else if (typeof varbind.value === 'number' || typeof varbind.value === 'string') {
            val = varbind.value;
          }
          rows.set(suffix, val);
        }
      },
      (error) => {
        if (error) reject(error);
        else resolve(rows);
      }
    );
  });
}

export function parseRxDbm(rawVal: unknown): number | null {
  if (rawVal === undefined || rawVal === null || rawVal === '') return null;
  const num = Number(rawVal);
  if (!Number.isFinite(num)) return null;
  return Math.abs(num) > 100
    ? Number((num / 100).toFixed(2))
    : Number(num.toFixed(2));
}

export function normalizeMacAddress(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const str = String(raw).trim();
  if (!str) return null;
  const hex = str.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length !== 12) return null;
  if (hex === '000000000000' || hex === 'FFFFFFFFFFFF') return null;
  return hex.match(/.{1,2}/g)?.join(':') || null;
}

export function derivePonPortFromOnuIndex(onuIndex?: string | null): string {
  const raw = String(onuIndex || '').trim();
  if (!raw) return 'PON1';

  // Handle dotted table indices like "0.1.3" or "1.2.4"
  const parts = raw
    .split('.')
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n) && n >= 0);

  if (parts.length >= 2) {
    const portCandidate = parts.length >= 3 ? parts[1] : parts[0];
    if (portCandidate >= 1 && portCandidate <= 16) {
      return `PON${portCandidate}`;
    }
  }

  // Handle packed numeric ifIndex (e.g. C-Data EPON/GPON ifIndex encoding)
  if (parts.length === 1 && parts[0] > 0) {
    const idxNum = parts[0];
    if (idxNum <= 16) return `PON${idxNum}`;
    // Bit-packed ifIndex (common pattern: bits 8..15 or bits 16..23 carry port id)
    const byte1 = (idxNum >> 8) & 0xff;
    const byte2 = (idxNum >> 16) & 0xff;
    const portGuess =
      byte2 >= 1 && byte2 <= 16
        ? byte2
        : byte1 >= 1 && byte1 <= 16
        ? byte1
        : ((idxNum - 1) % 4) + 1;
    return `PON${portGuess}`;
  }

  return 'PON1';
}

function buildSnFromMac(mac: string): string {
  const cleanHex = mac.replace(/[^0-9A-F]/g, '');
  return `CDTA${cleanHex.slice(-8)}`;
}

export async function scanNewOnuMacsViaSnmp(
  targetIp: string,
  options: {
    community?: string;
    port?: number;
    timeoutMs?: number;
    oids?: Partial<OltPollOids>;
    knownMacs: Iterable<string>;
    dismissedMacs?: Iterable<string>;
    source?: 'snmp-auto' | 'snmp-manual';
  }
): Promise<{
  targetHost: string;
  polledCount: number;
  matchedKnownCount: number;
  unseenItems: PendingAuthorizationOnuItem[];
}> {
  const safeHost = sanitizeOltTargetHost(targetIp);
  const community = stripControlChars(
    options.community || process.env.OLT_SNMP_COMMUNITY || 'public',
    64
  );
  const port =
    typeof options.port === 'number' && options.port >= 1 && options.port <= 65535
      ? Math.round(options.port)
      : 161;
  const timeout =
    typeof options.timeoutMs === 'number' && options.timeoutMs >= 500
      ? Math.min(10000, options.timeoutMs)
      : 4500;

  const knownSet = new Set<string>();
  for (const m of options.knownMacs) {
    const norm = normalizeMacAddress(m);
    if (norm) knownSet.add(norm);
  }

  const dismissedSet = new Set<string>();
  if (options.dismissedMacs) {
    for (const m of options.dismissedMacs) {
      const norm = normalizeMacAddress(m);
      if (norm) dismissedSet.add(norm);
    }
  }

  const primaryOids: OltPollOids = {
    onuMac: sanitizeOid(options.oids?.onuMac, DEFAULT_OLT_OIDS.onuMac),
    onuStatus: sanitizeOid(options.oids?.onuStatus, DEFAULT_OLT_OIDS.onuStatus),
    onuRxPower: sanitizeOid(options.oids?.onuRxPower, DEFAULT_OLT_OIDS.onuRxPower),
    unauthMac: options.oids?.unauthMac?.trim()
      ? sanitizeOid(options.oids.unauthMac, '')
      : undefined,
  };

  const polledItems = await fetchOnuListViaSnmp(safeHost, {
    community,
    port,
    timeoutMs: timeout,
    oids: primaryOids,
  });

  // Optionally also walk a vendor-specific unauthenticated ONU MAC OID if configured
  if (primaryOids.unauthMac && primaryOids.unauthMac !== primaryOids.onuMac) {
    const unauthSession = snmp.createSession(safeHost, community, {
      port,
      version: snmp.Version2c,
      timeout,
      retries: 1,
    });
    try {
      const unauthMap = await walkOid(unauthSession, primaryOids.unauthMac);
      for (const [idx, val] of unauthMap.entries()) {
        const norm = normalizeMacAddress(val);
        if (!norm) continue;
        polledItems.push({
          oltIp: safeHost,
          onuIndex: idx,
          ponPort: derivePonPortFromOnuIndex(idx),
          onuMac: norm,
          status: 'ONLINE',
          rxPowerDbm: null,
          distanceMeters: null,
        });
      }
    } catch {
      // Optional unauth OID walk may not exist on all firmware revisions; primary walk already succeeded
    } finally {
      try {
        unauthSession.close();
      } catch {
        // ignore
      }
    }
  }

  const nowIso = new Date().toISOString();
  const displayTs = nowIso.slice(0, 19).replace('T', ' ');
  const seenInScan = new Set<string>();
  const unseenItems: PendingAuthorizationOnuItem[] = [];
  let polledCount = 0;
  let matchedKnownCount = 0;

  for (const item of polledItems) {
    const normMac = normalizeMacAddress(item.onuMac);
    if (!normMac || seenInScan.has(normMac)) continue;
    seenInScan.add(normMac);
    polledCount += 1;

    if (knownSet.has(normMac)) {
      matchedKnownCount += 1;
      continue;
    }
    if (dismissedSet.has(normMac)) {
      continue;
    }

    const ponPortId = item.ponPort || derivePonPortFromOnuIndex(item.onuIndex);
    const macSlug = normMac.replace(/:/g, '').toLowerCase();
    unseenItems.push({
      id: `pending-${macSlug}`,
      ponPortId,
      mac: normMac,
      sn: buildSnFromMac(normMac),
      model: 'FD511G-X',
      distanceKm:
        typeof item.distanceMeters === 'number' && Number.isFinite(item.distanceMeters)
          ? Number((item.distanceMeters / 1000).toFixed(2))
          : 0.85,
      rxPowerDbm:
        typeof item.rxPowerDbm === 'number' && Number.isFinite(item.rxPowerDbm)
          ? item.rxPowerDbm
          : -19.5,
      discoveredAt: displayTs,
      oltIp: safeHost,
      onuIndex: item.onuIndex,
      oltStatus: item.status,
      source: options.source || 'snmp-auto',
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
    });
  }

  return {
    targetHost: safeHost,
    polledCount,
    matchedKnownCount,
    unseenItems,
  };
}

export async function fetchOnuListViaSnmp(
  targetIp: string,
  options?: {
    community?: string;
    port?: number;
    timeoutMs?: number;
    oids?: Partial<OltPollOids>;
  }
): Promise<OltPolledOnuItem[]> {
  const safeHost = sanitizeOltTargetHost(targetIp);
  const community = stripControlChars(
    options?.community || process.env.OLT_SNMP_COMMUNITY || 'public',
    64
  );
  const port =
    typeof options?.port === 'number' && options.port >= 1 && options.port <= 65535
      ? Math.round(options.port)
      : 161;
  const timeout =
    typeof options?.timeoutMs === 'number' && options.timeoutMs >= 500
      ? Math.min(10000, options.timeoutMs)
      : 4500;

  const oids: OltPollOids = {
    onuMac: sanitizeOid(options?.oids?.onuMac, DEFAULT_OLT_OIDS.onuMac),
    onuStatus: sanitizeOid(options?.oids?.onuStatus, DEFAULT_OLT_OIDS.onuStatus),
    onuRxPower: sanitizeOid(options?.oids?.onuRxPower, DEFAULT_OLT_OIDS.onuRxPower),
  };

  const session = snmp.createSession(safeHost, community, {
    port,
    version: snmp.Version2c,
    timeout,
    retries: 1,
  });

  try {
    const [macMap, statusMap, rxMap] = await Promise.all([
      walkOid(session, oids.onuMac),
      walkOid(session, oids.onuStatus),
      walkOid(session, oids.onuRxPower),
    ]);

    const indices = new Set([...macMap.keys(), ...statusMap.keys(), ...rxMap.keys()]);
    const result: OltPolledOnuItem[] = [];

    for (const idx of indices) {
      const rawStatus = statusMap.get(idx);
      const normalizedStatus = String(rawStatus ?? '').toLowerCase();
      const status: OltPolledOnuItem['status'] =
        rawStatus === 1 || normalizedStatus === 'online' || normalizedStatus === 'up'
          ? 'ONLINE'
          : rawStatus === 2 || normalizedStatus === 'offline' || normalizedStatus === 'down'
          ? 'OFFLINE'
          : normalizedStatus.includes('los')
          ? 'LOS'
          : 'UNKNOWN';

      result.push({
        oltIp: safeHost,
        onuIndex: idx,
        ponPort: null,
        onuMac: macMap.get(idx) ? String(macMap.get(idx)).toUpperCase() : null,
        status,
        rxPowerDbm: parseRxDbm(rxMap.get(idx)),
        distanceMeters: null,
      });
    }

    return result;
  } finally {
    try {
      session.close();
    } catch {
      // ignore close errors
    }
  }
}

function sendTelnetCmd(
  socket: net.Socket,
  cmd: string,
  waitMs = 1200
): Promise<string> {
  return new Promise((resolve) => {
    const safeCmd = stripControlChars(cmd, 120);
    let buffer = '';
    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      buffer += text;
      if (/--More--/i.test(text)) {
        socket.write(' ');
      }
    };
    socket.on('data', onData);
    socket.write(`${safeCmd}\r\n`);
    setTimeout(() => {
      socket.off('data', onData);
      resolve(buffer);
    }, waitMs);
  });
}

export function parseTelnetOnuOutput(
  rawText: string,
  targetIp: string
): OltPolledOnuItem[] {
  const lines = rawText.split(/\r?\n/);
  const macRegex =
    /([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}|([0-9A-Fa-f]{4}\.){2}[0-9A-Fa-f]{4}/;
  const rxRegex = /(-?\d+(?:\.\d+)?)\s*dBm/i;
  const ponRegex = /\b(\d+\/\d+(?:\/\d+)?:\d+)\b/;
  const distRegex = /\b(\d{1,5})\s*m\b/i;
  const items: OltPolledOnuItem[] = [];

  for (const line of lines) {
    const macMatch = line.match(macRegex);
    if (!macMatch) continue;

    const cleanMac = macMatch[0].replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
    const normalizedMac = cleanMac.match(/.{1,2}/g)?.join(':') || null;
    const rxMatch = line.match(rxRegex);
    const ponMatch = line.match(ponRegex);
    const distMatch = line.match(distRegex);
    const isOnline = /\b(online|up|registered|active)\b/i.test(line);
    const isLos = /\blos\b/i.test(line);
    const isOffline = /\b(offline|down|dying[-_ ]?gasp)\b/i.test(line);

    items.push({
      oltIp: targetIp,
      onuIndex: null,
      ponPort: ponMatch ? ponMatch[1] : null,
      onuMac: normalizedMac,
      status: isOnline ? 'ONLINE' : isLos ? 'LOS' : isOffline ? 'OFFLINE' : 'UNKNOWN',
      rxPowerDbm: rxMatch ? Number(rxMatch[1]) : null,
      distanceMeters: distMatch ? Number(distMatch[1]) : null,
    });
  }

  return items;
}

export function fetchOnuListViaTelnet(cfg: {
  host: string;
  port?: number;
  username?: string;
  password?: string;
  commands?: string[];
  timeoutMs?: number;
}): Promise<OltPolledOnuItem[]> {
  const safeHost = sanitizeOltTargetHost(cfg.host);
  const port =
    typeof cfg.port === 'number' && cfg.port >= 1 && cfg.port <= 65535
      ? Math.round(cfg.port)
      : Number(process.env.OLT_TELNET_PORT || 23);
  const username = stripControlChars(
    cfg.username ?? process.env.OLT_TELNET_USER ?? 'admin',
    64
  );
  const password = stripControlChars(
    cfg.password ?? process.env.OLT_TELNET_PASSWORD ?? '',
    64
  );
  const commands =
    Array.isArray(cfg.commands) && cfg.commands.length > 0
      ? cfg.commands.slice(0, 6).map((c) => stripControlChars(c, 80))
      : ['enable', 'show onu status all', 'show onu optical-info all'];

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: safeHost, port });
    socket.setTimeout(cfg.timeoutMs || 10_000);

    let settled = false;
    let fullOutput = '';

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err);
    };

    socket.on('connect', async () => {
      try {
        await new Promise((r) => setTimeout(r, 500));
        if (username) {
          socket.write(`${username}\r\n`);
          await new Promise((r) => setTimeout(r, 500));
        }
        if (password) {
          socket.write(`${password}\r\n`);
          await new Promise((r) => setTimeout(r, 650));
        }

        for (const cmd of commands) {
          if (cmd) {
            fullOutput += `\n${await sendTelnetCmd(socket, cmd, 1200)}`;
          }
        }

        socket.write('exit\r\n');
        socket.end();
        if (!settled) {
          settled = true;
          resolve(parseTelnetOnuOutput(fullOutput, safeHost));
        }
      } catch (err) {
        finishReject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    socket.on('timeout', () => {
      finishReject(new Error(`Telnet connection timed out (${safeHost}:${port})`));
    });

    socket.on('error', (err) => {
      finishReject(err);
    });
  });
}

export function mergeCustomerBillingOlt(
  customers: SyncCustomerInput[],
  billings: SyncBillingInput[],
  oltItems: OltPolledOnuItem[],
  defaultOltIp = '103.148.72.28'
): MergedOltBillingRow[] {
  const billingByCustomer = new Map(billings.map((b) => [b.customerId, b]));
  const oltByMac = new Map<string, OltPolledOnuItem>();
  const oltByPort = new Map<string, OltPolledOnuItem>();

  for (const item of oltItems) {
    if (item.onuMac) {
      oltByMac.set(String(item.onuMac).toUpperCase(), item);
    }
    if (item.ponPort) {
      oltByPort.set(String(item.ponPort), item);
    }
  }

  return customers.map((cust) => {
    const bill = billingByCustomer.get(cust.id) || {
      customerId: cust.id,
      packageName: 'N/A',
      dueAmount: 0,
      status: 'UNKNOWN',
      lastPaidAt: null,
    };

    const macKey = String(cust.onuMac || '').toUpperCase();
    const matchedOlt =
      (macKey ? oltByMac.get(macKey) : undefined) ||
      (cust.ponPort ? oltByPort.get(cust.ponPort) : undefined) || {
        oltIp: defaultOltIp,
        onuIndex: null,
        ponPort: cust.ponPort || null,
        onuMac: macKey || null,
        status: 'UNKNOWN' as const,
        rxPowerDbm: null,
        distanceMeters: null,
      };

    const isWeakSignal =
      typeof matchedOlt.rxPowerDbm === 'number' && matchedOlt.rxPowerDbm < -27;
    const isDown =
      matchedOlt.status === 'OFFLINE' || matchedOlt.status === 'LOS';
    const upperBill = String(bill.status || '').toUpperCase();
    const hasDue =
      Number(bill.dueAmount || 0) > 0 ||
      upperBill === 'DUE' ||
      upperBill === 'OVERDUE' ||
      upperBill === 'SUSPENDED';

    return {
      customerId: cust.id,
      name: cust.name,
      phone: cust.phone,
      pppoeUser: cust.pppoeUser || cust.id,
      oltIp: matchedOlt.oltIp || defaultOltIp,
      ponPort: matchedOlt.ponPort || cust.ponPort || null,
      onuMac: macKey || matchedOlt.onuMac || null,
      oltStatus: matchedOlt.status,
      rxPowerDbm: matchedOlt.rxPowerDbm,
      distanceMeters: matchedOlt.distanceMeters,
      packageName: bill.packageName,
      dueAmount: Number(bill.dueAmount || 0),
      billingStatus: upperBill || 'UNKNOWN',
      lastPaidAt: bill.lastPaidAt,
      needsAttention: isDown || isWeakSignal || hasDue,
      updatedAt: new Date().toISOString(),
    };
  });
}
