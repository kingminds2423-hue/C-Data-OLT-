import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type express from 'express';
import type { VerifiedCallerResult } from '../../serverFirebaseAdmin.ts';

export interface RouterServerMountOptions {
  app: express.Express;
  jsonParser: express.RequestHandler;
  rawParser: express.RequestHandler;
  allowedOrigins: Set<string>;
  serverPort: number;
  verifyFirebaseBearer: (req: express.Request) => Promise<VerifiedCallerResult>;
  verifyUserBearer: (req: express.Request) => { id: string; username: string; role: string } | null;
}

interface RouterProxySession {
  id: string;
  targetOrigin: string;
  customerId: string;
  customerName: string;
  createdAtMs: number;
  expiresAtMs: number;
  cookieJar: Map<string, string>;
}

interface EncryptedVaultEntry {
  customerId: string;
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
  updatedBy: string;
}

const ROUTER_VAULT_FILE = path.resolve(process.cwd(), '.olt-router-vault.json');
const ROUTER_VAULT_KEY_FILE = path.resolve(process.cwd(), '.olt-router-vault.key');
const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 100;

const BLOCKED_NON_WEB_PORTS = new Set<number>([
  21, 22, 23, 25, 53, 110, 111, 135, 137, 138, 139, 143, 389, 445, 465, 587, 636, 993, 995, 1433,
  1521, 2049, 3306, 3389, 5432, 5900, 6379, 9200, 11211, 27017,
]);

