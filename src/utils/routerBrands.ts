import type { CustomerProfile, CustomerRouterConfig, OnuDevice, RouterBrandKey } from '../types/olt';

export interface RouterBrandPreset {
  key: RouterBrandKey;
  label: string;
  defaultLanIp: string;
  defaultPort: number;
  defaultProtocol: 'http' | 'https';
  defaultUsername: string;
  popularModels: string[];
  remoteMenuPathEn: string;
  setupStepsBn: string[];
  remoteIpRuleNoteBn: string;
  mikrotikTipBn?: string;
}

export const ROUTER_BRAND_PRESETS: Record<RouterBrandKey, RouterBrandPreset> = {
  'tp-link': {
    key: 'tp-link',
    label: 'TP-Link',
    defaultLanIp: '192.168.0.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['Archer C6 / C54', 'TL-WR840N / WR841N', 'Archer C20 / EC220-G5'],
    remoteMenuPathEn: 'Security → Remote Management (or Advanced → System Tools → Administration)',
    setupStepsBn: [
      'গ্রাহকের রাউটারে (192.168.0.1 বা tplinkwifi.net) লগইন করুন।',
      'বাম মেনু থেকে Security → Remote Management অথবা Advanced → System → Administration খুলুন।',
      'Remote Management Status: Enable / Turn On করুন।',
      'Web Management Port: 8080 (বা 8888) সেট করুন এবং Remote Management IP Address: 255.255.255.255 (Everyone) দিন।',
      'Save চাপুন ও Password ডিফল্ট "admin" থেকে পরিবর্তন করে একটি স্ট্যান্ডার্ড ISP পাসওয়ার্ড দিন।',
    ],
    remoteIpRuleNoteBn: '255.255.255.255 দিলে যেকোনো স্থান থেকে লগইন করা যাবে; চাইলে শুধু অফিসের Static IP বসাতে পারেন।',
  },
  tenda: {
    key: 'tenda',
    label: 'Tenda',
    defaultLanIp: '192.168.0.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['F3 / N301', 'F6 / AC6 / AC10', 'TX2 / RX2 Pro'],
    remoteMenuPathEn: 'Administration → Remote Web Management (or System Settings → WAN Web Management)',
    setupStepsBn: [
      'ব্রাউজারে 192.168.0.1 বা tendawifi.com খুলে রাউটারে প্রবেশ করুন।',
      'Administration (বা System Settings) → Remote Web Management অপশনে যান।',
      'Remote Management অন (Enable) করুন।',
      'Port: 8080 দিন এবং Remote IP-তে 0.0.0.0 (All IPs Allowed) বা অফিস IP দিন।',
      'Login Password সেট করে OK / Save চাপুন।',
    ],
    remoteIpRuleNoteBn: 'Tenda রাউটারে 0.0.0.0 মানে সব IP থেকে রিমোট অ্যাক্সেস অনুমোদিত।',
  },
  mercusys: {
    key: 'mercusys',
    label: 'Mercusys',
    defaultLanIp: '192.168.1.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['MW302R / MW305R', 'AC10 / AC12G', 'MR50G / MR30G'],
    remoteMenuPathEn: 'Advanced → System Tools → Web Management → Remote Management',
    setupStepsBn: [
      '192.168.1.1 বা mwlogin.net খুলে লগইন করুন।',
      'Advanced → System Tools → Web Management পেজে যান।',
      'Remote Management চালু (Enable) করুন ও Port: 8080 (বা 8888) দিন।',
      'IP Address for Remote Management-এ 255.255.255.255 নির্বাচন করে Save চাপুন।',
    ],
    remoteIpRuleNoteBn: 'নতুন Mercusys মডেলে শুধু নিজের তৈরি করা Admin Password দিয়ে লগইন হয় (Username থাকে না বা admin)।',
  },
  mikrotik: {
    key: 'mikrotik',
    label: 'MikroTik',
    defaultLanIp: '192.168.88.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['hAP lite / hAP ac2', 'RB750Gr3 (hEX)', 'RB941-2nD'],
    remoteMenuPathEn: 'IP → Services (www / www-ssl / winbox) & IP → Firewall → Filter',
    setupStepsBn: [
      'Winbox বা WebFig দিয়ে গ্রাহকের MikroTik-এ প্রবেশ করুন।',
      'IP → Services থেকে www (Port 80 বা 8080) এবং winbox (8291) চালু রাখুন।',
      'IP → Firewall → Filter Rules-এ ইনবাউন্ড WAN থেকে TCP 8080/8291 Accept রুল দিন (ISP অফিস IP সোর্স লিস্টে রাখুন)।',
      'অথবা PPPoE Client-এর প্রাইভেট IP-তে আপনার মেইন NAS MikroTik থেকে dst-nat রুল তৈরি করুন।',
    ],
    remoteIpRuleNoteBn: 'নিরাপত্তার জন্য Firewall Address-List-এ আপনার অফিস/NOC IP সীমাবদ্ধ রাখা ভালো।',
    mikrotikTipBn: 'Winbox পোর্ট 8291 ও WebFig পোর্ট 8080 একসাথে ব্যবহার করতে পারেন।',
  },
  huawei: {
    key: 'huawei',
    label: 'Huawei ONT',
    defaultLanIp: '192.168.100.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'telecomadmin',
    popularModels: ['HG8145V5', 'EG8141A5', 'HS8545M5'],
    remoteMenuPathEn: 'Security → Device Access Control Configuration (WAN Side HTTP/HTTPS)',
    setupStepsBn: [
      'Huawei ONT-তে Super Admin (telecomadmin / Epadmin) দিয়ে লগইন করুন।',
      'Security → Device Access Control (বা ONT Access Control Configuration) খুলুন।',
      'Enable the PC on the WAN to access the ONT via HTTP অপশনে টিক দিন।',
      'প্রয়োজনে System Tools → TR-069 এ ACS URL দিন অথবা WAN Firewall Security লেভেল Low/Medium করে Save দিন।',
    ],
    remoteIpRuleNoteBn: 'Huawei ONT সাধারণত Port 80 ব্যবহার করে এবং Security ট্যাব থেকে WAN HTTP অ্যাক্সেস অন করতে হয়।',
  },
  cdata: {
    key: 'cdata',
    label: 'C-Data ONT',
    defaultLanIp: '192.168.1.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['FD511G-X', 'FD512G-X', 'FD602GW'],
    remoteMenuPathEn: 'Security → Service Control / ACL → WAN HTTP Access Enable',
    setupStepsBn: [
      'C-Data ONU/Router-এ (192.168.1.1) লগইন করুন।',
      'Security → Service Control বা Access Control List (ACL) মেনুতে যান।',
      'Direction: WAN নির্বাচন করে HTTP (Port 80 / 8080) Allow করুন।',
      'PPPoE WAN প্রোফাইলে Internet / TR069 সার্ভিস বাইন্ড আছে কিনা যাচাই করে Apply/Save করুন।',
    ],
    remoteIpRuleNoteBn: 'OLT থেকে OAM/OMCI দিয়েও C-Data ONU-এর IP বা WAN অবস্থা দেখা যায়।',
  },
  totolink: {
    key: 'totolink',
    label: 'Totolink',
    defaultLanIp: '192.168.0.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['N200RE', 'N300RT', 'A720R'],
    remoteMenuPathEn: 'System → Remote Management (or Management → Remote Access)',
    setupStepsBn: [
      '192.168.0.1 বা itotolink.net এ প্রবেশ করুন।',
      'System → Remote Management মেনুতে গিয়ে Enable সিলেক্ট করুন।',
      'Port 8080 দিয়ে Apply চাপুন।',
    ],
    remoteIpRuleNoteBn: 'Enable করার পর WAN IP:8080 দিয়ে দূর থেকে লগইন করা যাবে।',
  },
  dlink: {
    key: 'dlink',
    label: 'D-Link',
    defaultLanIp: '192.168.0.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['DIR-615', 'DIR-825', 'DIR-842'],
    remoteMenuPathEn: 'Management → System Admin → Enable Remote Management',
    setupStepsBn: [
      '192.168.0.1 খুলে লগইন করুন।',
      'Management → System Admin এ যান।',
      'Remote Management (HTTP/HTTPS) Enable করে Port 8080 সেট করুন এবং Save চাপুন।',
    ],
    remoteIpRuleNoteBn: 'কিছু D-Link মডেলে "Use HTTPS" অন করলে https:// দিয়ে খুলতে হবে।',
  },
  netis: {
    key: 'netis',
    label: 'Netis',
    defaultLanIp: '192.168.1.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['WF2411E', 'WF2780', 'N2 / N3'],
    remoteMenuPathEn: 'System → Remote Management',
    setupStepsBn: [
      '192.168.1.1 বা netis.cc এ লগইন করুন।',
      'Advanced → System → Remote Management খুলুন।',
      'Status Enable করে Host Address: 0.0.0.0 এবং Port: 8080 সেট করে Save দিন।',
    ],
    remoteIpRuleNoteBn: '0.0.0.0 দিলে যেকোনো দূরবর্তী নেটওয়ার্ক থেকে খোলা যাবে।',
  },
  other: {
    key: 'other',
    label: 'Other / Generic',
    defaultLanIp: '192.168.0.1',
    defaultPort: 8080,
    defaultProtocol: 'http',
    defaultUsername: 'admin',
    popularModels: ['Tenda / Mi / Asus / Ruijie / Custom'],
    remoteMenuPathEn: 'Security / Administration → Remote Web Management (WAN Access)',
    setupStepsBn: [
      'রাউটারের অ্যাডমিন প্যানেল (192.168.0.1 বা 192.168.1.1) খুলুন।',
      'Security, Administration বা System Tools মেনু থেকে "Remote Management / WAN Web Access" অন করুন।',
      'পোর্ট 8080 (বা 8888) ও Allow All IP (0.0.0.0 / 255.255.255.255) সেট করে Save দিন।',
    ],
    remoteIpRuleNoteBn: 'গ্রাহকের IP প্রাইভেট (10.x বা 100.64.x) হলে MikroTik dst-nat পোর্ট ফরওয়ার্ড ব্যবহার করুন।',
  },
};

