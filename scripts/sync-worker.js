// scripts/sync-worker.js
// Background OLT + Billing Auto-Sync worker (ESM, Node 20/22+ built-in fetch).
// Triggers /api/billing/sync and /api/olt-billing/sync on the hosted app (APP_URL),
// or polls local OLT CMS/SNMP/Telnet endpoints directly when APP_URL is omitted.
import 'dotenv/config';
import { pathToFileURL } from 'node:url';

const APP_URL = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
const OLT_API_KEY = (process.env.OLT_API_KEY || '').trim();
const OLT_POLL_MODE = (process.env.OLT_POLL_MODE || 'snmp').trim().toLowerCase();
const OLT_TARGET_IP = (process.env.OLT_TARGET_IP || '').trim();
const OLT_SNMP_COMMUNITY = (process.env.OLT_SNMP_COMMUNITY || 'public').trim();
const OLT_TELNET_USER = (process.env.OLT_TELNET_USER || '').trim();
const OLT_TELNET_PASSWORD = process.env.OLT_TELNET_PASSWORD || '';
const BILLING_URL = (process.env.BILLING_URL || 'https://admin.bhola.net/index3.jsp').trim();
const BILLING_USER = (process.env.BILLING_USER || '').trim();
const BILLING_PASS = process.env.BILLING_PASS || '';

export function normalizeMac(mac) {
  if (!mac) return '';
  return String(mac).toUpperCase().replace(/[^A-F0-9]/g, '');
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

async function syncViaAppServer() {
  const headers = { 'Content-Type': 'application/json' };
  if (OLT_API_KEY) {
    headers['x-api-key'] = OLT_API_KEY;
  }

  if (BILLING_USER && BILLING_PASS) {
    console.log(`Syncing Billing Portal via ${APP_URL}/api/billing/sync ...`);
    const billingRes = await fetchJsonWithTimeout(
      `${APP_URL}/api/billing/sync`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          url: BILLING_URL,
          username: BILLING_USER,
          password: BILLING_PASS,
        }),
      },
      25_000
    );

    if (!billingRes.ok) {
      console.warn(
        `Billing portal sync returned HTTP ${billingRes.status}: ${billingRes.json?.message || billingRes.text.slice(0, 180)}`
      );
    } else {
      console.log(
        `Billing sync completed (${billingRes.json?.pagesFetched ?? 1} pages fetched).`
      );
    }
  } else {
    console.log('BILLING_USER/BILLING_PASS not set in env; using server saved billing cache/session.');
  }

  const syncPayload = {};
  if (OLT_TARGET_IP) syncPayload.oltIp = OLT_TARGET_IP;
  if (OLT_POLL_MODE === 'snmp' || OLT_POLL_MODE === 'telnet') {
    syncPayload.mode = OLT_POLL_MODE;
  }
  if (OLT_SNMP_COMMUNITY) syncPayload.snmpCommunity = OLT_SNMP_COMMUNITY;
  if (OLT_TELNET_USER) syncPayload.telnetUsername = OLT_TELNET_USER;
  if (OLT_TELNET_PASSWORD) syncPayload.telnetPassword = OLT_TELNET_PASSWORD;

  console.log(`Triggering OLT + Billing merge sync at ${APP_URL}/api/olt-billing/sync ...`);
  const oltRes = await fetchJsonWithTimeout(
    `${APP_URL}/api/olt-billing/sync`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(syncPayload),
    },
    25_000
  );

  if (!oltRes.ok) {
    throw new Error(
      `OLT+Billing sync failed (HTTP ${oltRes.status}): ${oltRes.json?.message || oltRes.text.slice(0, 200)}`
    );
  }

  const rows = Array.isArray(oltRes.json?.data) ? oltRes.json.data : [];
  const attentionCount = rows.filter((r) => r.needsAttention).length;
  console.log(
    `Synced ${rows.length} merged OLT+Billing records (${attentionCount} attention alerts) at ${new Date().toISOString()}.`
  );
  return rows;
}

async function syncDirectCmsFallback() {
  if (!OLT_API_KEY) {
    console.log('APP_URL not configured and no OLT_API_KEY provided for direct CMS fetch; skipping remote sync.');
    return [];
  }

  console.log('Fetching live ONU telemetry from C-Data Cloud CMS Northbound API...');
  const cmsRes = await fetchJsonWithTimeout(
    'https://ap-southeast-1-api.cdatatec.com/v1/onu/list',
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${OLT_API_KEY}` },
    },
    15_000
  );

  if (!cmsRes.ok) {
    throw new Error(`CMS API returned HTTP ${cmsRes.status}`);
  }

  const items = Array.isArray(cmsRes.json?.data) ? cmsRes.json.data : [];
  const normalized = items.map((item) => ({
    mac: normalizeMac(item.mac || item.onuMac),
    ponPort: item.ponPort || item.pon || 'N/A',
    rxPower: item.rxPower ?? 'Offline',
    txPower: item.txPower ?? 'N/A',
    lengthMeter: Number(item.distance || item.length || 0),
    status: item.status || 'Offline',
  }));
  console.log(`Fetched ${normalized.length} ONU records via direct CMS mode.`);
  return normalized;
}

async function runSync() {
  console.log('Starting OLT & Billing Auto-Sync worker...');
  if (APP_URL) {
    await syncViaAppServer();
  } else {
    await syncDirectCmsFallback();
  }
}

const isDirectRun =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  runSync()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error('Auto-Sync worker failed:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
