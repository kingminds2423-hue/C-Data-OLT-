import React from 'react';
import {
  ChevronRight,
  ExternalLink,
  Mail,
  RefreshCw,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { BillingPortalSummary, CustomerProfile } from '../types/olt';

interface BillingPortalSummaryCardsProps {
  summary: BillingPortalSummary | null;
  customers: CustomerProfile[];
  primaryCustomerUrl: string;
  autoSyncEnabled?: boolean;
  autoSyncIntervalSec?: number;
  autoSyncing?: boolean;
  lastSyncedAt?: string;
  onFilterActive?: () => void;
  onFilterOnline?: () => void;
  onFilterOffline?: () => void;
  onFilterDue?: () => void;
  onFilterSuspended?: () => void;
  onFilterAll?: () => void;
  onTriggerSyncNow?: () => void;
}

export const BillingPortalSummaryCards: React.FC<BillingPortalSummaryCardsProps> = ({
  summary,
  customers,
  primaryCustomerUrl,
  autoSyncEnabled = false,
  autoSyncIntervalSec = 60,
  autoSyncing = false,
  lastSyncedAt,
  onFilterActive,
  onFilterOnline,
  onFilterOffline,
  onFilterDue,
  onFilterSuspended,
  onFilterAll,
  onTriggerSyncNow,
}) => {
  // Compute accurate per-status metrics straight from synced customers as baseline / cross-check
  const computed = React.useMemo(() => {
    let active = 0;
    let due = 0;
    let suspended = 0;
    let online = 0;
    let offline = 0;
    for (const c of customers) {
      if (c.billingStatus === 'Active') active++;
      else if (c.billingStatus === 'Due') due++;
      else suspended++;

      if (c.connectionStatus === 'Online') online++;
      else if (c.connectionStatus === 'Offline') offline++;
      else if (c.billingStatus === 'Active') online++;
      else offline++;
    }
    return {
      total: customers.length,
      active,
      due,
      suspended,
      online,
      offline,
    };
  }, [customers]);

  const portalActive = summary?.userStatusActive ?? computed.active;
  const portalOnline = summary?.userStatusOnline ?? computed.online;
  const portalOffline =
    summary?.userStatusOffline ?? Math.max(0, (summary?.totalPortalCustomers ?? computed.total) - portalOnline);
  const portalTotal = summary?.totalPortalCustomers ?? computed.total;
  const newUsers = summary?.newUsersCount ?? 0;
  const collectionToday = summary?.collectionTodayBdt ?? 0;
  const collectionMonth = summary?.collectionMonthBdt ?? 0;
  const collectionMonthLabel = summary?.collectionMonthLabel || 'This Month';
  const totalDueHome = summary?.totalDueHomeBdt;
  const openTickets = summary?.openTicketsCount ?? 0;
  const closedTickets = summary?.closedTicketsCount ?? 0;
  const smsProgress = summary?.smsProgressText || '0 of 2';

  const basePortalUrl = summary?.portalSessionUrl || primaryCustomerUrl;
  const buildPortalLink = (linkname: string, extra = '') => {
    try {
      const u = new URL(basePortalUrl);
      const id = u.searchParams.get('id');
      if (id) {
        return `${u.origin}/mainPage.jsp?id=${encodeURIComponent(id)}&linkname=${encodeURIComponent(
          linkname
        )}${extra}`;
      }
    } catch {
      // fall through
    }
    return basePortalUrl;
  };

  // Compute SMS progress percentage safely if text looks like "X of Y"
  const smsProgressPct = React.useMemo(() => {
    const m = smsProgress.match(/(\d+)\s+of\s+(\d+)/i);
    if (!m) return 0;
    const done = Number(m[1]);
    const total = Number(m[2]);
    if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return 0;
    return Math.min(100, Math.round((done / total) * 100));
  }, [smsProgress]);

  const syncedTimeDisplay =
    lastSyncedAt ||
    (summary?.fetchedAt ? new Date(summary.fetchedAt).toLocaleTimeString() : undefined);

  return (
    <section
      aria-label="Billing Web Portal Live Summary"
      className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4"
    >
      {/* Portal Header & Auto-Sync Status Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#2D2468]">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm sm:text-base font-semibold text-white">
              Billing Web Portal Live Dashboard
            </h2>
            {summary?.resellerTitle && (
              <span className="text-xs font-mono text-cyan-300 tabular-nums">
                · {summary.resellerTitle}
              </span>
            )}
            {summary?.resellerBalanceBdt !== undefined && (
              <span className="text-xs font-mono font-semibold text-emerald-300 tabular-nums">
                · Balance: ৳ {summary.resellerBalanceBdt.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#9E97C8] tabular-nums">
            বিলিং পোর্টাল থেকে অটো-সিঙ্ক হওয়া তথ্য · Total {portalTotal} · Active {computed.active} · Expired/Due {computed.due} · Disabled {computed.suspended} · Online {portalOnline} · Offline {portalOffline}
            {summary?.disconnect1hCount !== undefined ? ` · Disconnect (1h): ${summary.disconnect1hCount}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          <span className="text-[11px] font-mono text-cyan-200 tabular-nums">
            {autoSyncEnabled ? `Auto-Sync (${autoSyncIntervalSec}s)` : 'Live Snapshot'}
            {syncedTimeDisplay ? ` · ${syncedTimeDisplay}` : ''}
          </span>
          {onTriggerSyncNow && (
            <button
              type="button"
              onClick={onTriggerSyncNow}
              disabled={autoSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] disabled:opacity-60 text-cyan-200 border border-[#3E3394] font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
              <span>{autoSyncing ? 'Syncing...' : 'Refresh Now'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Top Strip: 3 Compact Portal Counter Cards matching Billing Portal Header */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={onFilterActive}
          className="rounded-lg bg-[#110C2E] border border-emerald-500/45 hover:border-emerald-400 px-4 py-3 flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-[11px] text-[#9E97C8]">Active Customers</div>
            <div className="text-2xl font-bold font-mono text-white tabular-nums mt-0.5">
              {summary?.topActiveBadge ?? portalActive}
            </div>
          </div>
          <UserCheck className="w-7 h-7 text-emerald-500 shrink-0" />
        </button>

        <a
          href={buildPortalLink('new_user_rep', '&type=main')}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg bg-[#110C2E] border border-sky-500/45 hover:border-sky-400 px-4 py-3 flex items-center justify-between text-left transition-colors"
        >
          <div>
            <div className="text-[11px] text-[#9E97C8]">New Customers</div>
            <div className="text-2xl font-bold font-mono text-white tabular-nums mt-0.5">
              {summary?.topNewUsersBadge ?? newUsers}
            </div>
          </div>
          <UserPlus className="w-7 h-7 text-sky-400 shrink-0" />
        </a>

        <a
          href={buildPortalLink('list_sms')}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg bg-[#110C2E] border border-amber-400/50 hover:border-amber-300 px-4 py-3 flex items-center justify-between gap-4 text-left transition-colors"
        >
          <div className="flex-1 min-w-0">
            <div className="text-[11px] text-[#9E97C8]">SMS Queue</div>
            <div className="flex items-center gap-3 mt-1">
              <span className="text-base font-bold font-mono text-slate-200 tabular-nums whitespace-nowrap">
                {smsProgress}
              </span>
              <div className="flex-1 h-2 rounded bg-[#231C52] overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${smsProgressPct}%` }}
                />
              </div>
            </div>
          </div>
          <Mail className="w-7 h-7 text-amber-400 shrink-0" />
        </a>
      </div>

      {/* Main 6 Color-Coded Billing Portal Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-white">
        {/* Card 1: User Status (Primary Blue) */}
        <div className="rounded-lg bg-[#0D6EFD] overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <button
              type="button"
              onClick={onFilterActive}
              className="w-full flex items-baseline justify-between gap-2 text-left hover:opacity-90 cursor-pointer"
            >
              <span className="text-2xl font-bold font-mono tabular-nums">
                {portalActive}
              </span>
              <span className="text-xs font-medium text-white/90 whitespace-nowrap">
                [Active]
              </span>
            </button>
            <button
              type="button"
              onClick={onFilterOnline}
              className="w-full flex items-baseline justify-between gap-2 text-left hover:opacity-90 cursor-pointer"
            >
              <span className="text-2xl font-bold font-mono tabular-nums">
                {portalOnline}
              </span>
              <span className="text-xs font-medium text-white/90 whitespace-nowrap">
                [Online]
              </span>
            </button>
          </div>
          <div className="px-4 py-2.5 bg-black/15 border-t border-white/15 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={onFilterAll}
              className="font-semibold hover:underline cursor-pointer"
            >
              User Status · {portalOffline} Offline
            </button>
            <a
              href={buildPortalLink('listicustomers')}
              target="_blank"
              rel="noopener noreferrer"
              title="Open User Status in Billing Portal"
              className="inline-flex items-center gap-1 text-white/90 hover:text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </a>
          </div>
        </div>

        {/* Card 2: New Users (Success Green) */}
        <div className="rounded-lg bg-[#198754] overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums">
                {newUsers}
              </span>
              <span className="text-xs font-medium text-white/90 whitespace-nowrap">
                {summary?.newUsersLabel || '[Own/SDT]'}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-xs text-white/85 font-mono tabular-nums">
              <span>Disabled: {computed.suspended}</span>
              <button
                type="button"
                onClick={onFilterSuspended}
                className="underline hover:text-white cursor-pointer"
              >
                View Disabled
              </button>
            </div>
          </div>
          <a
            href={buildPortalLink('new_user_rep', '&type=main')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 bg-black/15 border-t border-white/15 flex items-center justify-between gap-2 text-xs font-semibold hover:bg-black/25 transition-colors"
          >
            <span>New Users</span>
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>

        {/* Card 3: Collection [Home] (Deep Navy) */}
        <div className="rounded-lg bg-[#0B1580] overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums">
                {collectionToday.toLocaleString()} BDT
              </span>
              <span className="text-xs font-medium text-white/90 whitespace-nowrap">
                [Today]
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums">
                {collectionMonth.toLocaleString()} BDT
              </span>
              <span className="text-xs font-medium text-white/90 whitespace-nowrap">
                [{collectionMonthLabel}]
              </span>
            </div>
          </div>
          <a
            href={buildPortalLink('collection_rep', '&type=home')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 bg-black/20 border-t border-white/15 flex items-center justify-between gap-2 text-xs font-semibold hover:bg-black/30 transition-colors"
          >
            <span>Collection [Home]</span>
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>

        {/* Card 4: Total Due (Emerald) */}
        <div className="rounded-lg bg-[#2BB673] overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums">
                {totalDueHome !== undefined ? `${totalDueHome.toLocaleString()} BDT` : `${computed.due} Users`}
              </span>
              <a
                href={buildPortalLink('duereport')}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-white/95 hover:underline whitespace-nowrap"
              >
                [Home]
              </a>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={onFilterDue}
                className="font-mono font-semibold text-white/95 hover:underline tabular-nums cursor-pointer"
              >
                Expired / Due: {computed.due}
              </button>
              <a
                href={buildPortalLink('invoSummery')}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-white/95 hover:underline whitespace-nowrap"
              >
                [Corporate]
              </a>
            </div>
          </div>
          <div className="px-4 py-2.5 bg-black/15 border-t border-white/15 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={onFilterDue}
              className="font-semibold hover:underline cursor-pointer"
            >
              Total Due
            </button>
            <a
              href={buildPortalLink('duereport')}
              target="_blank"
              rel="noopener noreferrer"
              title="Open Due Report in Billing Portal"
              className="inline-flex items-center gap-1 text-white/90 hover:text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </a>
          </div>
        </div>

        {/* Card 5: Open Tickets (Bright Blue) */}
        <div className="rounded-lg bg-[#0275D8] overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums">
                {openTickets}
              </span>
              <span className="text-xs font-medium text-white/90 whitespace-nowrap">
                [Open]
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-lg font-semibold font-mono tabular-nums text-white/95">
                {closedTickets}
              </span>
              <span className="text-xs font-medium text-white/90 whitespace-nowrap">
                [Closed]
              </span>
            </div>
          </div>
          <a
            href={buildPortalLink('list_ticket')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 bg-black/15 border-t border-white/15 flex items-center justify-between gap-2 text-xs font-semibold hover:bg-black/25 transition-colors"
          >
            <span>
              Open Tickets{summary?.pendingTicketsBadge ? ` (${summary.pendingTicketsBadge})` : ''}
            </span>
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>

        {/* Card 6: SMS Sent (Gold/Amber) */}
        <div className="rounded-lg bg-[#D4A017] overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold font-mono tabular-nums">
                {summary?.smsSuccessCount ?? summary?.smsSentCount ?? 0}
              </span>
              <span className="text-xs font-medium text-white/95 whitespace-nowrap">
                [Main]
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs font-mono text-white/90 tabular-nums">
              <span>
                Pending {summary?.smsPendingCount ?? 0} · Failed {summary?.smsFailedCount ?? 0}
              </span>
              {summary?.smsBalanceText && <span>Bal: {summary.smsBalanceText}</span>}
            </div>
          </div>
          <a
            href={buildPortalLink('list_sms')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 bg-black/15 border-t border-white/15 flex items-center justify-between gap-2 text-xs font-semibold hover:bg-black/25 transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <span>SMS Sent</span>
              <ExternalLink className="w-3 h-3 opacity-80" />
            </span>
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>
      </div>
    </section>
  );
};