export const ROUTER_BRAND_OPTIONS: RouterBrandPreset[] = Object.values(ROUTER_BRAND_PRESETS);

export function inferRouterBrandFromHints(
  customer?: CustomerProfile | null,
  onu?: OnuDevice | null
): RouterBrandKey {
  if (customer?.remoteRouter?.brand) return customer.remoteRouter.brand;
  const text = `${onu?.model || ''} ${customer?.notes || ''} ${customer?.nasServer || ''}`.toLowerCase();
  if (text.includes('tp-link') || text.includes('tplink') || text.includes('archer')) return 'tp-link';
  if (text.includes('tenda')) return 'tenda';
  if (text.includes('mercusys')) return 'mercusys';
  if (text.includes('mikrotik') || text.includes('routeros')) return 'mikrotik';
  if (text.includes('huawei') || text.includes('hg8')) return 'huawei';
  if (text.includes('cdata') || text.includes('c-data') || text.includes('fd5')) return 'cdata';
  if (text.includes('totolink')) return 'totolink';
  if (text.includes('d-link') || text.includes('dlink')) return 'dlink';
  if (text.includes('netis')) return 'netis';

  // Common OUI prefixes used in BD ISPs
  const macHex = (customer?.routerMac || '').toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 6);
  if (['50C7BF', 'D80D17', 'B0BE76', '98DED0', 'EC086B', 'F4F26D', '54AF97'].includes(macHex)) {
    return 'tp-link';
  }
  if (['C83A35', 'D83214', 'B0DFC1', 'CC2D21', '0495E6', '500FF5'].includes(macHex)) {
    return 'tenda';
  }
  if (['9C5322', '0C4B54', 'C006C3'].includes(macHex)) {
    return 'mercusys';
  }
  if (['4C5E0C', 'D4CA6D', 'E48D8C', '6C3B6B', '085531', '744D28'].includes(macHex)) {
    return 'mikrotik';
  }
  return 'tp-link';
}

