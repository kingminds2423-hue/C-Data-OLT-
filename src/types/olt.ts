export type NavTab =
  | 'my-dashboard'
  | 'overview'
  | 'bandwidth'
  | 'sfp-telemetry'
  | 'home-systems'
  | 'customers'
  | 'mac-matching'
  | 'deployment'
  | 'cable-auditor'
  | 'onu'
  | 'configuration'
  | 'statistics'
  | 'maintenance'
  | 'field-staff'
  | 'power-loss-portal'
  | 'ai-intelligence'
  | 'live-olt';

export interface PonPortThreshold {
  minRxDbm: number;
  maxRxDbm: number;
  maxMbps: number;
}

export interface PonThresholdConfig {
  defaultMinRxDbm: number;
  defaultMaxRxDbm: number;
  defaultMaxMbps: number;
  perPon: Record<string, Partial<PonPortThreshold>>;
}

export interface PonBandwidthPoint {
  downMbps: number;
  upMbps: number;
  totalMbps: number;
}

export interface SfpOpticalTempSnapshot {
  txPowerDbm: number | null;
  rxPowerDbm: number | null;
  temperatureC: number | null;
  downMbps?: number;
  upMbps?: number;
  totalMbps?: number;
}

export interface PonBandwidthSample {
  time: string;
  timestampMs?: number;
  perPon: Record<string, PonBandwidthPoint>;
  perSfp?: Record<string, SfpOpticalTempSnapshot>;
  perVlan?: Record<number, PonBandwidthPoint>;
}

export interface AutoSyncConfig {
  enabled: boolean;
  fixedPermanent?: boolean;
  intervalSec: number;
  oltUrl: string;
  oltUsername: string;
  oltPassword: string;
  secondaryOltUrl?: string;
  secondaryOltUsername?: string;
  secondaryOltPassword?: string;
  billingUrl: string;
  billingUsername: string;
  billingPassword: string;
  lastSyncedAt?: string;
  lastError?: string;
  lastOltStatus?: 'ok' | 'blocked' | 'auth-error' | 'idle';
  lastSecondaryOltStatus?: 'ok' | 'blocked' | 'auth-error' | 'idle';
  lastBillingStatus?: 'ok' | '2fa' | 'auth-error' | 'idle';
  lastOltMessage?: string;
  lastSecondaryOltMessage?: string;
  lastBillingMessage?: string;
}

export type PortStatus = 'Up' | 'Down' | 'Shutdown' | 'Unavailable';
export type PortMedia = 'Fiber' | 'Copper';
export type PortGroup = 'PON' | 'GE_COPPER' | 'GE_SFP' | 'XGE' | 'MGMT' | 'CONSOLE';
export type FiberCableCoreCount = 2 | 4 | 6 | 8 | 12 | 24;

export interface SfpModuleInventory {
  serialNumber: string;
  model: string;
  vendor: string;
  partNumber?: string;
  formFactor?: string;
  wavelengthNm?: string;
  lastCalibrationDate: string;
  calibrationStatus?: 'Verified' | 'Factory DDM' | 'Due Soon';
}

export interface OltPort {
  id: string;
  label: string;
  slotPort: string;
  group: PortGroup;
  media: PortMedia;
  status: PortStatus;
  adminEnabled: boolean;
  speed: string;
  duplex: 'Full' | 'Half' | 'Auto';
  pvid: number;
  description: string;
  /** Custom user-assigned alias label saved in hardware port storage */
  alias?: string;
  txPowerDbm: number | null;
  rxPowerDbm: number | null;
  temperatureC: number | null;
  voltageV: number | null;
  biasMa: number | null;
  rxMbps: number;
  txMbps: number;
  packetsRx: number;
  packetsTx: number;
  crcErrors: number;
  dropErrors: number;
  /** Measured trunk/uplink fiber cable length in meters for installation verification */
  measuredCableLengthMeters?: number | null;
  /** Optional Fiber Sector grouping label (e.g. North, South, East, West) */
  fiberSector?: string;
  /** Physical optical cable core count leaving this OLT PON port (default: 4 cores) */
  cableCoreCount?: FiberCableCoreCount;
  /** Transceiver hardware inventory (S/N, model, vendor, calibration date) */
  sfpInventory?: SfpModuleInventory;
}

export type OnuStatus = 'Online' | 'Offline' | 'Dying Gasp' | 'LOS';

