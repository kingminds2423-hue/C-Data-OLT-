import { CustomerProfile, FieldStaffMember, FieldWorkOrder, OnuDevice } from '../types/olt';
import {
  buildDetailedFaultReport,
  DEFAULT_WHATSAPP_GROUP_URL,
  extractDetectedProblems,
} from './whatsappReport';

export interface NotificationGatewayStatus {
  smsConfigured: boolean;
  smsProvider: string;
  whatsappWebhookConfigured: boolean;
  defaultGroupUrl: string;
}

export interface NotificationDispatchResponse {
  ok: boolean;
  error?: string;
  sms?: {
    configured: boolean;
    attempted: number;
    sentCount: number;
    sentNumbers: string[];
    failedNumbers: string[];
    error?: string;
  };
  whatsapp?: {
    configured: boolean;
    sent: boolean;
    error?: string;
  };
  state?: {
    teamInviteCode: string;
    staff: FieldStaffMember[];
    tasks: FieldWorkOrder[];
  };
}

export function normalizePhoneForSms(raw: string): string {
  const cleaned = raw.replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  // Convert 11-digit BD local 01XXXXXXXXX to +8801XXXXXXXXX
  if (/^01\d{9}$/.test(cleaned)) {
    return `+88${cleaned}`;
  }
  return cleaned;
}

export function buildDeviceSmsUri(phone: string, body: string): string {
  const cleanPhone = normalizePhoneForSms(phone);
  if (!cleanPhone) {
    return `sms:?body=${encodeURIComponent(body)}`;
  }
  return `sms:${cleanPhone}?body=${encodeURIComponent(body)}`;
}

export function buildFieldStaffSmsText(input: {
  title?: string;
  customerName?: string;
  customerPhone?: string;
  address?: string;
  ponPortId?: string;
  onu?: OnuDevice | null;
  issueType?: string;
  assignedStaffName?: string;
}): string {
  const name = input.customerName || input.onu?.name || 'Subscriber';
  const pon = input.ponPortId || input.onu?.ponPortId || 'PON';
  const rxStr =
    input.onu && input.onu.rxPowerDbm !== null
      ? `${input.onu.rxPowerDbm.toFixed(1)}dBm`
      : input.onu?.status || 'LOS';
  const distM = input.onu ? `${Math.round((input.onu.distanceKm || 0) * 1000)}m` : '';
  const parts = [
    `DIP NET OLT ALERT`,
    `${pon}${input.onu ? `/#${input.onu.onuIndex}` : ''} (${input.issueType || input.onu?.status || 'Fault'})`,
    `Client: ${name}${input.customerPhone ? ` (${input.customerPhone})` : ''}`,
    `Signal: ${rxStr}${distM ? ` | ${distM}` : ''}`,
    `Loc: ${input.address || input.onu?.location || 'Bhola Sadar'}`,
  ];
  if (input.assignedStaffName) {
    parts.push(`Staff: ${input.assignedStaffName}`);
  }
  return parts.join('\n');
}

export function buildTaskWhatsAppText(
  task: FieldWorkOrder,
  onu?: OnuDevice | null,
  customer?: CustomerProfile | null
): string {
  const baseReport = buildDetailedFaultReport({
    customer: customer || {
      id: task.customerId || task.id,
      customerCode: task.customerCode || task.id,
      fullName: task.customerName || task.onuName || task.title,
      phone: task.customerPhone || '',
      address: task.address,
      areaZone: task.areaZone,
      packageName: 'FTTH',
      monthlyFeeBdt: 0,
      billingStatus: 'Active',
      installationDate: task.createdAt,
    },
    onu: onu || undefined,
    problemNotes: [
      `${task.issueType} (${task.priority.toUpperCase()})`,
      ...(task.fieldNotes ? [task.fieldNotes] : []),
    ],
  });
  const staffLine = task.assignedStaffName
    ? `\n👷 *দায়িত্বপ্রাপ্ত স্টাফ:* ${task.assignedStaffName}`
    : '';
  return `${baseReport}${staffLine}`;
}