export function classifyIpv4AccessType(host: string): {
  kind: 'empty' | 'public' | 'private-lan' | 'cgnat' | 'loopback-invalid' | 'hostname';
  labelBn: string;
  cloudReachableLikely: boolean;
} {
  const clean = host.trim();
  if (!clean) {
    return {
      kind: 'empty',
      labelBn: 'কোনো IP বা হোস্ট দেওয়া হয়নি',
      cloudReachableLikely: false,
    };
  }
  const m = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) {
    if (clean.toLowerCase() === 'localhost' || clean.toLowerCase().endsWith('.local')) {
      return {
        kind: 'loopback-invalid',
        labelBn: 'লোকাল হোস্টনাম — দূর থেকে অ্যাক্সেসযোগ্য নয়',
        cloudReachableLikely: false,
      };
    }
    return {
      kind: 'hostname',
      labelBn: 'DDNS / ডোমেইন হোস্ট',
      cloudReachableLikely: true,
    };
  }
  const octets = m.slice(1, 5).map(Number);
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    return {
      kind: 'loopback-invalid',
      labelBn: 'সঠিক IPv4 ঠিকানা নয়',
      cloudReachableLikely: false,
    };
  }
  const [a, b] = octets;
  if (a === 127 || a === 0 || (a === 169 && b === 254) || a >= 224) {
    return {
      kind: 'loopback-invalid',
      labelBn: 'সংরক্ষিত/লুপব্যাক IP — কাস্টমার রাউটার নয়',
      cloudReachableLikely: false,
    };
  }
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
    return {
      kind: 'private-lan',
      labelBn: 'প্রাইভেট PPPoE / LAN IP (ISP নেটওয়ার্ক বা MikroTik NAT দরকার)',
      cloudReachableLikely: false,
    };
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return {
      kind: 'cgnat',
      labelBn: 'CGNAT PPPoE পুল IP (ISP লোকাল নেট বা MikroTik Port-Forward দরকার)',
      cloudReachableLikely: false,
    };
  }
  return {
    kind: 'public',
    labelBn: 'পাবলিক WAN IP — দূর থেকে সরাসরি/প্রক্সিতে খোলা যাবে',
    cloudReachableLikely: true,
  };
}

