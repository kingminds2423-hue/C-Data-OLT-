import type {
  CustomerProfile,
  OnuDevice,
  OnuStatus,
} from '../types/olt';
import { applyLifetimeSpeedPrefs } from './customerSpeedDiagnostics';
import {
  APP_STORAGE_SCHEMA_VERSION,
  clearPendingServerResync,
  DATASET_STATE_KEY,
  QUARANTINE_CUSTOMERS_RAW_KEY,
  QUARANTINE_ONUS_RAW_KEY,
  recordAppDiagnosticLog,
  STORAGE_SCHEMA_KEY,
  WORKSPACE_STATUS_KEY,
  WORKSPACE_UPDATED_AT_KEY,
} from './storageIntegrityCheck';
import {
  classifyRecordTarget,
  extractObjectsFromCorruptJson,
  getCustomerIdentityKeys,
  getOnuIdentityKeys,
  isPlainRecord,
  mergeChunkList,
  normalizeCustomerRecord,
  normalizeOnuRecord,
} from './workspaceRecordMerge';

export { extractObjectsFromCorruptJson, normalizeCustomerRecord, normalizeOnuRecord };

export const ONUS_STORAGE_KEY = 'olt_custom_onus_v1';
export const CUSTOMERS_STORAGE_KEY = 'olt_customers_v1';

export type HealthDiscrepancyKind =
  | 'corrupt-json'
  | 'invalid-root-structure'
  | 'quarantined-chunks'
  | 'missing-required-fields'
  | 'type-mismatch'
  | 'duplicate-records'
  | 'orphaned-chunk-keys';

export interface HealthIssueDetail {
  target: 'onu' | 'customer' | 'storage';
  storageKey: string;
  kind: HealthDiscrepancyKind;
  message: string;
  affectedCount: number;
  sampleFields?: string[];
}

export interface LocalHealthCheckReport {
  checkedAt: string;
  healthy: boolean;
  hasDiscrepancies: boolean;
  canRecoverChunks: boolean;
  onuRecordCount: number;
  onuIssueCount: number;
  customerRecordCount: number;
  customerIssueCount: number;
  quarantinedSourceCount: number;
  chunkSourceCount: number;
  issues: HealthIssueDetail[];
  summary: string;
}

export interface LocalRecoveryResult {
  success: boolean;
  onus: OnuDevice[];
  customers: CustomerProfile[];
  salvagedOnuCount: number;
  salvagedCustomerCount: number;
  mergedOnuChunks: number;
  mergedCustomerChunks: number;
  repairedOnuRecords: number;
  repairedCustomerRecords: number;
  sourcesScanned: string[];
  reportAfter: LocalHealthCheckReport;
  message: string;
}

const VALID_ONU_STATUSES = new Set<OnuStatus>(['Online', 'Offline', 'Dying Gasp', 'LOS']);
const VALID_BILLING_STATUSES = new Set<CustomerProfile['billingStatus']>([
  'Active',
  'Due',
  'Suspended',
]);
const VALID_CONN_STATUSES = new Set<NonNullable<CustomerProfile['connectionStatus']>>([
  'Online',
  'Offline',
]);