export function buildFaultOnuWhatsAppText(
  onu: OnuDevice,
  customer: CustomerProfile | null,
  assignedStaffName?: string
): string {
  const problems = extractDetectedProblems({ customer, onu });
  const baseReport = buildDetailedFaultReport({
    customer,
    onu,
    problemNotes: problems,
  });
  const staffLine = assignedStaffName
    ? `\n👷 *দায়িত্বপ্রাপ্ত স্টাফ:* ${assignedStaffName}`
    : '';
  return `${baseReport}${staffLine}`;
}

export function buildBatchFaultSmsText(
  items: Array<{ onu: OnuDevice; customer: CustomerProfile | null; issueType: string }>,
  assignedStaffName?: string
): string {
  const lines = [
    `DIP BHOLA NET - ${items.length} Fault Alerts`,
    ...(assignedStaffName ? [`Staff: ${assignedStaffName}`] : []),
    ...items.slice(0, 6).map(({ onu, customer, issueType }, idx) => {
      const cname = customer?.fullName || onu.name;
      const rx = onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(1)}dBm` : 'LOS';
      const addr = (customer?.address || onu.location || '').slice(0, 28);
      return `${idx + 1}. ${onu.ponPortId} ${cname} (${rx}/${issueType}) ${customer?.phone || ''} ${addr}`.trim();
    }),
  ];
  if (items.length > 6) {
    lines.push(`+${items.length - 6} more in ERP Field Hub`);
  }
  return lines.join('\n');
}

export function buildBatchFaultWhatsAppText(
  items: Array<{ onu: OnuDevice; customer: CustomerProfile | null; issueType: string }>,
  assignedStaffName?: string
): string {
  const lines = [
    `🌐 *DIP BHOLA NETWORK · ERP OLT SYSTEM*`,
    `🚨 *লাইভ ফিল্ড সমস্যা সারসংক্ষেপ (${items.length}টি লাইন)*`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    ...(assignedStaffName ? [`👷 *দায়িত্বপ্রাপ্ত:* ${assignedStaffName}`] : []),
    ...items.slice(0, 12).map(({ onu, customer, issueType }, idx) => {
      const cname = customer?.fullName || onu.name;
      const rx = onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'LOS';
      const dist = Math.round((onu.distanceKm || 0) * 1000);
      return `*${idx + 1}. ${onu.ponPortId} · ONU #${onu.onuIndex}* — ${cname}${
        customer?.phone ? ` (${customer.phone})` : ''
      }\n   ⚠️ ${issueType} · ${rx} · ${dist}m · 📍 ${customer?.address || onu.location}`;
    }),
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `🕒 *সময়:* ${new Date().toLocaleString()}`,
  ];
  return lines.join('\n');
}

export async function fetchFieldNotificationStatus(): Promise<NotificationGatewayStatus> {
  try {
    const resp = await fetch('/api/field/notification-status');
    const data = (await resp.json().catch(() => ({}))) as Partial<NotificationGatewayStatus> & {
      ok?: boolean;
    };
    if (resp.ok && data.ok) {
      return {
        smsConfigured: Boolean(data.smsConfigured),
        smsProvider: String(data.smsProvider || 'generic'),
        whatsappWebhookConfigured: Boolean(data.whatsappWebhookConfigured),
        defaultGroupUrl: String(data.defaultGroupUrl || DEFAULT_WHATSAPP_GROUP_URL),
      };
    }
  } catch {
    // fallback below
  }
  return {
    smsConfigured: false,
    smsProvider: 'generic',
    whatsappWebhookConfigured: false,
    defaultGroupUrl: DEFAULT_WHATSAPP_GROUP_URL,
  };
}

export async function dispatchFieldNotifications(payload: {
  taskId?: string;
  staffPhones: string[];
  staffNames?: string[];
  smsMessage: string;
  whatsappMessage: string;
  sendSms: boolean;
  sendWhatsApp: boolean;
  groupUrl?: string;
  meta?: {
    ponPortId?: string;
    customerName?: string;
    customerPhone?: string;
    address?: string;
    priority?: string;
  };
}): Promise<NotificationDispatchResponse> {
  try {
    const resp = await fetch('/api/field/notify-dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await resp.json().catch(() => ({}))) as NotificationDispatchResponse;
    if (!resp.ok && !data.sms && !data.whatsapp) {
      return { ok: false, error: data.error || 'Notification dispatch failed.' };
    }
    return data;
  } catch {
    return { ok: false, error: 'সার্ভারের সাথে সংযোগ করা যায়নি।' };
  }
}
