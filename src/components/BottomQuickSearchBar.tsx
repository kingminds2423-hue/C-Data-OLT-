import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ExternalLink,
  Phone,
  Search,
  User,
  X,
} from 'lucide-react';
import { CustomerProfile, OltSystemInfo, OnuDevice } from '../types/olt';
import { buildCustomerOnuIndex, normalizeMacHex } from '../utils/customerOnuMatcher';
import { getPonTechTextClass, resolveOnuPonTechnology } from '../utils/ponTechUtils';

type SearchScope = 'all' | 'customers' | 'onus';
type QuickStatusFilter = 'all' | 'online' | 'los' | 'low-rx' | 'offline' | 'due';

interface BottomQuickSearchBarProps {
  lang: 'bn' | 'en';
  systemInfo: OltSystemInfo;
  customers: CustomerProfile[];
  onus: OnuDevice[];
  lowRxThresholdDbm?: number;
  canAccessCustomers: boolean;
  canAccessOnu: boolean;
  canAccessFiberAudit: boolean;
  onInspectLine: (onu: OnuDevice) => void;
  onOpenCustomersTab: () => void;
  onOpenOnuById: (onuId: string) => void;
  onOpenOnuTab: () => void;
  onOpenFiberAudit: (onuId: string) => void;
  /** Desktop slots rendered flanking the persistent bottom quick search */
  desktopLeftSlot?: React.ReactNode;
  desktopRightSlot?: React.ReactNode;
  /** Current location label shown subtly on desktop */
  currentLocationLabel?: string;
  /** Mobile 5-slot navigation dock rendered cleanly below the always-visible quick search */
  mobileNavSlot: React.ReactNode;
}

const INITIAL_RENDER_LIMIT = 30;

