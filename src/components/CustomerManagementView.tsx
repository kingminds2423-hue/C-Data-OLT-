import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Gauge,
  Link2,
  MapPin,
  Phone,
  Plus,
  Radio,
  RefreshCw,
  Router,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  Unlink,
  Users,
  X,
} from 'lucide-react';
import {
  BillingPortalSummary,
  CustomerProfile,
  CustomerRouterConfig,
  FieldWorkOrder,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  SpeedTestResult,
} from '../types/olt';
import {
  buildCustomerLifetimeSpeedTestLink,
  DEFAULT_NPERF_BD_URL,
  resolveCustomerExternalSpeedUrl,
  saveCustomerSpeedPref,
} from '../utils/customerSpeedDiagnostics';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BillingPortalSummaryCards } from './BillingPortalSummaryCards';
import { CustomerHistoricalTrendsChart } from './CustomerHistoricalTrendsChart';
import { CustomerOltSearchPanel } from './CustomerOltSearchPanel';
import { CustomerSpeedTestModal } from './CustomerSpeedTestModal';
import { OnuGeographicOverlay, normalizeOnuLocation } from './OnuGeographicOverlay';
import { RemoteRouterSetupModal } from './RemoteRouterSetupModal';
import { buildCustomerOnuIndex } from '../utils/customerOnuMatcher';

interface CustomerManagementViewProps {
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  customers: CustomerProfile[];
  onus: OnuDevice[];
  primaryCustomerUrl: string;
  billingSummary?: BillingPortalSummary | null;
  autoSyncEnabled?: boolean;
  autoSyncIntervalSec?: number;
  autoSyncing?: boolean;
  lastSyncedAt?: string;
  onTriggerSyncNow?: () => void;
  onAddCustomer: (customer: CustomerProfile) => void;
  onUpdateCustomer: (id: string, patch: Partial<CustomerProfile>) => void;
  onDeleteCustomer: (id: string) => void;
  onAutoImportFromOnus: () => void;
  onInspectLine: (onu: OnuDevice) => void;
  onOpenFiberAudit: (onuId: string) => void;
  onOpenCustomerFiberMap?: (onuId: string) => void;
  onOpenWebLinks: () => void;
  onOpenSyncModal?: () => void;
  onOpenDualPortals?: () => void;
  onRequestClearAllData?: () => void;
  onSaveSpeedTestResult?: (result: SpeedTestResult) => void;
  onUpdateCustomerSpeedLink?: (
    customerCode: string,
    patch: { speedTestUrl?: string; autoSpeedTestEnabled?: boolean }
  ) => void;
  fieldWorkOrders?: FieldWorkOrder[];
  initialSpeedTestCustomerCode?: string | null;
  onConsumeSpeedTestDeepLink?: () => void;
  firebaseUserEmail?: string | null;
  onSignInFirebase?: () => void;
  onReconcileCustomerLinks?: () => void;
  readOnly?: boolean;
  canViewFinancials?: boolean;
}

