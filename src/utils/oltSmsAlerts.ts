export type OltSmsAlertCategory = 'hardware-fault' | 'fiber-cut' | 'test';
export type SmsAlertRouteScope = 'all' | 'fiber-cut' | 'hardware-fault';
export type SmsAlarmType = 'fiber-cut' | 'power-fault' | 'temperature' | 'hardware-fault';

export const ALL_SMS_ALARM_TYPES: SmsAlarmType[] = [
  'fiber-cut',
  'power-fault',
  'temperature',
  'hardware-fault',
];

export interface SmsAlertRouteEntry {
  id: string;
  label: string;
  phone: string;
  routeFor: SmsAlertRouteScope;
  alarmTypes?: SmsAlarmType[];
  ponPortFilter: string;
  enabled: boolean;
  addedAt: string;
}

export function deriveRouteScopeFromAlarmTypes(alarmTypes: SmsAlarmType[]): SmsAlertRouteScope {
  const hasFiber = alarmTypes.includes('fiber-cut');
  const hasHardware =
    alarmTypes.includes('power-fault') ||
    alarmTypes.includes('temperature') ||
    alarmTypes.includes('hardware-fault');
  if (hasFiber && hasHardware) return 'all';
  if (hasFiber) return 'fiber-cut';
  if (hasHardware) return 'hardware-fault';
  return 'all';
}

export function getEffectiveRouteAlarmTypes(
  route: Pick<SmsAlertRouteEntry, 'routeFor' | 'alarmTypes'>
): SmsAlarmType[] {
  if (Array.isArray(route.alarmTypes)) {
    return route.alarmTypes.filter((t): t is SmsAlarmType =>
      ALL_SMS_ALARM_TYPES.includes(t)
    );
  }
  if (route.routeFor === 'fiber-cut') return ['fiber-cut'];
  if (route.routeFor === 'hardware-fault') {
    return ['power-fault', 'temperature', 'hardware-fault'];
  }
  return [...ALL_SMS_ALARM_TYPES];
}

export interface OltSmsAlertLogEntry {
  id: string;
  faultKey: string;
  category: OltSmsAlertCategory;
  alarmType?: SmsAlarmType;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  message: string;
  sentCount: number;
  attemptedCount: number;
  status: 'sent' | 'gateway-unconfigured' | 'no-recipients' | 'failed' | 'cooldown-skipped';
  error?: string;
  triggeredAt: string;
}

export interface OltSmsAlertConfig {
  enabled: boolean;
  notifyOnFiberCut: boolean;
  notifyOnHardwareFault: boolean;
  cooldownMinutes: number;
  includeJoinedStaff: boolean;
  staffRoutes: SmsAlertRouteEntry[];
  updatedAt: string;
  lastSentAt?: string | null;
  lastFaultTitle?: string | null;
  recentAlerts: OltSmsAlertLogEntry[];
}

export interface OltSmsGatewayPublicInfo {
  configured: boolean;
  provider: string;
  staffRecipientCount: number;
}

export interface OltSmsAlertStateResponse {
  ok: boolean;
  config: OltSmsAlertConfig;
  gateway: OltSmsGatewayPublicInfo;
  error?: string;
}

export interface OltSmsAlertTriggerResponse {
  ok: boolean;
  triggered: boolean;
  skippedReason?: string;
  sms?: {
    configured: boolean;
    attempted: number;
    sentCount: number;
    sentNumbers: string[];
    failedNumbers: string[];
    error?: string;
  };
  entry?: OltSmsAlertLogEntry;
  config?: OltSmsAlertConfig;
  gateway?: OltSmsGatewayPublicInfo;
  error?: string;
}

export const DEFAULT_OLT_SMS_ALERT_CONFIG: OltSmsAlertConfig = {
  enabled: false,
  notifyOnFiberCut: true,
  notifyOnHardwareFault: true,
  cooldownMinutes: 15,
  includeJoinedStaff: true,
  staffRoutes: [],
  updatedAt: '',
  lastSentAt: null,
  lastFaultTitle: null,
  recentAlerts: [],
};

export const DEFAULT_OLT_SMS_GATEWAY_INFO: OltSmsGatewayPublicInfo = {
  configured: false,
  provider: 'generic',
  staffRecipientCount: 0,
};

