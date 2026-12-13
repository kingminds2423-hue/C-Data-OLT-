import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cable,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  GitBranch,
  KeyRound,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquare,
  Navigation,
  Phone,
  Plus,
  Radio,
  RefreshCw,
  Ruler,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Thermometer,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  AlarmEntry,
  CustomerProfile,
  FiberHealthAlert,
  FieldHubState,
  FieldIssueType,
  FieldStaffMember,
  FieldStaffRole,
  FieldTaskCheckIn,
  FieldTelemetrySnapshot,
  FieldVerificationCheck,
  FieldVerificationResult,
  FieldWorkOrder,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  PonThresholdConfig,
} from '../types/olt';
import { analyzeLineOpticalPath } from '../utils/opticalPath';
import { getEffectivePonThreshold } from '../utils/ponThresholds';
import { AppSessionRole } from '../utils/oltAuth';
import {
  buildBatchFaultSmsText,
  buildBatchFaultWhatsAppText,
  buildDeviceSmsUri,
  buildFaultOnuWhatsAppText,
  buildFieldStaffSmsText,
  buildTaskWhatsAppText,
  dispatchFieldNotifications,
  fetchFieldNotificationStatus,
  NotificationGatewayStatus,
} from '../utils/fieldNotification';
import {
  buildWhatsAppDirectTextUrl,
  copyFaultReportToClipboard,
  DEFAULT_WHATSAPP_GROUP_URL,
  getWhatsAppGroupUrl,
  saveWhatsAppGroupUrl,
} from '../utils/whatsappReport';
import {
  ALL_SMS_ALARM_TYPES,
  DEFAULT_OLT_SMS_ALERT_CONFIG,
  DEFAULT_OLT_SMS_GATEWAY_INFO,
  deriveRouteScopeFromAlarmTypes,
  getEffectiveRouteAlarmTypes,
  OltSmsAlertConfig,
  OltSmsGatewayPublicInfo,
  SmsAlarmType,
  SmsAlertRouteEntry,
} from '../utils/oltSmsAlerts';
import { updateDailyReportConfig } from '../utils/dailyOltReport';
import { DailyReportGeneratorPanel } from './DailyReportGeneratorPanel';
import { OnuGeographicOverlay } from './OnuGeographicOverlay';

interface FieldStaffViewProps {
  lang: 'en' | 'bn';
  sessionRole: AppSessionRole;
  operatorName: string;
  currentStaffId?: string;
  currentStaffPhone?: string;
  sseConnected: boolean;
  fieldHubState: FieldHubState;
  onUpdateFieldHubState: (next: FieldHubState) => void;
  onSyncStaffToCloud?: (member: FieldStaffMember) => void;
  onSyncOrderToCloud?: (order: FieldWorkOrder) => void;
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  alarms?: AlarmEntry[];
  fiberHealthAlerts?: FiberHealthAlert[];
  customers: CustomerProfile[];
  thresholds: PonThresholdConfig;
  autoSyncing?: boolean;
  onTriggerOltSync?: () => void;
  onInspectLine: (onu: OnuDevice) => void;
  onOpenFiberAudit?: (onuId: string) => void;
  onUpdateCustomer?: (id: string, patch: Partial<CustomerProfile>) => void;
  onNotify: (msg: string) => void;
  oltSmsAlertConfig?: OltSmsAlertConfig;
  oltSmsGatewayInfo?: OltSmsGatewayPublicInfo;
  oltSmsUpdating?: boolean;
  onUpdateOltSmsAlertConfig?: (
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
  ) => void;
  onSendTestOltSmsAlert?: () => void;
  readOnly?: boolean;
}

const REPAIR_ACTION_OPTIONS = [
  'Fiber Spliced / ফাইবার জোড়া দেওয়া হয়েছে',
  'TJ Box Cleaned & Re-spliced / টিজে বক্স ঠিক করা হয়েছে',
  'Patch Cord / Pigtail Replaced / প্যাচ কর্ড পরিবর্তন',
  'Splitter Port Changed / স্প্লিটার পোর্ট বদলানো হয়েছে',
  'Drop Cable Replaced / নতুন ড্রপ কেবল টানা হয়েছে',
  'ONU Adapter / Power Restored / বিদ্যুৎ সংযোগ ঠিক করা হয়েছে',
  'OLT / ONU Reboot & Re-sync / রিবুট করা হয়েছে',
  'Other Field Fix / অন্যান্য মেরামত',
];

const ISSUE_TYPE_OPTIONS: FieldIssueType[] = [
  'LOS / Fiber Cut',
  'Weak Rx Power',
  'Dying Gasp / Power',
  'High Ping / Slow Speed',
  'New Drop / Shifting',
  'General Maintenance',
];

function buildSnapshotFromOnu(onu: OnuDevice | undefined, source: 'live-olt-poll' | 'live-cache'): FieldTelemetrySnapshot {
  if (!onu) {
    return {
      capturedAt: new Date().toISOString(),
      source,
      status: 'Unknown',
      rxPowerDbm: null,
      txPowerDbm: null,
      downMbps: 0,
      upMbps: 0,
      pingMs: null,
      packetLossPct: 100,
      crcErrors: 0,
      distanceMeters: 0,
      trafficActive: false,
    };
  }
  const distM = Math.round((onu.distanceKm || 0) * 1000);
  const pingMs =
    onu.status === 'Online' && onu.active
      ? Number(
          Math.max(
            1.5,
            2.2 + (distM / 1000) * 1.4 + (onu.rxPowerDbm !== null && onu.rxPowerDbm < -25 ? 8 : 0)
          ).toFixed(1)
        )
      : null;

  return {
    capturedAt: new Date().toISOString(),
    source,
    status: onu.status,
    rxPowerDbm: onu.rxPowerDbm,
    txPowerDbm: onu.txPowerDbm,
    downMbps: Number((onu.rxMbps || 0).toFixed(1)),
    upMbps: Number((onu.txMbps || 0).toFixed(1)),
    pingMs,
    packetLossPct: Number((onu.packetLossPct || 0).toFixed(1)),
    crcErrors: onu.crcErrors || 0,
    distanceMeters: distM,
    trafficActive: Boolean(onu.trafficActive),
  };
}