function formatDistanceLabel(distanceKm?: number): string | null {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return null;
  }
  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)}m`;
  }
  return `${distanceKm.toFixed(2)}km`;
}

function getBillingTextClass(status: CustomerProfile['billingStatus']): string {
  if (status === 'Active') return 'text-emerald-300';
  if (status === 'Due') return 'text-amber-300';
  return 'text-rose-300';
}

function getOnuStatusTextClass(status: OnuDevice['status']): string {
  if (status === 'Online') return 'text-emerald-300';
  if (status === 'LOS') return 'text-rose-300';
  return 'text-amber-300';
}

export const BottomQuickSearchBar: React.FC<BottomQuickSearchBarProps> = ({
  lang,
  systemInfo,
  customers,
  onus,
  lowRxThresholdDbm = -23,
  canAccessCustomers,
  canAccessOnu,
  canAccessFiberAudit,
  onInspectLine,
  onOpenCustomersTab,
  onOpenOnuById,
  onOpenOnuTab,
  onOpenFiberAudit,
  desktopLeftSlot,
  desktopRightSlot,
  currentLocationLabel,
  mobileNavSlot,
}) => {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [scope, setScope] = useState<SearchScope>('all');
  const [statusFilter, setStatusFilter] = useState<QuickStatusFilter>('all');
  const [showAll, setShowAll] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const desktopInputRef = useRef<HTMLInputElement | null>(null);

  const isBn = lang === 'bn';

  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const isApplePlatform = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
    const platform = uaData?.platform || navigator.platform || navigator.userAgent || '';
    return /mac|iphone|ipad|ipod/i.test(platform);
  }, []);

  const shortcutLabel = isApplePlatform ? '⌘K' : 'Ctrl+K';

  const focusVisibleSearchInput = useCallback((selectText: boolean) => {
    const desktopEl = desktopInputRef.current;
    const mobileEl = mobileInputRef.current;
    const isVisible = (el: HTMLInputElement | null): el is HTMLInputElement =>
      Boolean(el && (el.offsetParent !== null || el.getClientRects().length > 0));

    const targetInput = isVisible(desktopEl)
      ? desktopEl
      : isVisible(mobileEl)
      ? mobileEl
      : window.innerWidth >= 1024
      ? desktopEl
      : mobileEl;

    if (!targetInput) return;
    targetInput.focus({ preventScroll: true });
    if (selectText && targetInput.value) {
      targetInput.select();
    }
  }, []);

  // Close drawer on outside click or Escape; focus search globally on Ctrl+K / Cmd+K or "/"
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        isOpenRef.current &&
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditingField = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      // Global Ctrl+K / Cmd+K (works across all tabs, inputs, and non-English/Bengali keyboard layouts)
      const isKKey = event.code === 'KeyK' || event.key.toLowerCase() === 'k';
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        isKKey
      ) {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(true);
        focusVisibleSearchInput(true);
        return;
      }

      if (
        event.key === '/' &&
        !isEditingField &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        event.preventDefault();
        setIsOpen(true);
        focusVisibleSearchInput(false);
        return;
      }

      if (event.key === 'Escape' && isOpenRef.current) {
        event.preventDefault();
        setIsOpen(false);
        desktopInputRef.current?.blur();
        mobileInputRef.current?.blur();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [focusVisibleSearchInput]);

  // Reset pagination when query or filters change
  useEffect(() => {
    setShowAll(false);
  }, [query, scope, statusFilter]);

  const index = useMemo(() => buildCustomerOnuIndex(onus, customers), [onus, customers]);

  const overviewStats = useMemo(() => {
    let onlineCount = 0;
    let losCount = 0;
    let offlineCount = 0;
    let lowRxCount = 0;
    for (const o of onus) {
      if (o.status === 'Online') onlineCount++;
      else if (o.status === 'LOS') losCount++;
      else offlineCount++;
      if (typeof o.rxPowerDbm === 'number' && o.rxPowerDbm <= lowRxThresholdDbm) {
        lowRxCount++;
      }
    }
    let dueCount = 0;
    for (const c of customers) {
      if (c.billingStatus === 'Due' || c.billingStatus === 'Suspended') {
        dueCount++;
      }
    }
    return {
      totalCustomers: customers.length,
      totalOnus: onus.length,
      onlineCount,
      losCount,
      offlineCount,
      lowRxCount,
      dueCount,
    };
  }, [customers, onus, lowRxThresholdDbm]);

  const filteredResults = useMemo(() => {
    const rawQuery = query.trim();
    const q = rawQuery.toLowerCase();
    const qCompact = q.replace(/[:\-\s.]/g, '');
    const qDigits = q.replace(/\D/g, '');

    const matchText = (val?: string | number | null): boolean => {
      if (val === null || val === undefined) return false;
      const str = String(val);
      if (!str) return false;
      const lower = str.toLowerCase();
      if (lower.includes(q)) return true;
      if (qCompact.length >= 2 && lower.replace(/[:\-\s.]/g, '').includes(qCompact)) {
        return true;
      }
      return false;
    };

    const matchPhone = (val?: string | null): boolean => {
      if (!val) return false;
      if (val.toLowerCase().includes(q)) return true;
      if (qDigits.length >= 3 && val.replace(/\D/g, '').includes(qDigits)) return true;
      return false;
    };

    const matchStatusOnu = (onu: OnuDevice | null): boolean => {
      if (statusFilter === 'all') return true;
      if (!onu) return false;
      if (statusFilter === 'online') return onu.status === 'Online';
      if (statusFilter === 'los') return onu.status === 'LOS';
      if (statusFilter === 'offline') {
        return onu.status === 'Offline' || onu.status === 'Dying Gasp';
      }
      if (statusFilter === 'low-rx') {
        return typeof onu.rxPowerDbm === 'number' && onu.rxPowerDbm <= lowRxThresholdDbm;
      }
      return false;
    };

    const matchStatusCustomer = (c: CustomerProfile, linkedOnu: OnuDevice | null): boolean => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'due') {
        return c.billingStatus === 'Due' || c.billingStatus === 'Suspended';
      }
      return matchStatusOnu(linkedOnu);
    };

    const matchedCustomers: Array<{
      customer: CustomerProfile;
      linkedOnu: OnuDevice | null;
      matchReason: string;
    }> = [];

    const matchedOnuIdsFromCustomers = new Set<string>();

    if (scope === 'all' || scope === 'customers') {
      for (const c of customers) {
        const linkedOnu = index.getOnuForCustomer(c);
        if (!matchStatusCustomer(c, linkedOnu)) continue;

        let matchReason = '';
        if (!rawQuery) {
          matchReason = linkedOnu ? 'Linked' : 'Unlinked';
        } else if (matchPhone(c.phone)) {
          matchReason = 'Phone';
        } else if (matchText(c.routerMac)) {
          matchReason = 'Router MAC';
        } else if (
          matchText(c.sessionIp) ||
          matchText(c.remoteRouter?.accessHost) ||
          matchText(c.remoteRouter?.lanIp)
        ) {
          matchReason = 'IP';
        } else if (matchText(c.customerCode)) {
          matchReason = 'Code';
        } else if (matchText(c.fullName)) {
          matchReason = 'Name';
        } else if (matchText(c.address) || matchText(c.areaZone)) {
          matchReason = 'Area';
        } else if (matchText(c.packageName) || matchText(c.billingStatus) || matchText(c.portalStatusLabel)) {
          matchReason = 'Plan';
        } else if (matchText(c.oltNameHint) || matchText(c.onuPortHint)) {
          matchReason = 'OLT Hint';
        } else if (linkedOnu) {
          if (matchText(linkedOnu.mac)) matchReason = 'ONU MAC';
          else if ((linkedOnu.clientMacs || []).some((m) => matchText(m))) matchReason = 'Client MAC';
          else if (matchText(linkedOnu.sn)) matchReason = 'ONU SN';
          else if (matchText(linkedOnu.ip)) matchReason = 'ONU IP';
          else if (matchText(linkedOnu.ponPortId) || matchText(`${linkedOnu.ponPortId}:${linkedOnu.onuIndex}`)) {
            matchReason = 'PON';
          } else if (matchText(linkedOnu.oltLabel) || matchText(linkedOnu.oltHost)) {
            matchReason = 'OLT';
          } else if (matchText(linkedOnu.name) || matchText(linkedOnu.location)) {
            matchReason = 'ONU';
          }
        }

        if (matchReason) {
          matchedCustomers.push({ customer: c, linkedOnu, matchReason });
          if (linkedOnu) {
            matchedOnuIdsFromCustomers.add(linkedOnu.id);
          }
        }
      }
    }

    const matchedOnus: Array<{
      onu: OnuDevice;
      linkedCustomer: CustomerProfile | null;
      matchReason: string;
    }> = [];

    if (scope === 'all' || scope === 'onus') {
      for (const o of onus) {
        // In 'all' mode, avoid showing duplicate rows for ONUs already shown inline under their customer
        if (scope === 'all' && matchedOnuIdsFromCustomers.has(o.id)) continue;

        const linkedCustomer = index.getCustomerForOnu(o);

        if (statusFilter === 'due') {
          if (
            !linkedCustomer ||
            (linkedCustomer.billingStatus !== 'Due' && linkedCustomer.billingStatus !== 'Suspended')
          ) {
            continue;
          }
        } else if (!matchStatusOnu(o)) {
          continue;
        }

        let matchReason = '';
        if (!rawQuery) {
          matchReason = o.status;
        } else if (matchText(o.mac)) {
          matchReason = 'ONU MAC';
        } else if ((o.clientMacs || []).some((m) => matchText(m))) {
          matchReason = 'Router MAC';
        } else if (matchText(o.ip)) {
          matchReason = 'IP';
        } else if (matchText(o.sn)) {
          matchReason = 'SN';
        } else if (matchText(o.ponPortId) || matchText(`${o.ponPortId}:${o.onuIndex}`)) {
          matchReason = 'PON';
        } else if (matchText(o.oltLabel) || matchText(o.oltHost)) {
          matchReason = 'OLT';
        } else if (matchText(o.name) || matchText(o.location)) {
          matchReason = 'ONU';
        } else if (matchText(o.lineProfile) || matchText(o.vlanId) || matchText(o.offlineReason)) {
          matchReason = 'Profile';
        } else if (
          linkedCustomer &&
          (matchPhone(linkedCustomer.phone) ||
            matchText(linkedCustomer.fullName) ||
            matchText(linkedCustomer.customerCode) ||
            matchText(linkedCustomer.sessionIp) ||
            matchText(linkedCustomer.routerMac) ||
            matchText(linkedCustomer.areaZone))
        ) {
          matchReason = matchPhone(linkedCustomer.phone) ? 'Phone' : 'Customer';
        }

        if (matchReason) {
          matchedOnus.push({ onu: o, linkedCustomer, matchReason });
        }
      }
    }

    // Prioritize problem lines (LOS / Offline / Low Rx) when browsing with no query
    if (!rawQuery && statusFilter === 'all') {
      matchedCustomers.sort((a, b) => {
        const score = (c: CustomerProfile, o: OnuDevice | null) => {
          if (o?.status === 'LOS') return 0;
          if (o && typeof o.rxPowerDbm === 'number' && o.rxPowerDbm <= lowRxThresholdDbm) return 1;
          if (o?.status === 'Offline' || o?.status === 'Dying Gasp') return 2;
          if (c.billingStatus === 'Suspended' || c.billingStatus === 'Due') return 3;
          return 4;
        };
        return score(a.customer, a.linkedOnu) - score(b.customer, b.linkedOnu);
      });
      matchedOnus.sort((a, b) => {
        const score = (o: OnuDevice) => {
          if (o.status === 'LOS') return 0;
          if (typeof o.rxPowerDbm === 'number' && o.rxPowerDbm <= lowRxThresholdDbm) return 1;
          if (o.status === 'Offline' || o.status === 'Dying Gasp') return 2;
          return 3;
        };
        return score(a.onu) - score(b.onu);
      });
    }

    return {
      query: rawQuery,
      customers: matchedCustomers,
      onus: matchedOnus,
      totalCount: matchedCustomers.length + matchedOnus.length,
    };
  }, [query, scope, statusFilter, customers, onus, index, lowRxThresholdDbm]);

  const handleCopySummary = useCallback(
    (key: string, customer: CustomerProfile | null, onu: OnuDevice | null) => {
      const parts: string[] = [];
      if (customer) {
        parts.push(`${customer.fullName} (${customer.customerCode})`);
        if (customer.phone) parts.push(`Phone: ${customer.phone}`);
        parts.push(`Billing: ${customer.billingStatus}`);
        if (customer.packageName) parts.push(`Plan: ${customer.packageName}`);
        if (customer.areaZone || customer.address) {
          parts.push(`Area: ${customer.areaZone || customer.address}`);
        }
        if (customer.routerMac) parts.push(`Router MAC: ${customer.routerMac}`);
        if (customer.sessionIp) parts.push(`IP: ${customer.sessionIp}`);
      }
      if (onu) {
        const oltName = onu.oltLabel || onu.oltHost || systemInfo.hostname;
        parts.push(
          `OLT: ${oltName} | ${onu.ponPortId}:${onu.onuIndex} (${onu.status})`
        );
        if (typeof onu.rxPowerDbm === 'number') {
          parts.push(`RX: ${onu.rxPowerDbm.toFixed(2)} dBm`);
        }
        if (typeof onu.txPowerDbm === 'number') {
          parts.push(`TX: ${onu.txPowerDbm.toFixed(2)} dBm`);
        }
        const dist = formatDistanceLabel(onu.distanceKm);
        if (dist) parts.push(`Dist: ${dist}`);
        if (onu.mac) parts.push(`ONU MAC: ${onu.mac}`);
        if (onu.sn) parts.push(`SN: ${onu.sn}`);
      }
      const text = parts.join(' | ');
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => undefined);
      }
      setCopiedId(key);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === key ? null : prev));
      }, 1600);
    },
    [systemInfo.hostname]
  );

  const visibleCustomers = useMemo(() => {
    if (showAll) return filteredResults.customers;
    return filteredResults.customers.slice(0, INITIAL_RENDER_LIMIT);
  }, [filteredResults.customers, showAll]);

  const remainingSlots = useMemo(() => {
    if (showAll) return filteredResults.onus.length;
    return Math.max(0, INITIAL_RENDER_LIMIT - visibleCustomers.length);
  }, [showAll, filteredResults.onus.length, visibleCustomers.length]);

  const visibleOnus = useMemo(() => {
    if (showAll) return filteredResults.onus;
    if (scope === 'onus') return filteredResults.onus.slice(0, INITIAL_RENDER_LIMIT);
    return filteredResults.onus.slice(0, remainingSlots);
  }, [filteredResults.onus, showAll, scope, remainingSlots]);

  const hiddenCount =
    filteredResults.totalCount - (visibleCustomers.length + visibleOnus.length);

  const hasActiveFilter = query.trim().length > 0 || statusFilter !== 'all' || scope !== 'all';

  const placeholderText = isBn
    ? 'কাস্টমার, ফোন, MAC, IP, PON বা OLT খুঁজুন...'
    : 'Quick search customer, phone, MAC, IP, PON, OLT...';

  const renderSearchInput = (inputRef: React.RefObject<HTMLInputElement | null>, compact: boolean) => (
    <div
      className={`flex items-center gap-2 rounded-xl bg-[#0F172A] border transition-colors ${
        isOpen
          ? 'border-cyan-400/80 ring-1 ring-cyan-400/25'
          : 'border-slate-700/80 focus-within:border-cyan-400/80 focus-within:ring-1 focus-within:ring-cyan-400/25'
      } ${compact ? 'h-10 px-2.5' : 'h-10 px-3 w-full'}`}
    >
      <Search className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!isOpen) setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        placeholder={placeholderText}
        aria-label={
          isBn
            ? 'কাস্টমার ও OLT দ্রুত সার্চ করুন'
            : 'Quick search all customers and OLT information'
        }
        className="w-full min-w-0 bg-transparent text-xs sm:text-[13px] text-white placeholder:text-slate-400 focus:outline-none font-sans"
      />
      {(query.trim() || statusFilter !== 'all') && (
        <span className="text-[11px] font-mono tabular-nums text-cyan-300 whitespace-nowrap shrink-0">
          {filteredResults.totalCount}
        </span>
      )}
      {!compact && !query && !isOpen && (
        <kbd
          title={
            isBn
              ? `কুইক সার্চে ফোকাস করতে ${shortcutLabel} বা / চাপুন`
              : `Press ${shortcutLabel} or / to focus quick search`
          }
          className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded bg-[#080D1A] border border-slate-700/80 text-[10px] font-mono text-slate-400 whitespace-nowrap shrink-0"
        >
          {shortcutLabel}
        </kbd>
      )}
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery('');
            inputRef.current?.focus();
          }}
          aria-label={isBn ? 'সার্চ মুছুন' : 'Clear search'}
          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-label={
          isOpen
            ? isBn
              ? 'ফলাফল বন্ধ করুন'
              : 'Collapse quick search results'
            : isBn
            ? 'সব কাস্টমার ও OLT তথ্য দেখুন'
            : 'Show all customer and OLT info'
        }
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-cyan-300 hover:text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
      >
        <span className="hidden sm:inline">{isOpen ? (isBn ? 'বন্ধ' : 'Hide') : isBn ? 'সব' : 'All'}</span>
        {isOpen ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
        )}
      </button>
    </div>
  );

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Upward Slide Panel Showing All Customer + OLT Information */}
      {isOpen && (
        <div
          role="dialog"
          aria-label={
            isBn
              ? 'কাস্টমার ও OLT কুইক সার্চ ফলাফল'
              : 'Customer and OLT quick search results'
          }
          className="absolute left-2 right-2 sm:left-4 sm:right-4 bottom-full mb-2 z-50 max-w-4xl mx-auto rounded-2xl bg-[#0D1426] border border-slate-700/80 shadow-[0_-16px_48px_-10px_rgba(2,6,23,0.78)] flex flex-col overflow-hidden max-h-[68vh] sm:max-h-[72vh]"
        >
          {/* Drawer Header & Live Summary */}
          <div className="px-3.5 py-2.5 bg-[#080D1A] border-b border-slate-800/80 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span className="font-display font-semibold text-white whitespace-nowrap">
                    {isBn ? 'কুইক সার্চ' : 'Quick Search'}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {overviewStats.totalCustomers} {isBn ? 'কাস্টমার' : 'Cust'}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {overviewStats.totalOnus} ONU
                  </span>
                  <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[11px] text-emerald-300 tabular-nums hidden sm:inline">
                    {overviewStats.onlineCount} Online
                  </span>
                  {overviewStats.losCount > 0 && (
                    <>
                      <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[11px] text-rose-300 tabular-nums hidden sm:inline">
                        {overviewStats.losCount} LOS
                      </span>
                    </>
                  )}
                  {overviewStats.lowRxCount > 0 && (
                    <>
                      <span className="text-slate-600 hidden md:inline" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[11px] text-amber-300 tabular-nums hidden md:inline">
                        {overviewStats.lowRxCount} Low Rx
                      </span>
                    </>
                  )}
                  {overviewStats.dueCount > 0 && (
                    <>
                      <span className="text-slate-600 hidden md:inline" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[11px] text-amber-300 tabular-nums hidden md:inline">
                        {overviewStats.dueCount} Due
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setScope('all');
                      setStatusFilter('all');
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    {isBn ? 'রিসেট' : 'Reset'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scope & Status Interactive Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0F172A] border border-slate-800/80">
                {(
                  [
                    { id: 'all', label: isBn ? 'সব' : 'All' },
                    { id: 'customers', label: isBn ? 'কাস্টমার' : 'Customers' },
                    { id: 'onus', label: 'ONUs' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setScope(item.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                      scope === item.id
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {(
                  [
                    { id: 'all', label: isBn ? 'সব স্ট্যাটাস' : 'All Status' },
                    { id: 'online', label: `Online (${overviewStats.onlineCount})` },
                    { id: 'los', label: `LOS (${overviewStats.losCount})` },
                    {
                      id: 'low-rx',
                      label: `Rx≤${lowRxThresholdDbm} (${overviewStats.lowRxCount})`,
                    },
                    { id: 'offline', label: `Offline (${overviewStats.offlineCount})` },
                    { id: 'due', label: `Due (${overviewStats.dueCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() =>
                      setStatusFilter((prev) => (prev === f.id ? 'all' : f.id))
                    }
                    className={`px-2 py-1 rounded-md text-[11px] font-medium font-mono tabular-nums cursor-pointer whitespace-nowrap transition-colors ${
                      statusFilter === f.id
                        ? f.id === 'los'
                          ? 'bg-rose-600 text-white'
                          : f.id === 'low-rx' || f.id === 'due' || f.id === 'offline'
                          ? 'bg-amber-600 text-white'
                          : f.id === 'online'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-sky-600 text-white'
                        : 'bg-[#0F172A] text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800/80'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Scrollable Unified Customer + OLT Results List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
            {filteredResults.totalCount === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm font-medium text-slate-200">
                  {isBn
                    ? 'কোনো কাস্টমার বা ONU পাওয়া যায়নি'
                    : 'No matching customers or ONUs found'}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {query.trim()
                    ? isBn
                      ? `“${query.trim()}” এর সাথে মিলিয়ে কোনো তথ্য নেই — নাম, ফোন, MAC, IP বা PON পোর্ট দিয়ে আবার চেষ্টা করুন।`
                      : `No match for “${query.trim()}”. Try name, phone, MAC, IP, SN, or PON port.`
                    : isBn
                    ? 'বর্তমান ফিল্টারে কোনো তথ্য নেই।'
                    : 'No records match the selected filter.'}
                </p>
              </div>
            ) : (
              <>
                {visibleCustomers.length > 0 && (
                  <div>
                    <div className="sticky top-0 z-10 flex items-center justify-between px-3.5 py-1.5 bg-[#080D1A]/95 backdrop-blur-sm border-b border-slate-800/80">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300">
                        <User className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {isBn ? 'কাস্টমার ও লিংকড OLT' : 'Customers & Linked OLT'} (
                          <span className="tabular-nums">{filteredResults.customers.length}</span>)
                        </span>
                      </span>
                      {canAccessCustomers && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsOpen(false);
                            onOpenCustomersTab();
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          <span>{isBn ? 'কাস্টমার পোর্টাল' : 'Customer Portal'}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-slate-800/80">
                      {visibleCustomers.map(({ customer, linkedOnu, matchReason }) => {
                        const rowKey = `cust-${customer.id}`;
                        const displayIp =
                          customer.sessionIp ||
                          customer.remoteRouter?.accessHost ||
                          linkedOnu?.ip ||
                          '—';
                        const displayMac = customer.routerMac || linkedOnu?.mac || '—';
                        const distLabel = linkedOnu
                          ? formatDistanceLabel(linkedOnu.distanceKm)
                          : null;
                        const oltLabel =
                          linkedOnu?.oltLabel ||
                          linkedOnu?.oltHost ||
                          customer.oltNameHint ||
                          systemInfo.hostname;
                        const isLowRx =
                          linkedOnu &&
                          typeof linkedOnu.rxPowerDbm === 'number' &&
                          linkedOnu.rxPowerDbm <= lowRxThresholdDbm;
                        const onuTech = linkedOnu
                          ? resolveOnuPonTechnology(linkedOnu)
                          : null;

                        return (
                          <div
                            key={rowKey}
                            onClick={() => {
                              setIsOpen(false);
                              if (linkedOnu) {
                                onInspectLine(linkedOnu);
                              } else if (canAccessCustomers) {
                                onOpenCustomersTab();
                              }
                            }}
                            className="px-3.5 py-2.5 hover:bg-slate-800/60 cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              {/* Line 1: Customer Name, Code, Billing Status, Plan */}
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                <span className="font-semibold text-white">
                                  {customer.fullName}
                                </span>
                                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                  {customer.customerCode}
                                </span>
                                <span className="text-slate-600" aria-hidden="true">
                                  ·
                                </span>
                                <span
                                  className={`font-semibold text-[11px] ${getBillingTextClass(
                                    customer.billingStatus
                                  )}`}
                                >
                                  {customer.billingStatus}
                                </span>
                                {customer.packageName && (
                                  <>
                                    <span className="text-slate-600" aria-hidden="true">
                                      ·
                                    </span>
                                    <span className="text-[11px] text-slate-300">
                                      {customer.packageName}
                                    </span>
                                  </>
                                )}
                                {typeof customer.balanceBdt === 'number' &&
                                  customer.balanceBdt > 0 && (
                                    <>
                                      <span className="text-slate-600" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="font-mono text-[11px] text-amber-300 tabular-nums">
                                        ৳{customer.balanceBdt}
                                      </span>
                                    </>
                                  )}
                                {query.trim() && (
                                  <>
                                    <span className="text-slate-600" aria-hidden="true">
                                      ·
                                    </span>
                                    <span className="text-[10.5px] font-mono text-cyan-300">
                                      {matchReason}
                                    </span>
                                  </>
                                )}
                              </div>

                              {/* Line 2: Phone, Area, IP, MAC */}
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-slate-300 tabular-nums">
                                {customer.phone && (
                                  <a
                                    href={`tel:${customer.phone}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-emerald-300 hover:underline font-semibold"
                                  >
                                    <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    {customer.phone}
                                  </a>
                                )}
                                {(customer.areaZone || customer.address) && (
                                  <span className="font-sans text-slate-400 truncate max-w-[200px]">
                                    {customer.areaZone || customer.address}
                                  </span>
                                )}
                                <span className="text-sky-300">IP {displayIp}</span>
                                <span className="text-slate-300">MAC {displayMac}</span>
                              </div>

                              {/* Line 3: Linked OLT & Optical Telemetry */}
                              {linkedOnu ? (
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-400 tabular-nums">
                                  <span className="text-slate-300 font-medium">
                                    {oltLabel}
                                  </span>
                                  <span className="text-cyan-300 font-semibold">
                                    {linkedOnu.ponPortId}:{linkedOnu.onuIndex}
                                  </span>
                                  {onuTech && (
                                    <span className={getPonTechTextClass(onuTech)}>
                                      {onuTech}
                                    </span>
                                  )}
                                  <span className="text-slate-600" aria-hidden="true">
                                    ·
                                  </span>
                                  <span
                                    className={`font-semibold ${getOnuStatusTextClass(
                                      linkedOnu.status
                                    )}`}
                                  >
                                    {linkedOnu.status}
                                  </span>
                                  {typeof linkedOnu.rxPowerDbm === 'number' && (
                                    <span
                                      className={`font-semibold ${
                                        isLowRx ? 'text-amber-300' : 'text-emerald-300'
                                      }`}
                                    >
                                      Rx {linkedOnu.rxPowerDbm.toFixed(2)} dBm
                                    </span>
                                  )}
                                  {typeof linkedOnu.txPowerDbm === 'number' && (
                                    <span>Tx {linkedOnu.txPowerDbm.toFixed(2)} dBm</span>
                                  )}
                                  {distLabel && <span>{distLabel}</span>}
                                  {linkedOnu.mac &&
                                    normalizeMacHex(linkedOnu.mac) !==
                                      normalizeMacHex(customer.routerMac) && (
                                      <span>ONU {linkedOnu.mac}</span>
                                    )}
                                  {linkedOnu.sn && <span>SN {linkedOnu.sn}</span>}
                                </div>
                              ) : (
                                <div className="text-[11px] font-mono text-slate-400">
                                  {isBn
                                    ? 'OLT পোর্ট: লিংক করা নেই'
                                    : 'OLT Link: Not linked'}
                                  {customer.onuPortHint ? ` · Hint ${customer.onuPortHint}` : ''}
                                </div>
                              )}
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              {linkedOnu && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsOpen(false);
                                    onInspectLine(linkedOnu);
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/40 text-[11px] font-semibold text-cyan-200 cursor-pointer whitespace-nowrap transition-colors"
                                >
                                  {isBn ? 'চেক' : 'Inspect'}
                                </button>
                              )}
                              {linkedOnu && canAccessFiberAudit && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsOpen(false);
                                    onOpenFiberAudit(linkedOnu.id);
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-semibold text-slate-200 cursor-pointer whitespace-nowrap transition-colors inline-flex items-center gap-1"
                                >
                                  <Activity className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                                  <span>{isBn ? 'ফাইবার' : 'Fiber'}</span>
                                </button>
                              )}
                              {canAccessCustomers && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsOpen(false);
                                    onOpenCustomersTab();
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-semibold text-slate-200 cursor-pointer whitespace-nowrap transition-colors"
                                >
                                  {isBn ? 'প্রোফাইল' : 'Profile'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopySummary(rowKey, customer, linkedOnu);
                                }}
                                title={isBn ? 'সব তথ্য কপি করুন' : 'Copy info summary'}
                                aria-label={isBn ? 'সব তথ্য কপি করুন' : 'Copy info summary'}
                                className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white cursor-pointer transition-colors"
                              >
                                {copiedId === rowKey ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {visibleOnus.length > 0 && (
                  <div>
                    <div className="sticky top-0 z-10 flex items-center justify-between px-3.5 py-1.5 bg-[#080D1A]/95 backdrop-blur-sm border-b border-slate-800/80">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                        <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {scope === 'all'
                            ? isBn
                              ? 'অন্যান্য OLT ONU'
                              : 'Additional OLT ONUs'
                            : isBn
                            ? 'OLT ONU তালিকা'
                            : 'OLT ONUs'}{' '}
                          (<span className="tabular-nums">{filteredResults.onus.length}</span>)
                        </span>
                      </span>
                      {canAccessOnu && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsOpen(false);
                            onOpenOnuTab();
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          <span>{isBn ? 'ONU মডিউল' : 'Open ONUs'}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-slate-800/80">
                      {visibleOnus.map(({ onu, linkedCustomer, matchReason }) => {
                        const rowKey = `onu-${onu.id}`;
                        const distLabel = formatDistanceLabel(onu.distanceKm);
                        const oltLabel = onu.oltLabel || onu.oltHost || systemInfo.hostname;
                        const isLowRx =
                          typeof onu.rxPowerDbm === 'number' &&
                          onu.rxPowerDbm <= lowRxThresholdDbm;
                        const onuTech = resolveOnuPonTechnology(onu);

                        return (
                          <div
                            key={rowKey}
                            onClick={() => {
                              setIsOpen(false);
                              onInspectLine(onu);
                            }}
                            className="px-3.5 py-2.5 hover:bg-slate-800/60 cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              {/* Line 1: ONU Name, PON Port, Status, Optical Power, Distance */}
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                <span className="font-semibold text-white">{onu.name}</span>
                                <span className="font-mono text-[11px] text-cyan-300 font-semibold tabular-nums">
                                  {onu.ponPortId}:{onu.onuIndex}
                                </span>
                                <span className={`font-mono text-[11px] ${getPonTechTextClass(onuTech)}`}>
                                  {onuTech}
                                </span>
                                <span className="text-slate-600" aria-hidden="true">
                                  ·
                                </span>
                                <span
                                  className={`text-[11px] font-semibold ${getOnuStatusTextClass(
                                    onu.status
                                  )}`}
                                >
                                  {onu.status}
                                </span>
                                {typeof onu.rxPowerDbm === 'number' && (
                                  <span
                                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                                      isLowRx ? 'text-amber-300' : 'text-emerald-300'
                                    }`}
                                  >
                                    Rx {onu.rxPowerDbm.toFixed(2)} dBm
                                  </span>
                                )}
                                {typeof onu.txPowerDbm === 'number' && (
                                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                    Tx {onu.txPowerDbm.toFixed(2)} dBm
                                  </span>
                                )}
                                {distLabel && (
                                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                    {distLabel}
                                  </span>
                                )}
                                {query.trim() && (
                                  <>
                                    <span className="text-slate-600" aria-hidden="true">
                                      ·
                                    </span>
                                    <span className="text-[10.5px] font-mono text-emerald-300">
                                      {matchReason}
                                    </span>
                                  </>
                                )}
                              </div>

                              {/* Line 2: OLT, MAC, SN, IP, VLAN, Offline Reason */}
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono text-slate-300 tabular-nums">
                                <span className="text-slate-400">{oltLabel}</span>
                                <span>MAC {onu.mac}</span>
                                {onu.sn && <span className="text-slate-400">SN {onu.sn}</span>}
                                <span className="text-sky-300">IP {onu.ip || '—'}</span>
                                {onu.vlanId > 0 && (
                                  <span className="text-slate-400">VLAN {onu.vlanId}</span>
                                )}
                                {onu.status !== 'Online' && onu.offlineReason && (
                                  <span className="text-rose-300">{onu.offlineReason}</span>
                                )}
                              </div>

                              {/* Line 3: Linked Customer Info */}
                              {linkedCustomer && (
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                                  <span className="text-slate-200 font-medium">
                                    {linkedCustomer.fullName}
                                  </span>
                                  <span className="font-mono tabular-nums">
                                    {linkedCustomer.customerCode}
                                  </span>
                                  <span
                                    className={`font-semibold ${getBillingTextClass(
                                      linkedCustomer.billingStatus
                                    )}`}
                                  >
                                    {linkedCustomer.billingStatus}
                                  </span>
                                  {linkedCustomer.phone && (
                                    <a
                                      href={`tel:${linkedCustomer.phone}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 font-mono text-emerald-300 hover:underline font-semibold tabular-nums"
                                    >
                                      <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      {linkedCustomer.phone}
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setIsOpen(false);
                                  onInspectLine(onu);
                                }}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200 cursor-pointer whitespace-nowrap transition-colors"
                              >
                                {isBn ? 'চেক' : 'Inspect'}
                              </button>
                              {canAccessFiberAudit && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsOpen(false);
                                    onOpenFiberAudit(onu.id);
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-semibold text-slate-200 cursor-pointer whitespace-nowrap transition-colors inline-flex items-center gap-1"
                                >
                                  <Activity className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                                  <span>{isBn ? 'ফাইবার' : 'Fiber'}</span>
                                </button>
                              )}
                              {canAccessOnu && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsOpen(false);
                                    onOpenOnuById(onu.id);
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-semibold text-slate-200 cursor-pointer whitespace-nowrap transition-colors"
                                >
                                  ONU
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopySummary(rowKey, linkedCustomer, onu);
                                }}
                                title={isBn ? 'সব তথ্য কপি করুন' : 'Copy info summary'}
                                aria-label={isBn ? 'সব তথ্য কপি করুন' : 'Copy info summary'}
                                className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white cursor-pointer transition-colors"
                              >
                                {copiedId === rowKey ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {hiddenCount > 0 && (
                  <div className="p-2.5 text-center bg-[#080D1A]">
                    <button
                      type="button"
                      onClick={() => setShowAll(true)}
                      className="px-4 py-1.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-cyan-300 hover:text-white cursor-pointer transition-colors tabular-nums"
                    >
                      {isBn
                        ? `আরও ${hiddenCount}টি ফলাফল দেখুন (মোট ${filteredResults.totalCount})`
                        : `Show all ${filteredResults.totalCount} results (+${hiddenCount} more)`}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Mobile & Tablet (< lg): Always-Visible Quick Search Row Above 5-Slot Nav Dock */}
      <div className="lg:hidden">
        <div className="px-2.5 pt-2 pb-1.5 border-b border-slate-800/80">
          {renderSearchInput(mobileInputRef, true)}
        </div>
        {mobileNavSlot}
      </div>

      {/* Desktop (>= lg): Single h-14 Bottom Bar with Always-Visible Quick Search Centered */}
      <div className="hidden lg:flex max-w-[1440px] mx-auto h-14 px-6 items-center justify-between gap-4">
        <div className="flex items-center gap-3 shrink-0 min-w-0">
          {desktopLeftSlot}
          {currentLocationLabel && (
            <span className="hidden xl:inline-block font-display text-xs font-medium text-slate-400 truncate max-w-[180px]">
              {currentLocationLabel}
            </span>
          )}
        </div>

        <div className="flex-1 max-w-2xl min-w-[260px]">
          {renderSearchInput(desktopInputRef, false)}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {desktopRightSlot}
        </div>
      </div>
    </div>
  );
};
