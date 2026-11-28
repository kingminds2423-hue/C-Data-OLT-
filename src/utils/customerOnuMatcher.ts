import { CustomerProfile, OnuDevice } from '../types/olt';

export type CustomerMatchMethod =
  | 'linked-id'
  | 'mac-exact'
  | 'code-or-sn'
  | 'port-hint'
  | 'name-or-phone'
  | 'unmatched';

export type MismatchKind =
  | 'port-hint-conflict'
  | 'mac-points-elsewhere'
  | 'duplicate-onu-link'
  | 'stale-linked-id';

export interface CustomerOnuMismatch {
  customerId: string;
  customerCode: string;
  customerName: string;
  linkedOnuId: string | null;
  suggestedOnuId: string | null;
  kind: MismatchKind;
  reasonBn: string;
  reasonEn: string;
}

export interface CustomerOnuIndex {
  customerByOnuId: Map<string, CustomerProfile>;
  onuByCustomerId: Map<string, OnuDevice>;
  methodByOnuId: Map<string, CustomerMatchMethod>;
  mismatches: CustomerOnuMismatch[];
  getCustomerForOnu: (onu: OnuDevice) => CustomerProfile | null;
  getOnuForCustomer: (customer: CustomerProfile) => OnuDevice | null;
}

const GENERIC_NAME_STOPWORDS = new Set([
  'md',
  'mst',
  'mr',
  'mrs',
  'ms',
  'sk',
  'sheikh',
  'khan',
  'mia',
  'bhola',
  'sadar',
  'net',
  'wifi',
  'isp',
  'onu',
  'gpon',
  'epon',
  'xpon',
  'home',
  'line',
  'user',
  'client',
  'customer',
  'link',
  'road',
  'para',
  'bazar',
]);

export function normalizeMacHex(mac?: string | null): string {
  if (!mac) return '';
  const cleaned = String(mac).toUpperCase().replace(/[^A-F0-9]/g, '');
  return cleaned.length >= 12 ? cleaned.slice(0, 12) : cleaned;
}