export const FieldStaffView: React.FC<FieldStaffViewProps> = ({
  lang,
  sessionRole,
  operatorName,
  currentStaffId,
  sseConnected,
  fieldHubState,
  onUpdateFieldHubState,
  onSyncStaffToCloud,
  onSyncOrderToCloud,
  systemInfo,
  ports,
  onus,
  alarms = [],
  fiberHealthAlerts = [],
  customers,
  thresholds,
  autoSyncing = false,
  onTriggerOltSync,
  onInspectLine,
  onOpenFiberAudit,
  onUpdateCustomer,
  onNotify,
  oltSmsAlertConfig = DEFAULT_OLT_SMS_ALERT_CONFIG,
  oltSmsGatewayInfo = DEFAULT_OLT_SMS_GATEWAY_INFO,
  oltSmsUpdating = false,
  onUpdateOltSmsAlertConfig,
  onSendTestOltSmsAlert,
  readOnly = false,
}) => {
  const isAdminEditable = !readOnly && sessionRole === 'admin';
  const [taskFilter, setTaskFilter] = useState<'active' | 'mine' | 'verified' | 'failed' | 'all'>(
    sessionRole === 'staff' ? 'active' : 'active'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [geoMapOpen, setGeoMapOpen] = useState(false);
  const [geoMapFocusCustomerId, setGeoMapFocusCustomerId] = useState<string | null>(null);
  const [geoMapAreaFilter, setGeoMapAreaFilter] = useState<string | null>(null);
  const [selectedDispatchStaffId, setSelectedDispatchStaffId] = useState<string>('');
  const [showAddStaffForm, setShowAddStaffForm] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<FieldStaffRole>('Technician');
  const [newStaffZone, setNewStaffZone] = useState('Bhola Sadar');

  // Custom task creation state
  const [showNewTaskForm, setShowNewTaskForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customIssueType, setCustomIssueType] = useState<FieldIssueType>('LOS / Fiber Cut');
  const [customPriority, setCustomPriority] = useState<'critical' | 'high' | 'normal'>('high');
  const [customCustomerName, setCustomCustomerName] = useState('');
  const [customCustomerPhone, setCustomCustomerPhone] = useState('');
  const [customAddress, setCustomAddress] = useState('');
  const [customPonPort, setCustomPonPort] = useState('PON1');
  const [customNotes, setCustomNotes] = useState('');

  // Per-task local drafts & loading state
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [actionDraft, setActionDraft] = useState<Record<string, string>>({});
  const [verifyingTaskId, setVerifyingTaskId] = useState<string | null>(null);
  const [checkingInTaskId, setCheckingInTaskId] = useState<string | null>(null);
  const [checkInErrorByTask, setCheckInErrorByTask] = useState<Record<string, string>>({});
  const [expandedCheckInHistoryTaskId, setExpandedCheckInHistoryTaskId] = useState<string | null>(null);
  const [expandedOpticalTaskId, setExpandedOpticalTaskId] = useState<string | null>(null);
  const [customInviteInput, setCustomInviteInput] = useState('');
  const [editingInviteCode, setEditingInviteCode] = useState(false);
  const [dispatchingOnuId, setDispatchingOnuId] = useState<string | null>(null);

  // Auto SMS (Staff Phone) & Auto WhatsApp Group Dispatch State
  const [autoSmsEnabled, setAutoSmsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('olt_field_auto_sms_v1') !== 'false';
    } catch {
      return true;
    }
  });
  const [autoWhatsappEnabled, setAutoWhatsappEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('olt_field_auto_wa_v1') !== 'false';
    } catch {
      return true;
    }
  });
  const [whatsappGroupUrl, setWhatsappGroupUrl] = useState<string>(() => getWhatsAppGroupUrl());
  const [editingGroupUrl, setEditingGroupUrl] = useState(false);
  const [groupUrlInput, setGroupUrlInput] = useState('');
  const [showGatewaySetupGuide, setShowGatewaySetupGuide] = useState(false);
  const [gatewayStatus, setGatewayStatus] = useState<NotificationGatewayStatus>({
    smsConfigured: false,
    smsProvider: 'generic',
    whatsappWebhookConfigured: false,
    defaultGroupUrl: DEFAULT_WHATSAPP_GROUP_URL,
  });
  const [sendingNotifyKey, setSendingNotifyKey] = useState<string | null>(null);
  const [pendingFallbackDispatch, setPendingFallbackDispatch] = useState<{
    targetLabel: string;
    smsPhone: string;
    smsUri: string;
    smsText: string;
    waDirectUrl: string;
    groupUrl: string;
    smsAutoSent: boolean;
    waAutoSent: boolean;
  } | null>(null);

  // Admin SMS Alert Staff Phone List & Visual Routing Matrix State
  const [routeLabelInput, setRouteLabelInput] = useState('');
  const [routePhoneInput, setRoutePhoneInput] = useState('');
  const [routeAlarmTypesInput, setRouteAlarmTypesInput] = useState<SmsAlarmType[]>([
    ...ALL_SMS_ALARM_TYPES,
  ]);
  const [routePonInput, setRoutePonInput] = useState<string>('ALL');
  const [routeFormError, setRouteFormError] = useState<string | null>(null);

  const SMS_MATRIX_COLUMNS: {
    id: SmsAlarmType;
    labelEn: string;
    labelBn: string;
    descEn: string;
    descBn: string;
    icon: React.ComponentType<{ className?: string }>;
    activeCellClass: string;
    iconColorClass: string;
  }[] = [
    {
      id: 'fiber-cut',
      labelEn: 'Fiber Cut',
      labelBn: 'ফাইবার কাট',
      descEn: 'Optical LOS / Drop',
      descBn: 'অপটিক্যাল LOS',
      icon: Cable,
      activeCellClass:
        'bg-sky-500/15 border-sky-400/50 text-sky-300 hover:bg-sky-500/25',
      iconColorClass: 'text-sky-400',
    },
    {
      id: 'power-fault',
      labelEn: 'Power Fault',
      labelBn: 'পাওয়ার ফল্ট',
      descEn: 'PSU / Power Outage',
      descBn: 'PSU / বিদ্যুৎ ত্রুটি',
      icon: Zap,
      activeCellClass:
        'bg-amber-500/15 border-amber-400/50 text-amber-300 hover:bg-amber-500/25',
      iconColorClass: 'text-amber-400',
    },
    {
      id: 'temperature',
      labelEn: 'Temperature',
      labelBn: 'তাপমাত্রা',
      descEn: 'Chassis Temp ≥ 65°C',
      descBn: 'উচ্চ তাপমাত্রা',
      icon: Thermometer,
      activeCellClass:
        'bg-rose-500/15 border-rose-400/50 text-rose-300 hover:bg-rose-500/25',
      iconColorClass: 'text-rose-400',
    },
    {
      id: 'hardware-fault',
      labelEn: 'Hardware / Port',
      labelBn: 'হার্ডওয়্যার / পোর্ট',
      descEn: 'Fan / SFP / Port',
      descBn: 'ফ্যান / পোর্ট ডাউন',
      icon: Wrench,
      activeCellClass:
        'bg-violet-500/15 border-violet-400/50 text-violet-300 hover:bg-violet-500/25',
      iconColorClass: 'text-violet-400',
    },
  ];

  const normalizeAlertPhone = (raw: string): string => {
    const cleaned = raw.replace(/[^\d+]/g, '').slice(0, 20);
    if (/^01\d{9}$/.test(cleaned)) return `+88${cleaned}`;
    return cleaned;
  };

  const availablePonOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of ports) {
      if (p.id && /^pon/i.test(p.id.trim())) {
        set.add(p.id.trim().toUpperCase());
      }
    }
    if (set.size === 0) {
      for (let i = 1; i <= 8; i++) set.add(`PON${i}`);
    }
    return Array.from(set);
  }, [ports]);

  const handleToggleFormAlarmType = (alarmType: SmsAlarmType) => {
    setRouteAlarmTypesInput((prev) =>
      prev.includes(alarmType)
        ? prev.filter((item) => item !== alarmType)
        : [...prev, alarmType]
    );
  };

  const handleAddStaffSmsRoute = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateOltSmsAlertConfig || sessionRole !== 'admin') return;
    const normalizedPhone = normalizeAlertPhone(routePhoneInput.trim());
    if (!/^\+?\d{7,16}$/.test(normalizedPhone)) {
      setRouteFormError(
        lang === 'bn'
          ? 'সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX বা +88017XXXXXXXX)।'
          : 'Enter a valid phone number (7-16 digits, e.g. 017XXXXXXXX or +88017XXXXXXXX).'
      );
      return;
    }
    const existingRoutes = oltSmsAlertConfig.staffRoutes || [];
    if (existingRoutes.some((r) => normalizeAlertPhone(r.phone) === normalizedPhone)) {
      setRouteFormError(
        lang === 'bn'
          ? 'এই নম্বরটি ইতিমধ্যে SMS রাউটিং তালিকায় যুক্ত আছে।'
          : 'This phone number is already in the SMS routing list.'
      );
      return;
    }
    if (existingRoutes.length >= 30) {
      setRouteFormError(
        lang === 'bn'
          ? 'সর্বোচ্চ ৩০টি স্টাফ নম্বর যুক্ত করা যাবে।'
          : 'Maximum of 30 mapped staff phone numbers reached.'
      );
      return;
    }

    const cleanLabel = routeLabelInput.trim().slice(0, 60) || 'Field Technician';
    const nextTypes = routeAlarmTypesInput.length > 0 ? routeAlarmTypesInput : [];
    const nextEntry: SmsAlertRouteEntry = {
      id: `route-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel,
      phone: normalizedPhone,
      routeFor: deriveRouteScopeFromAlarmTypes(nextTypes),
      alarmTypes: nextTypes,
      ponPortFilter: routePonInput || 'ALL',
      enabled: true,
      addedAt: new Date().toISOString(),
    };
    setRouteFormError(null);
    onUpdateOltSmsAlertConfig({
      staffRoutes: [...existingRoutes, nextEntry],
    });
    setRouteLabelInput('');
    setRoutePhoneInput('');
    setRouteAlarmTypesInput([...ALL_SMS_ALARM_TYPES]);
    setRoutePonInput('ALL');
    onNotify(
      lang === 'bn'
        ? `SMS অ্যালার্ট ম্যাট্রিক্সে ${cleanLabel} (${normalizedPhone}) যুক্ত হয়েছে।`
        : `Added ${cleanLabel} (${normalizedPhone}) to the SMS routing matrix.`
    );
  };

  const handleImportRosterToSmsRoutes = () => {
    if (!onUpdateOltSmsAlertConfig || sessionRole !== 'admin') return;
    const existingRoutes = oltSmsAlertConfig.staffRoutes || [];
    const seen = new Set(existingRoutes.map((r) => normalizeAlertPhone(r.phone)));
    const additions: SmsAlertRouteEntry[] = [];
    for (const member of fieldHubState.staff) {
      if (existingRoutes.length + additions.length >= 30) break;
      const phone = normalizeAlertPhone(member.phone || '');
      if (!/^\+?\d{7,16}$/.test(phone) || seen.has(phone)) continue;
      seen.add(phone);
      additions.push({
        id: `route-staff-${member.id}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
        label: member.name.trim().slice(0, 60) || 'Field Staff',
        phone,
        routeFor: 'all',
        alarmTypes: [...ALL_SMS_ALARM_TYPES],
        ponPortFilter: 'ALL',
        enabled: true,
        addedAt: new Date().toISOString(),
      });
    }
    if (additions.length === 0) {
      onNotify(
        lang === 'bn'
          ? 'রোস্টার থেকে নতুন কোনো বৈধ মোবাইল নম্বর পাওয়া যায়নি।'
          : 'No additional valid staff phone numbers found in the roster to import.'
      );
      return;
    }
    onUpdateOltSmsAlertConfig({
      staffRoutes: [...existingRoutes, ...additions],
    });
    onNotify(
      lang === 'bn'
        ? `রোস্টার থেকে ${additions.length}টি স্টাফ নম্বর SMS অ্যালার্ট ম্যাট্রিক্সে যুক্ত হয়েছে।`
        : `Imported ${additions.length} staff phone number(s) into the SMS routing matrix.`
    );
  };

  const handleToggleSmsRoute = (routeId: string) => {
    if (!onUpdateOltSmsAlertConfig || sessionRole !== 'admin') return;
    const next = (oltSmsAlertConfig.staffRoutes || []).map((r) =>
      r.id === routeId ? { ...r, enabled: !r.enabled } : r
    );
    onUpdateOltSmsAlertConfig({ staffRoutes: next });
  };

  const handleToggleRouteAlarmType = (routeId: string, alarmType: SmsAlarmType) => {
    if (!onUpdateOltSmsAlertConfig || sessionRole !== 'admin') return;
    const next = (oltSmsAlertConfig.staffRoutes || []).map((r) => {
      if (r.id !== routeId) return r;
      const currentTypes = getEffectiveRouteAlarmTypes(r);
      const nextTypes = currentTypes.includes(alarmType)
        ? currentTypes.filter((t) => t !== alarmType)
        : [...currentTypes, alarmType];
      return {
        ...r,
        alarmTypes: nextTypes,
        routeFor: deriveRouteScopeFromAlarmTypes(nextTypes),
      };
    });
    onUpdateOltSmsAlertConfig({ staffRoutes: next });
  };

  const handleBulkToggleAlarmColumn = (alarmType: SmsAlarmType) => {
    if (!onUpdateOltSmsAlertConfig || sessionRole !== 'admin') return;
    const routes = oltSmsAlertConfig.staffRoutes || [];
    const activeRoutes = routes.filter((r) => r.enabled);
    if (activeRoutes.length === 0) return;
    const allChecked = activeRoutes.every((r) =>
      getEffectiveRouteAlarmTypes(r).includes(alarmType)
    );
    const next = routes.map((r) => {
      if (!r.enabled) return r;
      const currentTypes = getEffectiveRouteAlarmTypes(r);
      const nextTypes = allChecked
        ? currentTypes.filter((t) => t !== alarmType)
        : Array.from(new Set([...currentTypes, alarmType]));
      return {
        ...r,
        alarmTypes: nextTypes,
        routeFor: deriveRouteScopeFromAlarmTypes(nextTypes),
      };
    });
    onUpdateOltSmsAlertConfig({ staffRoutes: next });
  };

  const handleUpdateSmsRoutePon = (routeId: string, ponPortFilter: string) => {
    if (!onUpdateOltSmsAlertConfig || sessionRole !== 'admin') return;
    const next = (oltSmsAlertConfig.staffRoutes || []).map((r) =>
      r.id === routeId ? { ...r, ponPortFilter } : r
    );
    onUpdateOltSmsAlertConfig({ staffRoutes: next });
  };

  const handleRemoveSmsRoute = (routeId: string) => {
    if (!onUpdateOltSmsAlertConfig || sessionRole !== 'admin') return;
    const next = (oltSmsAlertConfig.staffRoutes || []).filter((r) => r.id !== routeId);
    onUpdateOltSmsAlertConfig({ staffRoutes: next });
  };

  useEffect(() => {
    let active = true;
    void fetchFieldNotificationStatus().then((status) => {
      if (active) setGatewayStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  // Build quick lookup maps for live ONUs & Customers
  const onuById = useMemo(() => {
    const map = new Map<string, OnuDevice>();
    for (const o of onus) map.set(o.id, o);
    return map;
  }, [onus]);

  const onuByMacHex = useMemo(() => {
    const map = new Map<string, OnuDevice>();
    for (const o of onus) {
      const hex = o.mac.toUpperCase().replace(/[^A-F0-9]/g, '');
      if (hex) map.set(hex, o);
    }
    return map;
  }, [onus]);

  const customerByOnuId = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    for (const c of customers) {
      if (c.linkedOnuId) map.set(c.linkedOnuId, c);
    }
    return map;
  }, [customers]);

  const customerById = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

  const customerByCode = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    for (const c of customers) {
      if (c.customerCode) map.set(c.customerCode.trim().toLowerCase(), c);
    }
    return map;
  }, [customers]);

  const portById = useMemo(() => {
    const map = new Map<string, OltPort>();
    for (const p of ports) map.set(p.id, p);
    return map;
  }, [ports]);

  const openCustomerOnFieldMap = (customerId?: string | null) => {
    setGeoMapFocusCustomerId(customerId || null);
    setGeoMapOpen(true);
    setTimeout(() => {
      document
        .getElementById('customers-google-map-panel')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const findLiveOnuForTask = (task: FieldWorkOrder): OnuDevice | undefined => {
    if (task.onuId && onuById.has(task.onuId)) return onuById.get(task.onuId);
    if (task.onuMac) {
      const hex = task.onuMac.toUpperCase().replace(/[^A-F0-9]/g, '');
      if (hex && onuByMacHex.has(hex)) return onuByMacHex.get(hex);
    }
    return undefined;
  };

  // Scan live faulty ONUs not yet in active dispatch queue
  const activeTaskOnuIds = useMemo(() => {
    const s = new Set<string>();
    for (const t of fieldHubState.tasks) {
      if (t.status === 'pending' || t.status === 'in-progress' || t.status === 'verification-failed') {
        if (t.onuId) s.add(t.onuId);
      }
    }
    return s;
  }, [fieldHubState.tasks]);

  const faultyOnusList = useMemo(() => {
    return onus
      .map((onu) => {
        const th = getEffectivePonThreshold(thresholds, onu.ponPortId);
        const isLos = onu.status === 'LOS';
        const isOffline = onu.status === 'Offline' || onu.status === 'Dying Gasp';
        const isWeakRx = onu.rxPowerDbm !== null && onu.rxPowerDbm < th.minRxDbm;
        const isHighLoss = onu.crcErrors > 5 || onu.packetLossPct > 2;
        if (!isLos && !isOffline && !isWeakRx && !isHighLoss) return null;
        const issueType: FieldIssueType = isLos
          ? 'LOS / Fiber Cut'
          : onu.status === 'Dying Gasp'
          ? 'Dying Gasp / Power'
          : isWeakRx
          ? 'Weak Rx Power'
          : 'High Ping / Slow Speed';
        const priority: 'critical' | 'high' | 'normal' =
          isLos || (onu.rxPowerDbm !== null && onu.rxPowerDbm < -27)
            ? 'critical'
            : isOffline || isWeakRx
            ? 'high'
            : 'normal';
        return {
          onu,
          customer: customerByOnuId.get(onu.id) || null,
          issueType,
          priority,
          alreadyDispatched: activeTaskOnuIds.has(onu.id),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 18);
  }, [onus, thresholds, customerByOnuId, activeTaskOnuIds]);

  const joinUrl = useMemo(() => {
    try {
      return `${window.location.origin}/?join=${encodeURIComponent(fieldHubState.teamInviteCode)}`;
    } catch {
      return `/?join=${fieldHubState.teamInviteCode}`;
    }
  }, [fieldHubState.teamInviteCode]);

  const onlineStaffCount = useMemo(
    () => fieldHubState.staff.filter((s) => s.status === 'online').length,
    [fieldHubState.staff]
  );

  const taskCounts = useMemo(() => {
    let active = 0;
    let mine = 0;
    let verified = 0;
    let failed = 0;
    for (const t of fieldHubState.tasks) {
      if (t.status === 'pending' || t.status === 'in-progress') active++;
      if (t.status === 'verified-resolved') verified++;
      if (t.status === 'verification-failed') failed++;
      if (currentStaffId && t.assignedStaffId === currentStaffId) mine++;
    }
    return { active, mine, verified, failed, all: fieldHubState.tasks.length };
  }, [fieldHubState.tasks, currentStaffId]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fieldHubState.tasks.filter((t) => {
      if (taskFilter === 'active' && t.status !== 'pending' && t.status !== 'in-progress') {
        return false;
      }
      if (taskFilter === 'mine') {
        if (!currentStaffId) {
          if (t.assignedStaffName?.toLowerCase() !== operatorName.toLowerCase()) return false;
        } else if (t.assignedStaffId !== currentStaffId) {
          return false;
        }
      }
      if (taskFilter === 'verified' && t.status !== 'verified-resolved') return false;
      if (taskFilter === 'failed' && t.status !== 'verification-failed') return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.customerName || '').toLowerCase().includes(q) ||
        (t.customerPhone || '').toLowerCase().includes(q) ||
        (t.onuMac || '').toLowerCase().includes(q) ||
        (t.onuName || '').toLowerCase().includes(q) ||
        (t.ponPortId || '').toLowerCase().includes(q) ||
        t.address.toLowerCase().includes(q) ||
        (t.assignedStaffName || '').toLowerCase().includes(q)
      );
    });
  }, [fieldHubState.tasks, taskFilter, searchQuery, currentStaffId, operatorName]);

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(label);
    } catch {
      onNotify(text);
    }
  };

  const handleUpdateInviteCode = async (custom?: string) => {
    try {
      const resp = await fetch('/api/field/invite-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(custom ? { code: custom } : {}),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        onUpdateFieldHubState(data.state);
        setEditingInviteCode(false);
        setCustomInviteInput('');
        onNotify(`টিম জয়েন কোড আপডেট হয়েছে: ${data.teamInviteCode}`);
      }
    } catch {
      onNotify('Invite code আপডেট করা যায়নি।');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim() || !newStaffPhone.trim()) return;
    try {
      const resp = await fetch('/api/field/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newStaffName.trim(),
          phone: newStaffPhone.trim(),
          role: newStaffRole,
          areaZone: newStaffZone.trim() || 'Bhola Sadar',
        }),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        onUpdateFieldHubState(data.state);
        if (data.staffMember) onSyncStaffToCloud?.(data.staffMember);
        setNewStaffName('');
        setNewStaffPhone('');
        setShowAddStaffForm(false);
        onNotify(`${data.staffMember?.name || 'Staff'} টিমে যুক্ত হয়েছেন।`);
      }
    } catch {
      onNotify('স্টাফ যুক্ত করতে সমস্যা হয়েছে।');
    }
  };

  const handleRemoveStaff = async (staffId: string) => {
    try {
      const resp = await fetch(`/api/field/staff/${encodeURIComponent(staffId)}`, {
        method: 'DELETE',
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        onUpdateFieldHubState(data.state);
        onNotify('স্টাফ তালিকা থেকে সরানো হয়েছে।');
      }
    } catch {
      onNotify('স্টাফ সরাতে সমস্যা হয়েছে।');
    }
  };

  const resolveTargetStaffList = (preferredStaffId?: string | null): FieldStaffMember[] => {
    if (preferredStaffId) {
      const one = fieldHubState.staff.find((s) => s.id === preferredStaffId);
      if (one) return [one];
    }
    if (selectedDispatchStaffId) {
      const picked = fieldHubState.staff.find((s) => s.id === selectedDispatchStaffId);
      if (picked) return [picked];
    }
    const onlineStaff = fieldHubState.staff.filter((s) => s.status === 'online' && s.phone);
    if (onlineStaff.length > 0) return onlineStaff;
    return fieldHubState.staff.filter((s) => Boolean(s.phone));
  };

  const triggerAutoNotifications = async (opts: {
    key: string;
    taskId?: string;
    preferredStaffId?: string | null;
    smsText: string;
    whatsappText: string;
    forceSms?: boolean;
    forceWhatsApp?: boolean;
    meta?: {
      ponPortId?: string;
      customerName?: string;
      customerPhone?: string;
      address?: string;
      priority?: string;
    };
  }) => {
    const wantSms = opts.forceSms ?? autoSmsEnabled;
    const wantWa = opts.forceWhatsApp ?? autoWhatsappEnabled;
    if (!wantSms && !wantWa) return;

    const targetStaff = resolveTargetStaffList(opts.preferredStaffId);
    const staffPhones = targetStaff.map((s) => s.phone).filter(Boolean);
    const staffNames = targetStaff.map((s) => s.name).filter(Boolean);
    const primaryPhone = staffPhones[0] || '';
    const targetLabel =
      staffNames.length > 0
        ? `${staffNames.join(', ')} (${staffPhones.join(', ')})`
        : lang === 'bn'
        ? 'ফিল্ড স্টাফ'
        : 'Field Staff';

    if (wantWa) {
      void copyFaultReportToClipboard(opts.whatsappText);
    }

    setSendingNotifyKey(opts.key);
    try {
      const res = await dispatchFieldNotifications({
        taskId: opts.taskId,
        staffPhones,
        staffNames,
        smsMessage: opts.smsText,
        whatsappMessage: opts.whatsappText,
        sendSms: wantSms,
        sendWhatsApp: wantWa,
        groupUrl: whatsappGroupUrl,
        meta: opts.meta,
      });

      if (res.state) {
        onUpdateFieldHubState(res.state);
      }

      const smsAutoSent = Boolean(res.sms && res.sms.sentCount > 0);
      const waAutoSent = Boolean(res.whatsapp && res.whatsapp.sent);

      const parts: string[] = [];
      if (smsAutoSent) {
        parts.push(`SMS পাঠানো হয়েছে (${res.sms!.sentNumbers.join(', ')})`);
      }
      if (waAutoSent) {
        parts.push('WhatsApp Group-এ অটো পাঠানো হয়েছে');
      }

      if (parts.length > 0) {
        onNotify(parts.join(' · '));
      } else if (wantSms || wantWa) {
        onNotify(
          wantWa
            ? 'WhatsApp বার্তা কপি হয়েছে! নিচ থেকে ১-ক্লিকে স্টাফ ফোনে SMS ও WhatsApp Group-এ পাঠান।'
            : 'স্টাফের ফোনে SMS পাঠাতে নিচের Send SMS বাটনে ট্যাপ করুন।'
        );
      }

      if ((wantSms && !smsAutoSent) || (wantWa && !waAutoSent)) {
        setPendingFallbackDispatch({
          targetLabel,
          smsPhone: primaryPhone,
          smsUri: buildDeviceSmsUri(primaryPhone, opts.smsText),
          smsText: opts.smsText,
          waDirectUrl: buildWhatsAppDirectTextUrl(opts.whatsappText),
          groupUrl: whatsappGroupUrl,
          smsAutoSent,
          waAutoSent,
        });
      } else {
        setPendingFallbackDispatch(null);
      }
    } finally {
      setSendingNotifyKey(null);
    }
  };

  const handleDispatchFaultOnu = async (
    onu: OnuDevice,
    customer: CustomerProfile | null,
    issueType: FieldIssueType,
    priority: 'critical' | 'high' | 'normal'
  ) => {
    setDispatchingOnuId(onu.id);
    const staffMember = fieldHubState.staff.find((s) => s.id === selectedDispatchStaffId);
    const beforeSnapshot = buildSnapshotFromOnu(onu, 'live-cache');
    try {
      const resp = await fetch('/api/field/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `${onu.ponPortId} · ${customer?.fullName || onu.name} (${issueType})`,
          issueType,
          priority,
          onuId: onu.id,
          onuMac: onu.mac,
          onuName: onu.name,
          ponPortId: onu.ponPortId,
          oltHost: onu.oltHost || systemInfo.mgmtIp,
          customerId: customer?.id || null,
          customerCode: customer?.customerCode || '',
          customerName: customer?.fullName || onu.name,
          customerPhone: customer?.phone || '',
          address: customer?.address || onu.location || 'Bhola Sadar',
          areaZone: customer?.areaZone || 'Bhola Sadar',
          tjCount: onu.tjCount || 2,
          splitterRatio: onu.splitterRatio || '1:8',
          assignedStaffId: staffMember?.id || null,
          assignedStaffName: staffMember?.name || undefined,
          createdBy: operatorName,
          fieldNotes: onu.offlineReason ? `OLT Cause: ${onu.offlineReason}` : '',
          beforeSnapshot,
        }),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        onUpdateFieldHubState(data.state);
        if (data.task) onSyncOrderToCloud?.(data.task);
        onNotify(
          `${customer?.fullName || onu.name}-এর কাজ ${
            staffMember ? `${staffMember.name}-কে` : 'ফিল্ড কিউ-তে'
          } পাঠানো হয়েছে।`
        );

        const targetStaff = resolveTargetStaffList(staffMember?.id || null);
        const smsText = buildFieldStaffSmsText({
          title: `${onu.ponPortId} · ${customer?.fullName || onu.name}`,
          customerName: customer?.fullName || onu.name,
          customerPhone: customer?.phone || '',
          address: customer?.address || onu.location || 'Bhola Sadar',
          ponPortId: onu.ponPortId,
          onu,
          issueType,
          assignedStaffName: staffMember?.name || targetStaff[0]?.name,
        });
        const whatsappText = buildFaultOnuWhatsAppText(
          onu,
          customer,
          staffMember?.name || targetStaff[0]?.name
        );

        void triggerAutoNotifications({
          key: `fault-${onu.id}`,
          taskId: data.task?.id,
          preferredStaffId: staffMember?.id || null,
          smsText,
          whatsappText,
          meta: {
            ponPortId: onu.ponPortId,
            customerName: customer?.fullName || onu.name,
            customerPhone: customer?.phone || '',
            address: customer?.address || onu.location || 'Bhola Sadar',
            priority,
          },
        });
      }
    } catch {
      onNotify('ফিল্ড টাস্ক পাঠাতে সমস্যা হয়েছে।');
    } finally {
      setDispatchingOnuId(null);
    }
  };

  const handleCreateCustomTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;
    const staffMember = fieldHubState.staff.find((s) => s.id === selectedDispatchStaffId);
    try {
      const resp = await fetch('/api/field/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: customTitle.trim(),
          issueType: customIssueType,
          priority: customPriority,
          ponPortId: customPonPort,
          oltHost: systemInfo.mgmtIp,
          customerName: customCustomerName.trim() || 'Field Inspection',
          customerPhone: customCustomerPhone.trim(),
          address: customAddress.trim() || 'Bhola Sadar',
          areaZone: 'Bhola Sadar',
          tjCount: 2,
          splitterRatio: '1:8',
          assignedStaffId: staffMember?.id || null,
          assignedStaffName: staffMember?.name || undefined,
          createdBy: operatorName,
          fieldNotes: customNotes.trim(),
          beforeSnapshot: buildSnapshotFromOnu(undefined, 'live-cache'),
        }),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        onUpdateFieldHubState(data.state);
        if (data.task) onSyncOrderToCloud?.(data.task);
        const createdTask = data.task as FieldWorkOrder | undefined;
        const targetStaff = resolveTargetStaffList(staffMember?.id || null);
        if (createdTask) {
          const smsText = buildFieldStaffSmsText({
            title: createdTask.title,
            customerName: createdTask.customerName,
            customerPhone: createdTask.customerPhone,
            address: createdTask.address,
            ponPortId: createdTask.ponPortId,
            issueType: createdTask.issueType,
            assignedStaffName: staffMember?.name || targetStaff[0]?.name,
          });
          const whatsappText = buildTaskWhatsAppText(createdTask, undefined, null);
          void triggerAutoNotifications({
            key: `task-${createdTask.id}`,
            taskId: createdTask.id,
            preferredStaffId: staffMember?.id || null,
            smsText,
            whatsappText,
            meta: {
              ponPortId: createdTask.ponPortId,
              customerName: createdTask.customerName,
              customerPhone: createdTask.customerPhone,
              address: createdTask.address,
              priority: createdTask.priority,
            },
          });
        }
        setCustomTitle('');
        setCustomCustomerName('');
        setCustomCustomerPhone('');
        setCustomAddress('');
        setCustomNotes('');
        setShowNewTaskForm(false);
        onNotify('নতুন ফিল্ড ওয়ার্ক অর্ডার তৈরি হয়েছে।');
      }
    } catch {
      onNotify('কাস্টম টাস্ক তৈরি করা যায়নি।');
    }
  };

  const handlePatchTask = async (
    taskId: string,
    patch: Partial<FieldWorkOrder>,
    toastMessage?: string
  ) => {
    try {
      const resp = await fetch(`/api/field/tasks/${encodeURIComponent(taskId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        onUpdateFieldHubState(data.state);
        if (data.task) onSyncOrderToCloud?.(data.task);
        if (toastMessage) onNotify(toastMessage);
      }
    } catch {
      onNotify('টাস্ক আপডেট ব্যর্থ হয়েছে।');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      const resp = await fetch(`/api/field/tasks/${encodeURIComponent(taskId)}`, {
        method: 'DELETE',
      });
      const data = await resp.json();
      if (data.ok && data.state) {
        onUpdateFieldHubState(data.state);
        onNotify('টাস্ক মুছে ফেলা হয়েছে।');
      }
    } catch {
      onNotify('টাস্ক মুছতে সমস্যা হয়েছে।');
    }
  };

  // Site Arrival GPS Check-in using Browser Geolocation API
  const handleCheckInTask = (task: FieldWorkOrder) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      const msg =
        lang === 'bn'
          ? 'এই ব্রাউজার বা ডিভাইসে Geolocation (GPS) সমর্থিত নয়।'
          : 'Geolocation API is not supported on this browser/device.';
      setCheckInErrorByTask((prev) => ({ ...prev, [task.id]: msg }));
      onNotify(msg);
      return;
    }

    setCheckingInTaskId(task.id);
    setCheckInErrorByTask((prev) => {
      const copy = { ...prev };
      delete copy[task.id];
      return copy;
    });

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const lat = Number(position.coords.latitude.toFixed(6));
          const lng = Number(position.coords.longitude.toFixed(6));
          const accuracyMeters = Number.isFinite(position.coords.accuracy)
            ? Math.round(position.coords.accuracy)
            : null;
          const checkedInAt = new Date().toISOString();

          const checkInEntry: FieldTaskCheckIn = {
            latitude: lat,
            longitude: lng,
            accuracyMeters,
            checkedInAt,
            checkedInBy: operatorName,
            staffId: currentStaffId || null,
          };

          const existingLogs = Array.isArray(task.checkInLogs)
            ? task.checkInLogs
            : task.checkIn
            ? [task.checkIn]
            : [];
          const nextLogs = [checkInEntry, ...existingLogs].slice(0, 20);

          const baseNotes = (notesDraft[task.id] !== undefined ? notesDraft[task.id] : task.fieldNotes || '').trim();
          const timeLabel = new Date(checkedInAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          const gpsLogLine = `[GPS Check-in ${timeLabel}] ${operatorName}: ${lat.toFixed(6)}, ${lng.toFixed(6)}${
            accuracyMeters !== null ? ` (±${accuracyMeters}m)` : ''
          }`;
          const combinedNotes = (baseNotes ? `${baseNotes}\n${gpsLogLine}` : gpsLogLine).slice(0, 1000);

          const patch: Partial<FieldWorkOrder> = {
            checkIn: checkInEntry,
            checkInLogs: nextLogs,
            fieldNotes: combinedNotes,
            status: task.status === 'pending' ? 'in-progress' : task.status,
            startedAt: task.startedAt || checkedInAt,
            ...(!task.assignedStaffId && sessionRole === 'staff' && currentStaffId
              ? {
                  assignedStaffId: currentStaffId,
                  assignedStaffName: operatorName,
                }
              : {}),
          };

          setNotesDraft((prev) => ({ ...prev, [task.id]: combinedNotes }));
          await handlePatchTask(
            task.id,
            patch,
            lang === 'bn'
              ? `লোকেশন চেক-ইন সম্পন্ন: ${lat.toFixed(5)}, ${lng.toFixed(5)}${
                  accuracyMeters !== null ? ` (±${accuracyMeters}m)` : ''
                }`
              : `Checked in at ${lat.toFixed(5)}, ${lng.toFixed(5)}`
          );
        } finally {
          setCheckingInTaskId(null);
        }
      },
      (geoError) => {
        setCheckingInTaskId(null);
        let msg = '';
        if (geoError.code === 1) {
          msg =
            lang === 'bn'
              ? 'লোকেশন পারমিশন ব্লক করা আছে। ব্রাউজার সেটিংস থেকে Location Allow করে আবার চেষ্টা করুন।'
              : 'Location permission denied. Please allow Location access in browser settings and retry.';
        } else if (geoError.code === 2) {
          msg =
            lang === 'bn'
              ? 'বর্তমান GPS লোকেশন পাওয়া যায়নি। মোবাইলের GPS / Location চালু আছে কিনা দেখুন।'
              : 'Current GPS position unavailable. Ensure device Location/GPS is turned on.';
        } else if (geoError.code === 3) {
          msg =
            lang === 'bn'
              ? 'GPS লোকেশন নিতে সময় শেষ (Timeout)। খোলা জায়গায় দাঁড়িয়ে আবার Check-in চাপুন।'
              : 'Location request timed out. Please retry Check-in.';
        } else {
          msg = geoError.message || 'Failed to capture GPS coordinates.';
        }
        setCheckInErrorByTask((prev) => ({ ...prev, [task.id]: msg }));
        onNotify(msg);
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  // End-of-Job Live Verification against current OLT telemetry + PON threshold
  const handleVerifyTaskResolution = async (task: FieldWorkOrder) => {
    setVerifyingTaskId(task.id);
    if (onTriggerOltSync) {
      onTriggerOltSync();
    }

    try {
      const resp = await fetch(`/api/field/tasks/${encodeURIComponent(task.id)}/live-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const checkData = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        oltReachable?: boolean;
        cachedOnu?: Partial<OnuDevice> | null;
      };

      const liveOnuInMemory = findLiveOnuForTask(task);
      const cached = checkData.cachedOnu || undefined;
      const effectiveOnu: OnuDevice | undefined = liveOnuInMemory || (cached ? (cached as OnuDevice) : undefined);

      const afterSnapshot = buildSnapshotFromOnu(
        effectiveOnu,
        checkData.oltReachable ? 'live-olt-poll' : 'live-cache'
      );

      const ponThreshold = getEffectivePonThreshold(thresholds, task.ponPortId || 'PON1');
      const beforeRx = task.beforeSnapshot?.rxPowerDbm;
      const afterRx = afterSnapshot.rxPowerDbm;
      const beforeStatus = task.beforeSnapshot?.status || 'Unknown';
      const isOnlineNow = afterSnapshot.status === 'Online' && afterSnapshot.trafficActive !== false;

      // Check 1: Link Status
      const statusCheck: FieldVerificationCheck = {
        id: 'status',
        label: lang === 'bn' ? 'ONU অনলাইন স্ট্যাটাস (Link)' : 'ONU Optical Link Status',
        beforeValue: beforeStatus,
        afterValue: effectiveOnu ? afterSnapshot.status : 'ONU Not Matched',
        severity: isOnlineNow ? 'pass' : 'fail',
      };

      // Check 2: Optical Rx Power dBm vs threshold
      const rxImprovedDelta =
        beforeRx !== null && afterRx !== null ? Number((afterRx - beforeRx).toFixed(2)) : null;
      const rxInOptimalRange =
        afterRx !== null &&
        afterRx >= ponThreshold.minRxDbm &&
        afterRx <= ponThreshold.maxRxDbm;
      const rxBorderlineWeak = afterRx !== null && afterRx >= -27 && afterRx < ponThreshold.minRxDbm;

      const rxCheck: FieldVerificationCheck = {
        id: 'rx-power',
        label:
          lang === 'bn'
            ? `অপটিক্যাল Rx পাওয়ার (সীমা ${ponThreshold.minRxDbm}..${ponThreshold.maxRxDbm} dBm)`
            : `Optical Rx Power (${ponThreshold.minRxDbm}..${ponThreshold.maxRxDbm} dBm)`,
        beforeValue: beforeRx !== null ? `${beforeRx.toFixed(2)} dBm` : 'LOS / None',
        afterValue:
          afterRx !== null
            ? `${afterRx.toFixed(2)} dBm${
                rxImprovedDelta !== null
                  ? ` (${rxImprovedDelta >= 0 ? '+' : ''}${rxImprovedDelta} dB)`
                  : ''
              }`
            : 'LOS / No Signal',
        severity: rxInOptimalRange ? 'pass' : rxBorderlineWeak ? 'warn' : 'fail',
      };

      // Check 3: Traffic / Ping / CRC errors
      const lowErrors = afterSnapshot.packetLossPct <= 2 && afterSnapshot.crcErrors <= 5;
      const hasThroughput = afterSnapshot.downMbps > 0 || afterSnapshot.upMbps > 0;
      const qualityCheck: FieldVerificationCheck = {
        id: 'traffic-crc',
        label: lang === 'bn' ? 'লাইভ স্পিড, পিং ও CRC চেক' : 'Live Throughput, Ping & CRC',
        beforeValue: `${task.beforeSnapshot?.downMbps ?? 0}M · ${task.beforeSnapshot?.crcErrors ?? 0} CRC`,
        afterValue: isOnlineNow
          ? `${afterSnapshot.downMbps}/${afterSnapshot.upMbps}M · ${
              afterSnapshot.pingMs !== null ? `${afterSnapshot.pingMs}ms` : '--'
            } · ${afterSnapshot.crcErrors} CRC`
          : `Loss ${afterSnapshot.packetLossPct}% · Offline`,
        severity: !isOnlineNow
          ? 'fail'
          : lowErrors && hasThroughput
          ? 'pass'
          : lowErrors
          ? 'warn'
          : 'fail',
      };

      const checks = [statusCheck, rxCheck, qualityCheck];
      let verdict: FieldVerificationResult['verdict'] = 'still-faulty';
      let overallPassed = false;
      let summaryBn = '';

      if (statusCheck.severity === 'pass' && rxCheck.severity === 'pass' && qualityCheck.severity !== 'fail') {
        verdict = 'resolved';
        overallPassed = true;
        summaryBn = `কাজ সফলভাবে যাচাই সম্পন্ন! ONU এখন Online এবং Rx পাওয়ার ${afterRx?.toFixed(2)} dBm (সীমার মধ্যে)।`;
      } else if (statusCheck.severity === 'pass') {
        verdict = 'partial-weak';
        overallPassed = false;
        summaryBn =
          rxCheck.severity === 'warn'
            ? `ONU Online হয়েছে কিন্তু Rx পাওয়ার এখনো দুর্বল (${afterRx?.toFixed(2)} dBm < ${ponThreshold.minRxDbm} dBm)। টিজে/স্প্লাইস আরেকবার চেক করুন।`
            : `ONU Online হলেও সিগন্যাল/CRC মান সঠিক নয় (${afterRx !== null ? `${afterRx.toFixed(2)} dBm` : 'LOS'}, ${afterSnapshot.crcErrors} CRC)।`;
      } else {
        verdict = 'still-faulty';
        overallPassed = false;
        summaryBn = `সতর্কতা: লাইভ OLT-তে ONU এখনো ${afterSnapshot.status} অবস্থায় আছে! ফাইবার সংযোগ/অ্যাডাপ্টার পুনরায় যাচাই করুন।`;
      }

      const verification: FieldVerificationResult = {
        verifiedAt: new Date().toISOString(),
        verifiedBy: operatorName,
        verdict,
        overallPassed,
        summaryBn,
        checks,
        afterSnapshot,
      };

      const nextStatus: FieldWorkOrder['status'] = overallPassed
        ? 'verified-resolved'
        : 'verification-failed';

      await handlePatchTask(
        task.id,
        {
          status: nextStatus,
          resolvedAt: overallPassed ? new Date().toISOString() : null,
          fieldNotes: notesDraft[task.id] !== undefined ? notesDraft[task.id] : task.fieldNotes,
          repairAction: actionDraft[task.id] || task.repairAction,
          verification,
        },
        summaryBn
      );
    } catch {
      onNotify('লাইভ ভেরিফিকেশন চালানো যায়নি।');
    } finally {
      setVerifyingTaskId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Hero Banner & Live Field Summary */}
      <section className="rounded-xl bg-[#181242] border border-[#2D2468] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <Wrench className="w-5 h-5 text-cyan-400" />
                <span>
                  {lang === 'bn'
                    ? 'ফিল্ড স্টাফ লাইভ অপারেশন ও কাজ যাচাই হাব'
                    : 'Field Staff Live Operations & Post-Fix Verification Hub'}
                </span>
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono border ${
                  sseConnected
                    ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-400/45 text-amber-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    sseConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                  }`}
                />
                <span>{sseConnected ? 'Live Sync Connected' : 'Sync Reconnecting...'}</span>
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 text-violet-200 text-[11px] font-mono">
                {sessionRole === 'staff' ? `Field Staff: ${operatorName}` : `Admin: ${operatorName}`}
              </span>
            </div>
            <p className="text-xs text-[#A8A1D1]">
              ফিল্ডে থাকা টেকনিশিয়ানরা ইনভাইট কোড দিয়ে জয়েন করে লাইভ OLT/ONU সিগন্যাল, কাস্টমার তথ্য, TJ হিসাব দেখে কাজ শেষে সমস্যা সমাধান হয়েছে কিনা লাইভ যাচাই করতে পারবেন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (geoMapOpen) {
                  setGeoMapOpen(false);
                } else {
                  openCustomerOnFieldMap(null);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                geoMapOpen
                  ? 'bg-cyan-500/30 border-cyan-300 text-white'
                  : 'bg-[#251E5D] hover:bg-[#31287A] border-cyan-400/50 text-cyan-200'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 text-cyan-300" />
              <span>Customers Google Map ({customers.length})</span>
            </button>
            {!readOnly && onTriggerOltSync && (
              <button
                type="button"
                onClick={onTriggerOltSync}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-600/90 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
                <span>{autoSyncing ? 'Syncing OLT...' : 'Refresh Live OLT'}</span>
              </button>
            )}
            {isAdminEditable ? (
              <button
                type="button"
                onClick={() => setShowNewTaskForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>নতুন কাজ তৈরি</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-semibold">
                Read-Only &amp; Search View (Edit/Delete বন্ধ)
              </span>
            )}
          </div>
        </div>

        {/* 4 Summary Tiles */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
            <div className="text-[#9E97C8] flex items-center justify-between">
              <span>Joined Field Staff</span>
              <Users className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="text-xl font-mono font-bold text-white mt-1 tabular-nums">
              {fieldHubState.staff.length}{' '}
              <span className="text-xs font-normal text-emerald-300">
                ({onlineStaffCount} Online)
              </span>
            </div>
          </div>

          <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
            <div className="text-[#9E97C8] flex items-center justify-between">
              <span>Active Field Jobs</span>
              <Send className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-xl font-mono font-bold text-amber-300 mt-1 tabular-nums">
              {taskCounts.active}
            </div>
          </div>

          <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
            <div className="text-[#9E97C8] flex items-center justify-between">
              <span>Verified Resolved</span>
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-xl font-mono font-bold text-emerald-300 mt-1 tabular-nums">
              {taskCounts.verified}
            </div>
          </div>

          <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
            <div className="text-[#9E97C8] flex items-center justify-between">
              <span>Live Faulty ONUs</span>
              <AlertTriangle className="w-4 h-4 text-rose-400" />
            </div>
            <div className="text-xl font-mono font-bold text-rose-300 mt-1 tabular-nums">
              {faultyOnusList.length}
            </div>
          </div>
        </div>

        {/* Auto Staff Phone SMS & WhatsApp Group Control Strip */}
        <div className="rounded-xl bg-[#110C2E] border border-emerald-500/35 p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center shrink-0">
                <MessageSquare className="w-4 h-4 text-emerald-300" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-white">
                  {lang === 'bn'
                    ? 'অটো স্টাফ SMS ও WhatsApp Group ডিসপ্যাচ'
                    : 'Auto Staff Phone SMS & WhatsApp Group Dispatch'}
                </div>
                <div className="text-[11px] text-cyan-200/85 truncate">
                  Group: <span className="font-mono">{whatsappGroupUrl}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded font-mono text-[10.5px] border ${
                  gatewayStatus.smsConfigured
                    ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
                    : 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                }`}
              >
                {gatewayStatus.smsConfigured
                  ? `SMS Gateway OK (${gatewayStatus.smsProvider})`
                  : 'Phone SMS Ready'}
              </span>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[10.5px] border ${
                  gatewayStatus.whatsappWebhookConfigured
                    ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
                    : 'bg-cyan-500/10 border-cyan-400/35 text-cyan-200'
                }`}
              >
                {gatewayStatus.whatsappWebhookConfigured
                  ? 'WA Group Auto-Bot OK'
                  : 'WA Group Auto-Copy Ready'}
              </span>
              <button
                type="button"
                onClick={() => setShowGatewaySetupGuide((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1D1652] hover:bg-[#29206E] border border-[#382E8A] text-[11px] text-cyan-200 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'অটো সেটআপ' : 'Auto Setup'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#221B54]">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={autoSmsEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setAutoSmsEnabled(next);
                    try {
                      localStorage.setItem('olt_field_auto_sms_v1', String(next));
                    } catch {
                      // ignore
                    }
                  }}
                  className="rounded border-emerald-400/60 bg-[#181242]"
                />
                <span className="font-medium">
                  {lang === 'bn' ? 'কাজ পাঠালেই স্টাফ ফোনে Auto SMS' : 'Auto SMS to Staff Phone'}
                </span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={autoWhatsappEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setAutoWhatsappEnabled(next);
                    try {
                      localStorage.setItem('olt_field_auto_wa_v1', String(next));
                    } catch {
                      // ignore
                    }
                  }}
                  className="rounded border-emerald-400/60 bg-[#181242]"
                />
                <span className="font-medium">
                  {lang === 'bn' ? 'Auto WhatsApp Group' : 'Auto WhatsApp Group'}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {faultyOnusList.length > 0 && (
                <button
                  type="button"
                  disabled={sendingNotifyKey === 'batch-faults'}
                  onClick={() => {
                    const targetStaff = resolveTargetStaffList(null);
                    const batchSms = buildBatchFaultSmsText(
                      faultyOnusList,
                      targetStaff[0]?.name
                    );
                    const batchWa = buildBatchFaultWhatsAppText(
                      faultyOnusList,
                      targetStaff[0]?.name
                    );
                    void triggerAutoNotifications({
                      key: 'batch-faults',
                      preferredStaffId: selectedDispatchStaffId || null,
                      smsText: batchSms,
                      whatsappText: batchWa,
                      forceSms: true,
                      forceWhatsApp: true,
                      meta: {
                        ponPortId: faultyOnusList[0]?.onu.ponPortId,
                        customerName: `${faultyOnusList.length} Faulty ONUs`,
                        priority: 'critical',
                      },
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold cursor-pointer whitespace-nowrap"
                >
                  {sendingNotifyKey === 'batch-faults' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {lang === 'bn'
                      ? `সব সমস্যা (${faultyOnusList.length}) স্টাফ SMS ও Group-এ পাঠান`
                      : `Send All (${faultyOnusList.length}) via SMS & WA Group`}
                  </span>
                </button>
              )}

              <a
                href={whatsappGroupUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#143B2E] hover:bg-[#194E3D] border border-emerald-500/45 text-emerald-200 font-semibold whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp Group খুলুন</span>
              </a>
            </div>
          </div>

          {showGatewaySetupGuide && (
            <div className="rounded-lg bg-[#0A0F29] border border-[#2C3775] p-3 space-y-2.5 text-[11px] text-slate-300">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-cyan-300">
                  {lang === 'bn'
                    ? 'WhatsApp Group লিংক এবং সার্ভার Auto-SMS গেটওয়ে কনফিগারেশন'
                    : 'WhatsApp Group Link & Server Auto-SMS Configuration'}
                </span>
                {isAdminEditable && (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupUrlInput(whatsappGroupUrl);
                      setEditingGroupUrl((v) => !v);
                    }}
                    className="text-cyan-300 hover:underline cursor-pointer"
                  >
                    {editingGroupUrl ? 'Cancel' : 'Edit Group Link'}
                  </button>
                )}
              </div>

              {isAdminEditable && editingGroupUrl && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="url"
                    value={groupUrlInput}
                    onChange={(e) => setGroupUrlInput(e.target.value)}
                    placeholder={DEFAULT_WHATSAPP_GROUP_URL}
                    className="flex-1 min-w-[220px] rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const saved = saveWhatsAppGroupUrl(groupUrlInput);
                      setWhatsappGroupUrl(saved);
                      setEditingGroupUrl(false);
                      void updateDailyReportConfig({ groupUrl: saved });
                      onNotify('WhatsApp Group লিংক সংরক্ষণ করা হয়েছে।');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                  >
                    Save Link
                  </button>
                </div>
              )}

              <div className="leading-relaxed">
                {lang === 'bn'
                  ? 'স্টাফের ফোনে ব্যাকগ্রাউন্ডে ১০০% অটো SMS এবং WhatsApp Group-এ অটো মেসেজ পাঠাতে সার্ভারের Environment Secrets-এ আপনার SMS গেটওয়ে (যেমন: BulkSMSBD / GreenWeb / Twilio) এবং WhatsApp Webhook URL যোগ করুন:'
                  : 'For fully automatic background SMS and WhatsApp Group delivery, set these server-side environment secrets:'}
              </div>
              <div className="rounded bg-[#06091A] border border-[#20295A] px-2.5 py-2 font-mono text-[10.5px] text-cyan-200 overflow-x-auto">
                SMS_PROVIDER=&quot;bulksmsbd&quot; · SMS_API_KEY=... · SMS_SENDER_ID=... · TWILIO_ACCOUNT_SID=... · WHATSAPP_WEBHOOK_URL=https://...
              </div>
              <div className="text-[10.5px] text-amber-200/90">
                {lang === 'bn'
                  ? 'সার্ভার গেটওয়ে সেট না থাকলেও প্রতিটি "ফিল্ডে পাঠান / SMS" বাটনে চাপ দিলে স্টাফের নম্বরে ফোনের SMS অ্যাপ (sms:) ও কপি-রেডি WhatsApp Group সাথে সাথে খুলে যাবে।'
                  : 'Even without server gateway keys, every dispatch prepares one-tap mobile SMS (sms:) and auto-copied WhatsApp Group sharing.'}
              </div>
            </div>
          )}

          {isAdminEditable && onUpdateOltSmsAlertConfig && (
            <div className="rounded-lg bg-[#0A0F29] border border-cyan-500/30 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-white flex items-center gap-2">
                    <Zap className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span>
                      {lang === 'bn'
                        ? 'সরাসরি OLT হার্ডওয়্যার ফল্ট ও ফাইবার কাট অটো-SMS'
                        : 'Automated OLT Hardware Fault & Fiber Cut SMS'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#A8A1D1]">
                    <span>
                      {oltSmsGatewayInfo.configured
                        ? `Gateway: ${oltSmsGatewayInfo.provider}`
                        : 'Gateway: .env SMS credentials required'}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      {lang === 'bn'
                        ? `স্টাফ প্রাপক: ${oltSmsGatewayInfo.staffRecipientCount} জন`
                        : `Recipients: ${oltSmsGatewayInfo.staffRecipientCount} staff`}
                    </span>
                    {oltSmsAlertConfig.lastSentAt && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>
                          Last SMS: {new Date(oltSmsAlertConfig.lastSentAt).toLocaleTimeString()}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={oltSmsAlertConfig.enabled}
                    disabled={oltSmsUpdating}
                    onClick={() =>
                      onUpdateOltSmsAlertConfig({ enabled: !oltSmsAlertConfig.enabled })
                    }
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap disabled:opacity-60 ${
                      oltSmsAlertConfig.enabled
                        ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white'
                        : 'bg-[#181242] hover:bg-[#231B5E] border-[#382E8A] text-slate-200'
                    }`}
                  >
                    <span>
                      {oltSmsAlertConfig.enabled
                        ? lang === 'bn'
                          ? 'অটো OLT SMS: চালু'
                          : 'Auto Alerts: ON'
                        : lang === 'bn'
                        ? 'অটো OLT SMS: বন্ধ'
                        : 'Auto Alerts: OFF'}
                    </span>
                  </button>

                  {onSendTestOltSmsAlert && (
                    <button
                      type="button"
                      disabled={oltSmsUpdating}
                      onClick={onSendTestOltSmsAlert}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D1652] hover:bg-[#29206E] border border-cyan-400/40 text-cyan-200 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'টেস্ট SMS' : 'Test SMS'}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#1C2454] text-[11px] text-slate-200">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={oltSmsAlertConfig.notifyOnFiberCut}
                    disabled={oltSmsUpdating}
                    onChange={(e) =>
                      onUpdateOltSmsAlertConfig({ notifyOnFiberCut: e.target.checked })
                    }
                    className="rounded border-cyan-400/60 bg-[#181242]"
                  />
                  <span>
                    {lang === 'bn' ? 'ফাইবার কাট / LOS অ্যালার্ট' : 'Fiber Cuts / Optical LOS'}
                  </span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={oltSmsAlertConfig.notifyOnHardwareFault}
                    disabled={oltSmsUpdating}
                    onChange={(e) =>
                      onUpdateOltSmsAlertConfig({ notifyOnHardwareFault: e.target.checked })
                    }
                    className="rounded border-cyan-400/60 bg-[#181242]"
                  />
                  <span>
                    {lang === 'bn'
                      ? 'OLT হার্ডওয়্যার ফল্ট (PSU / Fan / Temp / Port)'
                      : 'OLT Hardware Faults (PSU / Fan / Temp / Port)'}
                  </span>
                </label>
              </div>

              {oltSmsAlertConfig.recentAlerts.length > 0 && (
                <div className="pt-2 border-t border-[#1C2454] space-y-1 text-[11px] text-[#B5AFDA]">
                  {oltSmsAlertConfig.recentAlerts.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="truncate max-w-md text-slate-200">
                        {item.title}
                      </span>
                      <span className="font-mono text-[10.5px] text-cyan-300 shrink-0">
                        {item.status} · {item.sentCount}/{item.attemptedCount} ·{' '}
                        {new Date(item.triggeredAt).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {pendingFallbackDispatch && (
            <div className="rounded-lg bg-emerald-950/50 border border-emerald-400/55 p-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-0.5 min-w-0">
                <div className="font-semibold text-emerald-200">
                  {lang === 'bn'
                    ? `বার্তা প্রস্তুত (${pendingFallbackDispatch.targetLabel}) — সরাসরি পাঠাতে নিচে ট্যাপ করুন:`
                    : `Dispatch Ready (${pendingFallbackDispatch.targetLabel}):`}
                </div>
                <div className="text-[11px] text-slate-300 truncate">
                  {pendingFallbackDispatch.smsAutoSent
                    ? 'Auto SMS Sent ✓'
                    : pendingFallbackDispatch.smsPhone
                    ? `Target Phone: ${pendingFallbackDispatch.smsPhone}`
                    : 'No staff phone saved yet — opens SMS composer'}
                  {' · '}
                  {pendingFallbackDispatch.waAutoSent
                    ? 'WhatsApp Group Sent ✓'
                    : 'WhatsApp alert copied to clipboard'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!pendingFallbackDispatch.smsAutoSent && (
                  <a
                    href={pendingFallbackDispatch.smsUri}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>
                      {pendingFallbackDispatch.smsPhone
                        ? `SMS পাঠান (${pendingFallbackDispatch.smsPhone})`
                        : 'SMS অ্যাপ খুলুন'}
                    </span>
                  </a>
                )}

                {!pendingFallbackDispatch.waAutoSent && (
                  <>
                    <a
                      href={pendingFallbackDispatch.groupUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void copyFaultReportToClipboard(pendingFallbackDispatch.smsText)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp Group-এ Paste করুন</span>
                    </a>
                    <a
                      href={pendingFallbackDispatch.waDirectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#143B2E] border border-emerald-400/45 text-emerald-200 font-medium whitespace-nowrap"
                    >
                      <Send className="w-3 h-3" />
                      <span>Direct WA</span>
                    </a>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setPendingFallbackDispatch(null)}
                  aria-label="Dismiss notification bar"
                  className="p-1.5 rounded text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Live Customers Google Map inside Field Staff Hub */}
      {geoMapOpen && (
        <OnuGeographicOverlay
          onus={onus}
          customers={customers}
          fieldWorkOrders={fieldHubState.tasks}
          focusCustomerId={geoMapFocusCustomerId}
          activeLocationFilter={geoMapAreaFilter}
          onSelectLocationFilter={setGeoMapAreaFilter}
          onInspectLine={onInspectLine}
          onOpenFiberAudit={(onuId) => onOpenFiberAudit?.(onuId)}
          onUpdateCustomer={onUpdateCustomer}
          onClose={() => setGeoMapOpen(false)}
        />
      )}

      {/* Admin Staff Phone Numbers & Visual SMS Routing Matrix */}
      {isAdminEditable && onUpdateOltSmsAlertConfig && (
        <section
          id="sms-alert-staff-routing"
          className="rounded-xl bg-[#0D1426] border border-slate-800/90 p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-3">
            <div className="space-y-1 min-w-0">
              <h3 className="font-display text-sm sm:text-base font-semibold text-white flex items-center gap-2">
                <Phone className="w-4 h-4 text-sky-400 shrink-0" />
                <span>
                  {lang === 'bn'
                    ? 'ভিজ্যুয়াল SMS অ্যালার্ট রাউটিং ম্যাট্রিক্স'
                    : 'Visual SMS Alert Routing Matrix'}
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                {lang === 'bn'
                  ? 'ফাইবার কাট, পাওয়ার ফল্ট, তাপমাত্রা ও হার্ডওয়্যার অ্যালার্ম অনুযায়ী আলাদা স্টাফ মোবাইল নম্বর ম্যাপ করুন।'
                  : 'Selectively map Fiber Cut, Power Fault, Temperature, and Hardware alarms to specific subsets of staff phone numbers.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono text-sky-300 tabular-nums px-2.5 py-1 rounded-lg bg-[#0F172A] border border-slate-700/80">
                {(oltSmsAlertConfig.staffRoutes || []).filter((r) => r.enabled).length}/
                {(oltSmsAlertConfig.staffRoutes || []).length} Active Routes
              </span>
              {sessionRole === 'admin' && fieldHubState.staff.length > 0 && (
                <button
                  type="button"
                  disabled={oltSmsUpdating}
                  onClick={handleImportRosterToSmsRoutes}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-sky-500/40 text-xs font-medium text-sky-300 cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'রোস্টার থেকে আনুন' : 'Import from Roster'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Alarm Coverage Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {SMS_MATRIX_COLUMNS.map((col) => {
              const Icon = col.icon;
              const activeStaff = (oltSmsAlertConfig.staffRoutes || []).filter((r) => r.enabled);
              const routedCount = activeStaff.filter((r) =>
                getEffectiveRouteAlarmTypes(r).includes(col.id)
              ).length;
              return (
                <div
                  key={col.id}
                  className="rounded-xl bg-[#0A101F] border border-slate-800/90 px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#0F172A] border border-slate-700/80 flex items-center justify-center shrink-0">
                      <Icon className={`w-4 h-4 ${col.iconColorClass}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {lang === 'bn' ? col.labelBn : col.labelEn}
                      </div>
                      <div className="text-[10.5px] text-slate-400 truncate">
                        {lang === 'bn' ? col.descBn : col.descEn}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-bold text-white tabular-nums">
                      {routedCount}/{activeStaff.length}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {lang === 'bn' ? 'জন' : 'staff'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0A101F] border border-slate-800/90 px-3.5 py-2.5 text-xs">
            <label
              className={`inline-flex items-center gap-2 ${
                sessionRole === 'admin' ? 'cursor-pointer' : 'opacity-80'
              }`}
            >
              <input
                type="checkbox"
                checked={oltSmsAlertConfig.includeJoinedStaff}
                disabled={sessionRole !== 'admin' || oltSmsUpdating}
                onChange={(e) =>
                  onUpdateOltSmsAlertConfig({ includeJoinedStaff: e.target.checked })
                }
                className="rounded border-slate-600 bg-[#0F172A]"
              />
              <span className="text-slate-200">
                {lang === 'bn'
                  ? 'ফিল্ড স্টাফ রোস্টারে জয়েন করা সকল নম্বরেও অটো-SMS পাঠান'
                  : 'Also route automated OLT alerts to all joined Field Staff Roster numbers'}
              </span>
            </label>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {oltSmsAlertConfig.enabled ? 'Auto Alerts: ON' : 'Auto Alerts: OFF'}
            </span>
          </div>

          {sessionRole === 'admin' ? (
            <form
              onSubmit={handleAddStaffSmsRoute}
              className="rounded-xl bg-[#0A101F] border border-slate-800/90 p-3.5 space-y-3 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                <div className="lg:col-span-4">
                  <label className="block text-slate-400 mb-1">
                    {lang === 'bn' ? 'স্টাফের নাম / পদবি' : 'Staff Label'}
                  </label>
                  <input
                    type="text"
                    value={routeLabelInput}
                    onChange={(e) => setRouteLabelInput(e.target.value)}
                    placeholder={lang === 'bn' ? 'যেমন: হাসান (সপ্লাইসার)' : 'e.g. Hasan (Splicer)'}
                    maxLength={60}
                    className="w-full min-h-[40px] rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div className="lg:col-span-4">
                  <label className="block text-slate-400 mb-1">
                    {lang === 'bn' ? 'মোবাইল নম্বর' : 'Mobile Number'}
                  </label>
                  <input
                    type="tel"
                    required
                    value={routePhoneInput}
                    onChange={(e) => {
                      setRoutePhoneInput(e.target.value);
                      if (routeFormError) setRouteFormError(null);
                    }}
                    placeholder="017XXXXXXXX"
                    className="w-full min-h-[40px] rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 font-mono tabular-nums text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="block text-slate-400 mb-1">
                    {lang === 'bn' ? 'পোর্ট ফিল্টার' : 'PON Scope'}
                  </label>
                  <select
                    value={routePonInput}
                    onChange={(e) => setRoutePonInput(e.target.value)}
                    className="w-full min-h-[40px] rounded-lg bg-[#0F172A] border border-slate-700/80 px-2.5 py-2 font-mono text-white focus:outline-none focus:border-sky-400"
                  >
                    <option value="ALL">ALL PORTS</option>
                    {availablePonOptions.map((pon) => (
                      <option key={pon} value={pon}>
                        {pon}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="lg:col-span-2 flex">
                  <button
                    type="submit"
                    disabled={oltSmsUpdating}
                    className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60 transition-colors"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>{lang === 'bn' ? 'ম্যাট্রিক্সে যোগ' : 'Add to Matrix'}</span>
                  </button>
                </div>
              </div>

              {/* Initial Alarm Routing Selection */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-medium text-slate-400 mr-1">
                  {lang === 'bn' ? 'প্রাথমিক অ্যালার্ম:' : 'Initial Alarms:'}
                </span>
                {SMS_MATRIX_COLUMNS.map((col) => {
                  const Icon = col.icon;
                  const checked = routeAlarmTypesInput.includes(col.id);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => handleToggleFormAlarmType(col.id)}
                      aria-pressed={checked}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        checked
                          ? col.activeCellClass
                          : 'bg-[#0F172A] border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === 'bn' ? col.labelBn : col.labelEn}</span>
                    </button>
                  );
                })}
              </div>

              {routeFormError && (
                <div className="text-[11px] text-rose-300">{routeFormError}</div>
              )}
            </form>
          ) : (
            <div className="rounded-xl bg-[#0A101F] border border-slate-800/90 px-3 py-2 text-[11px] text-slate-400">
              {lang === 'bn'
                ? 'শুধুমাত্র অ্যাডমিন স্টাফ মোবাইল নম্বর ও SMS রাউটিং ম্যাট্রিক্স পরিবর্তন করতে পারবেন।'
                : 'Only admins can edit the SMS alarm routing matrix or manage staff phone numbers.'}
            </div>
          )}

          {/* Visual Alarm-to-Staff Routing Matrix Table */}
          {(oltSmsAlertConfig.staffRoutes || []).length === 0 ? (
            <div className="rounded-xl bg-[#0A101F] border border-dashed border-slate-700/80 p-5 text-center text-xs text-slate-400">
              {lang === 'bn'
                ? 'ম্যাট্রিক্সে এখনো কোনো স্টাফ মোবাইল নম্বর যোগ করা হয়নি। উপরের ফর্ম থেকে নম্বর যোগ করুন অথবা "রোস্টার থেকে আনুন" চাপুন।'
                : 'No staff phone numbers configured in the routing matrix yet. Add a number above or import from the Field Staff Roster.'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-800/90 bg-[#0A101F]">
              <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800/90 bg-[#0F172A]">
                    <th className="sticky left-0 z-10 bg-[#0F172A] px-3.5 py-3 font-semibold text-slate-200 min-w-[215px]">
                      <div>{lang === 'bn' ? 'স্টাফ ও মোবাইল নম্বর' : 'Staff Phone Recipient'}</div>
                      <div className="text-[10.5px] font-normal text-slate-400">
                        {lang === 'bn' ? 'অবস্থা ও নাম্বার' : 'Status & Route Toggle'}
                      </div>
                    </th>

                    {SMS_MATRIX_COLUMNS.map((col) => {
                      const Icon = col.icon;
                      const activeRoutes = (oltSmsAlertConfig.staffRoutes || []).filter(
                        (r) => r.enabled
                      );
                      const checkedCount = activeRoutes.filter((r) =>
                        getEffectiveRouteAlarmTypes(r).includes(col.id)
                      ).length;
                      const allChecked =
                        activeRoutes.length > 0 && checkedCount === activeRoutes.length;

                      return (
                        <th key={col.id} className="px-2.5 py-2.5 text-center min-w-[120px]">
                          <div className="flex flex-col items-center gap-1">
                            <div className="inline-flex items-center gap-1.5 font-semibold text-white">
                              <Icon className={`w-3.5 h-3.5 ${col.iconColorClass} shrink-0`} />
                              <span className="whitespace-nowrap">
                                {lang === 'bn' ? col.labelBn : col.labelEn}
                              </span>
                            </div>
                            {sessionRole === 'admin' && activeRoutes.length > 0 ? (
                              <button
                                type="button"
                                disabled={oltSmsUpdating}
                                onClick={() => handleBulkToggleAlarmColumn(col.id)}
                                className="text-[10px] font-mono text-sky-300 hover:text-sky-200 underline cursor-pointer disabled:opacity-60"
                              >
                                {allChecked
                                  ? lang === 'bn'
                                    ? 'সব বন্ধ'
                                    : 'Clear all'
                                  : lang === 'bn'
                                  ? 'সব চালু'
                                  : 'Select all'}
                              </button>
                            ) : (
                              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                                {checkedCount}/{activeRoutes.length}
                              </span>
                            )}
                          </div>
                        </th>
                      );
                    })}

                    <th className="px-3 py-3 text-right font-semibold text-slate-200 min-w-[155px]">
                      {lang === 'bn' ? 'PON পোর্ট ও মুছুন' : 'PON Scope & Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {oltSmsAlertConfig.staffRoutes.map((route) => {
                    const effectiveTypes = getEffectiveRouteAlarmTypes(route);
                    const routedAlarmCount = effectiveTypes.length;

                    return (
                      <tr
                        key={route.id}
                        className={`transition-colors ${
                          route.enabled ? 'hover:bg-[#0F172A]/60' : 'opacity-65'
                        }`}
                      >
                        {/* Sticky Staff Recipient Cell */}
                        <td className="sticky left-0 z-10 bg-[#0A101F] px-3.5 py-3 align-middle border-r border-slate-800/70">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={route.enabled}
                              disabled={sessionRole !== 'admin' || oltSmsUpdating}
                              onClick={() => handleToggleSmsRoute(route.id)}
                              className={`min-h-[28px] px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
                                route.enabled
                                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                                  : 'bg-[#0F172A] border-slate-700 text-slate-400'
                              }`}
                            >
                              {route.enabled ? 'ON' : 'OFF'}
                            </button>
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate max-w-[140px]">
                                {route.label}
                              </div>
                              <div className="font-mono text-[11px] text-sky-300 tabular-nums truncate">
                                {route.phone}
                              </div>
                              <div className="text-[10px] text-slate-400 tabular-nums">
                                {routedAlarmCount}/4{' '}
                                {lang === 'bn' ? 'অ্যালার্ম সক্রিয়' : 'alarms mapped'}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Matrix Alarm Checkboxes */}
                        {SMS_MATRIX_COLUMNS.map((col) => {
                          const isRouted = effectiveTypes.includes(col.id);
                          const Icon = col.icon;
                          return (
                            <td key={col.id} className="px-2 py-2.5 text-center align-middle">
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={isRouted}
                                aria-label={`Route ${col.labelEn} alerts to ${route.label}`}
                                disabled={sessionRole !== 'admin' || oltSmsUpdating}
                                onClick={() => handleToggleRouteAlarmType(route.id, col.id)}
                                className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                                  isRouted
                                    ? col.activeCellClass
                                    : 'bg-[#0D1426] border-slate-800 text-slate-500 hover:text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                {isRouted ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>{lang === 'bn' ? 'চালু' : 'Routed'}</span>
                                  </>
                                ) : (
                                  <>
                                    <Icon className="w-3.5 h-3.5 opacity-45 shrink-0" />
                                    <span>—</span>
                                  </>
                                )}
                              </button>
                            </td>
                          );
                        })}

                        {/* PON Port Filter & Delete */}
                        <td className="px-3 py-2.5 text-right align-middle">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <select
                              aria-label={`PON port scope for ${route.label}`}
                              value={route.ponPortFilter}
                              disabled={sessionRole !== 'admin' || oltSmsUpdating}
                              onChange={(e) => handleUpdateSmsRoutePon(route.id, e.target.value)}
                              className="min-h-[36px] rounded-lg bg-[#0F172A] border border-slate-700/80 px-2 py-1 font-mono text-[11px] text-sky-300 disabled:opacity-70"
                            >
                              <option value="ALL">ALL PORTS</option>
                              {availablePonOptions.map((pon) => (
                                <option key={pon} value={pon}>
                                  {pon}
                                </option>
                              ))}
                            </select>

                            {sessionRole === 'admin' && (
                              <button
                                type="button"
                                disabled={oltSmsUpdating}
                                onClick={() => handleRemoveSmsRoute(route.id)}
                                aria-label={`Remove ${route.label}`}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 cursor-pointer disabled:opacity-60"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Automated Daily OLT Health, Alarm Logs & Pending Tasks Report Generator */}
      <DailyReportGeneratorPanel
        lang={lang}
        canEditConfig={isAdminEditable}
        systemInfo={systemInfo}
        ports={ports}
        onus={onus}
        alarms={alarms}
        fiberHealthAlerts={fiberHealthAlerts}
        tasks={fieldHubState.tasks}
        recentSmsAlerts={oltSmsAlertConfig.recentAlerts}
        onNotify={onNotify}
        externalGroupUrl={whatsappGroupUrl}
        onGroupUrlSynced={(nextUrl) => setWhatsappGroupUrl(nextUrl)}
      />

      {/* Team Invite Link & Staff Roster */}
      <section className="rounded-xl bg-[#181242] border border-[#2D2468] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2A2260] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-400" />
              <span>টিম জয়েন কোড ও ফিল্ড স্টাফ তালিকা (Staff Onboarding & Live Roster)</span>
            </h3>
            <p className="text-[11px] text-[#9E97C8] mt-0.5">
              যেকোনো স্টাফকে এই লিংক বা কোড দিলে তারা লগইন স্ক্রিন থেকে "ফিল্ড স্টাফ জয়েন" ট্যাবে সরাসরি যুক্ত হতে পারবে।
            </p>
          </div>
          {isAdminEditable && (
            <button
              type="button"
              onClick={() => setShowAddStaffForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] border border-[#3E3394] text-xs font-medium text-cyan-200 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>হাতে স্টাফ যোগ করুন</span>
            </button>
          )}
        </div>

        {/* Invite Code + Copy Buttons */}
        <div className="rounded-xl bg-[#110C2E] border border-[#2B2261] p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <div className="text-[10.5px] text-[#9E97C8]">Team Join Code</div>
              <div className="flex items-center gap-2 mt-0.5">
                <code className="px-3 py-1 rounded-lg bg-[#1D1652] border border-cyan-400/40 font-mono text-base font-bold text-cyan-300 tracking-wider">
                  {fieldHubState.teamInviteCode}
                </code>
                {isAdminEditable && !editingInviteCode && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleUpdateInviteCode()}
                      className="px-2.5 py-1 rounded-lg bg-[#251E5D] hover:bg-[#342B7A] text-[11px] text-slate-200 cursor-pointer"
                    >
                      নতুন কোড
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomInviteInput(fieldHubState.teamInviteCode);
                        setEditingInviteCode(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#251E5D] hover:bg-[#342B7A] text-[11px] text-violet-200 cursor-pointer"
                    >
                      Custom Code
                    </button>
                  </>
                )}
              </div>
            </div>

            {editingInviteCode && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customInviteInput}
                  onChange={(e) => setCustomInviteInput(e.target.value.toUpperCase())}
                  placeholder="DIP-2026"
                  className="w-28 rounded-lg bg-[#181242] border border-[#3E3394] px-2.5 py-1 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => handleUpdateInviteCode(customInviteInput)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-xs font-semibold text-white cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingInviteCode(false)}
                  className="px-2 py-1 text-xs text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() =>
                handleCopyText(
                  joinUrl,
                  'স্টাফ জয়েন লিংক কপি হয়েছে! এখন WhatsApp/Messenger-এ পাঠান।'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Copy Join Link</span>
            </button>
            <button
              type="button"
              onClick={() =>
                handleCopyText(
                  `DIP BHOLA NETWORK ফিল্ড স্টাফ জয়েন:\nলিংক: ${joinUrl}\nটিম কোড: ${fieldHubState.teamInviteCode}\nলিংকে ঢুকে "ফিল্ড স্টাফ জয়েন" ট্যাবে নাম, মোবাইল ও কোড দিয়ে জয়েন করুন।`,
                  'পুরো ইনভাইট মেসেজ কপি হয়েছে!'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#332A7A] border border-[#3E3394] text-cyan-200 font-semibold cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Invite Message</span>
            </button>
          </div>
        </div>

        {/* Manual Add Staff Form */}
        {showAddStaffForm && (
          <form
            onSubmit={handleAddStaff}
            className="rounded-xl bg-[#110C2E] border border-cyan-500/35 p-3.5 grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs items-end"
          >
            <div>
              <label className="block text-[#9E97C8] mb-1">স্টাফের নাম</label>
              <input
                type="text"
                required
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                placeholder="যেমন: সাওন / হোসেন"
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#9E97C8] mb-1">মোবাইল নম্বর</label>
              <input
                type="tel"
                required
                value={newStaffPhone}
                onChange={(e) => setNewStaffPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[#9E97C8] mb-1">পদবি (Role)</label>
              <select
                value={newStaffRole}
                onChange={(e) => setNewStaffRole(e.target.value as FieldStaffRole)}
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-white"
              >
                <option value="Technician">Technician</option>
                <option value="Splicer">Splicer</option>
                <option value="Line Man">Line Man</option>
                <option value="Supervisor">Supervisor</option>
              </select>
            </div>
            <div>
              <label className="block text-[#9E97C8] mb-1">এলাকা / জোন</label>
              <input
                type="text"
                value={newStaffZone}
                onChange={(e) => setNewStaffZone(e.target.value)}
                placeholder="Bhola Sadar / Bapta"
                className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-2 text-white"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              Add Staff
            </button>
          </form>
        )}

        {/* Staff Cards Grid */}
        {fieldHubState.staff.length === 0 ? (
          <div className="rounded-lg bg-[#110C2E] border border-dashed border-[#342B75] p-4 text-center text-xs text-[#9E97C8]">
            এখনো কোনো ফিল্ড স্টাফ জয়েন করেনি। উপরের <strong>Copy Join Link</strong> শেয়ার করুন অথবা হাতে স্টাফ যোগ করুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {fieldHubState.staff.map((m) => (
              <div
                key={m.id}
                className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        m.status === 'online' ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                      }`}
                    />
                    <span className="font-semibold text-white truncate">{m.name}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#211A54] text-[10px] font-mono text-cyan-300 shrink-0">
                      {m.role}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9E97C8] truncate">
                    {m.areaZone} · Verified: <strong className="text-emerald-300">{m.verifiedCount || 0}</strong>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={sendingNotifyKey === `staff-${m.id}`}
                    onClick={() => {
                      const activeTask = fieldHubState.tasks.find(
                        (t) =>
                          t.assignedStaffId === m.id &&
                          (t.status === 'pending' || t.status === 'in-progress')
                      );
                      const msg = activeTask
                        ? buildFieldStaffSmsText({
                            title: activeTask.title,
                            customerName: activeTask.customerName,
                            customerPhone: activeTask.customerPhone,
                            address: activeTask.address,
                            ponPortId: activeTask.ponPortId,
                            issueType: activeTask.issueType,
                            assignedStaffName: m.name,
                          })
                        : `DIP BHOLA NETWORK: ${m.name}, অনুগ্রহ করে ERP Field Hub-এ সক্রিয় কাজ (${taskCounts.active}টি) চেক করুন।`;
                      void triggerAutoNotifications({
                        key: `staff-${m.id}`,
                        taskId: activeTask?.id,
                        preferredStaffId: m.id,
                        smsText: msg,
                        whatsappText: msg,
                        forceSms: true,
                        forceWhatsApp: false,
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-600/20 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-600/35 font-mono text-[11px] cursor-pointer"
                    title={`Send SMS to ${m.phone}`}
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>SMS</span>
                  </button>
                  <a
                    href={`tel:${m.phone}`}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/35 font-mono text-[11px]"
                    title={`Call ${m.phone}`}
                  >
                    <Phone className="w-3 h-3" />
                    <span>Call</span>
                  </a>
                  {isAdminEditable && (
                    <button
                      type="button"
                      onClick={() => handleRemoveStaff(m.id)}
                      title="Remove Staff"
                      className="p-1.5 rounded text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Custom New Field Work Order Form */}
      {isAdminEditable && showNewTaskForm && (
        <form
          onSubmit={handleCreateCustomTask}
          className="rounded-xl bg-[#181242] border border-violet-500/45 p-4 space-y-3 text-xs"
        >
          <div className="font-semibold text-white flex items-center justify-between">
            <span>নতুন ফিল্ড সার্ভিস / ড্রপ কেবল অর্ডার তৈরি করুন</span>
            <button
              type="button"
              onClick={() => setShowNewTaskForm(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <input
              type="text"
              required
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="কাজের শিরোনাম (যেমন: বাপ্তা মেইন লাইন স্প্লাইস)"
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
            />
            <select
              value={customIssueType}
              onChange={(e) => setCustomIssueType(e.target.value as FieldIssueType)}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
            >
              {ISSUE_TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={customPriority}
              onChange={(e) => setCustomPriority(e.target.value as 'critical' | 'high' | 'normal')}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
            >
              <option value="critical">Priority: Critical</option>
              <option value="high">Priority: High</option>
              <option value="normal">Priority: Normal</option>
            </select>
            <select
              value={customPonPort}
              onChange={(e) => setCustomPonPort(e.target.value)}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white font-mono"
            >
              {ports
                .filter((p) => p.group === 'PON')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id}
                  </option>
                ))}
            </select>
            <input
              type="text"
              value={customCustomerName}
              onChange={(e) => setCustomCustomerName(e.target.value)}
              placeholder="কাস্টমারের নাম"
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
            />
            <input
              type="tel"
              value={customCustomerPhone}
              onChange={(e) => setCustomCustomerPhone(e.target.value)}
              placeholder="কাস্টমারের মোবাইল"
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
            />
            <input
              type="text"
              value={customAddress}
              onChange={(e) => setCustomAddress(e.target.value)}
              placeholder="ঠিকানা / টিজে বক্স লোকেশন"
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
            />
            <select
              value={selectedDispatchStaffId}
              onChange={(e) => setSelectedDispatchStaffId(e.target.value)}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-cyan-200"
            >
              <option value="">Open Queue (সব স্টাফ)</option>
              {fieldHubState.staff.map((m) => (
                <option key={m.id} value={m.id}>
                  Assign: {m.name} ({m.role})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              placeholder="ফিল্ড নোট / নির্দেশনা..."
              className="flex-1 min-w-[220px] rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              Dispatch Field Job
            </button>
          </div>
        </form>
      )}

      {/* Live Fault Radar -> 1-Click Dispatch to Field */}
      {faultyOnusList.length > 0 && (
        <section className="rounded-xl bg-[#181242] border border-rose-500/35 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-rose-200 flex items-center gap-2">
                <Zap className="w-4 h-4 text-rose-400" />
                <span>লাইভ সমস্যাযুক্ত লাইন (অবিলম্বে ফিল্ড স্টাফে পাঠান)</span>
              </h3>
              <p className="text-[11px] text-[#A8A1D1]">
                OLT-তে LOS / দুর্বল Rx পাওয়ার / CRC সমস্যার লাইনগুলো স্বয়ংক্রিয়ভাবে এখানে এসেছে।
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[#9E97C8]">Assign To:</span>
              <select
                value={selectedDispatchStaffId}
                onChange={(e) => setSelectedDispatchStaffId(e.target.value)}
                className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-cyan-200"
              >
                <option value="">Open Queue (যেকোনো স্টাফ)</option>
                {fieldHubState.staff.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.status === 'online' ? 'Online' : 'Offline'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {faultyOnusList.map(({ onu, customer, issueType, priority, alreadyDispatched }) => (
              <div
                key={onu.id}
                className="rounded-lg bg-[#110C2E] border border-[#2C2468] p-3 flex flex-col justify-between gap-2.5 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-cyan-300">
                      {onu.ponPortId} · ONU {onu.onuIndex}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold ${
                        onu.status === 'LOS'
                          ? 'bg-rose-500/20 text-rose-300'
                          : onu.status === 'Dying Gasp'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-orange-500/20 text-orange-300'
                      }`}
                    >
                      {onu.status} ·{' '}
                      {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(1)} dBm` : 'LOS'}
                    </span>
                  </div>
                  <div className="font-semibold text-white truncate">
                    {customer ? `${customer.fullName} (${customer.customerCode})` : onu.name}
                  </div>
                  <div className="text-[11px] text-[#9E97C8] truncate">
                    MAC: <span className="font-mono text-slate-200">{onu.mac}</span> ·{' '}
                    {Math.round(onu.distanceKm * 1000)}m · TJ {onu.tjCount || 2}
                  </div>
                  <div className="text-[11px] text-amber-200/90 truncate">
                    {customer?.address || onu.location}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#231C55]">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onInspectLine(onu)}
                      className="text-[11px] text-cyan-300 hover:underline cursor-pointer"
                    >
                      TJ/Splitter দেখুন
                    </button>
                    <button
                      type="button"
                      disabled={sendingNotifyKey === `fault-sms-${onu.id}`}
                      onClick={() => {
                        const targetStaff = resolveTargetStaffList(null);
                        const smsText = buildFieldStaffSmsText({
                          title: `${onu.ponPortId} · ${customer?.fullName || onu.name}`,
                          customerName: customer?.fullName || onu.name,
                          customerPhone: customer?.phone || '',
                          address: customer?.address || onu.location || 'Bhola Sadar',
                          ponPortId: onu.ponPortId,
                          onu,
                          issueType,
                          assignedStaffName: targetStaff[0]?.name,
                        });
                        const waText = buildFaultOnuWhatsAppText(
                          onu,
                          customer,
                          targetStaff[0]?.name
                        );
                        void triggerAutoNotifications({
                          key: `fault-sms-${onu.id}`,
                          smsText,
                          whatsappText: waText,
                          forceSms: true,
                          forceWhatsApp: true,
                          meta: {
                            ponPortId: onu.ponPortId,
                            customerName: customer?.fullName || onu.name,
                            customerPhone: customer?.phone || '',
                            address: customer?.address || onu.location || 'Bhola Sadar',
                            priority,
                          },
                        });
                      }}
                      title="স্টাফ ফোনে SMS ও WhatsApp Group-এ পাঠান"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-400/45 text-emerald-200 text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <MessageSquare className="w-3 h-3" />
                      <span>SMS + WA</span>
                    </button>
                  </div>
                  {isAdminEditable && (alreadyDispatched ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Dispatched</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={dispatchingOnuId === onu.id}
                      onClick={() => handleDispatchFaultOnu(onu, customer, issueType, priority)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3 h-3" />
                      <span>ফিল্ডে পাঠান</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Field Work Orders List with Live Data & Post-Fix Verification */}
      <section className="rounded-xl bg-[#181242] border border-[#2D2468] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'active', label: `Active (${taskCounts.active})` },
                ...(currentStaffId || sessionRole === 'staff'
                  ? [{ id: 'mine' as const, label: `My Jobs (${taskCounts.mine})` }]
                  : []),
                { id: 'verified', label: `Verified Resolved (${taskCounts.verified})` },
                { id: 'failed', label: `Need Recheck (${taskCounts.failed})` },
                { id: 'all', label: `All (${taskCounts.all})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTaskFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                  taskFilter === tab.id
                    ? 'bg-cyan-600 text-white'
                    : 'bg-[#110C2E] text-[#A8A1D1] hover:text-white border border-[#2C2468]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#8B83B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম, মোবাইল, MAC, PON খুঁজুন..."
              className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#7870A6]"
            />
          </div>
        </div>

        {filteredTasks.length === 0 ? (
          <div className="rounded-xl bg-[#110C2E] border border-dashed border-[#342B75] p-8 text-center text-xs text-[#9E97C8] space-y-1">
            <div className="text-sm font-semibold text-white">এই ক্যাটাগরিতে কোনো ফিল্ড কাজ নেই</div>
            <div>উপরের সমস্যাযুক্ত লাইন থেকে "ফিল্ডে পাঠান" বা "নতুন কাজ তৈরি" বাটন ব্যবহার করুন।</div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredTasks.map((task) => {
              const liveOnu = findLiveOnuForTask(task);
              const matchedCustomer =
                (task.customerId ? customerById.get(task.customerId) : undefined) ||
                (task.onuId ? customerByOnuId.get(task.onuId) : undefined) ||
                (liveOnu ? customerByOnuId.get(liveOnu.id) : undefined) ||
                (task.customerCode
                  ? customerByCode.get(task.customerCode.trim().toLowerCase())
                  : undefined);
              const livePort = task.ponPortId ? portById.get(task.ponPortId) : undefined;
              const liveSnap = buildSnapshotFromOnu(liveOnu, 'live-cache');
              const ponTh = getEffectivePonThreshold(thresholds, task.ponPortId || 'PON1');
              const notesVal =
                notesDraft[task.id] !== undefined ? notesDraft[task.id] : task.fieldNotes || '';
              const actionVal =
                actionDraft[task.id] !== undefined
                  ? actionDraft[task.id]
                  : task.repairAction || REPAIR_ACTION_OPTIONS[0];
              const isExpandedOptical = expandedOpticalTaskId === task.id;
              const opticalAnalysis =
                isExpandedOptical && liveOnu
                  ? analyzeLineOpticalPath(liveOnu, livePort, {
                      tjCount: task.tjCount,
                      splitterRatio: task.splitterRatio,
                    })
                  : null;

              const statusBadgeCls =
                task.status === 'verified-resolved'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45'
                  : task.status === 'verification-failed'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-400/45'
                  : task.status === 'in-progress'
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/45'
                  : 'bg-amber-500/20 text-amber-300 border-amber-400/45';

              return (
                <article
                  key={task.id}
                  className="rounded-xl bg-[#110C2E] border border-[#2F266D] p-4 space-y-3.5"
                >
                  {/* Top Title Row */}
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#251E58] pb-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className={`px-2 py-0.5 rounded border font-mono font-semibold ${statusBadgeCls}`}>
                          {task.status}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-mono font-semibold uppercase ${
                            task.priority === 'critical'
                              ? 'bg-rose-500/20 text-rose-300'
                              : task.priority === 'high'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-slate-600/30 text-slate-300'
                          }`}
                        >
                          {task.priority}
                        </span>
                        {task.ponPortId && (
                          <span className="font-mono text-cyan-300 font-semibold">
                            {task.ponPortId} {task.oltHost ? `(${task.oltHost})` : ''}
                          </span>
                        )}
                        <span className="text-[#9E97C8] font-mono">
                          {new Date(task.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <h4 className="text-sm sm:text-base font-bold text-white">{task.title}</h4>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        disabled={checkingInTaskId === task.id}
                        onClick={() => handleCheckInTask(task)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer disabled:opacity-60 transition-colors ${
                          task.checkIn
                            ? 'bg-emerald-600/20 hover:bg-emerald-600/35 border-emerald-400/50 text-emerald-200'
                            : 'bg-indigo-600 hover:bg-indigo-500 border-indigo-400/60 text-white shadow-sm'
                        }`}
                        title="Capture current GPS latitude & longitude at customer site"
                      >
                        {checkingInTaskId === task.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Navigation className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {checkingInTaskId === task.id
                            ? lang === 'bn'
                              ? 'লোকেশন নিচ্ছে...'
                              : 'Locating...'
                            : task.checkIn
                            ? lang === 'bn'
                              ? 'Check-in আপডেট'
                              : 'Re-Check-in'
                            : lang === 'bn'
                            ? 'Check-in'
                            : 'Check-in'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={sendingNotifyKey === `task-notify-${task.id}`}
                        onClick={() => {
                          const targetStaff = resolveTargetStaffList(task.assignedStaffId || null);
                          const smsText = buildFieldStaffSmsText({
                            title: task.title,
                            customerName: task.customerName,
                            customerPhone: task.customerPhone,
                            address: task.address,
                            ponPortId: task.ponPortId,
                            onu: liveOnu,
                            issueType: task.issueType,
                            assignedStaffName: task.assignedStaffName || targetStaff[0]?.name,
                          });
                          const waText = buildTaskWhatsAppText(task, liveOnu, matchedCustomer);
                          void triggerAutoNotifications({
                            key: `task-notify-${task.id}`,
                            taskId: task.id,
                            preferredStaffId: task.assignedStaffId || null,
                            smsText,
                            whatsappText: waText,
                            forceSms: true,
                            forceWhatsApp: true,
                            meta: {
                              ponPortId: task.ponPortId,
                              customerName: task.customerName,
                              customerPhone: task.customerPhone,
                              address: task.address,
                              priority: task.priority,
                            },
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold cursor-pointer whitespace-nowrap"
                        title="স্টাফ ফোনে SMS এবং WhatsApp Group-এ পাঠান"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>SMS + Group</span>
                      </button>
                      {task.customerPhone && (
                        <a
                          href={`tel:${task.customerPhone}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-400/45 text-emerald-200 hover:bg-emerald-600/40 font-mono"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{task.customerPhone}</span>
                        </a>
                      )}
                      {matchedCustomer && (
                        <button
                          type="button"
                          onClick={() => openCustomerOnFieldMap(matchedCustomer.id)}
                          title="Locate this customer & live signal on Google Map"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/45 text-sky-200 cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Customer Map</span>
                        </button>
                      )}
                      {liveOnu && (
                        <button
                          type="button"
                          onClick={() => onInspectLine(liveOnu)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#211A54] hover:bg-[#2E2573] border border-[#3D338A] text-cyan-200 cursor-pointer"
                        >
                          <Activity className="w-3.5 h-3.5" />
                          <span>Full Fiber Inspector</span>
                        </button>
                      )}
                      {isAdminEditable && (
                        <button
                          type="button"
                          onClick={() => handleDeleteTask(task.id)}
                          title="Delete Task"
                          className="p-1.5 rounded-lg text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  {(task.lastSmsSentAt || task.lastWhatsappSentAt) && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      {task.lastSmsSentAt && (
                        <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-cyan-200">
                          SMS Sent: {task.lastSmsTarget} · {new Date(task.lastSmsSentAt).toLocaleTimeString()}
                        </span>
                      )}
                      {task.lastWhatsappSentAt && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
                          WA Group Sent · {new Date(task.lastWhatsappSentAt).toLocaleTimeString()}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Customer & Fiber Live Info Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="rounded-lg bg-[#17113D] border border-[#29215E] p-2.5">
                      <div className="text-[10.5px] text-[#9E97C8]">Customer & Address</div>
                      <div className="font-semibold text-white truncate mt-0.5">
                        {task.customerName || task.onuName || 'Subscriber'}
                      </div>
                      <div className="text-[11px] text-amber-200/90 flex items-center gap-1 truncate mt-0.5">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span>{task.address}</span>
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#17113D] border border-[#29215E] p-2.5">
                      <div className="text-[10.5px] text-[#9E97C8]">ONU Hardware & Fiber</div>
                      <div className="font-mono text-cyan-300 truncate mt-0.5">
                        MAC: {task.onuMac || liveOnu?.mac || 'N/A'}
                      </div>
                      <div className="text-[11px] text-[#C4BEE8] flex items-center gap-2 mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Ruler className="w-3 h-3" />
                          {(liveOnu ? Math.round(liveOnu.distanceKm * 1000) : task.beforeSnapshot?.distanceMeters) || 0}m
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <GitBranch className="w-3 h-3 text-violet-300" />
                          TJ {task.tjCount} · {task.splitterRatio}
                        </span>
                      </div>
                    </div>

                    {/* Before Work Baseline */}
                    <div className="rounded-lg bg-[#17113D] border border-[#29215E] p-2.5">
                      <div className="text-[10.5px] text-[#9E97C8]">কাজের আগের অবস্থা (Before)</div>
                      <div className="font-mono font-semibold text-rose-300 mt-0.5">
                        {task.beforeSnapshot?.status || 'Unknown'} ·{' '}
                        {task.beforeSnapshot?.rxPowerDbm !== null &&
                        task.beforeSnapshot?.rxPowerDbm !== undefined
                          ? `${task.beforeSnapshot.rxPowerDbm.toFixed(2)} dBm`
                          : 'LOS'}
                      </div>
                      <div className="text-[11px] font-mono text-[#9E97C8] mt-0.5">
                        {task.beforeSnapshot?.downMbps ?? 0}M ↓ / {task.beforeSnapshot?.upMbps ?? 0}M ↑ ·{' '}
                        {task.beforeSnapshot?.crcErrors ?? 0} CRC
                      </div>
                    </div>

                    {/* Live Telemetry Right Now */}
                    <div
                      className={`rounded-lg border p-2.5 ${
                        liveOnu &&
                        liveSnap.status === 'Online' &&
                        liveSnap.rxPowerDbm !== null &&
                        liveSnap.rxPowerDbm >= ponTh.minRxDbm
                          ? 'bg-emerald-500/10 border-emerald-500/45'
                          : 'bg-[#17113D] border-cyan-500/35'
                      }`}
                    >
                      <div className="text-[10.5px] text-cyan-300 flex items-center gap-1">
                        <Radio className="w-3 h-3 animate-pulse" />
                        <span>লাইভ তথ্য (Live Now)</span>
                      </div>
                      {liveOnu ? (
                        <>
                          <div
                            className={`font-mono font-bold mt-0.5 ${
                              liveSnap.status === 'Online' &&
                              liveSnap.rxPowerDbm !== null &&
                              liveSnap.rxPowerDbm >= ponTh.minRxDbm
                                ? 'text-emerald-300'
                                : 'text-amber-300'
                            }`}
                          >
                            {liveSnap.status} ·{' '}
                            {liveSnap.rxPowerDbm !== null
                              ? `${liveSnap.rxPowerDbm.toFixed(2)} dBm`
                              : 'LOS'}
                          </div>
                          <div className="text-[11px] font-mono text-slate-200 mt-0.5">
                            {liveSnap.downMbps}M ↓ / {liveSnap.upMbps}M ↑ ·{' '}
                            {liveSnap.pingMs !== null ? `${liveSnap.pingMs}ms` : 'Timeout'}
                          </div>
                        </>
                      ) : (
                        <div className="text-[11px] text-[#9E97C8] mt-1">
                          লাইভ OLT ডেটায় ONU ম্যাচ খুঁজছে...
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Site GPS Check-in Details & Arrival Error Banner */}
                  {checkInErrorByTask[task.id] && (
                    <div className="rounded-lg bg-rose-500/10 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>{checkInErrorByTask[task.id]}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setCheckInErrorByTask((prev) => {
                            const copy = { ...prev };
                            delete copy[task.id];
                            return copy;
                          })
                        }
                        className="text-[11px] text-rose-300 hover:text-white cursor-pointer shrink-0"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {task.checkIn && (
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/35 px-3 py-2.5 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                            <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                            <span>
                              {lang === 'bn' ? 'সাইট GPS চেক-ইন সম্পন্ন' : 'Site GPS Check-in Logged'}
                            </span>
                          </span>
                          <code className="px-2 py-0.5 rounded bg-[#0D0926] border border-emerald-500/35 font-mono text-[11px] text-cyan-200 tabular-nums">
                            {task.checkIn.latitude.toFixed(6)}, {task.checkIn.longitude.toFixed(6)}
                          </code>
                          {task.checkIn.accuracyMeters !== null && task.checkIn.accuracyMeters !== undefined && (
                            <span className="font-mono text-[11px] text-emerald-200/90">
                              ±{task.checkIn.accuracyMeters}m
                            </span>
                          )}
                          <span className="text-[11px] text-[#C4BEE8]">
                            by <strong className="text-white">{task.checkIn.checkedInBy}</strong> ·{' '}
                            {new Date(task.checkIn.checkedInAt).toLocaleString()}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(
                                `${task.checkIn!.latitude.toFixed(6)}, ${task.checkIn!.longitude.toFixed(6)}`,
                                'GPS কোঅর্ডিনেট কপি হয়েছে!'
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181242] hover:bg-[#231C5A] border border-[#362C7A] text-[11px] text-cyan-200 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copy GPS</span>
                          </button>
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                              `${task.checkIn.latitude},${task.checkIn.longitude}`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/45 text-[11px] font-medium text-emerald-200"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Google Maps</span>
                          </a>
                          {(task.checkInLogs?.length || 0) > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedCheckInHistoryTaskId(
                                  expandedCheckInHistoryTaskId === task.id ? null : task.id
                                )
                              }
                              className="px-2 py-1 rounded bg-[#181242] hover:bg-[#231C5A] border border-[#362C7A] text-[11px] text-[#C4BEE8] cursor-pointer"
                            >
                              {expandedCheckInHistoryTaskId === task.id
                                ? 'Hide Logs'
                                : `History (${task.checkInLogs!.length})`}
                            </button>
                          )}
                        </div>
                      </div>

                      {expandedCheckInHistoryTaskId === task.id &&
                        task.checkInLogs &&
                        task.checkInLogs.length > 1 && (
                          <div className="pt-2 border-t border-emerald-500/20 space-y-1">
                            {task.checkInLogs.map((log, idx) => (
                              <div
                                key={`${log.checkedInAt}-${idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#C4BEE8] bg-[#0D0926]/70 rounded px-2.5 py-1"
                              >
                                <span>
                                  #{task.checkInLogs!.length - idx} · {log.checkedInBy} ·{' '}
                                  {log.latitude.toFixed(6)}, {log.longitude.toFixed(6)}
                                  {log.accuracyMeters !== null && log.accuracyMeters !== undefined
                                    ? ` (±${log.accuracyMeters}m)`
                                    : ''}
                                </span>
                                <span className="text-[#9E97C8]">
                                  {new Date(log.checkedInAt).toLocaleString()}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                    </div>
                  )}

                  {/* Expandable Live TJ Cascade Summary for Field Splicers */}
                  {liveOnu && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedOpticalTaskId(isExpandedOptical ? null : task.id)
                        }
                        className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
                      >
                        {isExpandedOptical
                          ? '▲ TJ ও অপটিক্যাল পাওয়ার বিশ্লেষণ লুকান'
                          : `▼ ফিল্ডে কাজের জন্য লাইভ TJ (${task.tjCount}টি) ও স্প্লিটার (${task.splitterRatio}) হিসাব দেখুন`}
                      </button>

                      {isExpandedOptical && opticalAnalysis && (
                        <div className="mt-2 rounded-lg bg-[#0D0926] border border-[#2C2468] p-3 space-y-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-3 font-mono text-cyan-200">
                            <span>OLT Tx: +{opticalAnalysis.oltTxDbm} dBm</span>
                            <span>
                              Expected Rx:{' '}
                              {opticalAnalysis.tjBoxes[opticalAnalysis.tjBoxes.length - 1]?.outPowerDbm ??
                                '--'}{' '}
                              dBm
                            </span>
                            <span>
                              Actual Rx:{' '}
                              {opticalAnalysis.onuRxDbm !== null
                                ? `${opticalAnalysis.onuRxDbm} dBm`
                                : 'LOS'}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {opticalAnalysis.tjBoxes.map((tj) => (
                              <div
                                key={tj.id}
                                className="rounded bg-[#16103B] border border-[#2B2261] px-2.5 py-1.5"
                              >
                                <div className="flex justify-between font-semibold text-white">
                                  <span>{tj.name}</span>
                                  <span
                                    className={
                                      tj.status === 'OK' ? 'text-emerald-300' : 'text-rose-300'
                                    }
                                  >
                                    {tj.status}
                                  </span>
                                </div>
                                <div className="font-mono text-[#B8B2DC]">
                                  In: {tj.inPowerDbm} → Out: {tj.outPowerDbm} dBm (Loss -{tj.lossDb})
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Field Assignment, Repair Notes & Post-Fix Live Verification Controls (Admin Only) */}
                  {isAdminEditable && (
                    <div className="rounded-lg bg-[#16103B] border border-[#2A2260] p-3 space-y-2.5 text-xs">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                            দায়িত্বপ্রাপ্ত স্টাফ (Assigned Technician)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <select
                              value={task.assignedStaffId || ''}
                              onChange={(e) => {
                                const picked = fieldHubState.staff.find((s) => s.id === e.target.value);
                                void handlePatchTask(
                                  task.id,
                                  {
                                    assignedStaffId: picked?.id || null,
                                    assignedStaffName: picked?.name || '',
                                    status:
                                      task.status === 'pending' && picked ? 'in-progress' : task.status,
                                    startedAt:
                                      !task.startedAt && picked
                                        ? new Date().toISOString()
                                        : task.startedAt,
                                  },
                                  picked ? `${picked.name}-কে দায়িত্ব দেওয়া হয়েছে।` : 'অ্যাসাইনমেন্ট খোলা হয়েছে।'
                                ).then(() => {
                                  if (picked && (autoSmsEnabled || autoWhatsappEnabled)) {
                                    const smsText = buildFieldStaffSmsText({
                                      title: task.title,
                                      customerName: task.customerName,
                                      customerPhone: task.customerPhone,
                                      address: task.address,
                                      ponPortId: task.ponPortId,
                                      onu: liveOnu,
                                      issueType: task.issueType,
                                      assignedStaffName: picked.name,
                                    });
                                    const waText = buildTaskWhatsAppText(
                                      { ...task, assignedStaffId: picked.id, assignedStaffName: picked.name },
                                      liveOnu,
                                      matchedCustomer
                                    );
                                    void triggerAutoNotifications({
                                      key: `assign-${task.id}`,
                                      taskId: task.id,
                                      preferredStaffId: picked.id,
                                      smsText,
                                      whatsappText: waText,
                                      meta: {
                                        ponPortId: task.ponPortId,
                                        customerName: task.customerName,
                                        customerPhone: task.customerPhone,
                                        address: task.address,
                                        priority: task.priority,
                                      },
                                    });
                                  }
                                });
                              }}
                              className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white"
                            >
                              <option value="">Open Queue (Unassigned)</option>
                              {fieldHubState.staff.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({m.role})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                            কী সমাধান করা হয়েছে (Repair Action)
                          </label>
                          <select
                            value={actionVal}
                            onChange={(e) =>
                              setActionDraft((prev) => ({ ...prev, [task.id]: e.target.value }))
                            }
                            className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white"
                          >
                            {REPAIR_ACTION_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                            ফিল্ড নোট (নোট ও কারণ লিখুন)
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={notesVal}
                              onChange={(e) =>
                                setNotesDraft((prev) => ({ ...prev, [task.id]: e.target.value }))
                              }
                              placeholder="টিজে পয়েন্ট বা সমস্যার বিবরণ..."
                              className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handlePatchTask(
                                  task.id,
                                  {
                                    fieldNotes: notesVal,
                                    repairAction: actionVal,
                                  },
                                  'ফিল্ড নোট সংরক্ষণ করা হয়েছে।'
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] border border-[#3E3394] text-cyan-200 font-semibold cursor-pointer shrink-0"
                            >
                              Save Note
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* End-of-Work Live Verifier Action Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#251E58]">
                        <div className="text-[11px] text-[#A8A1D1]">
                          কাজ শেষ হলে নিচের বাটনে চাপ দিন — লাইভ OLT সিগন্যাল ও স্ট্যাটাস চেক করে প্রমাণ করবে সমস্যা সমাধান হয়েছে কিনা।
                        </div>
                        <button
                          type="button"
                          disabled={verifyingTaskId === task.id}
                          onClick={() => handleVerifyTaskResolution(task)}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 disabled:opacity-60 text-xs font-bold text-white shadow-lg cursor-pointer"
                        >
                          <ClipboardCheck
                            className={`w-4 h-4 ${verifyingTaskId === task.id ? 'animate-spin' : ''}`}
                          />
                          <span>
                            {verifyingTaskId === task.id
                              ? 'লাইভ OLT যাচাই চলছে...'
                              : 'কাজ শেষে লাইভ যাচাই করুন (Verify Fix Now)'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Verification Result Card */}
                  {task.verification && (
                    <div
                      className={`rounded-xl border p-3.5 space-y-2.5 ${
                        task.verification.overallPassed
                          ? 'bg-emerald-500/10 border-emerald-500/45'
                          : task.verification.verdict === 'partial-weak'
                          ? 'bg-amber-500/10 border-amber-500/45'
                          : 'bg-rose-500/10 border-rose-500/45'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 font-bold">
                          {task.verification.overallPassed ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : task.verification.verdict === 'partial-weak' ? (
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          )}
                          <span className="text-white">{task.verification.summaryBn}</span>
                        </div>
                        <span className="font-mono text-[10.5px] text-[#C4BEE8]">
                          Verified by {task.verification.verifiedBy} ·{' '}
                          {new Date(task.verification.verifiedAt).toLocaleTimeString()}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                        {task.verification.checks.map((chk) => (
                          <div
                            key={chk.id}
                            className="rounded-lg bg-[#0D0926]/80 border border-[#2B2261] p-2.5 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-1 font-semibold">
                              <span className="text-slate-200">{chk.label}</span>
                              <span
                                className={`font-mono uppercase text-[10px] px-1.5 py-0.5 rounded ${
                                  chk.severity === 'pass'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : chk.severity === 'warn'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-rose-500/20 text-rose-300'
                                }`}
                              >
                                {chk.severity}
                              </span>
                            </div>
                            <div className="font-mono text-[#9E97C8]">
                              Before: <span className="text-slate-300">{chk.beforeValue}</span>
                            </div>
                            <div className="font-mono text-cyan-300">
                              After: <span className="font-bold text-white">{chk.afterValue}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
