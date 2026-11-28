import { CustomerProfile, OnuDevice } from '../types/olt';

export interface ParsedBillingRow {
  customer: CustomerProfile;
  macHint?: string;
  routerMacHint?: string;
  snHint?: string;
  ponHint?: string;
  extractedOnu?: OnuDevice;
}

export interface BillingBulkParseResult {
  rows: ParsedBillingRow[];
  extractedOnus?: OnuDevice[];
  formatDetected: 'json' | 'csv' | 'html-table' | 'bhola-detail' | 'text' | 'empty';
  warnings: string[];
}

function normalizeMac(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (cleaned.length !== 12) return undefined;
  return cleaned.match(/.{2}/g)?.join(':') || undefined;
}

function normalizeBillingStatus(raw?: string): CustomerProfile['billingStatus'] {
  const lower = (raw || '').trim().toLowerCase();
  if (
    lower.includes('expir') ||
    lower.includes('due') ||
    lower.includes('unpaid') ||
    lower.includes('overdu') ||
    lower.includes('pend') ||
    lower.includes('বকেয়া') ||
    lower.includes('বাকি')
  ) {
    return 'Due';
  }
  if (
    lower.includes('susp') ||
    lower.includes('inact') ||
    lower.includes('in-act') ||
    lower.includes('deact') ||
    lower.includes('non-act') ||
    lower.includes('not active') ||
    lower.includes('block') ||
    lower.includes('discon') ||
    lower.includes('disabl') ||
    lower.includes('clos') ||
    lower.includes('cancel') ||
    lower.includes('stop') ||
    lower.includes('hold') ||
    lower.includes('lock') ||
    lower.includes('terminat') ||
    /\blos\b|\bloss\b/i.test(lower) ||
    lower.includes('offline') ||
    /\boff\b/i.test(lower) ||
    lower.includes('বন্ধ') ||
    lower.includes('নিষ্ক্রিয়') ||
    lower.includes('বিচ্ছিন্ন') ||
    lower.includes('স্থগিত') ||
    lower.includes('বাতিল') ||
    /^(0|no|false|n|off|down)$/i.test(lower)
  ) {
    return 'Suspended';
  }
  return 'Active';
}

function inferConnectionStatus(raw?: string): 'Online' | 'Offline' | undefined {
  const lower = (raw || '').trim().toLowerCase();
  if (!lower) return undefined;
  if (
    lower.includes('offline') ||
    /\boff\b/i.test(lower) ||
    /\bdown\b/i.test(lower) ||
    /\blos\b|\bloss\b/i.test(lower) ||
    lower.includes('deact') ||
    lower.includes('inact') ||
    lower.includes('in-act') ||
    lower.includes('non-act') ||
    lower.includes('not active') ||
    lower.includes('discon') ||
    lower.includes('disabl') ||
    lower.includes('clos') ||
    lower.includes('susp') ||
    lower.includes('block') ||
    lower.includes('expir') ||
    lower.includes('বন্ধ') ||
    lower.includes('নিষ্ক্রিয়') ||
    lower.includes('বিচ্ছিন্ন') ||
    /^(0|no|false|n|down)$/i.test(lower)
  ) {
    return 'Offline';
  }
  if (
    /\b(online|up|connected|live|running)\b/i.test(lower) ||
    /^(1|yes|true|y)$/i.test(lower)
  ) {
    return 'Online';
  }
  return undefined;
}

function stripHtmlTables(input: string): string[] {
  if (!/<tr|<td|<table/i.test(input)) {
    return input.split(/\r?\n/);
  }
  return input
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n')
    .split(/\r?\n/);
}

function buildBholaDetailsUrl(codeOrCid: string, fallbackPortalUrl: string): string {
  const digits = codeOrCid.replace(/\D/g, '');
  if (digits.length >= 4 && fallbackPortalUrl.includes('bhola.net')) {
    const idMatch = fallbackPortalUrl.match(/[?&]id=([A-Za-z0-9]+)/);
    const sessionId = idMatch?.[1] || 'B4C737D3B118F42EA71F6C3F8990739F';
    return `https://admin.bhola.net/mainPage.jsp?id=${sessionId}&linkname=icustomerdetails&cid=${digits}#`;
  }
  return fallbackPortalUrl || 'https://admin.bhola.net/index3.jsp';
}