function isFiniteNum(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

function isNonNegFiniteInt(val: unknown): val is number {
  return isFiniteNum(val) && Number.isInteger(val) && val >= 0;
}

export function validateOnuRecordSchema(entry: unknown): {
  missingFields: string[];
  typeMismatches: string[];
} {
  const missingFields: string[] = [];
  const typeMismatches: string[] = [];

  if (!isPlainRecord(entry)) {
    return { missingFields: ['<object>'], typeMismatches: ['root-entry'] };
  }

  const reqNonEmptyStrings: Array<keyof OnuDevice> = ['id', 'ponPortId'];
  for (const key of reqNonEmptyStrings) {
    const val = entry[key];
    if (val === undefined || val === null) {
      missingFields.push(key);
    } else if (typeof val !== 'string' || !val.trim()) {
      typeMismatches.push(key);
    }
  }

  const reqStrings: Array<keyof OnuDevice> = [
    'name',
    'model',
    'mac',
    'sn',
    'ip',
    'uptime',
    'lineProfile',
    'splitterRatio',
    'lastSeen',
    'location',
  ];
  for (const key of reqStrings) {
    const val = entry[key];
    if (val === undefined) {
      missingFields.push(key);
    } else if (typeof val !== 'string') {
      typeMismatches.push(key);
    }
  }

  if (entry.status === undefined) {
    missingFields.push('status');
  } else if (typeof entry.status !== 'string' || !VALID_ONU_STATUSES.has(entry.status as OnuStatus)) {
    typeMismatches.push('status');
  }

  for (const boolKey of ['active', 'hasAlarm', 'trafficActive'] as const) {
    if (entry[boolKey] === undefined) {
      missingFields.push(boolKey);
    } else if (typeof entry[boolKey] !== 'boolean') {
      typeMismatches.push(boolKey);
    }
  }

  for (const intKey of ['onuIndex', 'vlanId', 'crcErrors', 'tjCount'] as const) {
    if (entry[intKey] === undefined) {
      missingFields.push(intKey);
    } else if (!isNonNegFiniteInt(entry[intKey])) {
      typeMismatches.push(intKey);
    }
  }

  for (const numKey of [
    'distanceKm',
    'downLimitMbps',
    'upLimitMbps',
    'rxMbps',
    'txMbps',
    'packetLossPct',
  ] as const) {
    const val = entry[numKey];
    if (val === undefined) {
      missingFields.push(numKey);
    } else if (!isFiniteNum(val) || val < 0 || (numKey === 'packetLossPct' && val > 100)) {
      typeMismatches.push(numKey);
    }
  }

  for (const optNumKey of [
    'rxPowerDbm',
    'txPowerDbm',
    'oltRxPowerDbm',
    'temperatureC',
  ] as const) {
    const val = entry[optNumKey];
    if (val === undefined) {
      missingFields.push(optNumKey);
    } else if (val !== null && !isFiniteNum(val)) {
      typeMismatches.push(optNumKey);
    }
  }

  if (entry.lanPorts === undefined) {
    missingFields.push('lanPorts');
  } else if (!Array.isArray(entry.lanPorts)) {
    typeMismatches.push('lanPorts');
  } else {
    const badPort = entry.lanPorts.some(
      (lp) =>
        !isPlainRecord(lp) ||
        !isFiniteNum(lp.port) ||
        (lp.link !== 'Up' && lp.link !== 'Down') ||
        typeof lp.speed !== 'string'
    );
    if (badPort) {
      typeMismatches.push('lanPorts[]');
    }
  }

  if (entry.clientMacs !== undefined) {
    if (!Array.isArray(entry.clientMacs) || entry.clientMacs.some((m) => typeof m !== 'string')) {
      typeMismatches.push('clientMacs');
    }
  }

  for (const extraNumKey of ['voltageV', 'biasMa'] as const) {
    const val = entry[extraNumKey];
    if (val !== undefined && val !== null && !isFiniteNum(val)) {
      typeMismatches.push(extraNumKey);
    }
  }

  if (entry.fiberRoute !== undefined) {
    if (!isPlainRecord(entry.fiberRoute)) {
      typeMismatches.push('fiberRoute');
    } else if (entry.fiberRoute.hops !== undefined) {
      if (
        !Array.isArray(entry.fiberRoute.hops) ||
        entry.fiberRoute.hops.some(
          (hop) =>
            !isPlainRecord(hop) ||
            typeof hop.id !== 'string' ||
            !isFiniteNum(hop.fromCoreNumber) ||
            !isFiniteNum(hop.toCoreNumber)
        )
      ) {
        typeMismatches.push('fiberRoute.hops');
      }
    }
  }

  return { missingFields, typeMismatches };
}

export function validateCustomerRecordSchema(entry: unknown): {
  missingFields: string[];
  typeMismatches: string[];
} {
  const missingFields: string[] = [];
  const typeMismatches: string[] = [];

  if (!isPlainRecord(entry)) {
    return { missingFields: ['<object>'], typeMismatches: ['root-entry'] };
  }

  if (entry.id === undefined || entry.id === null) {
    missingFields.push('id');
  } else if (typeof entry.id !== 'string' || !entry.id.trim()) {
    typeMismatches.push('id');
  }

  const reqStrings: Array<keyof CustomerProfile> = [
    'customerCode',
    'fullName',
    'phone',
    'address',
    'areaZone',
    'packageName',
    'installationDate',
  ];
  for (const key of reqStrings) {
    const val = entry[key];
    if (val === undefined) {
      missingFields.push(key);
    } else if (typeof val !== 'string') {
      typeMismatches.push(key);
    }
  }

  if (entry.monthlyFeeBdt === undefined) {
    missingFields.push('monthlyFeeBdt');
  } else if (!isFiniteNum(entry.monthlyFeeBdt) || entry.monthlyFeeBdt < 0) {
    typeMismatches.push('monthlyFeeBdt');
  }

  if (entry.billingStatus === undefined) {
    missingFields.push('billingStatus');
  } else if (
    typeof entry.billingStatus !== 'string' ||
    !VALID_BILLING_STATUSES.has(entry.billingStatus as CustomerProfile['billingStatus'])
  ) {
    typeMismatches.push('billingStatus');
  }

  if (
    entry.connectionStatus !== undefined &&
    (typeof entry.connectionStatus !== 'string' ||
      !VALID_CONN_STATUSES.has(
        entry.connectionStatus as NonNullable<CustomerProfile['connectionStatus']>
      ))
  ) {
    typeMismatches.push('connectionStatus');
  }

  if (entry.linkedOnuId !== undefined && entry.linkedOnuId !== null && typeof entry.linkedOnuId !== 'string') {
    typeMismatches.push('linkedOnuId');
  }

  if (entry.autoSpeedTestEnabled !== undefined && typeof entry.autoSpeedTestEnabled !== 'boolean') {
    typeMismatches.push('autoSpeedTestEnabled');
  }

  for (const optNumKey of [
    'balanceBdt',
    'lastSpeedDownMbps',
    'lastSpeedUpMbps',
    'lastSpeedPingMs',
    'latitude',
    'longitude',
  ] as const) {
    const val = entry[optNumKey];
    if (val !== undefined && val !== null && !isFiniteNum(val)) {
      typeMismatches.push(optNumKey);
    }
  }

  for (const optStrKey of [
    'email',
    'portalStatusLabel',
    'portalUrl',
    'notes',
    'routerMac',
    'sessionIp',
    'sessionDuration',
    'nasServer',
    'expiryDate',
    'oltNameHint',
    'onuPortHint',
    'speedTestUrl',
    'lastSpeedTestAt',
    'gpsUpdatedAt',
  ] as const) {
    const val = entry[optStrKey];
    if (val !== undefined && val !== null && typeof val !== 'string') {
      typeMismatches.push(optStrKey);
    }
  }

  return { missingFields, typeMismatches };
}


/**
 * Non-mutating runtime sanitization for initial React `useState` reads so malformed fields
 * never crash render, while preserving raw discrepant localStorage until explicit recovery.
 */
export function safeNormalizeOnusForRuntime(list: unknown[]): OnuDevice[] {
  return list
    .filter((item): item is Record<string, unknown> => isPlainRecord(item))
    .map((item, idx) => normalizeOnuRecord(item, idx));
}

export function safeNormalizeCustomersForRuntime(list: unknown[]): CustomerProfile[] {
  return applyLifetimeSpeedPrefs(
    list
      .filter((item): item is Record<string, unknown> => isPlainRecord(item))
      .map((item, idx) => normalizeCustomerRecord(item, idx))
  );
}

function isSplitOrChunkStorageKey(key: string): boolean {
  if (
    key === QUARANTINE_ONUS_RAW_KEY ||
    key === QUARANTINE_CUSTOMERS_RAW_KEY ||
    key === ONUS_STORAGE_KEY ||
    key === CUSTOMERS_STORAGE_KEY
  ) {
    return false;
  }
  if (
    key === 'olt_customer_web_links_v1' ||
    key === 'olt_customer_speed_links_v1' ||
    key === 'olt_app_logs_v1'
  ) {
    return false;
  }
  return (
    /^(olt|isp)[_-]?(custom[_-]?)?(onus?|customers?).*[_-]?(chunk|part|partial|frag|backup|corrupt)/i.test(
      key
    ) ||
    /^olt[_-]?(onus?|customers?)[_-]?v\d+[_-]?(chunk|\d+)/i.test(key) ||
    /^olt[_-]?chunk[_-]?(onus?|customers?)/i.test(key)
  );
}

function listChunkStorageKeys(): string[] {
  if (typeof localStorage === 'undefined') return [];
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && isSplitOrChunkStorageKey(k)) {
        keys.push(k);
      }
    }
  } catch {
    // Ignore storage enumeration failures
  }
  return keys.sort();
}