export function sanitizeRouterHostInput(raw: string): string {
  let clean = raw.trim();
  clean = clean.replace(/^https?:\/\//i, '');
  clean = clean.split('/')[0] || '';
  clean = clean.split('?')[0] || '';
  clean = clean.split('#')[0] || '';
  // Strip trailing :port if user pasted ip:port into host box
  const portMatch = clean.match(/^([^:\s]+):(\d{1,5})$/);
  if (portMatch) {
    clean = portMatch[1];
  }
  return clean.replace(/[^a-zA-Z0-9.:_-]/g, '').slice(0, 120);
}

export function buildSafeRouterUrl(config: {
  protocol?: 'http' | 'https';
  accessHost?: string;
  managementPort?: number;
}): string | null {
  const host = sanitizeRouterHostInput(config.accessHost || '');
  if (!host) return null;
  const protocol = config.protocol === 'https' ? 'https' : 'http';
  const port =
    typeof config.managementPort === 'number' &&
    Number.isInteger(config.managementPort) &&
    config.managementPort >= 1 &&
    config.managementPort <= 65535
      ? config.managementPort
      : 8080;
  const isDefaultPort = (protocol === 'http' && port === 80) || (protocol === 'https' && port === 443);
  const candidate = isDefaultPort ? `${protocol}://${host}` : `${protocol}://${host}:${port}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildDefaultRouterConfig(
  customer: CustomerProfile,
  onu?: OnuDevice | null
): CustomerRouterConfig {
  const existing = customer.remoteRouter;
  const brand = existing?.brand || inferRouterBrandFromHints(customer, onu);
  const preset = ROUTER_BRAND_PRESETS[brand];
  const host = existing?.accessHost || customer.sessionIp || '';
  const ipClass = classifyIpv4AccessType(host);
  const inferredWanMode: CustomerRouterConfig['wanMode'] =
    existing?.wanMode ||
    (ipClass.kind === 'cgnat'
      ? 'cgnat-mikrotik-nat'
      : ipClass.kind === 'private-lan'
      ? 'nat-isp-lan'
      : 'public-pppoe');

  return {
    brand,
    model: existing?.model || '',
    protocol: existing?.protocol || preset.defaultProtocol,
    accessHost: host,
    managementPort: existing?.managementPort || preset.defaultPort,
    wanMode: inferredWanMode,
    remoteMgmtEnabled: existing?.remoteMgmtEnabled ?? false,
    tr069Enabled: existing?.tr069Enabled ?? false,
    adminUsername: existing?.adminUsername || preset.defaultUsername,
    passwordHint: existing?.passwordHint || '',
    hasSavedPassword: existing?.hasSavedPassword ?? false,
    wifiSsid: existing?.wifiSsid || '',
    lanIp: existing?.lanIp || preset.defaultLanIp,
    setupStatus: existing?.setupStatus || (host ? 'guide-pending' : 'not-configured'),
    lastProbedAt: existing?.lastProbedAt,
    lastReachable: existing?.lastReachable,
    lastLatencyMs: existing?.lastLatencyMs,
    lastDetectedTitle: existing?.lastDetectedTitle,
    lastProbeMessage: existing?.lastProbeMessage,
    notes: existing?.notes || '',
    updatedAt: existing?.updatedAt,
  };
}

export function buildMikrotikDstNatCommand(params: {
  publicGatewayIp?: string;
  externalPort: number;
  customerSessionIp: string;
  routerPort: number;
  customerCode: string;
}): string {
  const pubIp = params.publicGatewayIp?.trim() || '<ISP_PUBLIC_IP>';
  const extPort = Math.max(1024, Math.min(65535, Math.round(params.externalPort || 18080)));
  const custIp = params.customerSessionIp.trim() || '100.64.x.x';
  const rPort = Math.max(1, Math.min(65535, Math.round(params.routerPort || 8080)));
  const comment = `Remote-Router-${params.customerCode.replace(/[^a-zA-Z0-9_-]/g, '') || 'Cust'}`;
  return [
    `/ip firewall nat add chain=dstnat dst-address=${pubIp} protocol=tcp dst-port=${extPort} action=dst-nat to-addresses=${custIp} to-ports=${rPort} comment="${comment}"`,
    `/ip firewall filter add chain=forward protocol=tcp dst-address=${custIp} dst-port=${rPort} action=accept place-before=0 comment="Allow-${comment}"`,
  ].join('\n');
}
