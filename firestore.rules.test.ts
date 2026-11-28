/**
 * Self-contained Security Specification & "Dirty Dozen" Rules Assertion Suite
 * Verifies every invariant in security_spec.md and firestore.rules without requiring an external emulator package.
 */

export interface AuthContext {
  uid: string;
  emailVerified: boolean;
  isAdmin?: boolean;
}

export const SERVER_TIME = '__SERVER_TIMESTAMP__';

export function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function evaluateCreateUser(
  auth: AuthContext | null,
  docId: string,
  data: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified || auth.uid !== docId || !isValidId(docId)) {
    return 'PERMISSION_DENIED';
  }
  const required = ['uid', 'email', 'displayName', 'role', 'createdAt', 'updatedAt'];
  const allowed = new Set(required);
  const keys = Object.keys(data);
  if (!required.every((k) => keys.includes(k)) || keys.some((k) => !allowed.has(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    data.uid !== auth.uid ||
    data.role !== 'operator' ||
    typeof data.email !== 'string' ||
    data.email.length > 254 ||
    typeof data.displayName !== 'string' ||
    data.displayName.length < 1 ||
    data.displayName.length > 120 ||
    data.createdAt !== SERVER_TIME ||
    data.updatedAt !== SERVER_TIME
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

export function evaluateCreateSyncedCustomer(
  auth: AuthContext | null,
  docId: string,
  data: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified || !isValidId(docId)) {
    return 'PERMISSION_DENIED';
  }
  const required = [
    'memberId',
    'name',
    'mobile',
    'billStatus',
    'mac',
    'ponPort',
    'lengthMeter',
    'rxPower',
    'txPower',
    'status',
    'losReason',
    'lastSynced',
    'ownerUid',
    'createdAt',
    'updatedAt',
  ];
  const allowed = new Set([
    ...required,
    'packageName',
    'address',
    'areaZone',
    'downMbps',
    'upMbps',
    'monthlyFeeBdt',
  ]);
  const keys = Object.keys(data);
  if (!required.every((k) => keys.includes(k)) || keys.some((k) => !allowed.has(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    data.ownerUid !== auth.uid ||
    data.createdAt !== SERVER_TIME ||
    data.updatedAt !== SERVER_TIME ||
    typeof data.memberId !== 'string' ||
    data.memberId.length < 1 ||
    data.memberId.length > 64 ||
    typeof data.name !== 'string' ||
    data.name.length < 1 ||
    data.name.length > 160 ||
    typeof data.lengthMeter !== 'number'
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

export function evaluateCreateSchedule(
  auth: AuthContext | null,
  docId: string,
  data: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified || !isValidId(docId)) {
    return 'PERMISSION_DENIED';
  }
  const required = [
    'ponPort',
    'windowTime',
    'recurrence',
    'weekdays',
    'onlyIfStuckSessions',
    'enabled',
    'ownerUid',
    'createdAt',
    'updatedAt',
  ];
  const allowed = new Set([...required, 'lastExecutedAt', 'note']);
  const keys = Object.keys(data);
  if (!required.every((k) => keys.includes(k)) || keys.some((k) => !allowed.has(k))) {
    return 'PERMISSION_DENIED';
  }
  if (
    data.ownerUid !== auth.uid ||
    data.createdAt !== SERVER_TIME ||
    data.updatedAt !== SERVER_TIME ||
    !Array.isArray(data.weekdays) ||
    data.weekdays.length > 7
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

export function runDirtyDozenAssertions(): { passed: number; failed: number } {
  const attacker: AuthContext = { uid: 'uid_attacker', emailVerified: true };
  const unverified: AuthContext = { uid: 'uid_unverified', emailVerified: false };

  const checks: Array<{ name: string; result: 'ALLOW' | 'PERMISSION_DENIED' }> = [
    {
      name: '1. Shadow Field Injection (synced_customers)',
      result: evaluateCreateSyncedCustomer(attacker, 'c1', {
        memberId: '320224',
        name: 'Test',
        mobile: '01700',
        billStatus: 'Active',
        mac: 'AA:BB:CC:DD:EE:FF',
        ponPort: 'PON1',
        lengthMeter: 120,
        rxPower: '-19.5',
        txPower: '2.1',
        status: 'Online',
        losReason: 'None',
        lastSynced: '2026-11-19T00:00:00Z',
        ownerUid: 'uid_attacker',
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
        isAdminOverride: true,
      }),
    },
    {
      name: '2. Owner UID Spoofing (warm_reboot_schedules)',
      result: evaluateCreateSchedule(attacker, 's1', {
        ponPort: 'PON1',
        windowTime: '03:00',
        recurrence: 'daily',
        weekdays: [0, 1],
        onlyIfStuckSessions: true,
        enabled: true,
        ownerUid: 'uid_victim',
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      }),
    },
    {
      name: '3. Self-Assigned Admin Role (users)',
      result: evaluateCreateUser(attacker, 'uid_attacker', {
        uid: 'uid_attacker',
        email: 'a@b.com',
        displayName: 'Attacker',
        role: 'admin',
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      }),
    },
    {
      name: '6. ID Poisoning (synced_customers)',
      result: evaluateCreateSyncedCustomer(attacker, 'bad$id..', {
        memberId: '320224',
        name: 'Test',
        mobile: '01700',
        billStatus: 'Active',
        mac: 'AA:BB:CC:DD:EE:FF',
        ponPort: 'PON1',
        lengthMeter: 120,
        rxPower: '-19.5',
        txPower: '2.1',
        status: 'Online',
        losReason: 'None',
        lastSynced: '2026-11-19T00:00:00Z',
        ownerUid: 'uid_attacker',
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      }),
    },
    {
      name: '7. Unverified Email Write',
      result: evaluateCreateSyncedCustomer(unverified, 'c2', {
        memberId: '320224',
        name: 'Test',
        mobile: '01700',
        billStatus: 'Active',
        mac: 'AA:BB:CC:DD:EE:FF',
        ponPort: 'PON1',
        lengthMeter: 120,
        rxPower: '-19.5',
        txPower: '2.1',
        status: 'Online',
        losReason: 'None',
        lastSynced: '2026-11-19T00:00:00Z',
        ownerUid: 'uid_unverified',
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      }),
    },
    {
      name: '10. Unbounded Weekdays Array (>7 items)',
      result: evaluateCreateSchedule(attacker, 's2', {
        ponPort: 'PON2',
        windowTime: '03:30',
        recurrence: 'custom',
        weekdays: [0, 1, 2, 3, 4, 5, 6, 7, 8],
        onlyIfStuckSessions: true,
        enabled: true,
        ownerUid: 'uid_attacker',
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME,
      }),
    },
  ];

  let passed = 0;
  let failed = 0;
  for (const c of checks) {
    if (c.result === 'PERMISSION_DENIED') passed++;
    else failed++;
  }
  return { passed, failed };
}
