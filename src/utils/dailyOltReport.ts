import {
  AlarmEntry,
  FiberHealthAlert,
  FieldWorkOrder,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';
import { OltSmsAlertLogEntry } from './oltSmsAlerts';
import {
  buildWhatsAppDirectTextUrl,
  DEFAULT_WHATSAPP_GROUP_URL,
  getWhatsAppGroupUrl,
} from './whatsappReport';

export type DailyReportDeliveryStatus =
  | 'sent'
  | 'webhook-unconfigured'
  | 'failed'
  | 'preview';

export interface DailyReportSummaryMetrics {
  oltHostname: string;
  oltModel: string;
  oltIp: string;
  temperatureC: number | null;
  powerState: string;
  fanState: string;
  cpuPercent: number | null;
  memoryPercent: number | null;
  ponPortsUp: number;
  ponPortsTotal: number;
  onusTotal: number;
  onusOnline: number;
  onusOffline: number;
  onusLos: number;
  onusDyingGasp: number;
  weakSignalOnus: number;
  totalThroughputMbps: number;
  alarmsTotal: number;
  criticalAlarms: number;
  majorAlarms: number;
  fiberHealthAlertsCount: number;
  smsAlertsTodayCount: number;
  pendingTasksCount: number;
  inProgressTasksCount: number;
  failedVerificationCount: number;
  resolvedTodayCount: number;
}

export interface DailyReportLogEntry {
  id: string;
  generatedAt: string;
  dateKey: string;
  trigger: 'scheduled' | 'manual';
  status: DailyReportDeliveryStatus;
  groupUrl: string;
  summaryText: string;
  metrics: DailyReportSummaryMetrics;
  error?: string;
}

export interface DailyReportConfig {
  enabled: boolean;
  scheduleTime: string;
  timezoneOffsetMinutes: number;
  groupUrl: string;
  includeOltHealth: boolean;
  includeAlarmLogs: boolean;
  includePendingTasks: boolean;
  lastSentDateKey: string | null;
  lastSentAt: string | null;
  lastStatus: DailyReportDeliveryStatus | null;
  lastReportText: string | null;
  history: DailyReportLogEntry[];
}

export interface DailyReportSnapshotPayload {
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  alarms: AlarmEntry[];
  fiberHealthAlerts: FiberHealthAlert[];
  tasks: FieldWorkOrder[];
  recentSmsAlerts?: OltSmsAlertLogEntry[];
}

export interface DailyReportConfigResponse {
  ok: boolean;
  config: DailyReportConfig;
  whatsappConfigured: boolean;
  defaultGroupUrl: string;
  error?: string;
}

export interface DailyReportDispatchResponse {
  ok: boolean;
  previewOnly?: boolean;
  status: DailyReportDeliveryStatus;
  whatsappConfigured: boolean;
  groupUrl: string;
  waDirectUrl: string;
  reportText: string;
  metrics: DailyReportSummaryMetrics;
  entry?: DailyReportLogEntry;
  config?: DailyReportConfig;
  error?: string;
}

export const DEFAULT_DAILY_REPORT_CONFIG: DailyReportConfig = {
  enabled: true,
  scheduleTime: '20:00',
  timezoneOffsetMinutes:
    typeof window !== 'undefined' ? -new Date().getTimezoneOffset() : 360,
  groupUrl: DEFAULT_WHATSAPP_GROUP_URL,
  includeOltHealth: true,
  includeAlarmLogs: true,
  includePendingTasks: true,
  lastSentDateKey: null,
  lastSentAt: null,
  lastStatus: null,
  lastReportText: null,
  history: [],
};

export function isValidWhatsAppGroupUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'chat.whatsapp.com' &&
      parsed.pathname.length > 1
    );
  } catch {
    return false;
  }
}