export interface OnuLanPort {
  port: number;
  link: 'Up' | 'Down';
  speed: string;
}

export interface FiberCoreHop {
  id: string;
  segmentLabel: string;
  fromLocation: string;
  tjBoxName: string;
  cableSpec: string;
  fromCoreNumber: number;
  toCoreNumber: number;
  distanceMeters?: number;
  note?: string;
}

export type FiberSplitterRatio = '1:2' | '1:4' | '1:8' | '1:16' | '1:32' | '1:64';

export interface FiberSplitterUnit {
  id: string;
  name: string;
  ponPortId: string;
  ratio: FiberSplitterRatio;
  capacity: number;
  tgBoxName: string;
  locationArea: string;
  inputSource?: string;
  feederLossDb?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OnuFiberRouteConfig {
  cableCoreCount?: FiberCableCoreCount;
  cableType?: string;
  feederArea?: string;
  primaryTjName?: string;
  splitterId?: string;
  splitterName?: string;
  splitterCoreNumber?: number;
  tubeColorNumber?: number;
  hops?: FiberCoreHop[];
  updatedAt?: string;
}

export interface OnuDevice {
  id: string;
  ponPortId: string;
  onuIndex: number;
  name: string;
  model: string;
  mac: string;
  /** Downstream Router / Client MAC addresses learned behind this ONU via OLT FDB */
  clientMacs?: string[];
  sn: string;
  ip: string;
  status: OnuStatus;
  active: boolean;
  hasAlarm: boolean;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  oltRxPowerDbm: number | null;
  distanceKm: number;
  uptime: string;
  temperatureC: number | null;
  vlanId: number;
  lineProfile: string;
  downLimitMbps: number;
  upLimitMbps: number;
  /** Live download throughput toward subscriber (Mbps) */
  rxMbps: number;
  /** Live upload throughput from subscriber (Mbps) */
  txMbps: number;
  /** Whether live user/PPPoE traffic is actively passing through the link */
  trafficActive: boolean;
  /** Packet loss percentage across OLT <-> ONU path */
  packetLossPct: number;
  /** Optical CRC / FEC errors on PON link */
  crcErrors: number;
  /** Optical splitter ratio serving this ONU */
  splitterRatio: string;
  /** Number of TJ / fusion splice joints on the fiber run */
  tjCount: number;
  lanPorts: OnuLanPort[];
  lastSeen: string;
  location: string;
  /** PON optical technology detected from OLT (e.g. 'EPON' | 'XPON' | 'GPON') */
  ponTechnology?: string;
  /** Offline reason reported by OLT (e.g. 'dying-gasp', 'los', 'power-off') */
  offlineReason?: string;
  /** ONU SFP/optical supply voltage (V) */
  voltageV?: number | null;
  /** ONU laser bias current (mA) */
  biasMa?: number | null;
  /** Last online timestamp from OLT registration info */
  lastOnlineTime?: string;
  /** Last offline timestamp from OLT registration info */
  lastOfflineTime?: string;
  /** Optional customer billing / router / portal web link */
  customerWebUrl?: string;
  /** Custom optical cable, TJ chain, color core, and core-to-core routing map */
  fiberRoute?: OnuFiberRouteConfig;
  /** Source OLT IP/host when managing multiple OLTs (e.g. 103.158.206.4:6560 or 103.148.72.28) */
  oltHost?: string;
  /** Friendly OLT chassis label */
  oltLabel?: string;
}

export interface DiscoveredOnu {
  id: string;
  ponPortId: string;
  mac: string;
  sn: string;
  model: string;
  distanceKm: number;
  rxPowerDbm: number;
  discoveredAt: string;
  oltIp?: string;
  onuIndex?: string | null;
  oltStatus?: string;
  source?: 'snmp-auto' | 'snmp-manual' | 'manual' | 'test-probe';
  firstSeenAt?: string;
  lastSeenAt?: string;
}

export interface SnmpScannerOids {
  onuMac: string;
  onuStatus: string;
  onuRxPower: string;
  unauthMac?: string;
}

export interface SnmpScannerConfig {
  enabled: boolean;
  oltIp: string;
  snmpPort: number;
  snmpCommunity?: string;
  hasCommunityConfigured?: boolean;
  intervalSec: number;
  oids: SnmpScannerOids;
}

export interface SnmpScannerStatus {
  enabled: boolean;
  isScanning: boolean;
  oltIp: string;
  snmpPort: number;
  intervalSec: number;
  hasCommunityConfigured: boolean;
  oids: SnmpScannerOids;
  lastScanAt: string | null;
  lastScanDurationMs: number | null;
  lastReachable: boolean;
  lastError: string | null;
  totalPolledMacs: number;
  lastNewFoundCount: number;
  scanCount: number;
  pendingCount: number;
  dismissedCount: number;
}

export type AlarmLevel = 'Critical' | 'Major' | 'Minor' | 'Warning';

export interface AlarmEntry {
  id: string;
  level: AlarmLevel;
  name: string;
  deviceType: 'ONU' | 'OLT' | 'FAN' | 'PSU';
  source: string;
  time: string;
  acknowledged: boolean;
  details: string;
}

export interface VlanEntry {
  id: number;
  name: string;
  type: 'System' | 'Service' | 'Management' | 'Multicast';
  taggedPorts: string[];
  untaggedPorts: string[];
  description: string;
}

export interface TrafficPoint {
  time: string;
  txMbps: number;
  rxMbps: number;
}

export interface AlarmTrendPoint {
  date: string;
  critical: number;
  major: number;
  minor: number;
  warning: number;
}

export interface DbaProfile {
  id: number;
  name: string;
  type: 'Type 1 (Fixed)' | 'Type 2 (Assured)' | 'Type 3 (Non-Assured)' | 'Type 4 (Max)' | 'Type 5 (Hybrid)';
  fixedKbps: number;
  assuredKbps: number;
  maxKbps: number;
}

export interface SyslogEntry {
  id: string;
  timestamp: string;
  severity: 'INFO' | 'NOTICE' | 'WARNING' | 'ERROR';
  module: string;
  message: string;
}

export interface OltSystemInfo {
  model: string;
  hostname: string;
  mgmtIp: string;
  mac: string;
  outbandMac: string;
  serialNumber: string;
  hardwareVersion: string;
  firmwareVersion: string;
  uptimeSeconds: number;
  cpuPercent: number;
  memoryPercent: number;
  memoryTotalMb: number;
  memoryFreeMb: number;
  temperatureC: number;
  powerCount: number;
  powerState: 'Work' | 'Fault';
  fanCount: number;
  fanState: 'Work' | 'Fault';
  fanRpm: number[];
  psuVoltages: number[];
  batteryVoltageV?: number | null;
  upsVoltageV?: number | null;
  batteryChargePct?: number | null;
  batteryState?: 'Charging' | 'Float' | 'On Battery' | 'Low' | 'Fault' | 'Standby' | 'Unavailable';
  upsInputState?: 'AC Normal' | 'Battery Backup' | 'Bypass' | 'Unavailable';
}

export interface HardwareHealthSnapshot {
  id: string;
  capturedAt: string;
  targetType: 'OLT Chassis' | 'TJ Box' | 'ONU / Drop';
  targetId: string;
  targetLabel: string;
  onuMac?: string;
  ponPortId?: string;
  imageDataUrl: string;
  note: string;
  healthStatus: 'Optimal' | 'Warning' | 'Critical';
  auditData: {
    oltModel: string;
    oltSerial: string;
    cpuPercent: number;
    memoryPercent: number;
    temperatureC: number;
    rxPowerDbm?: number | null;
    txPowerDbm?: number | null;
    cableLengthMeters?: number;
    splitterRatio?: string;
    tjCount?: number;
    crcErrors?: number;
  };
}

export interface CustomerWebLink {
  id: string;
  label: string;
  url: string;
  category: 'Customer Portal' | 'Billing' | 'ONU Router' | 'Support' | 'Other';
  note?: string;
}

export type RouterBrandKey =
  | 'tp-link'
  | 'tenda'
  | 'mercusys'
  | 'mikrotik'
  | 'huawei'
  | 'cdata'
  | 'totolink'
  | 'dlink'
  | 'netis'
  | 'other';

export interface CustomerRouterConfig {
  brand: RouterBrandKey;
  model?: string;
  protocol: 'http' | 'https';
  accessHost: string;
  managementPort: number;
  wanMode: 'public-pppoe' | 'nat-isp-lan' | 'cgnat-mikrotik-nat' | 'bridge-onu';
  remoteMgmtEnabled: boolean;
  tr069Enabled?: boolean;
  adminUsername: string;
  passwordHint?: string;
  hasSavedPassword?: boolean;
  wifiSsid?: string;
  lanIp?: string;
  setupStatus: 'not-configured' | 'guide-pending' | 'ready';
  lastProbedAt?: string;
  lastReachable?: boolean;
  lastLatencyMs?: number | null;
  lastDetectedTitle?: string;
  lastProbeMessage?: string;
  notes?: string;
  updatedAt?: string;
}

export interface CustomerProfile {
  id: string;
  customerCode: string;
  fullName: string;
  phone: string;
  email?: string;
  address: string;
  areaZone: string;
  packageName: string;
  monthlyFeeBdt: number;
  billingStatus: 'Active' | 'Due' | 'Suspended';
  portalStatusLabel?: string;
  connectionStatus?: 'Online' | 'Offline';
  portalUrl?: string;
  linkedOnuId?: string | null;
  installationDate: string;
  notes?: string;
  routerMac?: string;
  sessionIp?: string;
  sessionDuration?: string;
  nasServer?: string;
  expiryDate?: string;
  balanceBdt?: number;
  oltNameHint?: string;
  onuPortHint?: string;
  speedTestUrl?: string;
  autoSpeedTestEnabled?: boolean;
  lastSpeedTestAt?: string;
  lastSpeedDownMbps?: number;
  lastSpeedUpMbps?: number;
  lastSpeedPingMs?: number;
  latitude?: number;
  longitude?: number;
  gpsUpdatedAt?: string;
  remoteRouter?: CustomerRouterConfig;
}

export interface BillingPortalSummary {
  resellerTitle?: string;
  resellerBalanceBdt?: number;
  topActiveBadge?: number;
  topNewUsersBadge?: number;
  smsProgressText?: string;
  smsSuccessCount?: number;
  smsPendingCount?: number;
  smsFailedCount?: number;
  smsBalanceText?: string;
  userStatusActive: number;
  userStatusOnline: number;
  userStatusOffline: number;
  newUsersCount: number;
  newUsersLabel: string;
  collectionTodayBdt: number;
  collectionMonthBdt: number;
  collectionMonthLabel: string;
  totalDueHomeBdt?: number;
  totalDueCorporateBdt?: number;
  openTicketsCount: number;
  closedTicketsCount: number;
  pendingTicketsBadge?: string;
  smsSentCount?: number;
  disconnect1hCount?: number;
  totalPortalCustomers: number;
  fetchedAt: string;
  portalSessionUrl?: string;
}

export interface WarmRebootSchedule {
  id: string;
  ponPortId: 'PON1' | 'PON2' | 'PON3' | 'PON4';
  windowTime: string; // HH:MM (24h) off-peak window
  recurrence: 'daily' | 'weekly' | 'custom';
  weekdays: number[]; // 0 (Sun) - 6 (Sat)
  onlyIfStuckSessions: boolean;
  enabled: boolean;
  lastExecutedAt?: string;
  lastExecutedDate?: string;
  note?: string;
}

export interface FiberHealthAlert {
  id: string;
  onuId: string;
  onuName: string;
  onuMac: string;
  ponPortId: string;
  previousRxDbm: number;
  currentRxDbm: number;
  dropDbm: number;
  distanceMeters: number;
  severity: 'critical' | 'warning';
  reason: string;
  detectedAt: string;
  acknowledged: boolean;
}

export interface SpeedTestSample {
  sec: string;
  downloadMbps: number;
  uploadMbps: number;
  pingMs: number;
}

export interface SpeedTestResult {
  id: string;
  customerId: string;
  customerName: string;
  customerCode: string;
  ponPortId: string;
  mac: string;
  pingMs: number;
  jitterMs: number;
  packetLossPct: number;
  downloadMbps: number;
  uploadMbps: number;
  rxPowerDbm: number;
  txPowerDbm: number;
  lengthMeters: number;
  losStatus: string;
  measuredAt: string;
  series: SpeedTestSample[];
}

export type FieldStaffRole = 'Technician' | 'Splicer' | 'Line Man' | 'Supervisor';

export interface FieldStaffMember {
  id: string;
  name: string;
  phone: string;
  role: FieldStaffRole;
  areaZone: string;
  status: 'online' | 'offline';
  joinedAt: string;
  lastSeenAt: string;
  verifiedCount?: number;
}

export type FieldWorkOrderStatus =
  | 'pending'
  | 'in-progress'
  | 'verified-resolved'
  | 'verification-failed';

export type FieldIssueType =
  | 'LOS / Fiber Cut'
  | 'Weak Rx Power'
  | 'Dying Gasp / Power'
  | 'High Ping / Slow Speed'
  | 'New Drop / Shifting'
  | 'General Maintenance';

export interface FieldTelemetrySnapshot {
  capturedAt: string;
  source: 'live-olt-poll' | 'live-cache';
  status: OnuStatus | 'Unknown';
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  downMbps: number;
  upMbps: number;
  pingMs: number | null;
  packetLossPct: number;
  crcErrors: number;
  distanceMeters: number;
  trafficActive: boolean;
}

export interface FieldVerificationCheck {
  id: string;
  label: string;
  beforeValue: string;
  afterValue: string;
  severity: 'pass' | 'warn' | 'fail';
}

export interface FieldVerificationResult {
  verifiedAt: string;
  verifiedBy: string;
  verdict: 'resolved' | 'partial-weak' | 'still-faulty';
  overallPassed: boolean;
  summaryBn: string;
  checks: FieldVerificationCheck[];
  afterSnapshot: FieldTelemetrySnapshot;
}

export interface FieldTaskCheckIn {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
  checkedInAt: string;
  checkedInBy: string;
  staffId?: string | null;
}

export interface FieldWorkOrder {
  id: string;
  title: string;
  issueType: FieldIssueType;
  priority: 'critical' | 'high' | 'normal';
  status: FieldWorkOrderStatus;
  onuId?: string | null;
  onuMac?: string;
  onuName?: string;
  ponPortId?: string;
  oltHost?: string;
  customerId?: string | null;
  customerCode?: string;
  customerName?: string;
  customerPhone?: string;
  address: string;
  areaZone: string;
  tjCount: number;
  splitterRatio: string;
  assignedStaffId?: string | null;
  assignedStaffName?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  resolvedAt?: string | null;
  fieldNotes: string;
  repairAction?: string;
  beforeSnapshot: FieldTelemetrySnapshot;
  verification?: FieldVerificationResult | null;
  checkIn?: FieldTaskCheckIn | null;
  checkInLogs?: FieldTaskCheckIn[];
  lastSmsSentAt?: string;
  lastSmsTarget?: string;
  lastWhatsappSentAt?: string;
}

export interface FieldHubState {
  teamInviteCode: string;
  staff: FieldStaffMember[];
  tasks: FieldWorkOrder[];
}

export type TeamRoleType = 'admin' | 'staff' | 'share_partner';

export type PortalPermissionKey =
  | 'billing'
  | 'olt'
  | 'fiberAuditor'
  | 'complaints'
  | 'sfp'
  | 'otherPortals';

export interface CompanyProfileSettings {
  companyName: string;
  directorName: string;
  logoDataUrl: string;
  address: string;
  mobile: string;
  gmail: string;
  updatedAt: string;
  updatedBy: string;
}

export interface TeamMemberProfile {
  id: string;
  fullName: string;
  username: string;
  role: TeamRoleType;
  designationBn: string;
  phone: string;
  gmail: string;
  areaZone: string;
  sharePercent?: number;
  avatarDataUrl: string;
  bio: string;
  active: boolean;
  allowedPortals: Record<PortalPermissionKey, boolean>;
  canViewFinancials: boolean;
  canSearchDetails: boolean;
  canEditPortals: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserAccountProfile {
  id: string;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  role: string;
  areaZone: string;
  bio?: string;
  avatarUrl?: string;
  createdAt: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

export type PersonalWorkCategory =
  | 'Fiber Maintenance'
  | 'Customer Support'
  | 'Cable Audit'
  | 'Billing Follow-up'
  | 'OLT Config'
  | 'General';

export type PersonalWorkPriority = 'high' | 'medium' | 'low';
export type PersonalWorkStatus = 'pending' | 'in-progress' | 'completed';

export interface PersonalWorkTask {
  id: string;
  userId: string;
  title: string;
  category: PersonalWorkCategory;
  priority: PersonalWorkPriority;
  status: PersonalWorkStatus;
  dueDate?: string;
  referenceCode?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface PersonalShiftNote {
  id: string;
  userId: string;
  text: string;
  createdAt: string;
}