function resolveVaultMasterKey(): Buffer {
  const envSecret = (process.env.ROUTER_VAULT_SECRET || process.env.SESSION_SECRET || '').trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(`router-vault:${envSecret}`).digest();
  }
  try {
    if (fs.existsSync(ROUTER_VAULT_KEY_FILE)) {
      const hex = fs.readFileSync(ROUTER_VAULT_KEY_FILE, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(ROUTER_VAULT_KEY_FILE, generated.toString('hex'), { mode: 0o600 });
    return generated;
  } catch {
    return crypto.createHash('sha256').update(process.cwd()).digest();
  }
}

function loadVaultEntries(): Record<string, EncryptedVaultEntry> {
  try {
    if (!fs.existsSync(ROUTER_VAULT_FILE)) return {};
    const raw = fs.readFileSync(ROUTER_VAULT_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, EncryptedVaultEntry>;
    }
  } catch {
    // ignore corrupt vault file
  }
  return {};
}

function saveVaultEntries(entries: Record<string, EncryptedVaultEntry>): void {
  try {
    fs.writeFileSync(ROUTER_VAULT_FILE, JSON.stringify(entries, null, 2), { mode: 0o600 });
  } catch {
    // ignore write failures
  }
}

function encryptSecret(plaintext: string, key: Buffer): { iv: string; tag: string; ciphertext: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

function decryptSecret(entry: EncryptedVaultEntry, key: Buffer): string {
  const iv = Buffer.from(entry.iv, 'base64');
  const tag = Buffer.from(entry.tag, 'base64');
  const ciphertext = Buffer.from(entry.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function ipv4ToInt(ip: string): number | null {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1, 5).map(Number);
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function classifyIpForSsrf(ipRaw: string): {
  allowed: boolean;
  reasonCode: 'ok' | 'loopback' | 'metadata' | 'private' | 'cgnat' | 'reserved';
  reasonBn: string;
} {
  let ip = ipRaw.trim().toLowerCase();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  const allowPrivateLan = process.env.ALLOW_LAN_ROUTER_PROXY === 'true' && !process.env.K_SERVICE;

  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    if (n === null) {
      return { allowed: false, reasonCode: 'reserved', reasonBn: 'অবৈধ IPv4 ঠিকানা।' };
    }
    const first = (n >>> 24) & 0xff;
    const second = (n >>> 16) & 0xff;
    // 127.0.0.0/8 or 0.0.0.0/8
    if (first === 127 || first === 0) {
      return {
        allowed: false,
        reasonCode: 'loopback',
        reasonBn: 'লুপব্যাক বা লোকালহোস্ট IP দূর থেকে অ্যাক্সেস করা নিষিদ্ধ।',
      };
    }
    // 169.254.0.0/16 (link-local & cloud metadata)
    if (first === 169 && second === 254) {
      return {
        allowed: false,
        reasonCode: 'metadata',
        reasonBn: 'লিঙ্ক-লোকাল/ক্লাউড মেটাডেটা IP নিরাপদ নয়।',
      };
    }
    // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
    if (first >= 224) {
      return {
        allowed: false,
        reasonCode: 'reserved',
        reasonBn: 'রিজার্ভড/মাল্টিকাস্ট IP অনুমোদিত নয়।',
      };
    }
    // RFC1918 private subnets
    if (first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168)) {
      if (allowPrivateLan) return { allowed: true, reasonCode: 'ok', reasonBn: 'OK' };
      return {
        allowed: false,
        reasonCode: 'private',
        reasonBn:
          'প্রাইভেট IP (10.x / 172.16-31.x / 192.168.x) ক্লাউড সার্ভার থেকে সরাসরি পৌঁছানো যায় না। ISP অফিস LAN দিয়ে সরাসরি খুলুন অথবা MikroTik থেকে Public IP Port-Forward করুন।',
      };
    }
    // 100.64.0.0/10 CGNAT
    if (first === 100 && second >= 64 && second <= 127) {
      if (allowPrivateLan) return { allowed: true, reasonCode: 'ok', reasonBn: 'OK' };
      return {
        allowed: false,
        reasonCode: 'cgnat',
        reasonBn:
          'CGNAT IP (100.64.x.x) ইন্টারনেট/ক্লাউড থেকে সরাসরি ওপেন হয় না। আপনার MikroTik NAS থেকে dst-nat পোর্ট ফরওয়ার্ড করে পাবলিক IP+Port দিন অথবা অফিস নেটওয়ার্ক থেকে ওপেন করুন।',
      };
    }
    return { allowed: true, reasonCode: 'ok', reasonBn: 'OK' };
  }

  // IPv6 guards
  if (ip === '::1' || ip === '::' || ip === '0:0:0:0:0:0:0:1') {
    return {
      allowed: false,
      reasonCode: 'loopback',
      reasonBn: 'IPv6 লুপব্যাক IP অনুমোদিত নয়।',
    };
  }
  if (/^fe[89ab][0-9a-f]:/.test(ip) || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('ff')) {
    return {
      allowed: false,
      reasonCode: 'private',
      reasonBn: 'প্রাইভেট/লিঙ্ক-লোকাল IPv6 ঠিকানা ক্লাউড প্রক্সির জন্য অনুমোদিত নয়।',
    };
  }

  return { allowed: true, reasonCode: 'ok', reasonBn: 'OK' };
}

async function resolveAndValidateRouterTarget(input: {
  protocol?: unknown;
  host?: unknown;
  port?: unknown;
  serverPort: number;
}): Promise<
  | {
      ok: true;
      origin: string;
      url: URL;
      hostname: string;
      port: number;
      protocol: 'http:' | 'https:';
      resolvedIp: string;
    }
  | {
      ok: false;
      statusCode: number;
      reasonCode: string;
      errorBn: string;
      isPrivateOrCgnat?: boolean;
    }
> {
  const protocolRaw = String(input.protocol || 'http').trim().toLowerCase();
  if (protocolRaw !== 'http' && protocolRaw !== 'https') {
    return {
      ok: false,
      statusCode: 400,
      reasonCode: 'invalid-protocol',
      errorBn: 'শুধুমাত্র http বা https প্রোটোকল অনুমোদিত।',
    };
  }
  const protocol: 'http:' | 'https:' = protocolRaw === 'https' ? 'https:' : 'http:';

  let hostRaw = String(input.host || '').trim();
  hostRaw = hostRaw.replace(/^https?:\/\//i, '').split('/')[0]?.split('?')[0]?.split('#')[0] || '';
  const embeddedPortMatch = hostRaw.match(/^([^:\s]+):(\d{1,5})$/);
  let portNum = Number(input.port);
  if (embeddedPortMatch) {
    hostRaw = embeddedPortMatch[1];
    if (!Number.isInteger(portNum) || portNum <= 0) {
      portNum = Number(embeddedPortMatch[2]);
    }
  }
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    portNum = protocol === 'https:' ? 443 : 8080;
  }

  if (!hostRaw || hostRaw.length > 120 || !/^[a-zA-Z0-9.-]+$/.test(hostRaw)) {
    return {
      ok: false,
      statusCode: 400,
      reasonCode: 'invalid-host',
      errorBn: 'সঠিক রাউটার IP বা DDNS হোস্টনাম দিন।',
    };
  }

  const lowerHost = hostRaw.toLowerCase();
  if (
    lowerHost === 'localhost' ||
    lowerHost.endsWith('.localhost') ||
    lowerHost.endsWith('.local') ||
    lowerHost.endsWith('.internal') ||
    lowerHost === 'metadata.google.internal' ||
    lowerHost === 'metadata'
  ) {
    return {
      ok: false,
      statusCode: 403,
      reasonCode: 'blocked-hostname',
      errorBn: 'নিরাপত্তার কারণে লোকাল বা ইন্টারনাল হোস্টনাম অনুমোদিত নয়।',
    };
  }

  if (BLOCKED_NON_WEB_PORTS.has(portNum) || portNum === input.serverPort) {
    return {
      ok: false,
      statusCode: 400,
      reasonCode: 'blocked-port',
      errorBn: `পোর্ট ${portNum} ওয়েব রাউটার লগইনের জন্য অনুমোদিত নয়। অনুগ্রহ করে 80, 8080, 8081, 8888, 443 বা 8443 ব্যবহার করুন।`,
    };
  }

  // Check literal IP first, then DNS resolution (prevents DNS rebinding/internal hosts)
  if (net.isIP(hostRaw)) {
    const check = classifyIpForSsrf(hostRaw);
    if (!check.allowed) {
      return {
        ok: false,
        statusCode: 403,
        reasonCode: check.reasonCode,
        errorBn: check.reasonBn,
        isPrivateOrCgnat: check.reasonCode === 'private' || check.reasonCode === 'cgnat',
      };
    }
  }

  let resolvedIp = net.isIP(hostRaw) ? hostRaw : '';
  if (!resolvedIp) {
    try {
      const records = await dns.lookup(hostRaw, { all: true });
      if (!records.length) {
        return {
          ok: false,
          statusCode: 400,
          reasonCode: 'dns-empty',
          errorBn: 'হোস্টনামটি কোনো বৈধ IP ঠিকানায় রিজলভ হয়নি।',
        };
      }
      for (const rec of records) {
        const check = classifyIpForSsrf(rec.address);
        if (!check.allowed) {
          return {
            ok: false,
            statusCode: 403,
            reasonCode: check.reasonCode,
            errorBn: check.reasonBn,
            isPrivateOrCgnat: check.reasonCode === 'private' || check.reasonCode === 'cgnat',
          };
        }
      }
      resolvedIp = records[0].address;
    } catch {
      return {
        ok: false,
        statusCode: 502,
        reasonCode: 'dns-failed',
        errorBn: `${hostRaw} ডোমেইনটির DNS খুঁজে পাওয়া যায়নি।`,
      };
    }
  }

  const isDefaultPort = (protocol === 'http:' && portNum === 80) || (protocol === 'https:' && portNum === 443);
  const urlStr = isDefaultPort ? `${protocol}//${hostRaw}` : `${protocol}//${hostRaw}:${portNum}`;
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return {
      ok: false,
      statusCode: 400,
      reasonCode: 'invalid-url',
      errorBn: 'রাউটারের URL তৈরি করা যায়নি।',
    };
  }

  return {
    ok: true,
    origin: parsed.origin,
    url: parsed,
    hostname: hostRaw,
    port: portNum,
    protocol,
    resolvedIp,
  };
}

function detectRouterVendorFromHttp(params: {
  title: string;
  serverHeader: string;
  wwwAuth: string;
  bodySnippet: string;
}): string {
  const combined = `${params.title} ${params.serverHeader} ${params.wwwAuth} ${params.bodySnippet}`.toLowerCase();
  if (combined.includes('tp-link') || combined.includes('tplink') || combined.includes('archer')) {
    return 'TP-Link Router Web UI';
  }
  if (combined.includes('tenda')) return 'Tenda Router Web UI';
  if (combined.includes('mercusys') || combined.includes('mwlogin')) return 'Mercusys Router Web UI';
  if (combined.includes('mikrotik') || combined.includes('routeros') || combined.includes('webfig')) {
    return 'MikroTik RouterOS / WebFig';
  }
  if (combined.includes('huawei') || combined.includes('echolife') || combined.includes('hg8')) {
    return 'Huawei ONT Web UI';
  }
  if (combined.includes('cdata') || combined.includes('c-data') || combined.includes('fd5')) {
    return 'C-Data ONT Web UI';
  }
  if (combined.includes('totolink')) return 'Totolink Router Web UI';
  if (combined.includes('d-link') || combined.includes('dlink')) return 'D-Link Router Web UI';
  if (combined.includes('netis')) return 'Netis Router Web UI';
  if (params.title) return params.title.slice(0, 80);
  if (params.serverHeader) return params.serverHeader.slice(0, 60);
  return 'Router Web Interface';
}

function checkTcpPortOpen(host: string, port: number, timeoutMs = 4000): Promise<{ open: boolean; error?: string }> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (open: boolean, error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ open, error });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'TCP connection timed out'));
    socket.once('error', (err) => finish(false, err.message));
    socket.connect(port, host);
  });
}