export function extractPonPortHint(
  hint?: string | null
): { ponPortId: string | null; onuIndex: number | null } {
  if (!hint) return { ponPortId: null, onuIndex: null };
  const trimmed = hint.trim().toUpperCase();
  if (!trimmed) return { ponPortId: null, onuIndex: null };

  // Match patterns like "PON2/12", "PON2:12", "PON 2 - 12"
  const ponExplicit = trimmed.match(/PON\s*0*(\d+)(?:\s*[:/\-#]\s*0*(\d+))?/);
  if (ponExplicit) {
    const ponNum = Number(ponExplicit[1]);
    const idxNum = ponExplicit[2] ? Number(ponExplicit[2]) : null;
    if (ponNum >= 1 && ponNum <= 32) {
      return {
        ponPortId: `PON${ponNum}`,
        onuIndex: idxNum && Number.isFinite(idxNum) ? idxNum : null,
      };
    }
  }

  // Match "0/0/2:12" or "0/0/2/12"
  const slotPon = trimmed.match(/\d+\/\d+\/0*(\d+)(?:\s*[:/\-#]\s*0*(\d+))?/);
  if (slotPon) {
    const ponNum = Number(slotPon[1]);
    const idxNum = slotPon[2] ? Number(slotPon[2]) : null;
    if (ponNum >= 1 && ponNum <= 32) {
      return {
        ponPortId: `PON${ponNum}`,
        onuIndex: idxNum && Number.isFinite(idxNum) ? idxNum : null,
      };
    }
  }

  // Match "2:12" or "2/12"
  const shortColon = trimmed.match(/^0*(\d+)\s*[:/]\s*0*(\d+)$/);
  if (shortColon) {
    const ponNum = Number(shortColon[1]);
    const idxNum = Number(shortColon[2]);
    if (ponNum >= 1 && ponNum <= 16) {
      return {
        ponPortId: `PON${ponNum}`,
        onuIndex: Number.isFinite(idxNum) ? idxNum : null,
      };
    }
  }

  return { ponPortId: null, onuIndex: null };
}

function getAllOnuMacsHex(onu: OnuDevice): string[] {
  const list: string[] = [];
  const mainHex = normalizeMacHex(onu.mac);
  if (mainHex.length === 12) list.push(mainHex);
  if (Array.isArray(onu.clientMacs)) {
    for (const cm of onu.clientMacs) {
      const hex = normalizeMacHex(cm);
      if (hex.length === 12 && !list.includes(hex)) {
        list.push(hex);
      }
    }
  }
  return list;
}

function tokenizeSafeName(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !GENERIC_NAME_STOPWORDS.has(t));
}

function containsWholeToken(haystackLower: string, needleLower: string): boolean {
  if (!needleLower || needleLower.length < 3) return false;
  const escaped = needleLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
  return rx.test(haystackLower);
}

/**
 * Deterministic 1-to-1 Customer <-> ONU matching index used across all views
 * (Customers CRM, PON/TG Tree, Splitter Explorer, Splitter Management, Cable Routes)
 * so customer information and splitter mappings stay 100% consistent.
 */
export function buildCustomerOnuIndex(
  onus: OnuDevice[] = [],
  customers: CustomerProfile[] = []
): CustomerOnuIndex {
  const onuById = new Map<string, OnuDevice>();
  const onuByPrimaryMac = new Map<string, OnuDevice[]>();
  const onuByClientMac = new Map<string, OnuDevice[]>();

  for (const o of onus) {
    onuById.set(o.id, o);
    const mainHex = normalizeMacHex(o.mac);
    if (mainHex.length === 12) {
      const arr = onuByPrimaryMac.get(mainHex) || [];
      arr.push(o);
      onuByPrimaryMac.set(mainHex, arr);
    }
    if (Array.isArray(o.clientMacs)) {
      for (const cm of o.clientMacs) {
        const cmHex = normalizeMacHex(cm);
        if (cmHex.length === 12) {
          const arr = onuByClientMac.get(cmHex) || [];
          arr.push(o);
          onuByClientMac.set(cmHex, arr);
        }
      }
    }
  }

  const customerByOnuId = new Map<string, CustomerProfile>();
  const onuByCustomerId = new Map<string, OnuDevice>();
  const methodByOnuId = new Map<string, CustomerMatchMethod>();
  const usedCustomerIds = new Set<string>();
  const usedOnuIds = new Set<string>();
  const mismatches: CustomerOnuMismatch[] = [];

  const assignPair = (cust: CustomerProfile, onu: OnuDevice, method: CustomerMatchMethod) => {
    customerByOnuId.set(onu.id, cust);
    onuByCustomerId.set(cust.id, onu);
    methodByOnuId.set(onu.id, method);
    usedCustomerIds.add(cust.id);
    usedOnuIds.add(onu.id);
  };

  const findMacCandidate = (cust: CustomerProfile, allowUsed = false): OnuDevice | null => {
    const rHex = normalizeMacHex(cust.routerMac);
    if (rHex.length !== 12) return null;
    const hint = extractPonPortHint(cust.onuPortHint);
    const pool = [
      ...(onuByPrimaryMac.get(rHex) || []),
      ...(onuByClientMac.get(rHex) || []),
    ].filter((o) => allowUsed || !usedOnuIds.has(o.id));
    if (pool.length === 0) return null;
    if (hint.ponPortId) {
      const portMatched = pool.find((o) => o.ponPortId === hint.ponPortId);
      if (portMatched) return portMatched;
    }
    return pool[0];
  };

  // Pass 1: Explicit linkedOnuId (with duplicate & conflict detection)
  const customersClaimingOnu = new Map<string, CustomerProfile[]>();
  for (const c of customers) {
    if (!c.linkedOnuId) continue;
    if (!onuById.has(c.linkedOnuId)) {
      const macSug = findMacCandidate(c, true);
      mismatches.push({
        customerId: c.id,
        customerCode: c.customerCode,
        customerName: c.fullName,
        linkedOnuId: c.linkedOnuId,
        suggestedOnuId: macSug?.id || null,
        kind: 'stale-linked-id',
        reasonBn: `গ্রাহকের লিংকড ONU (${c.linkedOnuId}) বর্তমান OLT তালিকায় নেই।`,
        reasonEn: `Customer's linked ONU (${c.linkedOnuId}) no longer exists in OLT database.`,
      });
      continue;
    }
    const list = customersClaimingOnu.get(c.linkedOnuId) || [];
    list.push(c);
    customersClaimingOnu.set(c.linkedOnuId, list);
  }

  for (const [onuId, claimants] of customersClaimingOnu.entries()) {
    const onu = onuById.get(onuId)!;
    const onuMacs = new Set(getAllOnuMacsHex(onu));

    // If multiple customers claim the same ONU, pick the strongest match first
    const scored = [...claimants].sort((a, b) => {
      const aMac = onuMacs.has(normalizeMacHex(a.routerMac)) ? 2 : 0;
      const bMac = onuMacs.has(normalizeMacHex(b.routerMac)) ? 2 : 0;
      const aHint = extractPonPortHint(a.onuPortHint).ponPortId === onu.ponPortId ? 1 : 0;
      const bHint = extractPonPortHint(b.onuPortHint).ponPortId === onu.ponPortId ? 1 : 0;
      return bMac + bHint - (aMac + aHint);
    });

    const winner = scored[0];
    assignPair(winner, onu, 'linked-id');

    // Check winner for MAC or port-hint conflicts
    const rHex = normalizeMacHex(winner.routerMac);
    const macTarget = rHex.length === 12 ? findMacCandidate(winner, true) : null;
    if (macTarget && macTarget.id !== onu.id) {
      mismatches.push({
        customerId: winner.id,
        customerCode: winner.customerCode,
        customerName: winner.fullName,
        linkedOnuId: onu.id,
        suggestedOnuId: macTarget.id,
        kind: 'mac-points-elsewhere',
        reasonBn: `রাউটার MAC (${winner.routerMac}) আসলে ${macTarget.ponPortId}/${macTarget.name}-এর সাথে মিলে, কিন্তু লিংক করা আছে ${onu.ponPortId}/${onu.name}-এ।`,
        reasonEn: `Router MAC ${winner.routerMac} belongs to ${macTarget.ponPortId}/${macTarget.name}, not ${onu.ponPortId}/${onu.name}.`,
      });
    } else {
      const hint = extractPonPortHint(winner.onuPortHint);
      if (hint.ponPortId && hint.ponPortId !== onu.ponPortId) {
        const hintTarget =
          hint.onuIndex !== null
            ? onus.find((o) => o.ponPortId === hint.ponPortId && o.onuIndex === hint.onuIndex)
            : null;
        mismatches.push({
          customerId: winner.id,
          customerCode: winner.customerCode,
          customerName: winner.fullName,
          linkedOnuId: onu.id,
          suggestedOnuId: hintTarget?.id || null,
          kind: 'port-hint-conflict',
          reasonBn: `বিলিং পোর্ট হিন্ট (${winner.onuPortHint}) ${hint.ponPortId} নির্দেশ করে, কিন্তু যুক্ত ONU হলো ${onu.ponPortId}।`,
          reasonEn: `Billing port hint (${winner.onuPortHint}) points to ${hint.ponPortId}, while linked ONU is on ${onu.ponPortId}.`,
        });
      }
    }

    // Flag any duplicate claimants
    for (let i = 1; i < scored.length; i++) {
      const dup = scored[i];
      const sug = findMacCandidate(dup, false);
      mismatches.push({
        customerId: dup.id,
        customerCode: dup.customerCode,
        customerName: dup.fullName,
        linkedOnuId: onu.id,
        suggestedOnuId: sug?.id || null,
        kind: 'duplicate-onu-link',
        reasonBn: `একই ONU (${onu.name}) একাধিক গ্রাহকের (${winner.customerCode} ও ${dup.customerCode}) সাথে যুক্ত আছে।`,
        reasonEn: `ONU ${onu.name} is claimed by multiple customers (${winner.customerCode} & ${dup.customerCode}).`,
      });
    }
  }

  // Pass 2: Exact 12-hex MAC match for unlinked customers
  for (const c of customers) {
    if (usedCustomerIds.has(c.id)) continue;
    const macOnu = findMacCandidate(c, false);
    if (macOnu) {
      assignPair(c, macOnu, 'mac-exact');
    }
  }

  // Pass 3: Exact Customer Code / SN match
  for (const c of customers) {
    if (usedCustomerIds.has(c.id)) continue;
    const codeRaw = (c.customerCode || '').trim().toLowerCase();
    if (!codeRaw) continue;
    const hint = extractPonPortHint(c.onuPortHint);

    const matched = onus.find((o) => {
      if (usedOnuIds.has(o.id)) return false;
      if (hint.ponPortId && hint.ponPortId !== o.ponPortId) return false;
      const snLower = (o.sn || '').trim().toLowerCase();
      const nameLower = (o.name || '').trim().toLowerCase();
      if (snLower && snLower === codeRaw) return true;
      if (nameLower === codeRaw) return true;
      if (containsWholeToken(nameLower, codeRaw)) return true;
      return false;
    });

    if (matched) {
      assignPair(c, matched, 'code-or-sn');
    }
  }

  // Pass 4: Exact PON Port + ONU Index hint match (e.g. "1:4" or "PON2/12")
  for (const c of customers) {
    if (usedCustomerIds.has(c.id)) continue;
    const hint = extractPonPortHint(c.onuPortHint);
    if (!hint.ponPortId || hint.onuIndex === null) continue;
    const matched = onus.find(
      (o) =>
        !usedOnuIds.has(o.id) &&
        o.ponPortId === hint.ponPortId &&
        o.onuIndex === hint.onuIndex
    );
    if (matched) {
      assignPair(c, matched, 'port-hint');
    }
  }

  // Pass 5: Safe Phone tail (>=8 digits) or Multi-token Full Name match (respecting PON hint if any)
  for (const c of customers) {
    if (usedCustomerIds.has(c.id)) continue;
    const hint = extractPonPortHint(c.onuPortHint);
    const phoneDigits = (c.phone || '').replace(/\D/g, '');
    const phoneTail = phoneDigits.length >= 8 ? phoneDigits.slice(-8) : '';
    const fullLower = (c.fullName || '').trim().toLowerCase();
    const safeTokens = tokenizeSafeName(c.fullName || '');

    const matched = onus.find((o) => {
      if (usedOnuIds.has(o.id)) return false;
      if (hint.ponPortId && hint.ponPortId !== o.ponPortId) return false;
      const onuNameLower = (o.name || '').trim().toLowerCase();
      if (!onuNameLower) return false;
      if (phoneTail && onuNameLower.includes(phoneTail)) return true;
      if (fullLower.length >= 5 && onuNameLower === fullLower) return true;
      if (safeTokens.length >= 2) {
        const hitCount = safeTokens.filter((tok) => containsWholeToken(onuNameLower, tok)).length;
        if (hitCount >= 2) return true;
      } else if (safeTokens.length === 1 && safeTokens[0].length >= 6) {
        if (containsWholeToken(onuNameLower, safeTokens[0])) return true;
      }
      return false;
    });

    if (matched) {
      assignPair(c, matched, 'name-or-phone');
    }
  }

  return {
    customerByOnuId,
    onuByCustomerId,
    methodByOnuId,
    mismatches,
    getCustomerForOnu: (onu: OnuDevice) => customerByOnuId.get(onu.id) || null,
    getOnuForCustomer: (customer: CustomerProfile) => onuByCustomerId.get(customer.id) || null,
  };
}

/**
 * Reconciles Customer <-> ONU links cleanly across the whole workspace,
 * fixing stale/duplicate links, resolving unambiguous MAC/port conflicts,
 * and persisting linkedOnuId for matched unlinked customers.
 */
export function reconcileCustomerOnuLinks(
  onus: OnuDevice[],
  customers: CustomerProfile[]
): {
  updatedCustomers: CustomerProfile[];
  repairedCount: number;
  newlyLinkedCount: number;
  remainingMismatches: CustomerOnuMismatch[];
} {
  const initialIndex = buildCustomerOnuIndex(onus, customers);
  const mismatchMap = new Map<string, CustomerOnuMismatch>();
  for (const m of initialIndex.mismatches) {
    mismatchMap.set(m.customerId, m);
  }

  let repairedCount = 0;
  let newlyLinkedCount = 0;
  const claimedAfterFix = new Set<string>();

  // First pass: apply exact conflict fixes & keep valid winners
  const updatedCustomers = customers.map((c) => {
    const m = mismatchMap.get(c.id);
    if (m) {
      if (m.kind === 'stale-linked-id' || m.kind === 'duplicate-onu-link') {
        repairedCount += 1;
        const nextId =
          m.suggestedOnuId && !claimedAfterFix.has(m.suggestedOnuId)
            ? m.suggestedOnuId
            : null;
        if (nextId) claimedAfterFix.add(nextId);
        return { ...c, linkedOnuId: nextId };
      }
      if (
        (m.kind === 'mac-points-elsewhere' || m.kind === 'port-hint-conflict') &&
        m.suggestedOnuId &&
        !claimedAfterFix.has(m.suggestedOnuId)
      ) {
        repairedCount += 1;
        claimedAfterFix.add(m.suggestedOnuId);
        return { ...c, linkedOnuId: m.suggestedOnuId };
      }
    }

    const resolvedOnu = initialIndex.getOnuForCustomer(c);
    if (resolvedOnu) {
      if (!c.linkedOnuId) {
        newlyLinkedCount += 1;
      }
      if (!claimedAfterFix.has(resolvedOnu.id)) {
        claimedAfterFix.add(resolvedOnu.id);
        if (c.linkedOnuId !== resolvedOnu.id) {
          return { ...c, linkedOnuId: resolvedOnu.id };
        }
      }
    }
    return c;
  });

  const postIndex = buildCustomerOnuIndex(onus, updatedCustomers);
  return {
    updatedCustomers,
    repairedCount,
    newlyLinkedCount,
    remainingMismatches: postIndex.mismatches,
  };
}