export function parseBillingCustomersText(
  rawText: string,
  defaultPortalUrl = 'https://admin.bhola.net/index3.jsp'
): BillingBulkParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { rows: [], formatDetected: 'empty', warnings: ['কোনো বিলিং বা কাস্টমার ডেটা পাওয়া যায়নি।'] };
  }

  // 1. JSON array/object support
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.customers)
        ? parsed.customers
        : Array.isArray(parsed.data)
        ? parsed.data
        : [];
      if (arr.length > 0) {
        const rows: ParsedBillingRow[] = arr.map((item: Record<string, unknown>, idx: number) => {
          const code = String(item.cid || item.customerCode || item.pppoe || item.id || `DIP-${2001 + idx}`);
          const name = String(item.fullName || item.name || item.customerName || `Customer ${idx + 1}`);
          const phone = String(item.phone || item.mobile || item.contact || '');
          const address = String(item.address || item.location || 'Bhola');
          const areaZone = String(item.areaZone || item.area || address.split(',')[0] || 'Bhola Sadar');
          const packageName = String(item.packageName || item.package || item.plan || '40 Mbps Family');
          const monthlyFeeBdt = Number(item.monthlyFeeBdt ?? item.fee ?? item.bill ?? item.amount ?? 800) || 800;
          const rawOnlineStr =
            item.isOnline === false
              ? 'Offline'
              : item.isOnline === true
              ? 'Online'
              : String(item.onlineStatus || item.connectionStatus || '');
          const rawBillStr = String(item.billingStatus || item.status || 'Active').trim();
          const portalStatusLabel = String(item.portalStatusLabel || rawBillStr || 'Active').trim();
          const connectionStatus =
            inferConnectionStatus(rawOnlineStr) ?? inferConnectionStatus(rawBillStr);
          const billingStatus = normalizeBillingStatus(rawBillStr);
          const portalUrl = String(item.portalUrl || buildBholaDetailsUrl(code, defaultPortalUrl));
          const routerMac = normalizeMac(
            item.routerMac ? String(item.routerMac) : item.mac ? String(item.mac) : undefined
          );
          const macHint = normalizeMac(item.mac ? String(item.mac) : undefined) || routerMac;
          const balNum =
            item.balanceBdt !== undefined && item.balanceBdt !== null && item.balanceBdt !== ''
              ? Number(item.balanceBdt)
              : undefined;
          return {
            customer: {
              id: `cust-sync-${idx + 1}-${code.replace(/[^a-zA-Z0-9]/g, '')}`,
              customerCode: code,
              fullName: name,
              phone: normalizePhone(phone),
              email: item.email ? String(item.email) : undefined,
              address,
              areaZone,
              packageName,
              monthlyFeeBdt,
              billingStatus,
              portalStatusLabel,
              connectionStatus,
              portalUrl,
              linkedOnuId: null,
              installationDate: String(item.installationDate || new Date().toISOString().slice(0, 10)),
              notes: item.notes ? String(item.notes) : undefined,
              routerMac,
              sessionIp: item.sessionIp ? String(item.sessionIp) : undefined,
              sessionDuration: item.sessionDuration ? String(item.sessionDuration) : undefined,
              nasServer: item.nasServer ? String(item.nasServer) : undefined,
              expiryDate: item.expiryDate ? String(item.expiryDate) : undefined,
              balanceBdt: Number.isFinite(balNum) ? balNum : undefined,
              oltNameHint: item.oltNameHint ? String(item.oltNameHint) : undefined,
              onuPortHint: item.onuPortHint ? String(item.onuPortHint) : undefined,
            },
            macHint,
            routerMacHint: routerMac,
            snHint: item.sn ? String(item.sn).trim().toUpperCase() : undefined,
            ponHint: item.onuPortHint ? String(item.onuPortHint) : undefined,
          };
        });
        return { rows, formatDetected: 'json', warnings: [] };
      }
    } catch {
      // fall through
    }
  }

function splitDelimitedRow(line: string, delim: ',' | '\t'): string[] {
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

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (/^8801[3-9]\d{8}$/.test(digits)) return digits.slice(2);
  if (/^1[3-9]\d{8}$/.test(digits)) return `0${digits}`;
  return raw.trim();
}