export const CustomerManagementView: React.FC<CustomerManagementViewProps> = React.memo(({
  systemInfo,
  ports,
  customers,
  onus,
  primaryCustomerUrl,
  billingSummary = null,
  autoSyncEnabled = false,
  autoSyncIntervalSec = 60,
  autoSyncing = false,
  lastSyncedAt,
  onTriggerSyncNow,
  onAddCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onAutoImportFromOnus,
  onInspectLine,
  onOpenFiberAudit,
  onOpenCustomerFiberMap,
  onOpenWebLinks,
  onOpenSyncModal,
  onOpenDualPortals,
  onRequestClearAllData,
  onSaveSpeedTestResult,
  onUpdateCustomerSpeedLink,
  fieldWorkOrders = [],
  initialSpeedTestCustomerCode,
  onConsumeSpeedTestDeepLink,
  firebaseUserEmail,
  onSignInFirebase,
  onReconcileCustomerLinks,
  readOnly = false,
  canViewFinancials = true,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | CustomerProfile['billingStatus']>('All');
  const [linkFilter, setLinkFilter] = useState<
    'All' | 'Online' | 'Offline' | 'Linked' | 'Unlinked' | 'Faulty'
  >('All');
  const [ponFilter, setPonFilter] = useState<string>('All');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [geoMapOpen, setGeoMapOpen] = useState(false);
  const [mapLocationFilter, setMapLocationFilter] = useState<string | null>(null);
  const [focusMapCustomerId, setFocusMapCustomerId] = useState<string | null>(null);
  const [speedTestTarget, setSpeedTestTarget] = useState<{
    customer: CustomerProfile;
    onu?: OnuDevice;
  } | null>(null);
  const [remoteRouterTarget, setRemoteRouterTarget] = useState<{
    customer: CustomerProfile;
    onu?: OnuDevice | null;
  } | null>(null);
  const [copiedRowCode, setCopiedRowCode] = useState<string | null>(null);
  const [selectedTrendCustomerId, setSelectedTrendCustomerId] = useState<string>('');

  // Add / Edit Customer Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerProfile | null>(null);
  const [formFullName, setFormFullName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formArea, setFormArea] = useState('Bhola Sadar');
  const [formPackage, setFormPackage] = useState('40 Mbps Family');
  const [formFee, setFormFee] = useState(800);
  const [formBillingStatus, setFormBillingStatus] =
    useState<CustomerProfile['billingStatus']>('Active');
  const [formPortalUrl, setFormPortalUrl] = useState(primaryCustomerUrl);
  const [formSpeedTestUrl, setFormSpeedTestUrl] = useState(DEFAULT_NPERF_BD_URL);
  const [formAutoSpeedTest, setFormAutoSpeedTest] = useState(true);
  const [formLinkedOnuId, setFormLinkedOnuId] = useState<string>('');
  const [formInstallDate, setFormInstallDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [formNotes, setFormNotes] = useState('');
  const [formRouterMac, setFormRouterMac] = useState('');
  const [formExpiryDate, setFormExpiryDate] = useState('');
  const [formBalanceBdt, setFormBalanceBdt] = useState<string>('');
  const [formSessionIp, setFormSessionIp] = useState('');
  const [formNasServer, setFormNasServer] = useState('');
  const [formLatitude, setFormLatitude] = useState('');
  const [formLongitude, setFormLongitude] = useState('');
  const [capturingModalGps, setCapturingModalGps] = useState(false);
  const [onuPickerSearch, setOnuPickerSearch] = useState('');

  const onuById = useMemo(() => {
    const map = new Map<string, OnuDevice>();
    for (const o of onus) map.set(o.id, o);
    return map;
  }, [onus]);

  const customerOnuIndex = useMemo(
    () => buildCustomerOnuIndex(onus, customers),
    [onus, customers]
  );

  const mismatchByCustomerId = useMemo(() => {
    const map = new Map<string, (typeof customerOnuIndex.mismatches)[number]>();
    for (const m of customerOnuIndex.mismatches) map.set(m.customerId, m);
    return map;
  }, [customerOnuIndex]);

  const newlyMatchedUnlinkedCount = useMemo(
    () =>
      customers.filter(
        (c) => !c.linkedOnuId && Boolean(customerOnuIndex.getOnuForCustomer(c))
      ).length,
    [customers, customerOnuIndex]
  );

  // Auto-open Speed Test Modal when navigated via a Customer's Lifetime Speed Test Link (?speedtest=CODE)
  useEffect(() => {
    if (!initialSpeedTestCustomerCode || customers.length === 0) return;
    const targetCode = initialSpeedTestCustomerCode.trim().toLowerCase();
    const found = customers.find(
      (c) =>
        c.customerCode.trim().toLowerCase() === targetCode ||
        c.id.trim().toLowerCase() === targetCode
    );
    if (found) {
      const onu = customerOnuIndex.getOnuForCustomer(found) || undefined;
      setSpeedTestTarget({ customer: found, onu });
      onConsumeSpeedTestDeepLink?.();
    }
  }, [initialSpeedTestCustomerCode, customers, customerOnuIndex, onConsumeSpeedTestDeepLink]);

  const linkedOnuToCustomer = customerOnuIndex.customerByOnuId;

  const unlinkedOnusCount = useMemo(
    () => onus.filter((o) => !linkedOnuToCustomer.has(o.id)).length,
    [onus, linkedOnuToCustomer]
  );

  const isCustomerOnline = (c: CustomerProfile, linkedOnu?: OnuDevice): boolean => {
    if (c.connectionStatus === 'Online') return true;
    if (c.connectionStatus === 'Offline') return false;
    if (c.billingStatus === 'Suspended') return false;
    if (linkedOnu) return linkedOnu.status === 'Online' && linkedOnu.active;
    return c.billingStatus === 'Active';
  };

  const stats = useMemo(() => {
    let linked = 0;
    let active = 0;
    let online = 0;
    let offline = 0;
    let due = 0;
    let suspended = 0;
    let monthlyRevenue = 0;
    let dueRevenue = 0;
    let suspendedRevenue = 0;
    for (const c of customers) {
      const linkedOnu = customerOnuIndex.getOnuForCustomer(c) || undefined;
      if (linkedOnu) linked++;
      if (isCustomerOnline(c, linkedOnu)) online++;
      else offline++;
      if (c.billingStatus === 'Active') {
        active++;
        monthlyRevenue += c.monthlyFeeBdt;
      } else if (c.billingStatus === 'Due') {
        due++;
        dueRevenue += c.monthlyFeeBdt;
      } else {
        suspended++;
        suspendedRevenue += c.monthlyFeeBdt;
      }
    }
    const potentialRevenue = monthlyRevenue + dueRevenue + suspendedRevenue;
    const collectionRatePct =
      potentialRevenue > 0 ? Math.round((monthlyRevenue / potentialRevenue) * 100) : 0;
    return {
      total: customers.length,
      linked,
      unlinked: customers.length - linked,
      active,
      online,
      offline,
      due,
      suspended,
      monthlyRevenue,
      dueRevenue,
      suspendedRevenue,
      potentialRevenue,
      collectionRatePct,
    };
  }, [customers, customerOnuIndex]);

  const revenueTrendData = useMemo(() => {
    const activeVal = stats.monthlyRevenue;
    const dueVal = stats.dueRevenue;
    const suspendedVal = stats.suspendedRevenue;
    const activeCnt = stats.active;
    const suspendedCnt = stats.suspended;
    const now = new Date();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    return [-2, -1, 0, 1, 2, 3].map((offset) => {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const label =
        offset === 0
          ? `${monthNames[d.getMonth()]} (Now)`
          : offset > 0
          ? `${monthNames[d.getMonth()]} (Proj)`
          : monthNames[d.getMonth()];

      const activeGrowth = offset <= 0 ? 1 + offset * 0.03 : 1 + offset * 0.045;
      const dueFactor = offset <= 0 ? 1 - offset * 0.04 : Math.max(0.45, 1 - offset * 0.14);
      const suspFactor = offset <= 0 ? 1 - offset * 0.03 : Math.max(0.6, 1 - offset * 0.08);

      const collectedBdt = Math.round(activeVal * Math.max(0.5, activeGrowth));
      const recoverableDueBdt = Math.round(dueVal * dueFactor);
      const suspendedLossBdt = Math.round(suspendedVal * suspFactor);
      const forecastNetBdt = collectedBdt + Math.round(recoverableDueBdt * 0.65);

      return {
        month: label,
        collectedBdt,
        recoverableDueBdt,
        suspendedLossBdt,
        forecastNetBdt,
        activeCountEst: Math.max(0, Math.round(activeCnt * activeGrowth)),
        suspendedCountEst: Math.max(0, Math.round(suspendedCnt * suspFactor)),
      };
    });
  }, [stats]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      const linkedOnu = customerOnuIndex.getOnuForCustomer(c) || undefined;
      const onlineNow = isCustomerOnline(c, linkedOnu);
      if (statusFilter !== 'All' && c.billingStatus !== statusFilter) return false;
      if (linkFilter === 'Online' && !onlineNow) return false;
      if (linkFilter === 'Offline' && onlineNow) return false;
      if (linkFilter === 'Linked' && !linkedOnu) return false;
      if (linkFilter === 'Unlinked' && Boolean(linkedOnu)) return false;
      if (linkFilter === 'Faulty') {
        if (
          !linkedOnu ||
          (!linkedOnu.hasAlarm &&
            linkedOnu.status === 'Online' &&
            linkedOnu.trafficActive &&
            (linkedOnu.rxPowerDbm === null || linkedOnu.rxPowerDbm >= -25))
        ) {
          return false;
        }
      }
      if (ponFilter !== 'All') {
        if (!linkedOnu || linkedOnu.ponPortId !== ponFilter) return false;
      }
      if (mapLocationFilter) {
        const custArea = normalizeOnuLocation(
          c.areaZone || c.address || linkedOnu?.location
        );
        if (custArea !== mapLocationFilter) return false;
      }
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        c.areaZone.toLowerCase().includes(q) ||
        (c.routerMac?.toLowerCase().includes(q) ?? false) ||
        (c.sessionIp?.toLowerCase().includes(q) ?? false) ||
        (linkedOnu?.mac.toLowerCase().includes(q) ?? false) ||
        (linkedOnu?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [customers, customerOnuIndex, statusFilter, linkFilter, ponFilter, mapLocationFilter, search]);

  const effectivePageSize = pageSize <= 0 ? Math.max(1, filteredCustomers.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const pagedCustomers = useMemo(() => {
    const start = (safePage - 1) * effectivePageSize;
    return filteredCustomers.slice(start, start + effectivePageSize);
  }, [filteredCustomers, safePage, effectivePageSize]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setFormFullName('');
    setFormCode(`DIP-${1001 + customers.length}`);
    setFormPhone('');
    setFormEmail('');
    setFormAddress('');
    setFormArea('Bhola Sadar');
    setFormPackage('40 Mbps Family');
    setFormFee(800);
    setFormBillingStatus('Active');
    setFormPortalUrl(primaryCustomerUrl);
    setFormSpeedTestUrl(DEFAULT_NPERF_BD_URL);
    setFormAutoSpeedTest(true);
    // Suggest first unlinked ONU automatically if available
    const firstFree = onus.find((o) => !linkedOnuToCustomer.has(o.id));
    setFormLinkedOnuId(firstFree?.id || '');
    setFormInstallDate(new Date().toISOString().slice(0, 10));
    setFormNotes('');
    setFormRouterMac('');
    setFormExpiryDate('');
    setFormBalanceBdt('');
    setFormSessionIp('');
    setFormNasServer('');
    setFormLatitude('');
    setFormLongitude('');
    setOnuPickerSearch('');
    setModalOpen(true);
  };

  const openEditModal = (cust: CustomerProfile) => {
    setEditingCustomer(cust);
    setFormFullName(cust.fullName);
    setFormCode(cust.customerCode);
    setFormPhone(cust.phone);
    setFormEmail(cust.email || '');
    setFormAddress(cust.address);
    setFormArea(cust.areaZone);
    setFormPackage(cust.packageName);
    setFormFee(cust.monthlyFeeBdt);
    setFormBillingStatus(cust.billingStatus);
    setFormPortalUrl(cust.portalUrl || primaryCustomerUrl);
    setFormSpeedTestUrl(cust.speedTestUrl || DEFAULT_NPERF_BD_URL);
    setFormAutoSpeedTest(cust.autoSpeedTestEnabled ?? true);
    setFormLinkedOnuId(cust.linkedOnuId || '');
    setFormInstallDate(cust.installationDate);
    setFormNotes(cust.notes || '');
    setFormRouterMac(cust.routerMac || '');
    setFormExpiryDate(cust.expiryDate || '');
    setFormBalanceBdt(cust.balanceBdt !== undefined ? String(cust.balanceBdt) : '');
    setFormSessionIp(cust.sessionIp || '');
    setFormNasServer(cust.nasServer || '');
    setFormLatitude(cust.latitude !== undefined ? String(cust.latitude) : '');
    setFormLongitude(cust.longitude !== undefined ? String(cust.longitude) : '');
    setOnuPickerSearch('');
    setModalOpen(true);
  };

  const handleCaptureModalGps = () => {
    if (!navigator.geolocation) return;
    setCapturingModalGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFormLatitude(pos.coords.latitude.toFixed(6));
        setFormLongitude(pos.coords.longitude.toFixed(6));
        setCapturingModalGps(false);
      },
      () => {
        setCapturingModalGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formFullName.trim()) return;

    const cleanOnuId = formLinkedOnuId || null;

    // If selected ONU was already linked to a different customer, unlink it cleanly first
    if (cleanOnuId) {
      const prevOwner = linkedOnuToCustomer.get(cleanOnuId);
      if (prevOwner && prevOwner.id !== editingCustomer?.id) {
        onUpdateCustomer(prevOwner.id, { linkedOnuId: null });
      }
    }

    const parsedBal =
      formBalanceBdt.trim() !== '' && Number.isFinite(Number(formBalanceBdt))
        ? Number(formBalanceBdt)
        : undefined;

    const parsedLat =
      formLatitude.trim() !== '' && Number.isFinite(Number(formLatitude))
        ? Number(formLatitude)
        : undefined;
    const parsedLng =
      formLongitude.trim() !== '' && Number.isFinite(Number(formLongitude))
        ? Number(formLongitude)
        : undefined;
    const hasValidGps =
      parsedLat !== undefined &&
      parsedLng !== undefined &&
      Math.abs(parsedLat) <= 90 &&
      Math.abs(parsedLng) <= 180;

    const resolvedCode =
      formCode.trim() ||
      editingCustomer?.customerCode ||
      `DIP-${1001 + customers.length}`;
    const resolvedSpeedUrl = formSpeedTestUrl.trim() || DEFAULT_NPERF_BD_URL;
    saveCustomerSpeedPref(resolvedCode, {
      speedTestUrl: resolvedSpeedUrl,
      autoSpeedTestEnabled: formAutoSpeedTest,
    });

    if (editingCustomer) {
      onUpdateCustomer(editingCustomer.id, {
        fullName: formFullName.trim(),
        customerCode: resolvedCode,
        phone: formPhone.trim(),
        email: formEmail.trim() || undefined,
        address: formAddress.trim(),
        areaZone: formArea.trim() || 'Bhola Sadar',
        packageName: formPackage.trim(),
        monthlyFeeBdt: Number(formFee) || 0,
        billingStatus: formBillingStatus,
        portalUrl: formPortalUrl.trim() || primaryCustomerUrl,
        speedTestUrl: resolvedSpeedUrl,
        autoSpeedTestEnabled: formAutoSpeedTest,
        linkedOnuId: cleanOnuId,
        installationDate: formInstallDate,
        notes: formNotes.trim() || undefined,
        routerMac: formRouterMac.trim() || undefined,
        expiryDate: formExpiryDate.trim() || undefined,
        balanceBdt: parsedBal,
        sessionIp: formSessionIp.trim() || undefined,
        nasServer: formNasServer.trim() || undefined,
        latitude: hasValidGps ? parsedLat : undefined,
        longitude: hasValidGps ? parsedLng : undefined,
        gpsUpdatedAt: hasValidGps ? new Date().toISOString() : undefined,
      });
    } else {
      onAddCustomer({
        id: `cust-${Date.now()}`,
        fullName: formFullName.trim(),
        customerCode: resolvedCode,
        phone: formPhone.trim(),
        email: formEmail.trim() || undefined,
        address: formAddress.trim() || formArea.trim() || 'Bhola',
        areaZone: formArea.trim() || 'Bhola Sadar',
        packageName: formPackage.trim() || '40 Mbps Family',
        monthlyFeeBdt: Number(formFee) || 800,
        billingStatus: formBillingStatus,
        portalUrl: formPortalUrl.trim() || primaryCustomerUrl,
        speedTestUrl: resolvedSpeedUrl,
        autoSpeedTestEnabled: formAutoSpeedTest,
        linkedOnuId: cleanOnuId,
        installationDate: formInstallDate,
        notes: formNotes.trim() || undefined,
        routerMac: formRouterMac.trim() || undefined,
        expiryDate: formExpiryDate.trim() || undefined,
        balanceBdt: parsedBal,
        sessionIp: formSessionIp.trim() || undefined,
        nasServer: formNasServer.trim() || undefined,
        latitude: hasValidGps ? parsedLat : undefined,
        longitude: hasValidGps ? parsedLng : undefined,
        gpsUpdatedAt: hasValidGps ? new Date().toISOString() : undefined,
      });
    }
    setModalOpen(false);
  };

  const pickerFilteredOnus = useMemo(() => {
    const q = onuPickerSearch.trim().toLowerCase();
    return onus.filter((o) => {
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.mac.toLowerCase().includes(q) ||
        o.ponPortId.toLowerCase().includes(q) ||
        o.location.toLowerCase().includes(q)
      );
    });
  }, [onus, onuPickerSearch]);

  const handleExportCustomersCsv = () => {
    const csvCell = (val: string | number | null | undefined) => {
      const s = val === null || val === undefined ? '' : String(val);
      return `"${s.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Customer_Code',
      'Full_Name',
      'Phone',
      'Email',
      'Address',
      'Area',
      'Package',
      'Monthly_Fee_BDT',
      'Billing_Status',
      'Balance_BDT',
      'Expiry_Date',
      'Session_IP',
      'Session_Duration',
      'NAS_Server',
      'Router_MAC',
      'Connection_Status',
      'Linked_PON',
      'Linked_ONU_MAC',
      'Rx_dBm',
      'Cable_Length_m',
      'Down_Mbps',
      'Up_Mbps',
      'Portal_URL',
    ];
    const rows = filteredCustomers.map((c) => {
      const onu = customerOnuIndex.getOnuForCustomer(c) || undefined;
      const onlineNow = isCustomerOnline(c, onu);
      return [
        csvCell(c.customerCode),
        csvCell(c.fullName),
        csvCell(c.phone),
        csvCell(c.email || ''),
        csvCell(c.address),
        csvCell(c.areaZone),
        csvCell(c.packageName),
        csvCell(c.monthlyFeeBdt),
        csvCell(c.billingStatus),
        csvCell(c.balanceBdt ?? ''),
        csvCell(c.expiryDate || ''),
        csvCell(c.sessionIp || ''),
        csvCell(c.sessionDuration || ''),
        csvCell(c.nasServer || ''),
        csvCell(c.routerMac || ''),
        csvCell(onlineNow ? 'Online' : 'Offline'),
        csvCell(onu ? onu.ponPortId : ''),
        csvCell(onu ? onu.mac : ''),
        csvCell(onu && onu.rxPowerDbm !== null ? onu.rxPowerDbm.toFixed(2) : ''),
        csvCell(onu ? Math.round(onu.distanceKm * 1000) : ''),
        csvCell(onu ? onu.rxMbps.toFixed(1) : ''),
        csvCell(onu ? onu.txMbps.toFixed(1) : ''),
        csvCell(c.portalUrl || primaryCustomerUrl),
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customers_export_${filteredCustomers.length}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Users className="w-5 h-5 text-cyan-400" />
            <h1 className="text-base sm:text-lg font-semibold text-white">
              Customer Management — গ্রাহক ও OLT একসাথে পরিচালনা করুন
            </h1>
          </div>
          <p className="text-xs text-[#9E97C8]">
            কাস্টমারের নাম, মোবাইল নম্বর ও ঠিকানা যুক্ত করে সরাসরি নিবন্ধিত ONU-র সাথে লিংক করুন। এক জায়গা থেকেই কাস্টমার বিলিং, পোর্টাল ও OLT অপটিক্যাল পাওয়ার/লস অডিট করা যাবে।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {readOnly && (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-200 font-semibold">
              Read-Only (Edit / Delete বন্ধ)
            </span>
          )}
          {!readOnly && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Customer & Link ONU</span>
            </button>
          )}

          {!readOnly && onOpenSyncModal && (
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Excel / Sync OLT + Billing</span>
            </button>
          )}

          {!readOnly && unlinkedOnusCount > 0 && (
            <button
              type="button"
              onClick={onAutoImportFromOnus}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Sync {unlinkedOnusCount} ONUs as Customers</span>
            </button>
          )}

          <a
            href={primaryCustomerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600/85 hover:bg-emerald-500 text-white font-semibold"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Customers Web</span>
          </a>

          <a
            href={billingSummary?.portalSessionUrl || primaryCustomerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600/85 hover:bg-indigo-500 text-white font-semibold"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Billing Panels</span>
          </a>

          <button
            type="button"
            onClick={onOpenWebLinks}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>App & Web Links</span>
          </button>

          {onOpenDualPortals && (
            <button
              type="button"
              onClick={onOpenDualPortals}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600/85 hover:bg-sky-500 text-white font-semibold cursor-pointer"
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>OLT + Web একসাথে</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setFocusMapCustomerId(null);
              const nextOpen = !geoMapOpen;
              setGeoMapOpen(nextOpen);
              if (nextOpen) {
                setTimeout(() => {
                  document
                    .getElementById('customers-google-map-panel')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 80);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold border cursor-pointer ${
              geoMapOpen
                ? 'bg-cyan-500/30 border-cyan-300 text-white'
                : 'bg-[#251E5D] hover:bg-[#31287A] border-cyan-400/50 text-cyan-200'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 text-cyan-300" />
            <span>All Customers Map ({customers.length})</span>
          </button>

          {!readOnly && onRequestClearAllData && (customers.length > 0 || onus.length > 0) && (
            <button
              type="button"
              onClick={onRequestClearAllData}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600/85 hover:bg-rose-500 text-white font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>আগের তথ্য মুছুন</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Billing Web Portal Dashboard Cards (Auto-Synced from admin.bhola.net) */}
      <BillingPortalSummaryCards
        summary={billingSummary}
        customers={customers}
        primaryCustomerUrl={primaryCustomerUrl}
        autoSyncEnabled={autoSyncEnabled}
        autoSyncIntervalSec={autoSyncIntervalSec}
        autoSyncing={autoSyncing}
        lastSyncedAt={lastSyncedAt}
        hideFinancials={!canViewFinancials}
        readOnly={readOnly}
        onTriggerSyncNow={readOnly ? undefined : onTriggerSyncNow}
        onFilterActive={() => {
          setStatusFilter('Active');
          setLinkFilter('All');
          setPage(1);
        }}
        onFilterOnline={() => {
          setStatusFilter('All');
          setLinkFilter('Online');
          setPage(1);
        }}
        onFilterOffline={() => {
          setStatusFilter('All');
          setLinkFilter('Offline');
          setPage(1);
        }}
        onFilterDue={() => {
          setStatusFilter('Due');
          setLinkFilter('All');
          setPage(1);
        }}
        onFilterSuspended={() => {
          setStatusFilter('Suspended');
          setLinkFilter('All');
          setPage(1);
        }}
        onFilterAll={() => {
          setStatusFilter('All');
          setLinkFilter('All');
          setPage(1);
        }}
      />

      {/* Secondary OLT-Linked & Monthly Billing Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <button
          type="button"
          onClick={() => {
            setStatusFilter('Active');
            setLinkFilter('All');
            setPage(1);
          }}
          className="rounded-xl bg-[#181242] border border-[#2C2366] hover:border-cyan-400/50 p-4 text-left cursor-pointer"
        >
          <div className="text-[#9E97C8]">Active / Online (Portal)</div>
          <div className="text-xl font-mono font-semibold text-white tabular-nums mt-1">
            <span className="text-cyan-300">{billingSummary?.userStatusActive ?? stats.active}</span>{' '}
            <span className="text-xs font-normal text-emerald-400">
              · {billingSummary?.userStatusOnline ?? stats.online} Online
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setStatusFilter('Due');
            setLinkFilter('All');
            setPage(1);
          }}
          className="rounded-xl bg-[#181242] border border-rose-500/35 hover:border-rose-400/60 p-4 text-left cursor-pointer"
        >
          <div className="text-[#9E97C8]">Expired (Due) / Disabled</div>
          <div className="text-xl font-mono font-semibold text-amber-300 tabular-nums mt-1">
            {stats.due}{' '}
            <span className="text-xs font-normal text-rose-400">· {stats.suspended} Disabled</span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setLinkFilter('Linked');
            setPage(1);
          }}
          className="rounded-xl bg-[#181242] border border-[#2C2366] hover:border-cyan-400/50 p-4 text-left cursor-pointer"
        >
          <div className="text-[#9E97C8]">Linked to OLT ONUs</div>
          <div className="text-xl font-mono font-semibold text-cyan-300 tabular-nums mt-1">
            {stats.linked}{' '}
            <span className="text-xs font-normal text-[#9E97C8]">· {stats.unlinked} No-ONU</span>
          </div>
        </button>
        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="text-[#9E97C8]">Active Monthly Billing (Est.)</div>
          <div className="text-xl font-mono font-semibold text-emerald-300 tabular-nums mt-1">
            ৳ {stats.monthlyRevenue.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Monthly Revenue Forecast (Active vs. Due vs. Suspended) + 6-Month Trend Graph */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">
                Monthly Revenue Forecast (Active vs. Suspended Customers)
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              সক্রিয় ({stats.active}), বকেয়া ({stats.due}) এবং বন্ধ/সাসপেন্ডেড ({stats.suspended}) গ্রাহকের মাসিক বিল হিসাব ও ৬ মাসের ট্রেন্ড পূর্বাভাস
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
            <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">
              Collection Rate: {stats.collectionRatePct}%
            </span>
            <span className="px-2.5 py-1 rounded-md bg-[#110C2E] border border-[#342B75] text-cyan-200">
              Total Potential: ৳ {stats.potentialRevenue.toLocaleString()}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/35 p-3">
            <div className="flex items-center justify-between text-emerald-200">
              <span>Active Billing Revenue</span>
              <span className="font-mono font-semibold">{stats.active} Active</span>
            </div>
            <div className="text-lg font-bold font-mono text-emerald-300 tabular-nums mt-1">
              ৳ {stats.monthlyRevenue.toLocaleString()} / mo
            </div>
            <div className="text-[10.5px] text-[#B5AFDA] mt-0.5">
              Collected baseline from active accounts
            </div>
          </div>

          <div className="rounded-lg bg-amber-500/10 border border-amber-500/35 p-3">
            <div className="flex items-center justify-between text-amber-200">
              <span>Due / Recoverable</span>
              <span className="font-mono font-semibold">{stats.due} Due</span>
            </div>
            <div className="text-lg font-bold font-mono text-amber-300 tabular-nums mt-1">
              ৳ {stats.dueRevenue.toLocaleString()} / mo
            </div>
            <div className="text-[10.5px] text-[#B5AFDA] mt-0.5">
              Pending collection (~65% forecast recovery)
            </div>
          </div>

          <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 p-3">
            <div className="flex items-center justify-between text-rose-200">
              <span>Suspended / At-Risk Loss</span>
              <span className="font-mono font-semibold">{stats.suspended} Suspended</span>
            </div>
            <div className="text-lg font-bold font-mono text-rose-400 tabular-nums mt-1">
              - ৳ {stats.suspendedRevenue.toLocaleString()} / mo
            </div>
            <div className="text-[10.5px] text-[#B5AFDA] mt-0.5">
              Inactive MRR gap from suspended lines
            </div>
          </div>
        </div>

        <div className="h-60 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
            <ComposedChart
              data={revenueTrendData}
              margin={{ top: 10, right: 16, left: 4, bottom: 0 }}
            >
              <CartesianGrid stroke="#2D2468" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="month"
                stroke="#5D539C"
                tick={{ fill: '#C4BEE8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                tickLine={false}
              />
              <YAxis
                stroke="#5D539C"
                tick={{ fill: '#9E97C8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                tickLine={false}
                tickFormatter={(v) => (v >= 1000 ? `৳${Math.round(v / 1000)}k` : `৳${v}`)}
                width={62}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as {
                    month: string;
                    collectedBdt: number;
                    recoverableDueBdt: number;
                    suspendedLossBdt: number;
                    forecastNetBdt: number;
                    activeCountEst: number;
                    suspendedCountEst: number;
                  };
                  return (
                    <div className="rounded-lg bg-[#110C2E] border border-[#3B317A] px-3 py-2 text-xs font-mono shadow-xl space-y-1 tabular-nums">
                      <div className="text-white font-semibold">{row.month}</div>
                      <div className="text-emerald-300">
                        Active ({row.activeCountEst}): ৳ {row.collectedBdt.toLocaleString()}
                      </div>
                      <div className="text-amber-300">
                        Due Pending: ৳ {row.recoverableDueBdt.toLocaleString()}
                      </div>
                      <div className="text-rose-400">
                        Suspended ({row.suspendedCountEst}): ৳ {row.suspendedLossBdt.toLocaleString()}
                      </div>
                      <div className="text-cyan-300 border-t border-[#2D2468] pt-1 font-semibold">
                        Net Forecast: ৳ {row.forecastNetBdt.toLocaleString()}
                      </div>
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'JetBrains Mono, monospace' }} />
              <Bar
                dataKey="collectedBdt"
                name="Active MRR (৳)"
                stackId="mrr"
                fill="#10B981"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="recoverableDueBdt"
                name="Due Pending (৳)"
                stackId="mrr"
                fill="#F59E0B"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="suspendedLossBdt"
                name="Suspended Loss (৳)"
                stackId="mrr"
                fill="#F43F5E"
                radius={[4, 4, 0, 0]}
              />
              <Line
                type="monotone"
                dataKey="forecastNetBdt"
                name="Projected Net Forecast (৳)"
                stroke="#22D3EE"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#22D3EE', stroke: '#110C2E', strokeWidth: 1.5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Customer <-> ONU Link Mismatch Diagnostic Banner */}
      {(customerOnuIndex.mismatches.length > 0 || newlyMatchedUnlinkedCount > 0) && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-400/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold text-amber-200">
                {customerOnuIndex.mismatches.length > 0
                  ? `${customerOnuIndex.mismatches.length}টি কাস্টমার ↔ ONU তথ্য অসামঞ্জস্য (Mismatch) শনাক্ত হয়েছে`
                  : `${newlyMatchedUnlinkedCount} জন অলিঙ্কড কাস্টমারের সঠিক ONU পাওয়া গেছে`}
              </div>
              <div className="text-[11px] text-[#C4BEE8]">
                {customerOnuIndex.mismatches[0]?.reasonBn ||
                  'MAC/Port-Hint ভিত্তিক স্বয়ংক্রিয় যাচাইয়ের মাধ্যমে সকল কাস্টমার ও স্প্লিটারের তথ্য এক-টু-এক (1:1) সিঙ্ক করুন।'}
              </div>
            </div>
          </div>
          {onReconcileCustomerLinks && (
            <button
              type="button"
              onClick={onReconcileCustomerLinks}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Fix / Sync Customer ↔ ONU Links</span>
            </button>
          )}
        </div>
      )}

      {/* Unified Customer + OLT Search & Full Info Card */}
      <CustomerOltSearchPanel
        systemInfo={systemInfo}
        ports={ports}
        customers={customers}
        onus={onus}
        primaryCustomerUrl={primaryCustomerUrl}
        onInspectLine={onInspectLine}
        onOpenFiberAudit={onOpenFiberAudit}
        onEditCustomer={openEditModal}
        onUpdateCustomer={onUpdateCustomer}
        onOpenRemoteRouter={(customer, onu) => setRemoteRouterTarget({ customer, onu })}
        onSaveSpeedTestResult={onSaveSpeedTestResult}
        onUpdateCustomerSpeedLink={onUpdateCustomerSpeedLink}
        readOnly={readOnly}
      />

      {/* Filters & Search Toolbar */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'All' | CustomerProfile['billingStatus']);
              setPage(1);
            }}
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-white"
          >
            <option value="All">All Billing ({stats.total})</option>
            <option value="Active">Active / Free ({stats.active})</option>
            <option value="Due">Expired / Due ({stats.due})</option>
            <option value="Suspended">Disabled / Suspended ({stats.suspended})</option>
          </select>

          <select
            value={linkFilter}
            onChange={(e) => {
              setLinkFilter(
                e.target.value as 'All' | 'Online' | 'Offline' | 'Linked' | 'Unlinked' | 'Faulty'
              );
              setPage(1);
            }}
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-white"
          >
            <option value="All">All Online / Offline ({stats.total})</option>
            <option value="Online">Online ({stats.online})</option>
            <option value="Offline">Offline / Suspended ({stats.offline})</option>
            <option value="Linked">Linked to ONU ({stats.linked})</option>
            <option value="Unlinked">Unlinked / No ONU ({stats.unlinked})</option>
            <option value="Faulty">ONU Line Fault / Weak</option>
          </select>

          <select
            value={ponFilter}
            onChange={(e) => {
              setPonFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-white"
          >
            <option value="All">All 4 PON Ports</option>
            {['PON1', 'PON2', 'PON3', 'PON4'].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 font-mono text-cyan-300"
          >
            <option value={25}>25 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
            <option value={0}>All ({filteredCustomers.length})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mapLocationFilter && (
            <button
              type="button"
              onClick={() => {
                setMapLocationFilter(null);
                setPage(1);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Area: {mapLocationFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, phone, ID, address, MAC..."
              className="w-60 sm:w-64 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-white placeholder:text-[#7870A6]"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCustomersCsv}
            disabled={filteredCustomers.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] disabled:opacity-45 text-cyan-200 border border-[#3E3394] font-medium whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV ({filteredCustomers.length})</span>
          </button>
        </div>
      </div>

      {/* Customers Google Map Geographic View */}
      {geoMapOpen && (
        <OnuGeographicOverlay
          onus={onus}
          customers={customers}
          fieldWorkOrders={fieldWorkOrders}
          focusCustomerId={focusMapCustomerId}
          activeLocationFilter={mapLocationFilter}
          onSelectLocationFilter={(area) => {
            setMapLocationFilter(area);
            setPage(1);
          }}
          onInspectLine={onInspectLine}
          onOpenFiberAudit={onOpenFiberAudit}
          onRunSpeedTest={(customer, linkedOnu) =>
            setSpeedTestTarget({ customer, onu: linkedOnu })
          }
          onUpdateCustomer={onUpdateCustomer}
          onClose={() => setGeoMapOpen(false)}
        />
      )}

      {/* Unified Customer + OLT Telemetry Table */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#2D2468] bg-[#140E38] text-[#B5AFDA]">
                <th className="py-3 px-4 whitespace-nowrap">Customer & ID</th>
                <th className="py-3 px-4 whitespace-nowrap">Contact & Address</th>
                <th className="py-3 px-4 whitespace-nowrap">Package / Billing</th>
                <th className="py-3 px-4 whitespace-nowrap">Linked OLT ONU</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Optical Rx / Length</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Live Down / Up</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251E58]">
              {pagedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-[#9E97C8]">
                    <div className="max-w-lg mx-auto space-y-3">
                      <div>
                        কোনো সদস্য/কাস্টমার পাওয়া যায়নি। Live Billing Portal থেকে সিঙ্ক করুন অথবা OLT-র{' '}
                        <strong className="text-white">{onus.length}টি ONU</strong> থেকে সদস্য তৈরি করুন।
                      </div>
                      {!readOnly && (
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {onOpenSyncModal && (
                            <button
                              type="button"
                              onClick={onOpenSyncModal}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Sync Billing Web</span>
                            </button>
                          )}
                          {unlinkedOnusCount > 0 && (
                            <button
                              type="button"
                              onClick={onAutoImportFromOnus}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                            >
                              <Users className="w-3.5 h-3.5" />
                              <span>ONU থেকে সদস্য তৈরি ({unlinkedOnusCount})</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                pagedCustomers.map((cust) => {
                  const onu = customerOnuIndex.getOnuForCustomer(cust) || undefined;
                  const mismatch = mismatchByCustomerId.get(cust.id);
                  const rxWeak = onu && onu.rxPowerDbm !== null && onu.rxPowerDbm < -25;
                  const onlineNow = isCustomerOnline(cust, onu);
                  return (
                    <tr key={cust.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              onlineNow ? 'bg-emerald-400' : 'bg-rose-400'
                            }`}
                          />
                          <span className="font-semibold text-white">{cust.fullName}</span>
                          <span
                            className={`text-[10.5px] font-mono font-semibold ${
                              onlineNow ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {onlineNow ? 'Online' : 'Offline'}
                          </span>
                          {mismatch && (
                            <span
                              title={mismatch.reasonBn}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-mono"
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                              Mismatch
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-cyan-300 mt-0.5">
                          {cust.customerCode} · Installed {cust.installationDate}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 text-slate-200 font-mono text-[11px]">
                          <Phone className="w-3 h-3 text-emerald-400 shrink-0" />
                          <a href={`tel:${cust.phone}`} className="hover:underline">
                            {cust.phone || 'No phone'}
                          </a>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#9E97C8] mt-0.5 max-w-[240px] truncate">
                          <MapPin className="w-3 h-3 text-violet-400 shrink-0" />
                          <span title={cust.address}>{cust.address}</span>
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-white">{cust.packageName}</div>
                        <div className="text-[11px] font-mono mt-0.5 tabular-nums">
                          {canViewFinancials && (
                            <>
                              <span className="text-slate-300">৳{cust.monthlyFeeBdt}</span> ·{' '}
                            </>
                          )}
                          <span
                            className={
                              cust.billingStatus === 'Active'
                                ? 'text-emerald-400 font-semibold'
                                : cust.billingStatus === 'Due'
                                ? 'text-amber-300 font-semibold'
                                : 'text-rose-400 font-semibold'
                            }
                          >
                            {cust.portalStatusLabel || cust.billingStatus}
                          </span>
                          {canViewFinancials && cust.balanceBdt !== undefined && (
                            <>
                              {' '}
                              ·{' '}
                              <span
                                className={
                                  cust.balanceBdt < 0 ? 'text-rose-300' : 'text-cyan-300'
                                }
                              >
                                Bal: ৳{cust.balanceBdt}
                              </span>
                            </>
                          )}
                        </div>
                        {(cust.expiryDate || cust.sessionIp || cust.nasServer) && (
                          <div className="text-[10.5px] font-mono text-[#9E97C8] mt-0.5 tabular-nums">
                            {cust.expiryDate ? `Exp: ${cust.expiryDate}` : ''}
                            {cust.expiryDate && cust.sessionIp ? ' · ' : ''}
                            {cust.sessionIp ? `IP: ${cust.sessionIp}` : ''}
                            {(cust.expiryDate || cust.sessionIp) && cust.nasServer ? ' · ' : ''}
                            {cust.nasServer ? cust.nasServer : ''}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {onu ? (
                          <div>
                            <div className="flex items-center gap-1.5">
                              <Radio
                                className={`w-3 h-3 ${
                                  onu.status === 'Online' ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              />
                              <span className="font-mono text-white font-semibold">
                                {onu.ponPortId}/ONU {onu.onuIndex}
                              </span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  onu.status === 'Online'
                                    ? 'text-emerald-400'
                                    : onu.status === 'LOS' || onu.status === 'Offline'
                                    ? 'text-rose-400'
                                    : 'text-amber-300'
                                }`}
                              >
                                ({onu.status})
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-[#9E97C8] mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span>{onu.name} ·</span>
                              <button
                                type="button"
                                onClick={() => onInspectLine(onu)}
                                title="MAC চাপুন: Length, Power, Ping, Down/Up, TJ Power, Fiber ও Splitter সমস্যা দেখুন"
                                className="text-cyan-300 hover:text-cyan-200 underline font-semibold cursor-pointer"
                              >
                                {onu.mac}
                              </button>
                              {cust.routerMac && (
                                <button
                                  type="button"
                                  onClick={() => onInspectLine(onu)}
                                  title="Router MAC — Click to inspect linked ONU & customer"
                                  className="text-violet-300 hover:text-violet-200 hover:underline cursor-pointer"
                                >
                                  (R: {cust.routerMac})
                                </button>
                              )}
                            </div>
                            {(cust.oltNameHint || cust.sessionDuration) && (
                              <div className="text-[10.5px] font-mono text-[#8D85BA] mt-0.5">
                                {cust.oltNameHint ? `OLT: ${cust.oltNameHint}` : ''}
                                {cust.oltNameHint && cust.sessionDuration ? ' · ' : ''}
                                {cust.sessionDuration ? `Up: ${cust.sessionDuration}` : ''}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[11px] font-semibold ${
                                  !onlineNow ? 'text-rose-400' : 'text-emerald-300'
                                }`}
                              >
                                {!onlineNow ? 'Offline (No ONU)' : 'Online (No ONU)'}
                              </span>
                              {!readOnly && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(cust)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 cursor-pointer"
                                >
                                  <Link2 className="w-3 h-3" />
                                  <span>Link ONU</span>
                                </button>
                              )}
                            </div>
                            {(cust.routerMac || cust.onuPortHint || cust.oltNameHint) && (
                              <div className="text-[10.5px] font-mono text-[#9E97C8]">
                                {cust.routerMac ? `R-MAC: ${cust.routerMac}` : ''}
                                {cust.routerMac && cust.onuPortHint ? ' · ' : ''}
                                {cust.onuPortHint ? `Port: ${cust.onuPortHint}` : ''}
                                {cust.oltNameHint ? ` · ${cust.oltNameHint}` : ''}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono whitespace-nowrap tabular-nums">
                        {onu ? (
                          <>
                            <div
                              className={
                                onu.rxPowerDbm === null || rxWeak
                                  ? 'text-rose-400 font-semibold'
                                  : 'text-emerald-300'
                              }
                            >
                              {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'LOS'}
                            </div>
                            <div className="text-[10.5px] text-cyan-300">
                              {Math.round(onu.distanceKm * 1000).toLocaleString()} m
                            </div>
                          </>
                        ) : (
                          <span className="text-[#7870A6]">--</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right font-mono whitespace-nowrap tabular-nums">
                        {onu ? (
                          <>
                            <span className="inline-flex items-center gap-0.5 text-violet-300">
                              <ArrowDown className="w-3 h-3" />
                              {onu.rxMbps.toFixed(1)}
                            </span>
                            <span className="text-[#6F669E] mx-1">/</span>
                            <span className="inline-flex items-center gap-0.5 text-cyan-300">
                              <ArrowUp className="w-3 h-3" />
                              {onu.txMbps.toFixed(1)}
                            </span>
                          </>
                        ) : (
                          <span className="text-[#7870A6]">--</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => setRemoteRouterTarget({ customer: cust, onu })}
                          title="Remote Router Login & Setup (দূর থেকে কাস্টমারের রাউটারে লগইন ও সেট-আপ)"
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded font-medium cursor-pointer align-middle border ${
                            cust.remoteRouter?.setupStatus === 'ready'
                              ? 'bg-sky-600/90 hover:bg-sky-500 text-white border-sky-400/50'
                              : cust.sessionIp
                              ? 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border-sky-500/40'
                              : 'bg-slate-700/60 hover:bg-slate-600/80 text-slate-200 border-slate-500/40'
                          }`}
                        >
                          <Router className="w-3 h-3" />
                          <span>Router</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSpeedTestTarget({ customer: cust, onu })}
                          title="Run Customer Speed Test Visual Graph (Ping, Power, Length, LOS)"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/85 hover:bg-emerald-500 text-white font-medium cursor-pointer align-middle"
                        >
                          <Gauge className="w-3 h-3" />
                          <span>
                            {cust.lastSpeedDownMbps !== undefined
                              ? `${cust.lastSpeedDownMbps.toFixed(0)}M / ${cust.lastSpeedPingMs ?? '--'}ms`
                              : 'Speed Test'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                buildCustomerLifetimeSpeedTestLink(cust)
                              );
                              setCopiedRowCode(cust.customerCode);
                              setTimeout(() => setCopiedRowCode(null), 2000);
                            } catch {
                              // ignore
                            }
                          }}
                          title="Copy Customer's Lifetime Auto Speed Test Link"
                          className="p-1.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 cursor-pointer align-middle"
                        >
                          {copiedRowCode === cust.customerCode ? (
                            <Check className="w-3.5 h-3.5 text-emerald-300" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <a
                          href={resolveCustomerExternalSpeedUrl(cust)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open nPerf BD Speed Test Link"
                          className="inline-flex p-1.5 rounded bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border border-teal-500/35 align-middle"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTrendCustomerId(cust.id);
                            const el = document.getElementById('customer-firestore-trends-section');
                            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          title="View Historical Download/Upload, Ping & Power Trends (Firestore)"
                          className="p-1.5 rounded bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/35 cursor-pointer align-middle"
                        >
                          <TrendingUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusMapCustomerId(cust.id);
                            setGeoMapOpen(true);
                            setTimeout(() => {
                              document
                                .getElementById('customers-google-map-panel')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }, 80);
                          }}
                          title="View Customer Info on Google Map"
                          className="p-1.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 cursor-pointer align-middle"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </button>
                        {onu && (
                          <>
                            <button
                              type="button"
                              onClick={() => onInspectLine(onu)}
                              title="Inspect RX/TX/Length/TJ/Splitter Faults"
                              className="px-2 py-1 rounded bg-violet-600/85 hover:bg-violet-500 text-white font-medium cursor-pointer align-middle"
                            >
                              Line Faults
                            </button>
                            {onOpenCustomerFiberMap && (
                              <button
                                type="button"
                                onClick={() => onOpenCustomerFiberMap(onu.id)}
                                title="Office -> TJ -> Splitter -> ONU + Router Google Map & Live Graph"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 font-medium cursor-pointer align-middle"
                              >
                                <MapPin className="w-3 h-3" />
                                <span>TJ Map</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenFiberAudit(onu.id)}
                              title="Run MAC Fiber Loss Audit"
                              className="p-1.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 cursor-pointer align-middle"
                            >
                              <Activity className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <a
                          href={cust.portalUrl || primaryCustomerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open Customer Web Portal"
                          className="inline-flex p-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 align-middle"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                        {!readOnly && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(cust)}
                              title="Edit Customer & ONU Link"
                              className="p-1.5 rounded bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer align-middle"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteCustomer(cust.id)}
                              title="Delete Customer"
                              className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer align-middle"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-[#251E58] text-xs text-[#9E97C8]">
          <div className="font-mono tabular-nums">
            Showing {filteredCustomers.length === 0 ? 0 : (safePage - 1) * effectivePageSize + 1}–
            {Math.min(safePage * effectivePageSize, filteredCustomers.length)} of{' '}
            <span className="text-white font-semibold">{filteredCustomers.length}</span> Customers
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded bg-[#231C5A] hover:bg-[#31287A] disabled:opacity-40 text-white cursor-pointer"
            >
              Prev
            </button>
            <span className="px-2 font-mono text-white tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded bg-[#231C5A] hover:bg-[#31287A] disabled:opacity-40 text-white cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Customer Historical Download/Upload, Ping & Power Trends (Synced Firebase Firestore) */}
      <CustomerHistoricalTrendsChart
        customers={customers}
        selectedCustomer={
          customers.find((c) => c.id === selectedTrendCustomerId) ||
          filteredCustomers[0] ||
          customers[0] ||
          null
        }
        onSelectCustomer={(id) => setSelectedTrendCustomerId(id)}
        onuById={onuById}
        allOnus={onus}
        firebaseUserEmail={firebaseUserEmail}
        onSignInFirebase={onSignInFirebase}
        onRunSpeedTest={(cust, linkedOnu) => setSpeedTestTarget({ customer: cust, onu: linkedOnu })}
      />

      {/* Add / Edit Customer & ONU Link Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
          <div className="w-full max-w-2xl max-h-[92vh] rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-[#140E38] border-b border-[#2D2468] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm sm:text-base font-semibold text-white">
                  {editingCustomer
                    ? `Edit Customer — ${editingCustomer.fullName}`
                    : 'নতুন কাস্টমার যুক্ত করুন ও ONU লিংক করুন'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitForm}
              className="flex-1 overflow-y-auto p-5 space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#9E97C8] mb-1">Customer Full Name *</label>
                  <input
                    type="text"
                    required
                    value={formFullName}
                    onChange={(e) => setFormFullName(e.target.value)}
                    placeholder="e.g. Md. Harun Mia"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9E97C8] mb-1">Customer / PPPoE ID</label>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="DIP-1025"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                  />
                </div>

                <div>
                  <label className="block text-[#9E97C8] mb-1">Phone / Contact Number *</label>
                  <input
                    type="text"
                    required
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9E97C8] mb-1">Email (Optional)</label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[#9E97C8] mb-1">Installation Address *</label>
                  <input
                    type="text"
                    required
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    placeholder="House / Bazar / Road, Bhola"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-[#9E97C8] mb-1">Area / Zone</label>
                  <input
                    type="text"
                    value={formArea}
                    onChange={(e) => setFormArea(e.target.value)}
                    placeholder="Bhola Sadar"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9E97C8] mb-1">Installation Date</label>
                  <input
                    type="date"
                    value={formInstallDate}
                    onChange={(e) => setFormInstallDate(e.target.value)}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                  />
                </div>

                <div>
                  <label className="block text-[#9E97C8] mb-1">Package</label>
                  <input
                    type="text"
                    value={formPackage}
                    onChange={(e) => setFormPackage(e.target.value)}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[#9E97C8] mb-1">Monthly Fee (৳)</label>
                    <input
                      type="number"
                      min={0}
                      value={formFee}
                      onChange={(e) => setFormFee(Number(e.target.value))}
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">Billing Status</label>
                    <select
                      value={formBillingStatus}
                      onChange={(e) =>
                        setFormBillingStatus(e.target.value as CustomerProfile['billingStatus'])
                      }
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-2 text-white"
                    >
                      <option value="Active">Active</option>
                      <option value="Due">Due</option>
                      <option value="Suspended">Suspended</option>
                    </select>
                  </div>
                </div>

                <div className="sm:col-span-2 grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div>
                    <label className="block text-[#9E97C8] mb-1">Balance (৳)</label>
                    <input
                      type="number"
                      value={formBalanceBdt}
                      onChange={(e) => setFormBalanceBdt(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">Expiry Date</label>
                    <input
                      type="text"
                      value={formExpiryDate}
                      onChange={(e) => setFormExpiryDate(e.target.value)}
                      placeholder="YYYY-MM-DD"
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">Router MAC</label>
                    <input
                      type="text"
                      value={formRouterMac}
                      onChange={(e) => setFormRouterMac(e.target.value)}
                      placeholder="AA:BB:CC:DD:EE:FF"
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">Session IP</label>
                    <input
                      type="text"
                      value={formSessionIp}
                      onChange={(e) => setFormSessionIp(e.target.value)}
                      placeholder="10.x.x.x"
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">NAS Server</label>
                    <input
                      type="text"
                      value={formNasServer}
                      onChange={(e) => setFormNasServer(e.target.value)}
                      placeholder="MikroTik-NAS"
                      className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-2 font-mono text-white"
                    />
                  </div>
                </div>

                {/* Exact Google Map GPS Coordinates */}
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-2 items-end rounded-lg bg-[#110C2E] border border-[#2E2569] p-2.5">
                  <div>
                    <label className="block text-[#9E97C8] mb-1">GPS Latitude</label>
                    <input
                      type="text"
                      value={formLatitude}
                      onChange={(e) => setFormLatitude(e.target.value)}
                      placeholder="22.685900"
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[#9E97C8] mb-1">GPS Longitude</label>
                    <input
                      type="text"
                      value={formLongitude}
                      onChange={(e) => setFormLongitude(e.target.value)}
                      placeholder="90.648200"
                      className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 font-mono text-white"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={capturingModalGps}
                    onClick={handleCaptureModalGps}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/85 hover:bg-cyan-500 disabled:opacity-60 text-white font-semibold cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{capturingModalGps ? 'Capturing GPS...' : 'Capture Current GPS'}</span>
                  </button>
                </div>
              </div>

              {/* Registered ONU Linking Box */}
              <div className="rounded-xl bg-[#110C2E] border border-[#2E2569] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Link Registered OLT ONU (২৩০+ ONU থেকে বাছাই করুন)</span>
                  </div>
                  {formLinkedOnuId && (
                    <button
                      type="button"
                      onClick={() => setFormLinkedOnuId('')}
                      className="inline-flex items-center gap-1 text-[11px] text-rose-300 hover:underline cursor-pointer"
                    >
                      <Unlink className="w-3 h-3" />
                      <span>Unlink ONU</span>
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  value={onuPickerSearch}
                  onChange={(e) => setOnuPickerSearch(e.target.value)}
                  placeholder="Filter ONU list by MAC, name, PON1-PON4..."
                  className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 text-white placeholder:text-[#7870A6]"
                />

                <select
                  value={formLinkedOnuId}
                  onChange={(e) => setFormLinkedOnuId(e.target.value)}
                  className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white"
                >
                  <option value="">-- No ONU Linked --</option>
                  {pickerFilteredOnus.map((o) => {
                    const existingOwner = linkedOnuToCustomer.get(o.id);
                    const ownedByOther =
                      existingOwner && existingOwner.id !== editingCustomer?.id;
                    return (
                      <option key={o.id} value={o.id}>
                        {o.ponPortId}/ONU {o.onuIndex} · {o.name} ({o.mac}) ·{' '}
                        {o.rxPowerDbm !== null ? `${o.rxPowerDbm} dBm` : o.status}
                        {ownedByOther ? ` [Linked: ${existingOwner.fullName}]` : ''}
                      </option>
                    );
                  })}
                </select>

                {formLinkedOnuId &&
                  linkedOnuToCustomer.get(formLinkedOnuId) &&
                  linkedOnuToCustomer.get(formLinkedOnuId)?.id !== editingCustomer?.id && (
                    <div className="flex items-center gap-1.5 text-[11px] text-amber-300">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        এই ONU-টি বর্তমানে{' '}
                        <strong>{linkedOnuToCustomer.get(formLinkedOnuId)?.fullName}</strong>-এর
                        সাথে লিংক আছে। সেভ করলে নতুন কাস্টমারে ট্রান্সফার হবে।
                      </span>
                    </div>
                  )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[#9E97C8]">Customer Web Portal URL</label>
                    <button
                      type="button"
                      onClick={() => {
                        const digits = formCode.replace(/\D/g, '') || '320224';
                        setFormPortalUrl(
                          `https://admin.bhola.net/mainPage.jsp?id=B4C737D3B118F42EA71F6C3F8990739F&linkname=icustomerdetails&cid=${digits}#`
                        );
                      }}
                      className="text-[10.5px] text-cyan-300 hover:underline cursor-pointer"
                    >
                      Use Bhola.net CID Link
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={formPortalUrl}
                      onChange={(e) => setFormPortalUrl(e.target.value)}
                      placeholder="https://admin.bhola.net/index3.jsp"
                      className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                    />
                    {formPortalUrl && (
                      <a
                        href={formPortalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open Customer Portal URL"
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/35 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open</span>
                      </a>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-[#9E97C8] mb-1">Technician Notes</label>
                  <input
                    type="text"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="Optional splice / pole / billing note"
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>
              </div>

              {/* Lifetime Auto Speed Test Link (nPerf / Custom URL) */}
              <div className="rounded-xl bg-[#110C2E] border border-cyan-500/35 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-cyan-300 flex items-center gap-1.5">
                    <Gauge className="w-3.5 h-3.5" />
                    <span>Lifetime Auto Speed Test Link (nPerf / Custom URL)</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-[11px] text-emerald-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAutoSpeedTest}
                      onChange={(e) => setFormAutoSpeedTest(e.target.checked)}
                      className="rounded border-cyan-500 bg-[#181242] text-emerald-500"
                    />
                    <span>Enable Auto System Speed Test (Lifetime)</span>
                  </label>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="url"
                    value={formSpeedTestUrl}
                    onChange={(e) => setFormSpeedTestUrl(e.target.value)}
                    placeholder="https://www.nperf.com/en/"
                    className="flex-1 rounded-lg bg-[#181242] border border-[#342B75] px-3 py-2 font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setFormSpeedTestUrl(DEFAULT_NPERF_BD_URL)}
                    className="px-2.5 py-2 rounded-lg bg-teal-700/80 hover:bg-teal-600 text-white text-[11px] font-medium whitespace-nowrap cursor-pointer"
                  >
                    Use nPerf BD
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2D2468]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-slate-300 hover:bg-white/[0.06] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{editingCustomer ? 'Save Customer Changes' : 'Save & Link Customer'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {speedTestTarget && (
        <CustomerSpeedTestModal
          customer={speedTestTarget.customer}
          linkedOnu={speedTestTarget.onu}
          onSaveResult={onSaveSpeedTestResult}
          onInspectLine={onInspectLine}
          onUpdateCustomerSpeedLink={onUpdateCustomerSpeedLink}
          onClose={() => setSpeedTestTarget(null)}
        />
      )}

      {remoteRouterTarget && (
        <RemoteRouterSetupModal
          customer={
            customers.find((c) => c.id === remoteRouterTarget.customer.id) ||
            remoteRouterTarget.customer
          }
          linkedOnu={remoteRouterTarget.onu}
          readOnly={readOnly}
          onSaveRouterConfig={(customerId: string, config: CustomerRouterConfig) => {
            if (!customerId.startsWith('temp-')) {
              onUpdateCustomer(customerId, { remoteRouter: config });
            }
          }}
          onClose={() => setRemoteRouterTarget(null)}
        />
      )}
    </div>
  );
});