export async function fetchOltSmsAlertState(): Promise<OltSmsAlertStateResponse> {
  try {
    const resp = await fetch('/api/olt/sms-alerts/config');
    const data = (await resp.json().catch(() => ({}))) as Partial<OltSmsAlertStateResponse>;
    if (resp.ok && data.ok && data.config) {
      return {
        ok: true,
        config: {
          ...DEFAULT_OLT_SMS_ALERT_CONFIG,
          ...data.config,
          includeJoinedStaff: data.config.includeJoinedStaff !== false,
          staffRoutes: Array.isArray(data.config.staffRoutes) ? data.config.staffRoutes : [],
          recentAlerts: Array.isArray(data.config.recentAlerts) ? data.config.recentAlerts : [],
        },
        gateway: data.gateway || DEFAULT_OLT_SMS_GATEWAY_INFO,
      };
    }
    return {
      ok: false,
      config: DEFAULT_OLT_SMS_ALERT_CONFIG,
      gateway: DEFAULT_OLT_SMS_GATEWAY_INFO,
      error: data.error || 'Failed to load OLT SMS alert configuration.',
    };
  } catch {
    return {
      ok: false,
      config: DEFAULT_OLT_SMS_ALERT_CONFIG,
      gateway: DEFAULT_OLT_SMS_GATEWAY_INFO,
      error: 'Unable to reach OLT SMS alert service.',
    };
  }
}

export async function updateOltSmsAlertConfig(
  patch: Partial<
    Pick<
      OltSmsAlertConfig,
      | 'enabled'
      | 'notifyOnFiberCut'
      | 'notifyOnHardwareFault'
      | 'cooldownMinutes'
      | 'includeJoinedStaff'
      | 'staffRoutes'
    >
  >
): Promise<OltSmsAlertStateResponse> {
  try {
    const resp = await fetch('/api/olt/sms-alerts/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await resp.json().catch(() => ({}))) as Partial<OltSmsAlertStateResponse>;
    if (resp.ok && data.ok && data.config) {
      return {
        ok: true,
        config: {
          ...DEFAULT_OLT_SMS_ALERT_CONFIG,
          ...data.config,
          includeJoinedStaff: data.config.includeJoinedStaff !== false,
          staffRoutes: Array.isArray(data.config.staffRoutes) ? data.config.staffRoutes : [],
          recentAlerts: Array.isArray(data.config.recentAlerts) ? data.config.recentAlerts : [],
        },
        gateway: data.gateway || DEFAULT_OLT_SMS_GATEWAY_INFO,
      };
    }
    return {
      ok: false,
      config: DEFAULT_OLT_SMS_ALERT_CONFIG,
      gateway: DEFAULT_OLT_SMS_GATEWAY_INFO,
      error: data.error || 'Failed to update OLT SMS alert settings.',
    };
  } catch {
    return {
      ok: false,
      config: DEFAULT_OLT_SMS_ALERT_CONFIG,
      gateway: DEFAULT_OLT_SMS_GATEWAY_INFO,
      error: 'Unable to reach OLT SMS alert service.',
    };
  }
}

export async function triggerOltSmsAlert(payload: {
  category: OltSmsAlertCategory;
  alarmType?: SmsAlarmType;
  faultKey: string;
  severity?: 'critical' | 'warning' | 'info';
  title: string;
  summary: string;
  oltHost?: string;
  ponPortId?: string;
  onuName?: string;
  onuMac?: string;
  component?: string;
  rxPowerDbm?: number | null;
  distanceMeters?: number;
  staffPhones?: string[];
}): Promise<OltSmsAlertTriggerResponse> {
  try {
    const resp = await fetch('/api/olt/sms-alerts/trigger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await resp.json().catch(() => ({}))) as Partial<OltSmsAlertTriggerResponse>;
    return {
      ok: Boolean(resp.ok && data.ok),
      triggered: Boolean(data.triggered),
      skippedReason: data.skippedReason,
      sms: data.sms,
      entry: data.entry,
      config: data.config,
      gateway: data.gateway,
      error: data.error,
    };
  } catch {
    return {
      ok: false,
      triggered: false,
      error: 'Failed to connect to OLT SMS trigger endpoint.',
    };
  }
}