function normalizeCode(raw: string): string {
  return raw.trim().replace(/\.0+$/, '');
}

  const isHtml = /<tr|<td|<table/i.test(trimmed);
  const lines = stripHtmlTables(trimmed)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const rows: ParsedBillingRow[] = [];
  const extractedOnus: OnuDevice[] = [];
  const warnings: string[] = [];

  // 1b. Support admin.bhola.net vertical CUSTOMER INFORMATION + ONU Details card paste/scrape (supports 1 or multiple blocks)
  if (/CUSTOMER\s*INFORMATION|CUSTOMER\s*ID\s*:|ONU\s*Mac\s*=/i.test(trimmed)) {
    const flatAll = lines.join('\n');
    const blocks = flatAll.split(/(?=CUSTOMER\s*INFORMATION)/i).filter((b) =>
      /CUSTOMER\s*ID\s*:|CUSTOMER\s*NAME\s*:|ONU\s*Mac\s*=/i.test(b)
    );
    const seenCids = new Set<string>();

    for (const flatText of blocks.length > 0 ? blocks : [flatAll]) {
      const pickField = (pattern: RegExp): string => {
        const m = flatText.match(pattern);
        return m?.[1]?.trim() || '';
      };
      const cid =
        pickField(/CUSTOMER\s*ID\s*:\s*([A-Za-z0-9_-]+)/i) ||
        pickField(/LOGIN\s*ID\s*:\s*([A-Za-z0-9_-]+)/i);
      const custName = pickField(/CUSTOMER\s*NAME\s*:\s*([^\n\t]+)/i);
      const contact = normalizePhone(pickField(/CONTACT\s*NO\s*:\s*([^\n\t]+)/i));
      const routerMacRaw = pickField(/MAC\s*ADDRESS\s*:\s*([0-9a-fA-F:.-]{11,20})/i);
      const routerMac = normalizeMac(routerMacRaw);
      const pkgRaw = pickField(/PACKAGE\s*:\s*([^\n\t]+)/i);
      const feeMatch = pkgRaw.match(/@\s*(\d+(?:\.\d+)?)/) || pkgRaw.match(/^(\d{3,4})\s*TK/i);
      const monthlyFee = feeMatch ? Number(feeMatch[1]) : 600;
      const connText = pickField(/Connection\s*Status\s*:\s*([^\n\t]+)/i);
      const accText = pickField(/Account\s*Status\s*:\s*([^\n\t]+)/i);
      const expiryDate = pickField(/EXPIRY\s*DATE\s*:\s*([^\n\t]+)/i);
      const balRaw = pickField(/Balance\s*:\s*([0-9.-]+)/i);
      const areaZone = pickField(/(?:POP\/AREA|Owner)\s*:\s*([^\n\t]+)/i) || 'Bhola Sadar';
      const address = pickField(/ADDRESS\s*:\s*([^\n\t]+)/i) || areaZone;
      const sessionIp = pickField(/IP\s*:\s*(\d{1,3}(?:\.\d{1,3}){3})/i);
      const nasServer = pickField(/Server\s*:\s*([^\n\t]+)/i);
      const sessionDuration = pickField(/Session\s*Duration\s*:\s*([^\n\t]+)/i);

      const oltNameHint = pickField(/OLT\s*=\s*([^\n\t]+)/i);
      const onuPortRaw = pickField(/Onu\s*Port\s*=\s*([^\n\t]+)/i);
      const rxPowerRaw = pickField(/(?:^|\n|\s)Power\s*=\s*([-+]?\d+(?:\.\d+)?)/i);
      const txPowerRaw = pickField(/Tx\s*Power\s*=\s*([-+]?\d+(?:\.\d+)?)/i);
      const distRaw = pickField(/Distance\s*=\s*(\d+(?:\.\d+)?)\s*(m|meter|km)?/i);
      const tempRaw = pickField(/Temperature\s*=\s*([-+]?\d+(?:\.\d+)?)/i);
      const upSince = pickField(/Up\s*Since\s*=\s*([^\n\t]+)/i);
      const onuMac = normalizeMac(pickField(/ONU\s*Mac\s*=\s*([0-9a-fA-F:.-]{11,20})/i));
      const onuModel = pickField(/ONU\s*Model\s*=\s*([^\n\t]+)/i) || 'ONU';

      const dedupKey = (cid || custName || onuMac || '').toLowerCase();
      if ((cid || custName || onuMac) && (!dedupKey || !seenCids.has(dedupKey))) {
        if (dedupKey) seenCids.add(dedupKey);
        let extractedOnu: OnuDevice | undefined;
        if (onuMac) {
          const portMatch = onuPortRaw.match(/(\d+)\s*:\s*(\d+)/);
          const ponNum = portMatch
            ? Math.min(4, Math.max(1, Number(portMatch[1]) % 4 || Number(portMatch[1])))
            : 1;
          const onuIdx = portMatch ? Number(portMatch[2]) : 1;
          const rxVal = rxPowerRaw ? Number(rxPowerRaw) : null;
          const txVal = txPowerRaw ? Number(txPowerRaw) : 2.2;
          const distNum = distRaw ? Number(distRaw) : 500;
          const distKm = /km/i.test(
            flatText.match(/Distance\s*=\s*\d+(?:\.\d+)?\s*(m|meter|km)?/i)?.[2] || ''
          )
            ? distNum
            : +(distNum / 1000).toFixed(3);
          const isOffline =
            inferConnectionStatus(`${connText} ${accText}`) === 'Offline' ||
            (rxVal !== null && rxVal < -30);

          extractedOnu = {
            id: `onu-bhola-${onuMac.replace(/:/g, '').toLowerCase()}`,
            ponPortId: `PON${ponNum}`,
            onuIndex: onuIdx,
            name: custName || `CID-${cid}`,
            model: onuModel,
            mac: onuMac,
            sn: onuMac.replace(/:/g, '').slice(-8),
            ip: sessionIp || '192.168.81.100',
            status: isOffline ? (rxVal !== null && rxVal < -30 ? 'LOS' : 'Offline') : 'Online',
            active: !isOffline,
            hasAlarm: isOffline || (rxVal !== null && rxVal < -26),
            rxPowerDbm: rxVal,
            txPowerDbm: txVal,
            oltRxPowerDbm: rxVal !== null ? +(rxVal - 1.4).toFixed(2) : null,
            distanceKm: distKm,
            uptime: upSince || sessionDuration || '0h 00m',
            temperatureC: tempRaw ? Number(tempRaw) : null,
            vlanId: 201,
            lineProfile: pkgRaw || 'LP-FTTH',
            downLimitMbps: 30,
            upLimitMbps: 30,
            rxMbps: isOffline ? 0 : 12.4,
            txMbps: isOffline ? 0 : 4.6,
            trafficActive: !isOffline,
            packetLossPct: isOffline ? 100 : 0,
            crcErrors: 0,
            splitterRatio: '1:8',
            tjCount: distKm > 1 ? 3 : 2,
            lanPorts: [{ port: 1, link: isOffline ? 'Down' : 'Up', speed: '1000M' }],
            lastSeen: new Date().toISOString().slice(0, 19).replace('T', ' '),
            location: `${areaZone} · ${address}`,
            customerWebUrl: buildBholaDetailsUrl(cid || '320224', defaultPortalUrl),
          };
          extractedOnus.push(extractedOnu);
        }

        const billingStatus = normalizeBillingStatus(`${accText} ${connText}`);
        const connectionStatus =
          inferConnectionStatus(`${connText} ${accText}`) ??
          (sessionIp ? 'Online' : undefined);

        rows.push({
          customer: {
            id: `cust-bhola-${cid || rows.length + 1}`,
            customerCode: cid || `DIP-${2001 + rows.length}`,
            fullName: custName || `Customer ${cid}`,
            phone: contact,
            address,
            areaZone,
            packageName: pkgRaw.replace(/\s*@\s*\d+.*$/, '').trim() || '30 Mbps',
            monthlyFeeBdt: monthlyFee,
            billingStatus,
            connectionStatus,
            portalUrl: buildBholaDetailsUrl(cid || '320224', defaultPortalUrl),
            linkedOnuId: extractedOnu?.id || null,
            installationDate: new Date().toISOString().slice(0, 10),
            routerMac,
            sessionIp: sessionIp || undefined,
            sessionDuration: sessionDuration || undefined,
            nasServer: nasServer || undefined,
            expiryDate: expiryDate || undefined,
            balanceBdt: balRaw ? Number(balRaw) : undefined,
            oltNameHint: oltNameHint || undefined,
            onuPortHint: onuPortRaw || undefined,
          },
          macHint: onuMac || routerMac,
          routerMacHint: routerMac,
          ponHint: onuPortRaw || undefined,
          extractedOnu,
        });
      }
    }

    // Only stop early if we don't also have tabular customer rows appended from another fetched JSP page
    if (rows.length > 1 || (rows.length === 1 && !/(mobile|phone|package|address).*(\t|,)/i.test(trimmed))) {
      return {
        rows,
        extractedOnus,
        formatDetected: 'bhola-detail',
        warnings,
      };
    }
  }

  // 2. Header-driven CSV/TSV/Excel parser (scans top 15 lines in case Excel sheet has title rows)
  let headerRowIdx = -1;
  let headerDelim: ',' | '\t' = ',';
  for (let idx = 0; idx < Math.min(15, lines.length); idx++) {
    const line = lines[idx];
    const lower = line.toLowerCase();
    if (
      (line.includes('\t') || line.includes(',')) &&
      /(cid|pppoe|user|name|customer|client|subscriber|mobile|phone|package|bill|fee|amount|mac|নাম|মোবাইল|ঠিকানা|টাকা)/.test(
        lower
      )
    ) {
      const testDelim: ',' | '\t' = line.includes('\t') ? '\t' : ',';
      const cells = splitDelimitedRow(line, testDelim);
      if (cells.filter(Boolean).length >= 2) {
        headerRowIdx = idx;
        headerDelim = testDelim;
        break;
      }
    }
  }

  if (headerRowIdx >= 0) {
    const headers = splitDelimitedRow(lines[headerRowIdx], headerDelim).map((h) =>
      h.toLowerCase()
    );
    const colExactOrContains = (keys: string[]) => {
      for (const k of keys) {
        const exact = headers.findIndex((h) => h.trim() === k);
        if (exact >= 0) return exact;
      }
      for (const k of keys) {
        const idx = headers.findIndex((h) => h.includes(k));
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const iCode = colExactOrContains([
      'cust id',
      'customer id',
      'cid',
      'customer_id',
      'client_id',
      'username',
      'user name',
      'pppoe',
      'user_id',
      'code',
      'আইডি',
    ]);
    const iName = colExactOrContains([
      'customer_name',
      'full_name',
      'client_name',
      'first name',
      'name',
      'subscriber',
      'customer',
      'client',
      'নাম',
    ]);
    const iPhone = colExactOrContains(['mobile no', 'mobile', 'phone', 'cell', 'contact', 'মোবাইল', 'ফোন']);
    const iEmail = colExactOrContains(['email', 'mail', 'ইমেইল']);
    const iAddr = colExactOrContains(['address', 'addr', 'flat/level', 'location 1', 'location', 'ঠিকানা']);
    const iHouse = colExactOrContains(['house']);
    const iRoad = colExactOrContains(['road']);
    const iArea = colExactOrContains(['area', 'zone', 'pop1', 'pop', 'sector', 'ব্লক', 'এলাকা']);
    const iPkg = colExactOrContains(['package', 'plan', 'speed', 'প্যাকেজ']);
    const iFee = colExactOrContains(['net bill', 'monthly', 'fee', 'bill', 'amount', 'price', 'টাকা', 'বিল', 'মাসিক']);
    const iBalance = colExactOrContains(['balance', 'due']);
    const iExpiry = colExactOrContains(['exp date', 'expiry date', 'expiry', 'exp']);
    const iCreated = colExactOrContains(['created', 'install', 'join']);
    const iStatus = colExactOrContains([
      'billing_status',
      'line_status',
      'conn_status',
      'connection',
      'status',
      'st',
      'state',
      'billing',
      'active',
      'enable',
      'validity',
      'অবস্থা',
      'স্ট্যাটাস',
    ]);
    const iOnline = colExactOrContains(['online_status', 'online', 'ls', 'session', 'pppoe_status', 'rad', 'live']);
    const iMac = colExactOrContains(['cpe mac addr', 'mac address', 'onu_mac', 'mac']);
    const iSn = colExactOrContains(['cpe sl no', 'onu_sn', 'serial', 'sl no', 'sn']);
    const iIp = colExactOrContains(['session_ip', 'ip']);
    const iPort = colExactOrContains(['olt port no', 'port/vlan', 'vlan/box', 'box/vlan', 'pon']);
    const iRouter = colExactOrContains(['router', 'nas']);
    const iRemarks = colExactOrContains(['remarks', 'note', 'comment']);

    for (let r = headerRowIdx + 1; r < lines.length; r++) {
      const cells = splitDelimitedRow(lines[r], headerDelim);
      if (cells.length < 2) continue;
      if (/^[-,=]+$/.test(cells[0] || '')) continue;

      const rawName = (iName >= 0 ? cells[iName] : cells[1] || cells[0] || '').trim();
      if (!rawName || /^(sl|sn|serial|cid|cust id|name|total|total due|total advance|মোট|---)$/i.test(rawName)) {
        continue;
      }

      const rawCode = normalizeCode(
        (iCode >= 0 ? cells[iCode] : '') || `DIP-${2000 + rows.length + 1}`
      );
      const phoneMatch = lines[r].match(/(?:\+?88)?(0?1[3-9]\d{8})/);
      const phone = normalizePhone(
        (iPhone >= 0 && cells[iPhone] ? cells[iPhone] : phoneMatch?.[1] || '')
      );
      const addrParts = [
        iAddr >= 0 ? cells[iAddr] : '',
        iHouse >= 0 && cells[iHouse] ? `H-${cells[iHouse]}` : '',
        iRoad >= 0 && cells[iRoad] ? `R-${cells[iRoad]}` : '',
      ].filter(Boolean);
      const address = (addrParts.join(', ') || 'Bhola').trim();
      const areaZone = (
        iArea >= 0 && cells[iArea] ? cells[iArea] : address.split(',')[0] || 'Bhola Sadar'
      ).trim();
      const packageName = (iPkg >= 0 && cells[iPkg] ? cells[iPkg] : '40 Mbps Family').trim();
      const feeNum = iFee >= 0 ? parseFloat((cells[iFee] || '').replace(/[^0-9.]/g, '')) : NaN;
      const pkgFeeMatch = packageName.match(/^(\d{2,5})\s*TK/i);
      const monthlyFeeBdt =
        Number.isFinite(feeNum) && feeNum > 0
          ? feeNum
          : pkgFeeMatch
          ? Number(pkgFeeMatch[1])
          : 800;
      const balNum =
        iBalance >= 0 ? parseFloat((cells[iBalance] || '').replace(/[^0-9.-]/g, '')) : NaN;
      const onlineCell = iOnline >= 0 ? cells[iOnline] || '' : '';
      const statusCell = iStatus >= 0 ? cells[iStatus] || '' : '';
      const nonNameLine = cells
        .filter((_, idx) => idx !== iName && idx !== iAddr && idx !== iArea)
        .join(' ');
      const billingStatus = normalizeBillingStatus(statusCell || nonNameLine);
      const connectionStatus =
        inferConnectionStatus(onlineCell) ?? inferConnectionStatus(statusCell);
      const macMatch = lines[r].match(/([0-9a-fA-F]{2}[:.-]){5}[0-9a-fA-F]{2}/);
      const macHint = normalizeMac((iMac >= 0 ? cells[iMac] : undefined) || macMatch?.[0]);
      const snHint = iSn >= 0 && cells[iSn] ? cells[iSn].trim().toUpperCase() : undefined;
      const createdVal = iCreated >= 0 && /^\d{4}-\d{2}-\d{2}/.test(cells[iCreated] || '')
        ? cells[iCreated].slice(0, 10)
        : new Date().toISOString().slice(0, 10);

      rows.push({
        customer: {
          id: `cust-sync-${rows.length + 1}-${rawCode.replace(/[^a-zA-Z0-9]/g, '')}`,
          customerCode: rawCode,
          fullName: rawName,
          phone,
          email: iEmail >= 0 && cells[iEmail] ? cells[iEmail] : undefined,
          address,
          areaZone,
          packageName,
          monthlyFeeBdt,
          billingStatus,
          connectionStatus,
          portalUrl: buildBholaDetailsUrl(rawCode, defaultPortalUrl),
          linkedOnuId: null,
          installationDate: createdVal,
          balanceBdt: Number.isFinite(balNum) ? balNum : undefined,
          expiryDate: iExpiry >= 0 && cells[iExpiry] ? cells[iExpiry] : undefined,
          routerMac: macHint,
          sessionIp: iIp >= 0 && cells[iIp] ? cells[iIp] : undefined,
          sessionDuration: iOnline >= 0 && /^\d{1,3}:\d{2}/.test(cells[iOnline] || '') ? cells[iOnline] : undefined,
          nasServer: iRouter >= 0 && cells[iRouter] ? cells[iRouter] : undefined,
          onuPortHint: iPort >= 0 && cells[iPort] ? cells[iPort] : undefined,
          notes: iRemarks >= 0 && cells[iRemarks] ? cells[iRemarks] : undefined,
        },
        macHint,
        routerMacHint: macHint,
        snHint,
        ponHint: iPort >= 0 && cells[iPort] ? cells[iPort] : undefined,
      });
    }

    if (rows.length > 0) {
      return {
        rows,
        formatDetected: isHtml ? 'html-table' : 'csv',
        warnings,
      };
    }
  }

  // 3. Smart line/table fallback (HTML copy-paste from admin.bhola.net or plain text)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const parts = line
      .split(/\t+|,|\s{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length < 2) continue;

    const phoneMatch = line.match(/(?:\+?88)?(01[3-9]\d{8})/);
    const macMatch = line.match(/([0-9a-fA-F]{2}[:.-]){5}[0-9a-fA-F]{2}/);
    const cidMatch = line.match(/\b(\d{5,8})\b/) || line.match(/\b(DIP-\d+)\b/i);

    const candidateName = parts.find(
      (p) =>
        /[a-zA-Z\u0980-\u09FF]{3,}/.test(p) &&
        !p.includes('@') &&
        !/^01[3-9]\d{8}$/.test(p) &&
        !/^([0-9a-fA-F]{2}[:.-]){5}/.test(p) &&
        !/^(active|due|paid|unpaid|suspended|online|offline)$/i.test(p)
    );
    if (!candidateName) continue;

    const rawCode = cidMatch ? cidMatch[1] : `DIP-${2000 + rows.length + 1}`;
    const feePart = parts.find((p) => /^\d{3,4}(?:\.\d+)?$/.test(p.replace(/[৳,\s]/g, '')));
    const monthlyFeeBdt = feePart ? Number(feePart.replace(/[৳,\s]/g, '')) : 800;

    const statusTokensText = parts.filter((p) => p !== candidateName).join(' ');

    rows.push({
      customer: {
        id: `cust-sync-${rows.length + 1}-${rawCode.replace(/[^a-zA-Z0-9]/g, '')}`,
        customerCode: rawCode,
        fullName: candidateName,
        phone: phoneMatch?.[1] || '',
        address: parts.find((p) => p !== candidateName && p.length > 5 && !/\d{10,}/.test(p)) || 'Bhola',
        areaZone: 'Bhola Sadar',
        packageName: parts.find((p) => /mbps/i.test(p)) || '40 Mbps Family',
        monthlyFeeBdt,
        billingStatus: normalizeBillingStatus(statusTokensText),
        connectionStatus: inferConnectionStatus(statusTokensText),
        portalUrl: buildBholaDetailsUrl(rawCode, defaultPortalUrl),
        linkedOnuId: null,
        installationDate: new Date().toISOString().slice(0, 10),
      },
      macHint: normalizeMac(macMatch?.[0]),
    });
  }

  if (rows.length === 0) {
    warnings.push(
      'বৈধ কাস্টমার সারি শনাক্ত করা যায়নি। admin.bhola.net থেকে কাস্টমার টেবিল কপি-পেস্ট করুন বা CSV ফাইল দিন।'
    );
  }

  return {
    rows,
    formatDetected: rows.length > 0 ? (isHtml ? 'html-table' : 'text') : 'empty',
    warnings,
  };
}

/**
 * Automatically links billing customers to OLT ONUs by MAC, SN, customerCode, or name similarity,
 * ensuring Customer + Billing + OLT stay unified without separate unlinked silos.
 */
export function autoLinkCustomersWithOnus(
  parsedRows: ParsedBillingRow[],
  onus: OnuDevice[],
  existingCustomers: CustomerProfile[] = []
): { customers: CustomerProfile[]; linkedCount: number } {
  const onusByMac = new Map<string, OnuDevice>();
  const onusByClientMac = new Map<string, OnuDevice>();
  const onusBySn = new Map<string, OnuDevice>();
  for (const o of onus) {
    onusByMac.set(o.mac.toUpperCase(), o);
    onusBySn.set(o.sn.toUpperCase(), o);
    if (Array.isArray(o.clientMacs)) {
      for (const cm of o.clientMacs) {
        onusByClientMac.set(cm.toUpperCase(), o);
      }
    }
  }

  const existingByCode = new Map<string, CustomerProfile>();
  for (const c of existingCustomers) {
    existingByCode.set(c.customerCode.toLowerCase(), c);
  }

  const usedOnuIds = new Set<string>();
  let linkedCount = 0;

  const customers: CustomerProfile[] = parsedRows.map((row) => {
    let matchedOnu: OnuDevice | undefined;

    if (row.macHint) {
      const mUpper = row.macHint.toUpperCase();
      matchedOnu = onusByMac.get(mUpper) || onusByClientMac.get(mUpper);
    }
    if (!matchedOnu && row.routerMacHint) {
      const rUpper = row.routerMacHint.toUpperCase();
      matchedOnu = onusByMac.get(rUpper) || onusByClientMac.get(rUpper);
    }
    if (!matchedOnu && row.snHint) {
      matchedOnu = onusBySn.get(row.snHint.toUpperCase());
    }
    if (!matchedOnu && row.extractedOnu) {
      matchedOnu =
        onusByMac.get(row.extractedOnu.mac.toUpperCase()) ||
        onus.find((o) => o.id === row.extractedOnu?.id) ||
        row.extractedOnu;
    }
    // Match by PON port + ONU index hint (e.g. "1 : 4" or "PON2/12")
    if (!matchedOnu && (row.ponHint || row.customer.onuPortHint)) {
      const hint = row.ponHint || row.customer.onuPortHint || '';
      const pm = hint.match(/(\d+)\s*[:/]\s*(\d+)/);
      if (pm) {
        const rawPon = Number(pm[1]);
        const ponNum = rawPon >= 1 && rawPon <= 4 ? rawPon : (rawPon % 4) || 1;
        const onuIdx = Number(pm[2]);
        matchedOnu = onus.find(
          (o) => !usedOnuIds.has(o.id) && o.ponPortId === `PON${ponNum}` && o.onuIndex === onuIdx
        );
      }
    }
    // Preserve previous manual ONU link if same customerCode exists and target ONU is still present
    if (!matchedOnu) {
      const prev = existingByCode.get(row.customer.customerCode.toLowerCase());
      if (prev?.linkedOnuId) {
        matchedOnu = onus.find((o) => o.id === prev.linkedOnuId);
      }
    }
    // Safe name / code / phone match against ONU name (respecting PON hint & ignoring generic stopwords)
    if (!matchedOnu) {
      const stopWords = new Set([
        'md', 'mst', 'mr', 'mrs', 'ms', 'sk', 'sheikh', 'khan', 'mia',
        'bhola', 'sadar', 'net', 'wifi', 'isp', 'onu', 'gpon', 'epon',
        'home', 'line', 'user', 'client', 'customer', 'link', 'road', 'para', 'bazar',
      ]);
      const nameTokens = row.customer.fullName
        .toLowerCase()
        .replace(/[^a-z0-9\u0980-\u09ff\s]/g, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !stopWords.has(t));
      const codeDigits = row.customer.customerCode.replace(/\D/g, '');
      const phoneDigits = row.customer.phone.replace(/\D/g, '');
      const phoneTail = phoneDigits.length >= 8 ? phoneDigits.slice(-8) : '';
      const hintStr = (row.ponHint || row.customer.onuPortHint || '').toUpperCase();
      const hintPonMatch = hintStr.match(/(?:PON\s*0*|^0*)(\d+)(?:\s*[:/]|$)/);
      const hintPonId = hintPonMatch ? `PON${Number(hintPonMatch[1])}` : null;

      matchedOnu = onus.find((o) => {
        if (usedOnuIds.has(o.id)) return false;
        if (hintPonId && o.ponPortId !== hintPonId) return false;
        const oLower = o.name.toLowerCase();
        if (codeDigits && codeDigits.length >= 4 && oLower.includes(codeDigits)) return true;
        if (phoneTail && oLower.includes(phoneTail)) return true;
        if (nameTokens.length >= 2) {
          const hits = nameTokens.filter((tok) => oLower.includes(tok)).length;
          return hits >= 2;
        }
        return nameTokens.length === 1 && nameTokens[0].length >= 6 && oLower.includes(nameTokens[0]);
      });
    }

    if (matchedOnu && !usedOnuIds.has(matchedOnu.id)) {
      usedOnuIds.add(matchedOnu.id);
      linkedCount++;
      return { ...row.customer, linkedOnuId: matchedOnu.id };
    }

    return row.customer;
  });

  return { customers, linkedCount };
}

export function buildBillingCsvTemplate(customers: CustomerProfile[], onus: OnuDevice[]): string {
  const onuMap = new Map(onus.map((o) => [o.id, o]));
  const header = 'CID,Name,Phone,Address,Area,Package,Monthly_Fee,Billing_Status,ONU_MAC,ONU_SN';
  const rows = customers.map((c) => {
    const onu = c.linkedOnuId ? onuMap.get(c.linkedOnuId) : undefined;
    return [
      c.customerCode,
      `"${c.fullName.replace(/"/g, '""')}"`,
      c.phone,
      `"${c.address.replace(/"/g, '""')}"`,
      `"${c.areaZone.replace(/"/g, '""')}"`,
      `"${c.packageName.replace(/"/g, '""')}"`,
      c.monthlyFeeBdt,
      c.billingStatus,
      onu?.mac || '',
      onu?.sn || '',
    ].join(',');
  });
  return [header, ...rows].join('\n');
}
