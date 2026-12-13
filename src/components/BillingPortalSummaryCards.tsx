import React from 'react';
import {
  AlertCircle,
  ChevronRight,
  ExternalLink,
  Mail,
  Receipt,
  RefreshCw,
  Ticket,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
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
  hideFinancials?: boolean;
  readOnly?: boolean;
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
  onFilterOffline: _onFilterOffline,
  onFilterDue,
  onFilterSuspended,
  onFilterAll,
  onTriggerSyncNow,
  hideFinancials = false,
  readOnly = false,
}) => {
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
    summary?.userStatusOffline ??
    Math.max(0, (summary?.totalPortalCustomers ?? computed.total) - portalOnline);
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
      className="rounded-xl bg-[#0D1426] border border-slate-800 p-4 sm:p-5 space-y-4"
    >
      {/* Portal Header & Auto-Sync Status Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-800">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Receipt className="w-4 h-4 text-sky-300 shrink-0" />
            <h2 className="font-display text-sm sm:text-base font-bold tracking-tight text-white">
              Billing Portal Live Telemetry
            </h2>
            {summary?.resellerTitle && (
              <span className="text-xs font-mono text-cyan-300 tabular-nums">
                · {summary.resellerTitle}
              </span>
            )}
            {!hideFinancials && summary?.resellerBalanceBdt !== undefined && (
              <span className="text-xs font-mono font-semibold text-emerald-300 tabular-nums">
                · Balance: ৳{' '}
                {summary.resellerBalanceBdt.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            )}
          </div>
          <p className="text-[11px] font-mono text-slate-400 tabular-nums">
            Total {portalTotal} · Active {computed.active} · Expired/Due {computed.due} · Disabled{' '}
            {computed.suspended} · Online {portalOnline} · Offline {portalOffline}
            {summary?.disconnect1hCount !== undefined
              ? ` · Disconnect (1h): ${summary.disconnect1hCount}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          <span className="text-[11px] font-mono text-cyan-300 tabular-nums">
            {autoSyncEnabled ? `Auto-Sync (${autoSyncIntervalSec}s)` : 'Live Snapshot'}
            {syncedTimeDisplay ? ` · ${syncedTimeDisplay}` : ''}
          </span>
          {!readOnly && onTriggerSyncNow && (
            <button
              type="button"
              onClick={onTriggerSyncNow}
              disabled={autoSyncing}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-60 text-sky-200 border border-sky-400/40 font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoSyncing ? 'animate-spin' : ''}`} />
              <span>{autoSyncing ? 'Syncing...' : 'Sync Billing'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Top Strip: 3 Compact Portal Counter Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={onFilterActive}
          className="rounded-xl bg-[#0A101F] border border-emerald-500/35 hover:border-emerald-400/70 px-4 py-3 flex items-center justify-between text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-[11px] font-medium text-slate-400">Active Customers</div>
            <div className="text-2xl font-bold font-mono text-emerald-300 tabular-nums mt-0.5">
              {summary?.topActiveBadge ?? portalActive}
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5 text-emerald-300" />
          </div>
        </button>

        <a
          href={buildPortalLink('new_user_rep', '&type=main')}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-xl bg-[#0A101F] border border-sky-500/35 hover:border-sky-400/70 px-4 py-3 flex items-center justify-between text-left transition-colors"
        >
          <div>
            <div className="text-[11px] font-medium text-slate-400">New Customers</div>
            <div className="text-2xl font-bold font-mono text-sky-300 tabular-nums mt-0.5">
              {summary?.topNewUsersBadge ?? newUsers}
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
            <UserPlus className="w-5 h-5 text-sky-300" />
          </div>
        </a>

        <a
          href={buildPortalLink('list_sms')}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-xl bg-[#0A101F] border border-amber-500/35 hover:border-amber-400/70 px-4 py-3 flex items-center justify-between gap-4 text-left transition-colors"
        >
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-medium text-slate-400">SMS Gateway Queue</div>
            <div className="flex items-center gap-3 mt-1.5">
              <span className="text-base font-bold font-mono text-amber-300 tabular-nums whitespace-nowrap">
                {smsProgress}
              </span>
              <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${smsProgressPct}%` }}
                />
              </div>
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5 text-amber-300" />
          </div>
        </a>
      </div>

      {/* Main 6 Digital Telemetry Modules */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {/* Card 1: User Status */}
        <div className="rounded-xl bg-[#0A101F] border border-sky-500/30 overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-sky-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Users className="w-3.5 h-3.5" />
                <span>USER STATUS</span>
              </span>
              <span className="text-slate-400 tabular-nums">{portalOffline} Offline</span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <button
                type="button"
                onClick={onFilterActive}
                className="rounded-lg bg-[#080D1A] border border-slate-800 hover:border-sky-500/40 px-3 py-2 text-left cursor-pointer transition-colors"
              >
                <div className="text-[10px] font-mono text-slate-400">ACTIVE</div>
                <div className="text-xl font-bold font-mono text-white tabular-nums">
                  {portalActive}
                </div>
              </button>
              <button
                type="button"
                onClick={onFilterOnline}
                className="rounded-lg bg-[#080D1A] border border-slate-800 hover:border-emerald-500/40 px-3 py-2 text-left cursor-pointer transition-colors"
              >
                <div className="text-[10px] font-mono text-slate-400">ONLINE</div>
                <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums">
                  {portalOnline}
                </div>
              </button>
            </div>
          </div>
          <div className="px-4 py-2.5 bg-[#080D1A] border-t border-slate-800 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={onFilterAll}
              className="font-semibold text-sky-300 hover:underline cursor-pointer"
            >
              View All Subscribers
            </button>
            <a
              href={buildPortalLink('listicustomers')}
              target="_blank"
              rel="noopener noreferrer"
              title="Open User Status in Billing Portal"
              className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </a>
          </div>
        </div>

        {/* Card 2: New Users & Disabled */}
        <div className="rounded-xl bg-[#0A101F] border border-emerald-500/30 overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-emerald-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <UserPlus className="w-3.5 h-3.5" />
                <span>NEW ACTIVATIONS</span>
              </span>
              <span className="text-slate-400">{summary?.newUsersLabel || '[Own/SDT]'}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 pt-0.5">
              <span className="text-2xl font-bold font-mono text-white tabular-nums">
                {newUsers}
              </span>
              <button
                type="button"
                onClick={onFilterSuspended}
                className="text-xs font-mono text-rose-300 hover:underline cursor-pointer tabular-nums"
              >
                Disabled: {computed.suspended}
              </button>
            </div>
          </div>
          <a
            href={buildPortalLink('new_user_rep', '&type=main')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 bg-[#080D1A] border-t border-slate-800 flex items-center justify-between gap-2 text-xs font-semibold text-emerald-300 hover:text-emerald-200 transition-colors"
          >
            <span>New Users Report</span>
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>

        {/* Card 3: Collection [Home] */}
        <div className="rounded-xl bg-[#0A101F] border border-cyan-500/30 overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-cyan-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Wallet className="w-3.5 h-3.5" />
                <span>COLLECTION [HOME]</span>
              </span>
              <span className="text-slate-400">BDT</span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <div className="rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2">
                <div className="text-[10px] font-mono text-slate-400">TODAY</div>
                <div className="text-lg font-bold font-mono text-emerald-300 tabular-nums truncate">
                  {hideFinancials ? 'Restricted' : `৳${collectionToday.toLocaleString()}`}
                </div>
              </div>
              <div className="rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2">
                <div className="text-[10px] font-mono text-slate-400 truncate">
                  {collectionMonthLabel.toUpperCase()}
                </div>
                <div className="text-lg font-bold font-mono text-white tabular-nums truncate">
                  {hideFinancials ? 'Restricted' : `৳${collectionMonth.toLocaleString()}`}
                </div>
              </div>
            </div>
          </div>
          <a
            href={buildPortalLink('collection_rep', '&type=home')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 bg-[#080D1A] border-t border-slate-800 flex items-center justify-between gap-2 text-xs font-semibold text-cyan-300 hover:text-cyan-200 transition-colors"
          >
            <span>Collection Ledger</span>
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>

        {/* Card 4: Total Due */}
        <div className="rounded-xl bg-[#0A101F] border border-rose-500/30 overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-rose-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>EXPIRED & DUE</span>
              </span>
              <a
                href={buildPortalLink('invoSummery')}
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-400 hover:text-white"
              >
                [Corporate]
              </a>
            </div>
            <div className="flex items-baseline justify-between gap-2 pt-0.5">
              <span className="text-2xl font-bold font-mono text-white tabular-nums">
                {!hideFinancials && totalDueHome !== undefined
                  ? `৳${totalDueHome.toLocaleString()}`
                  : `${computed.due} Users`}
              </span>
              <button
                type="button"
                onClick={onFilterDue}
                className="text-xs font-mono font-semibold text-rose-300 hover:underline tabular-nums cursor-pointer"
              >
                Due Accounts: {computed.due}
              </button>
            </div>
          </div>
          <div className="px-4 py-2.5 bg-[#080D1A] border-t border-slate-800 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={onFilterDue}
              className="font-semibold text-rose-300 hover:underline cursor-pointer"
            >
              Filter Due Customers
            </button>
            <a
              href={buildPortalLink('duereport')}
              target="_blank"
              rel="noopener noreferrer"
              title="Open Due Report in Billing Portal"
              className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </a>
          </div>
        </div>

        {/* Card 5: Billing Tickets */}
        <div className="rounded-xl bg-[#0A101F] border border-amber-500/30 overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-amber-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Ticket className="w-3.5 h-3.5" />
                <span>PORTAL TICKETS</span>
              </span>
              {summary?.pendingTicketsBadge && (
                <span className="text-slate-400">{summary.pendingTicketsBadge}</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <div className="rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2">
                <div className="text-[10px] font-mono text-slate-400">OPEN</div>
                <div className="text-xl font-bold font-mono text-amber-300 tabular-nums">
                  {openTickets}
                </div>
              </div>
              <div className="rounded-lg bg-[#080D1A] border border-slate-800 px-3 py-2">
                <div className="text-[10px] font-mono text-slate-400">CLOSED</div>
                <div className="text-xl font-bold font-mono text-emerald-300 tabular-nums">
                  {closedTickets}
                </div>
              </div>
            </div>
          </div>
          <a
            href={buildPortalLink('list_ticket')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 bg-[#080D1A] border-t border-slate-800 flex items-center justify-between gap-2 text-xs font-semibold text-amber-300 hover:text-amber-200 transition-colors"
          >
            <span>Open Billing Tickets</span>
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>

        {/* Card 6: SMS Sent */}
        <div className="rounded-xl bg-[#0A101F] border border-violet-500/30 overflow-hidden flex flex-col justify-between">
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono text-violet-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Mail className="w-3.5 h-3.5" />
                <span>SMS DISPATCH</span>
              </span>
              {summary?.smsBalanceText && (
                <span className="text-slate-400 tabular-nums">Bal: {summary.smsBalanceText}</span>
              )}
            </div>
            <div className="flex items-baseline justify-between gap-2 pt-0.5">
              <span className="text-2xl font-bold font-mono text-white tabular-nums">
                {summary?.smsSuccessCount ?? summary?.smsSentCount ?? 0}
              </span>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                Pending {summary?.smsPendingCount ?? 0} · Failed {summary?.smsFailedCount ?? 0}
              </span>
            </div>
          </div>
          <a
            href={buildPortalLink('list_sms')}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 bg-[#080D1A] border-t border-slate-800 flex items-center justify-between gap-2 text-xs font-semibold text-violet-300 hover:text-violet-200 transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <span>SMS Dispatch Log</span>
              <ExternalLink className="w-3 h-3 opacity-80" />
            </span>
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>
      </div>
    </section>
  );
};