function safeReadLocal(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function runLocalStorageHealthCheck(): LocalHealthCheckReport {
  const checkedAt = new Date().toISOString();
  const issues: HealthIssueDetail[] = [];

  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return {
      checkedAt,
      healthy: true,
      hasDiscrepancies: false,
      canRecoverChunks: false,
      onuRecordCount: 0,
      onuIssueCount: 0,
      customerRecordCount: 0,
      customerIssueCount: 0,
      quarantinedSourceCount: 0,
      chunkSourceCount: 0,
      issues,
      summary: 'LocalStorage unavailable in current environment.',
    };
  }

  let onuRecordCount = 0;
  let onuIssueCount = 0;
  let customerRecordCount = 0;
  let customerIssueCount = 0;

  // 1. Inspect primary ONU array key
  const rawOnus = safeReadLocal(ONUS_STORAGE_KEY);
  if (rawOnus !== null && rawOnus.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawOnus) as unknown;
      if (!Array.isArray(parsed)) {
        onuIssueCount += 1;
        issues.push({
          target: 'onu',
          storageKey: ONUS_STORAGE_KEY,
          kind: 'invalid-root-structure',
          message: 'ONU storage root value is not an array.',
          affectedCount: 1,
        });
      } else {
        onuRecordCount = parsed.length;
        const missingFieldNames = new Set<string>();
        const mismatchFieldNames = new Set<string>();
        let missingAffected = 0;
        let mismatchAffected = 0;
        const seenIds = new Set<string>();
        let duplicateCount = 0;

        parsed.forEach((entry) => {
          const check = validateOnuRecordSchema(entry);
          if (check.missingFields.length > 0) {
            missingAffected += 1;
            check.missingFields.forEach((f) => missingFieldNames.add(f));
          }
          if (check.typeMismatches.length > 0) {
            mismatchAffected += 1;
            check.typeMismatches.forEach((f) => mismatchFieldNames.add(f));
          }
          if (isPlainRecord(entry) && typeof entry.id === 'string' && entry.id.trim()) {
            if (seenIds.has(entry.id.trim())) {
              duplicateCount += 1;
            } else {
              seenIds.add(entry.id.trim());
            }
          }
        });

        if (missingAffected > 0) {
          onuIssueCount += missingAffected;
          issues.push({
            target: 'onu',
            storageKey: ONUS_STORAGE_KEY,
            kind: 'missing-required-fields',
            message: `${missingAffected} ONU record(s) are missing required fields (${Array.from(missingFieldNames).slice(0, 5).join(', ')}).`,
            affectedCount: missingAffected,
            sampleFields: Array.from(missingFieldNames).slice(0, 8),
          });
        }
        if (mismatchAffected > 0) {
          onuIssueCount += mismatchAffected;
          issues.push({
            target: 'onu',
            storageKey: ONUS_STORAGE_KEY,
            kind: 'type-mismatch',
            message: `${mismatchAffected} ONU record(s) have invalid field types (${Array.from(mismatchFieldNames).slice(0, 5).join(', ')}).`,
            affectedCount: mismatchAffected,
            sampleFields: Array.from(mismatchFieldNames).slice(0, 8),
          });
        }
        if (duplicateCount > 0) {
          onuIssueCount += duplicateCount;
          issues.push({
            target: 'onu',
            storageKey: ONUS_STORAGE_KEY,
            kind: 'duplicate-records',
            message: `${duplicateCount} duplicate ONU record ID(s) detected in storage.`,
            affectedCount: duplicateCount,
          });
        }
      }
    } catch {
      const salvaged = extractObjectsFromCorruptJson(rawOnus);
      onuRecordCount = salvaged.length;
      onuIssueCount += Math.max(1, salvaged.length);
      issues.push({
        target: 'onu',
        storageKey: ONUS_STORAGE_KEY,
        kind: 'corrupt-json',
        message: `ONU storage JSON is corrupted or truncated (${salvaged.length} salvageable chunk(s) detected).`,
        affectedCount: Math.max(1, salvaged.length),
      });
    }
  }

  // 2. Inspect primary Customer array key
  const rawCustomers = safeReadLocal(CUSTOMERS_STORAGE_KEY);
  if (rawCustomers !== null && rawCustomers.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawCustomers) as unknown;
      if (!Array.isArray(parsed)) {
        customerIssueCount += 1;
        issues.push({
          target: 'customer',
          storageKey: CUSTOMERS_STORAGE_KEY,
          kind: 'invalid-root-structure',
          message: 'Customer storage root value is not an array.',
          affectedCount: 1,
        });
      } else {
        customerRecordCount = parsed.length;
        const missingFieldNames = new Set<string>();
        const mismatchFieldNames = new Set<string>();
        let missingAffected = 0;
        let mismatchAffected = 0;
        const seenIds = new Set<string>();
        let duplicateCount = 0;

        parsed.forEach((entry) => {
          const check = validateCustomerRecordSchema(entry);
          if (check.missingFields.length > 0) {
            missingAffected += 1;
            check.missingFields.forEach((f) => missingFieldNames.add(f));
          }
          if (check.typeMismatches.length > 0) {
            mismatchAffected += 1;
            check.typeMismatches.forEach((f) => mismatchFieldNames.add(f));
          }
          if (isPlainRecord(entry) && typeof entry.id === 'string' && entry.id.trim()) {
            if (seenIds.has(entry.id.trim())) {
              duplicateCount += 1;
            } else {
              seenIds.add(entry.id.trim());
            }
          }
        });

        if (missingAffected > 0) {
          customerIssueCount += missingAffected;
          issues.push({
            target: 'customer',
            storageKey: CUSTOMERS_STORAGE_KEY,
            kind: 'missing-required-fields',
            message: `${missingAffected} Customer record(s) are missing required fields (${Array.from(missingFieldNames).slice(0, 5).join(', ')}).`,
            affectedCount: missingAffected,
            sampleFields: Array.from(missingFieldNames).slice(0, 8),
          });
        }
        if (mismatchAffected > 0) {
          customerIssueCount += mismatchAffected;
          issues.push({
            target: 'customer',
            storageKey: CUSTOMERS_STORAGE_KEY,
            kind: 'type-mismatch',
            message: `${mismatchAffected} Customer record(s) have invalid field types (${Array.from(mismatchFieldNames).slice(0, 5).join(', ')}).`,
            affectedCount: mismatchAffected,
            sampleFields: Array.from(mismatchFieldNames).slice(0, 8),
          });
        }
        if (duplicateCount > 0) {
          customerIssueCount += duplicateCount;
          issues.push({
            target: 'customer',
            storageKey: CUSTOMERS_STORAGE_KEY,
            kind: 'duplicate-records',
            message: `${duplicateCount} duplicate Customer record ID(s) detected in storage.`,
            affectedCount: duplicateCount,
          });
        }
      }
    } catch {
      const salvaged = extractObjectsFromCorruptJson(rawCustomers);
      customerRecordCount = salvaged.length;
      customerIssueCount += Math.max(1, salvaged.length);
      issues.push({
        target: 'customer',
        storageKey: CUSTOMERS_STORAGE_KEY,
        kind: 'corrupt-json',
        message: `Customer storage JSON is corrupted or truncated (${salvaged.length} salvageable chunk(s) detected).`,
        affectedCount: Math.max(1, salvaged.length),
      });
    }
  }

  // 3. Check quarantined raw payloads saved by pre-mount integrity check
  let quarantinedSourceCount = 0;
  const quarantinedOnus = safeReadLocal(QUARANTINE_ONUS_RAW_KEY);
  if (quarantinedOnus && quarantinedOnus.trim()) {
    quarantinedSourceCount += 1;
    const salvaged = extractObjectsFromCorruptJson(quarantinedOnus);
    onuIssueCount += Math.max(1, salvaged.length);
    issues.push({
      target: 'onu',
      storageKey: QUARANTINE_ONUS_RAW_KEY,
      kind: 'quarantined-chunks',
      message: `Quarantined ONU storage fragment found (${salvaged.length} recoverable chunk(s)).`,
      affectedCount: Math.max(1, salvaged.length),
    });
  }

  const quarantinedCustomers = safeReadLocal(QUARANTINE_CUSTOMERS_RAW_KEY);
  if (quarantinedCustomers && quarantinedCustomers.trim()) {
    quarantinedSourceCount += 1;
    const salvaged = extractObjectsFromCorruptJson(quarantinedCustomers);
    customerIssueCount += Math.max(1, salvaged.length);
    issues.push({
      target: 'customer',
      storageKey: QUARANTINE_CUSTOMERS_RAW_KEY,
      kind: 'quarantined-chunks',
      message: `Quarantined Customer storage fragment found (${salvaged.length} recoverable chunk(s)).`,
      affectedCount: Math.max(1, salvaged.length),
    });
  }

  // 4. Check any orphaned split chunk keys in localStorage
  const chunkKeys = listChunkStorageKeys();
  chunkKeys.forEach((ck) => {
    const rawChunk = safeReadLocal(ck);
    if (!rawChunk || !rawChunk.trim()) return;
    const salvaged = extractObjectsFromCorruptJson(rawChunk);
    const isCustKey = /customer/i.test(ck) && !/onu/i.test(ck);
    issues.push({
      target: isCustKey ? 'customer' : 'onu',
      storageKey: ck,
      kind: 'orphaned-chunk-keys',
      message: `Unmerged storage chunk "${ck}" detected (${salvaged.length} record fragment(s)).`,
      affectedCount: Math.max(1, salvaged.length),
    });
  });

  const hasDiscrepancies = issues.length > 0;
  const summary = hasDiscrepancies
    ? `Found ${issues.length} storage structure discrepancy issue(s) across local ONU/Customer state.`
    : 'All localStorage ONU and Customer records match current app schema definitions.';

  return {
    checkedAt,
    healthy: !hasDiscrepancies,
    hasDiscrepancies,
    canRecoverChunks: hasDiscrepancies,
    onuRecordCount,
    onuIssueCount,
    customerRecordCount,
    customerIssueCount,
    quarantinedSourceCount,
    chunkSourceCount: chunkKeys.length,
    issues,
    summary,
  };
}