export function compileDailyOltReportClientPreview(
  snapshot: DailyReportSnapshotPayload,
  options?: {
    includeOltHealth?: boolean;
    includeAlarmLogs?: boolean;
    includePendingTasks?: boolean;
    groupUrl?: string;
    dateLabel?: string;
  }
): {
  reportText: string;
  metrics: DailyReportSummaryMetrics;
  waDirectUrl: string;
} {
  const includeOltHealth = options?.includeOltHealth !== false;
  const includeAlarmLogs = options?.includeAlarmLogs !== false;
  const includePendingTasks = options?.includePendingTasks !== false;
  const groupUrl =
    options?.groupUrl && isValidWhatsAppGroupUrl(options.groupUrl)
      ? options.groupUrl.trim()
      : getWhatsAppGroupUrl();

  const ponPorts = snapshot.ports.filter((p) => p.group === 'PON');
  const ponPortsUp = ponPorts.filter((p) => p.status === 'Up').length;
  const totalThroughputMbps = Number(
    snapshot.ports
      .filter((p) => p.group === 'PON')
      .reduce((acc, p) => acc + (Number(p.rxMbps) || 0) + (Number(p.txMbps) || 0), 0)
      .toFixed(1)
  );

  const onusOnline = snapshot.onus.filter((o) => o.status === 'Online').length;
  const onusLos = snapshot.onus.filter((o) => o.status === 'LOS').length;
  const onusDyingGasp = snapshot.onus.filter((o) => o.status === 'Dying Gasp').length;
  const onusOffline = snapshot.onus.length - onusOnline;
  const weakSignalOnus = snapshot.onus.filter(
    (o) => o.status === 'Online' && o.rxPowerDbm !== null && o.rxPowerDbm < -25
  ).length;

  const activeAlarms = snapshot.alarms.filter((a) => !a.acknowledged);
  const alarmsSource = activeAlarms.length > 0 ? activeAlarms : snapshot.alarms;
  const criticalAlarms = alarmsSource.filter((a) => a.level === 'Critical').length;
  const majorAlarms = alarmsSource.filter((a) => a.level === 'Major').length;

  const activeFiberAlerts = snapshot.fiberHealthAlerts.filter((f) => !f.acknowledged);
  const todayIsoDate = new Date().toISOString().slice(0, 10);
  const smsAlertsTodayCount = (snapshot.recentSmsAlerts || []).filter((s) =>
    String(s.triggeredAt || '').startsWith(todayIsoDate)
  ).length;

  const pendingTasks = snapshot.tasks.filter((t) => t.status === 'pending');
  const inProgressTasks = snapshot.tasks.filter((t) => t.status === 'in-progress');
  const failedTasks = snapshot.tasks.filter((t) => t.status === 'verification-failed');
  const resolvedToday = snapshot.tasks.filter(
    (t) => t.status === 'verified-resolved' && String(t.resolvedAt || '').startsWith(todayIsoDate)
  );

  const metrics: DailyReportSummaryMetrics = {
    oltHostname: snapshot.systemInfo.hostname || 'OLT-Chassis',
    oltModel: snapshot.systemInfo.model || 'EPON/GPON OLT',
    oltIp: snapshot.systemInfo.mgmtIp || '-',
    temperatureC: Number.isFinite(snapshot.systemInfo.temperatureC)
      ? Number(snapshot.systemInfo.temperatureC.toFixed(1))
      : null,
    powerState: snapshot.systemInfo.powerState || 'Work',
    fanState: snapshot.systemInfo.fanState || 'Work',
    cpuPercent: Number.isFinite(snapshot.systemInfo.cpuPercent)
      ? Math.round(snapshot.systemInfo.cpuPercent)
      : null,
    memoryPercent: Number.isFinite(snapshot.systemInfo.memoryPercent)
      ? Math.round(snapshot.systemInfo.memoryPercent)
      : null,
    ponPortsUp,
    ponPortsTotal: ponPorts.length,
    onusTotal: snapshot.onus.length,
    onusOnline,
    onusOffline,
    onusLos,
    onusDyingGasp,
    weakSignalOnus,
    totalThroughputMbps,
    alarmsTotal: alarmsSource.length,
    criticalAlarms,
    majorAlarms,
    fiberHealthAlertsCount: activeFiberAlerts.length,
    smsAlertsTodayCount,
    pendingTasksCount: pendingTasks.length,
    inProgressTasksCount: inProgressTasks.length,
    failedVerificationCount: failedTasks.length,
    resolvedTodayCount: resolvedToday.length,
  };

  const nowLabel =
    options?.dateLabel ||
    new Date().toLocaleString('en-GB', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

  const lines: string[] = [
    `*DAILY OLT HEALTH, ALARMS & TASK REPORT*`,
    `Generated: ${nowLabel}`,
    `OLT: ${metrics.oltHostname} (${metrics.oltModel}) | IP: ${metrics.oltIp}`,
  ];

  if (includeOltHealth) {
    lines.push(
      ``,
      `*1. OLT HARDWARE & OPTICAL HEALTH*`,
      `- Chassis Temp: ${metrics.temperatureC !== null ? `${metrics.temperatureC}°C` : 'N/A'} | PSU: ${metrics.powerState} | Fan: ${metrics.fanState}`,
      `- CPU / RAM: ${metrics.cpuPercent !== null ? `${metrics.cpuPercent}%` : 'N/A'} / ${metrics.memoryPercent !== null ? `${metrics.memoryPercent}%` : 'N/A'} | PON Up: ${metrics.ponPortsUp}/${metrics.ponPortsTotal}`,
      `- ONUs: ${metrics.onusOnline}/${metrics.onusTotal} Online | Offline: ${metrics.onusOffline} (LOS: ${metrics.onusLos}, Dying Gasp: ${metrics.onusDyingGasp})`,
      `- Weak Signal (<-25 dBm): ${metrics.weakSignalOnus} ONUs | Aggregate PON Traffic: ${metrics.totalThroughputMbps} Mbps`
    );
  }

  if (includeAlarmLogs) {
    lines.push(
      ``,
      `*2. ALARM & FIBER LOG SUMMARY*`,
      `- Alarms: ${metrics.alarmsTotal} (Critical: ${metrics.criticalAlarms}, Major: ${metrics.majorAlarms}) | Fiber Drop Alerts: ${metrics.fiberHealthAlertsCount} | Auto-SMS Today: ${metrics.smsAlertsTodayCount}`
    );
    const topAlarms = alarmsSource.slice(0, 4);
    for (const al of topAlarms) {
      lines.push(`  • [${al.level}] ${al.source}: ${al.name}`);
    }
    const topFiber = activeFiberAlerts.slice(0, 3);
    for (const fa of topFiber) {
      lines.push(
        `  • [Fiber ${fa.severity.toUpperCase()}] ${fa.ponPortId} ${fa.onuName}: ${fa.currentRxDbm} dBm (-${fa.dropDbm.toFixed(1)} dB)`
      );
    }
    if (topAlarms.length === 0 && topFiber.length === 0) {
      lines.push(`  • No active critical OLT or fiber alarms.`);
    }
  }

  if (includePendingTasks) {
    const openWorkOrders = [...failedTasks, ...pendingTasks, ...inProgressTasks].sort((a, b) => {
      const rank = { critical: 0, high: 1, normal: 2 };
      return (rank[a.priority] ?? 2) - (rank[b.priority] ?? 2);
    });
    lines.push(
      ``,
      `*3. FIELD STAFF TASKS SUMMARY*`,
      `- Pending: ${metrics.pendingTasksCount} | In-Progress: ${metrics.inProgressTasksCount} | Re-check Failed: ${metrics.failedVerificationCount} | Resolved Today: ${metrics.resolvedTodayCount}`
    );
    if (openWorkOrders.length === 0) {
      lines.push(`  • All field fault tickets are resolved.`);
    } else {
      for (const task of openWorkOrders.slice(0, 5)) {
        const assignee = task.assignedStaffName ? ` -> ${task.assignedStaffName}` : ' (Unassigned)';
        lines.push(
          `  • [${task.priority.toUpperCase()}] ${task.title}${assignee} | ${task.areaZone || task.address || 'Field'}`
        );
      }
      if (openWorkOrders.length > 5) {
        lines.push(`  • ...and ${openWorkOrders.length - 5} more open tasks.`);
      }
    }
  }

  lines.push(``, `WhatsApp Group: ${groupUrl}`);

  const reportText = lines.join('\n');
  return {
    reportText,
    metrics,
    waDirectUrl: buildWhatsAppDirectTextUrl(reportText),
  };
}

export async function fetchDailyReportConfig(): Promise<DailyReportConfigResponse> {
  try {
    const resp = await fetch('/api/reports/daily/config', { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return (await resp.json()) as DailyReportConfigResponse;
  } catch (err) {
    return {
      ok: false,
      config: DEFAULT_DAILY_REPORT_CONFIG,
      whatsappConfigured: false,
      defaultGroupUrl: DEFAULT_WHATSAPP_GROUP_URL,
      error: err instanceof Error ? err.message : 'Failed to load daily report configuration',
    };
  }
}

export async function updateDailyReportConfig(
  patch: Partial<
    Pick<
      DailyReportConfig,
      | 'enabled'
      | 'scheduleTime'
      | 'timezoneOffsetMinutes'
      | 'groupUrl'
      | 'includeOltHealth'
      | 'includeAlarmLogs'
      | 'includePendingTasks'
    >
  >
): Promise<DailyReportConfigResponse> {
  try {
    const resp = await fetch('/api/reports/daily/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await resp.json()) as DailyReportConfigResponse;
    if (!resp.ok) {
      return {
        ...data,
        ok: false,
        error: data.error || `HTTP ${resp.status}`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      config: DEFAULT_DAILY_REPORT_CONFIG,
      whatsappConfigured: false,
      defaultGroupUrl: DEFAULT_WHATSAPP_GROUP_URL,
      error: err instanceof Error ? err.message : 'Failed to save daily report configuration',
    };
  }
}

export async function generateAndSendDailyReport(payload: {
  previewOnly?: boolean;
  groupUrl?: string;
  snapshot?: DailyReportSnapshotPayload;
}): Promise<DailyReportDispatchResponse> {
  try {
    const resp = await fetch('/api/reports/daily/generate-and-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await resp.json()) as DailyReportDispatchResponse;
    if (!resp.ok) {
      return {
        ...data,
        ok: false,
        error: data.error || `HTTP ${resp.status}`,
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      whatsappConfigured: false,
      groupUrl: payload.groupUrl || getWhatsAppGroupUrl(),
      waDirectUrl: '',
      reportText: '',
      metrics: {
        oltHostname: 'OLT',
        oltModel: '',
        oltIp: '',
        temperatureC: null,
        powerState: 'Work',
        fanState: 'Work',
        cpuPercent: null,
        memoryPercent: null,
        ponPortsUp: 0,
        ponPortsTotal: 0,
        onusTotal: 0,
        onusOnline: 0,
        onusOffline: 0,
        onusLos: 0,
        onusDyingGasp: 0,
        weakSignalOnus: 0,
        totalThroughputMbps: 0,
        alarmsTotal: 0,
        criticalAlarms: 0,
        majorAlarms: 0,
        fiberHealthAlertsCount: 0,
        smsAlertsTodayCount: 0,
        pendingTasksCount: 0,
        inProgressTasksCount: 0,
        failedVerificationCount: 0,
        resolvedTodayCount: 0,
      },
      error: err instanceof Error ? err.message : 'Failed to generate daily report',
    };
  }
}