function isHttpsReq(req: express.Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || xfProto.includes('https');
}

function sanitizeCustomerIdParam(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .slice(0, 120);
}

export function mountRemoteRouterRoutes({
  app,
  jsonParser,
  rawParser,
  allowedOrigins,
  serverPort,
  verifyFirebaseBearer,
  verifyUserBearer,
}: RouterServerMountOptions): void {
  const masterKey = resolveVaultMasterKey();
  const vaultEntries = loadVaultEntries();
  const proxySessions = new Map<string, RouterProxySession>();

  const pruneExpiredSessions = () => {
    const now = Date.now();
    for (const [id, sess] of proxySessions.entries()) {
      if (sess.expiresAtMs <= now) {
        proxySessions.delete(id);
      }
    }
    while (proxySessions.size >= MAX_ACTIVE_SESSIONS) {
      const oldestKey = proxySessions.keys().next().value;
      if (!oldestKey) break;
      proxySessions.delete(oldestKey);
    }
  };

  const routerAccessGuard = (options: { requireStrongAuthForSecrets?: boolean } = {}) => {
    return async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const reqOrigin = req.headers.origin;
      const reqHost = req.headers.host;
      let isSameOrigin = false;
      if (!reqOrigin) {
        isSameOrigin = true;
      } else {
        try {
          const parsedOrigin = new URL(reqOrigin);
          isSameOrigin = Boolean(reqHost && parsedOrigin.host === reqHost);
        } catch {
          isSameOrigin = false;
        }
      }

      if (reqOrigin) {
        if (isSameOrigin || allowedOrigins.has(reqOrigin)) {
          res.setHeader('Access-Control-Allow-Origin', reqOrigin);
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
          res.setHeader('Vary', 'Origin');
        } else {
          return res.status(403).json({ ok: false, error: 'CORS origin not allowed' });
        }
      }

      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }

      const firebaseCaller = await verifyFirebaseBearer(req);
      if (firebaseCaller.status === 'invalid-token') {
        return res.status(401).json({ ok: false, error: 'Invalid Firebase token.' });
      }
      if (firebaseCaller.status === 'authenticated') {
        (req as express.Request & { routerActor?: string }).routerActor =
          firebaseCaller.email || firebaseCaller.uid || 'firebase-user';
        return next();
      }

      const userAccount = verifyUserBearer(req);
      if (userAccount) {
        const lowerRole = userAccount.role.toLowerCase();
        if (lowerRole === 'share_partner' || lowerRole === 'guest') {
          return res.status(403).json({
            ok: false,
            error: 'Read-Only শেয়ার পার্টনার অ্যাকাউন্ট থেকে রাউটার অ্যাক্সেস বা পাসওয়ার্ড পরিচালনা অনুমোদিত নয়।',
          });
        }
        (req as express.Request & { routerActor?: string }).routerActor = userAccount.username;
        return next();
      }

      const expectedKey = (process.env.OLT_API_KEY || '').trim();
      const providedKey = req.header('x-api-key');
      if (expectedKey && providedKey) {
        const a = Buffer.from(String(providedKey), 'utf8');
        const b = Buffer.from(expectedKey, 'utf8');
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          (req as express.Request & { routerActor?: string }).routerActor = 'api-key';
          return next();
        }
        return res.status(403).json({ ok: false, error: 'Invalid x-api-key' });
      }

      if (options.requireStrongAuthForSecrets) {
        return res.status(401).json({
          ok: false,
          authRequired: true,
          error: 'সেভ করা রাউটার পাসওয়ার্ড দেখতে অনুগ্রহ করে Google Cloud Sign-In অথবা User Account দিয়ে লগইন করুন।',
        });
      }

      if (isSameOrigin) {
        (req as express.Request & { routerActor?: string }).routerActor = 'same-origin-operator';
        return next();
      }

      return res.status(401).json({
        ok: false,
        error: 'Authentication required.',
      });
    };
  };

  app.options('/api/router/*', routerAccessGuard());

  // 1. Live Reachability Probe + Router Vendor Detection
  app.post('/api/router/probe', routerAccessGuard(), jsonParser, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const validation = await resolveAndValidateRouterTarget({
      protocol: body.protocol,
      host: body.host,
      port: body.port,
      serverPort,
    });

    if (!validation.ok) {
      return res.status(validation.statusCode === 403 ? 200 : validation.statusCode).json({
        ok: true,
        reachable: false,
        blocked: true,
        reasonCode: validation.reasonCode,
        isPrivateOrCgnat: Boolean(validation.isPrivateOrCgnat),
        messageBn: validation.errorBn,
      });
    }

    const startedAt = Date.now();
    const tcpRes = await checkTcpPortOpen(validation.resolvedIp, validation.port, 4500);
    if (!tcpRes.open) {
      return res.json({
        ok: true,
        reachable: false,
        origin: validation.origin,
        resolvedIp: validation.resolvedIp,
        latencyMs: Date.now() - startedAt,
        reasonCode: 'port-closed-or-timeout',
        messageBn: `${validation.hostname}:${validation.port} পোর্টে সংযোগ পাওয়া যায়নি (${tcpRes.error || 'Timeout'})। কাস্টমার রাউটারে Remote Management (Port ${validation.port}) অন করা আছে কিনা এবং রাউটারটি অনলাইন কিনা যাচাই করুন।`,
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(validation.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 ISP-Remote-Router-Probe/1.0',
          Accept: 'text/html,application/xhtml+xml,*/*',
        },
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      const rawText = await resp.text().catch(() => '');
      const snippet = rawText.slice(0, 12000);
      const titleMatch = snippet.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = (titleMatch?.[1] || '').replace(/\s+/g, ' ').trim();
      const serverHeader = resp.headers.get('server') || '';
      const wwwAuth = resp.headers.get('www-authenticate') || '';
      const detectedVendor = detectRouterVendorFromHttp({
        title,
        serverHeader,
        wwwAuth,
        bodySnippet: snippet,
      });

      return res.json({
        ok: true,
        reachable: true,
        httpStatus: resp.status,
        latencyMs,
        origin: validation.origin,
        resolvedIp: validation.resolvedIp,
        detectedTitle: detectedVendor,
        serverHeader,
        messageBn: `সফল সংযোগ (${latencyMs} ms · HTTP ${resp.status}) — শনাক্তকৃত প্যানেল: ${detectedVendor}`,
      });
    } catch {
      clearTimeout(timer);
      const latencyMs = Date.now() - startedAt;
      return res.json({
        ok: true,
        reachable: true,
        tcpOnly: true,
        latencyMs,
        origin: validation.origin,
        resolvedIp: validation.resolvedIp,
        detectedTitle: 'TCP Port Open (Self-signed HTTPS / Custom Auth)',
        messageBn: `পোর্ট ${validation.port} খোলা আছে (${latencyMs} ms)। ব্রাউজার দিয়ে সরাসরি লগইন করতে পারবেন।`,
      });
    }
  });

  // 2. Create Time-Limited Locked Reverse-Proxy Tunnel Session
  app.post('/api/router/session', routerAccessGuard(), jsonParser, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const validation = await resolveAndValidateRouterTarget({
      protocol: body.protocol,
      host: body.host,
      port: body.port,
      serverPort,
    });

    if (!validation.ok) {
      return res.status(400).json({
        ok: false,
        reasonCode: validation.reasonCode,
        isPrivateOrCgnat: Boolean(validation.isPrivateOrCgnat),
        error: validation.errorBn,
      });
    }

    pruneExpiredSessions();
    const sessionId = crypto.randomBytes(24).toString('base64url');
    const now = Date.now();
    const expiresAtMs = now + SESSION_TTL_MS;

    proxySessions.set(sessionId, {
      id: sessionId,
      targetOrigin: validation.origin,
      customerId: sanitizeCustomerIdParam(body.customerId) || 'customer',
      customerName: String(body.customerName || '').trim().slice(0, 120),
      createdAtMs: now,
      expiresAtMs,
      cookieJar: new Map<string, string>(),
    });

    return res.json({
      ok: true,
      sessionId,
      proxyPath: `/api/proxy/router/${sessionId}/`,
      targetOrigin: validation.origin,
      expiresAt: new Date(expiresAtMs).toISOString(),
    });
  });

  // 3. Locked Reverse-Proxy Tunnel (/api/proxy/router/:sessionId/*)
  app.use('/api/proxy/router/:sessionId', routerAccessGuard(), rawParser, async (req, res) => {
    const sessionId = String(req.params.sessionId || '').trim();
    const session = proxySessions.get(sessionId);
    if (!session || session.expiresAtMs <= Date.now()) {
      proxySessions.delete(sessionId);
      return res.status(410).send(`
        <!doctype html>
        <html lang="bn">
          <head><meta charset="utf-8"><title>Router Proxy Expired</title></head>
          <body style="margin:0;background:#0d0a2a;color:#e2e8f0;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;">
            <div style="max-width:440px;background:#181242;border:1px solid #332a73;border-radius:12px;padding:20px;">
              <h3 style="margin:0 0 8px 0;color:#fbbf24;">রিমোট রাউটার প্রক্সি সেশন শেষ হয়েছে</h3>
              <p style="margin:0;font-size:13px;color:#cbd5e1;">নিরাপত্তার জন্য প্রক্সি সেশন ৩০ মিনিট পর বন্ধ হয়ে যায়। অ্যাপ থেকে আবার "প্রক্সি দিয়ে খুলুন" বাটনে চাপ দিন।</p>
            </div>
          </body>
        </html>
      `);
    }

    const mountPrefix = `/api/proxy/router/${sessionId}`;
    const rawSubPath = req.url && req.url.startsWith('/') ? req.url : `/${req.url || ''}`;
    let forwardUrl: URL;
    try {
      forwardUrl = new URL(rawSubPath, session.targetOrigin);
      if (forwardUrl.origin !== session.targetOrigin) {
        return res.status(403).send('Cross-origin path override blocked.');
      }
    } catch {
      return res.status(400).send('Malformed proxy path.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const https = isHttpsReq(req);

    const rewriteHtmlBody = (html: string) =>
      html
        .replace(/<meta[^>]*http-equiv=["']?X-Frame-Options["']?[^>]*>/gi, '')
        .replace(/(src|href|action)=["']\/(?!\/)/gi, `$1="${mountPrefix}/`)
        .replace(
          new RegExp(session.targetOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
          mountPrefix
        );

    try {
      const headers = new Headers();
      for (const [key, val] of Object.entries(req.headers)) {
        const lower = key.toLowerCase();
        if (
          lower === 'host' ||
          lower === 'connection' ||
          lower === 'content-length' ||
          lower === 'accept-encoding' ||
          lower === 'authorization' ||
          lower === 'cookie' ||
          lower === 'x-api-key'
        ) {
          continue;
        }
        if (typeof val === 'string') headers.set(key, val);
        else if (Array.isArray(val)) headers.set(key, val.join(', '));
      }
      if (session.cookieJar.size > 0) {
        headers.set(
          'cookie',
          Array.from(session.cookieJar.entries())
            .map(([k, v]) => `${k}=${v}`)
            .join('; ')
        );
      }
      headers.set('origin', session.targetOrigin);
      headers.set('referer', `${session.targetOrigin}/`);

      const hasBody =
        req.method !== 'GET' &&
        req.method !== 'HEAD' &&
        Buffer.isBuffer(req.body) &&
        req.body.length > 0;

      const upstream = await fetch(forwardUrl.toString(), {
        method: req.method,
        headers,
        body: hasBody ? new Uint8Array(req.body) : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const setCookieList: string[] =
        typeof (upstream.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie ===
        'function'
          ? (upstream.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
          : upstream.headers.get('set-cookie')
          ? [upstream.headers.get('set-cookie') as string]
          : [];
      for (const rawCookie of setCookieList) {
        const firstPart = rawCookie.split(';')[0] || '';
        const eqIdx = firstPart.indexOf('=');
        if (eqIdx > 0) {
          const ck = firstPart.slice(0, eqIdx).trim();
          const cv = firstPart.slice(eqIdx + 1).trim();
          if (ck) session.cookieJar.set(ck, cv);
        }
      }

      const contentType = upstream.headers.get('content-type') || '';
      const buf = Buffer.from(await upstream.arrayBuffer());

      res.status(upstream.status);
      upstream.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (
          lower === 'x-frame-options' ||
          lower === 'content-security-policy' ||
          lower === 'content-encoding' ||
          lower === 'content-length' ||
          lower === 'transfer-encoding' ||
          lower === 'set-cookie'
        ) {
          return;
        }
        if (lower === 'location') {
          let rewritten = value;
          if (value.startsWith(session.targetOrigin)) {
            rewritten = `${mountPrefix}${value.slice(session.targetOrigin.length)}`;
          } else if (value.startsWith('/')) {
            rewritten = `${mountPrefix}${value}`;
          } else if (/^https?:\/\//i.test(value)) {
            rewritten = mountPrefix;
          }
          res.setHeader('Location', rewritten);
          return;
        }
        res.setHeader(key, value);
      });

      if (https) {
        res.setHeader('Cache-Control', 'no-store');
      }

      if (contentType.includes('text/html')) {
        res.setHeader('Content-Type', contentType);
        return res.send(rewriteHtmlBody(buf.toString('utf8')));
      }
      if (contentType.includes('text/css')) {
        let css = buf.toString('utf8');
        css = css.replace(/url\(["']?\/(?!\/)/gi, `url(${mountPrefix}/`);
        res.setHeader('Content-Type', contentType);
        return res.send(css);
      }
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }
      return res.send(buf);
    } catch (err: unknown) {
      clearTimeout(timeout);
      const errMsg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Router Proxy Timeout (10s)'
          : err instanceof Error
          ? err.message
          : 'Unable to reach customer router';
      return res.status(502).send(`
        <!doctype html>
        <html lang="bn">
          <head><meta charset="utf-8"><title>Router Unreachable</title></head>
          <body style="margin:0;background:#0d0a2a;color:#e2e8f0;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;">
            <div style="max-width:480px;background:#181242;border:1px solid #332a73;border-radius:12px;padding:20px;">
              <h3 style="margin:0 0 8px 0;color:#fca5a5;">কাস্টমার রাউটারের সাথে সংযোগ হয়নি</h3>
              <p style="margin:0 0 10px 0;font-size:13px;color:#cbd5e1;">${errMsg.replace(/[<>&"]/g, '')}</p>
              <p style="margin:0;font-size:12px;color:#94a3b8;">টিপস: প্রাইভেট/CGNAT IP হলে ISP অফিস নেটওয়ার্ক থেকে "Direct Open" ব্যবহার করুন অথবা MikroTik dst-nat পোর্ট-ফরওয়ার্ড চালু করুন।</p>
            </div>
          </body>
        </html>
      `);
    }
  });

  // 4. Encrypted Customer Router Credential Vault (AES-256-GCM on disk; strong auth required to reveal)
  app.get('/api/router/vault/:customerId/status', routerAccessGuard(), (req, res) => {
    const cid = sanitizeCustomerIdParam(req.params.customerId);
    if (!cid) return res.status(400).json({ ok: false, error: 'Invalid customerId' });
    const entry = vaultEntries[cid];
    return res.json({
      ok: true,
      hasSavedPassword: Boolean(entry),
      updatedAt: entry?.updatedAt || null,
    });
  });

  app.post('/api/router/vault/:customerId', routerAccessGuard(), jsonParser, (req, res) => {
    const cid = sanitizeCustomerIdParam(req.params.customerId);
    if (!cid) return res.status(400).json({ ok: false, error: 'Invalid customerId' });
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password.trim() || password.length > 160) {
      return res.status(400).json({ ok: false, error: 'Valid router password (1-160 chars) required.' });
    }
    const actor = String((req as express.Request & { routerActor?: string }).routerActor || 'operator');
    const enc = encryptSecret(password, masterKey);
    vaultEntries[cid] = {
      customerId: cid,
      ...enc,
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
    };
    saveVaultEntries(vaultEntries);
    return res.json({
      ok: true,
      hasSavedPassword: true,
      updatedAt: vaultEntries[cid].updatedAt,
    });
  });

  app.get(
    '/api/router/vault/:customerId/reveal',
    routerAccessGuard({ requireStrongAuthForSecrets: true }),
    (req, res) => {
      const cid = sanitizeCustomerIdParam(req.params.customerId);
      if (!cid) return res.status(400).json({ ok: false, error: 'Invalid customerId' });
      const entry = vaultEntries[cid];
      if (!entry) {
        return res.status(404).json({ ok: false, error: 'এই কাস্টমারের কোনো রাউটার পাসওয়ার্ড সেভ করা নেই।' });
      }
      try {
        const password = decryptSecret(entry, masterKey);
        return res.json({ ok: true, password, updatedAt: entry.updatedAt });
      } catch {
        return res.status(500).json({ ok: false, error: 'Unable to decrypt stored router password.' });
      }
    }
  );

  app.delete('/api/router/vault/:customerId', routerAccessGuard(), (req, res) => {
    const cid = sanitizeCustomerIdParam(req.params.customerId);
    if (!cid) return res.status(400).json({ ok: false, error: 'Invalid customerId' });
    if (vaultEntries[cid]) {
      delete vaultEntries[cid];
      saveVaultEntries(vaultEntries);
    }
    return res.json({ ok: true, hasSavedPassword: false });
  });
}