export function recoverAndMergeLocalStorageData(options?: {
  fallbackOnus?: OnuDevice[];
  fallbackCustomers?: CustomerProfile[];
}): LocalRecoveryResult {
  const sourcesScanned: string[] = [];
  const rawOnuChunks: Record<string, unknown>[] = [];
  const rawCustomerChunks: Record<string, unknown>[] = [];

  const collectFromRaw = (raw: string | null, sourceKey: string, hint: 'onu' | 'customer' | 'auto') => {
    if (!raw || !raw.trim()) return;
    sourcesScanned.push(sourceKey);
    const extracted = extractObjectsFromCorruptJson(raw);
    extracted.forEach((obj) => {
      const target = classifyRecordTarget(obj, hint);
      if (target === 'onu') rawOnuChunks.push(obj);
      else if (target === 'customer') rawCustomerChunks.push(obj);
    });
  };

  // Collect primary + quarantine + split chunk sources
  collectFromRaw(safeReadLocal(ONUS_STORAGE_KEY), ONUS_STORAGE_KEY, 'onu');
  collectFromRaw(safeReadLocal(QUARANTINE_ONUS_RAW_KEY), QUARANTINE_ONUS_RAW_KEY, 'onu');

  collectFromRaw(safeReadLocal(CUSTOMERS_STORAGE_KEY), CUSTOMERS_STORAGE_KEY, 'customer');
  collectFromRaw(safeReadLocal(QUARANTINE_CUSTOMERS_RAW_KEY), QUARANTINE_CUSTOMERS_RAW_KEY, 'customer');

  const chunkKeys = listChunkStorageKeys();
  chunkKeys.forEach((ck) => {
    const hint: 'onu' | 'customer' | 'auto' = /customer/i.test(ck) && !/onu/i.test(ck)
      ? 'customer'
      : /onu/i.test(ck) && !/customer/i.test(ck)
      ? 'onu'
      : 'auto';
    collectFromRaw(safeReadLocal(ck), ck, hint);
  });

  // Also check isp_sync_cache for customer records if customer data was damaged
  const rawIspCache = safeReadLocal('isp_sync_cache');
  if (rawIspCache && rawIspCache.trim() && rawCustomerChunks.length === 0) {
    try {
      const parsed = JSON.parse(rawIspCache) as unknown;
      if (isPlainRecord(parsed) && Array.isArray(parsed.data)) {
        sourcesScanned.push('isp_sync_cache');
        parsed.data.forEach((item) => {
          if (isPlainRecord(item)) rawCustomerChunks.push(item);
        });
      }
    } catch {
      // Ignore corrupt secondary cache
    }
  }

  // Merge fragmented/duplicate ONU & Customer chunks
  const { merged: mergedOnuRaw, mergeCount: mergedOnuChunks } = mergeChunkList(
    rawOnuChunks,
    getOnuIdentityKeys
  );
  const { merged: mergedCustomerRaw, mergeCount: mergedCustomerChunks } = mergeChunkList(
    rawCustomerChunks,
    getCustomerIdentityKeys
  );

  let repairedOnuRecords = 0;
  const recoveredOnus: OnuDevice[] = mergedOnuRaw.map((raw, idx) => {
    const check = validateOnuRecordSchema(raw);
    if (check.missingFields.length > 0 || check.typeMismatches.length > 0) {
      repairedOnuRecords += 1;
    }
    return normalizeOnuRecord(raw, idx);
  });

  let repairedCustomerRecords = 0;
  const normalizedCustomers: CustomerProfile[] = mergedCustomerRaw.map((raw, idx) => {
    const check = validateCustomerRecordSchema(raw);
    if (check.missingFields.length > 0 || check.typeMismatches.length > 0) {
      repairedCustomerRecords += 1;
    }
    return normalizeCustomerRecord(raw, idx);
  });
  const recoveredCustomers = applyLifetimeSpeedPrefs(normalizedCustomers);

  const hasHadOnuKey = safeReadLocal(ONUS_STORAGE_KEY) !== null;
  const hasHadCustomerKey = safeReadLocal(CUSTOMERS_STORAGE_KEY) !== null;
  const finalOnus =
    recoveredOnus.length > 0
      ? recoveredOnus
      : hasHadOnuKey
      ? []
      : options?.fallbackOnus ?? [];
  const finalCustomers =
    recoveredCustomers.length > 0
      ? recoveredCustomers
      : hasHadCustomerKey
      ? []
      : options?.fallbackCustomers ?? [];

  // Write clean, schema-validated arrays back to localStorage and clear resolved chunk/quarantine keys
  try {
    if (recoveredOnus.length > 0 || hasHadOnuKey) {
      localStorage.setItem(ONUS_STORAGE_KEY, JSON.stringify(recoveredOnus));
    }
    if (recoveredCustomers.length > 0 || hasHadCustomerKey) {
      localStorage.setItem(CUSTOMERS_STORAGE_KEY, JSON.stringify(recoveredCustomers));
    }
    if (recoveredOnus.length > 0 || recoveredCustomers.length > 0) {
      localStorage.setItem(DATASET_STATE_KEY, 'custom');
      localStorage.setItem(WORKSPACE_UPDATED_AT_KEY, String(Date.now()));
      localStorage.setItem(WORKSPACE_STATUS_KEY, 'recovered');
      clearPendingServerResync();
    }
    localStorage.setItem(STORAGE_SCHEMA_KEY, APP_STORAGE_SCHEMA_VERSION);
    localStorage.removeItem(QUARANTINE_ONUS_RAW_KEY);
    localStorage.removeItem(QUARANTINE_CUSTOMERS_RAW_KEY);
    chunkKeys.forEach((ck) => {
      try {
        localStorage.removeItem(ck);
      } catch {
        // Ignore cleanup failure
      }
    });
  } catch {
    // Ignore quota errors
  }

  const reportAfter = runLocalStorageHealthCheck();

  recordAppDiagnosticLog({
    severity: reportAfter.healthy ? 'INFO' : 'WARNING',
    category: 'recovery',
    module: 'PWA/HEALTH',
    message: `Recovered local storage: ${recoveredOnus.length} ONU(s), ${recoveredCustomers.length} Customer(s); merged ${mergedOnuChunks + mergedCustomerChunks} chunk(s), repaired ${repairedOnuRecords + repairedCustomerRecords} record(s).`,
    details: {
      sources: sourcesScanned.join('|') || 'none',
      healthyAfter: reportAfter.healthy,
    },
  });

  const message =
    recoveredOnus.length > 0 || recoveredCustomers.length > 0
      ? `Recovered ${recoveredOnus.length} ONU and ${recoveredCustomers.length} Customer records (merged ${mergedOnuChunks + mergedCustomerChunks} chunks, repaired ${repairedOnuRecords + repairedCustomerRecords} schema mismatches).`
      : 'Corrupted storage chunks cleaned and schema verified.';

  return {
    success: reportAfter.healthy,
    onus: finalOnus,
    customers: finalCustomers,
    salvagedOnuCount: recoveredOnus.length,
    salvagedCustomerCount: recoveredCustomers.length,
    mergedOnuChunks,
    mergedCustomerChunks,
    repairedOnuRecords,
    repairedCustomerRecords,
    sourcesScanned,
    reportAfter,
    message,
  };
}
