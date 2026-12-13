import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Camera,
  Cpu,
  ExternalLink,
  HardDrive,
  Link2,
  Radio,
  RefreshCw,
  Search,
  Server,
} from 'lucide-react';
import {
  CustomerProfile,
  HardwareHealthSnapshot,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';
import { analyzeLineOpticalPath } from '../utils/opticalPath';
import { HardwareHealthSnapshotTool } from './HardwareHealthSnapshotTool';

interface HomeSystemsViewProps {
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  snapshots: HardwareHealthSnapshot[];
  onAddSnapshot: (snapshot: HardwareHealthSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onInspectLine: (onu: OnuDevice) => void;
  onOpenFiberAudit: (onuId: string) => void;
  onNavigateTab: (tab: 'live-olt' | 'maintenance' | 'onu') => void;
  onOpenSyncModal?: () => void;
  primaryCustomerUrl?: string;
  onOpenWebLinks?: () => void;
  readOnly?: boolean;
}

export const HomeSystemsView: React.FC<HomeSystemsViewProps> = ({
  systemInfo,
  ports,
  onus,
  customers = [],
  snapshots,
  onAddSnapshot,
  onDeleteSnapshot,
  onInspectLine,
  onOpenFiberAudit,
  onNavigateTab,
  onOpenSyncModal,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  onOpenWebLinks,
  readOnly = false,
}) => {
  const [selectedPonFilter, setSelectedPonFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [onlyFaults, setOnlyFaults] = useState(false);
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [preselectSnapTargetId, setPreselectSnapTargetId] = useState<string | null>(null);
  const snapshotSectionRef = useRef<HTMLDivElement | null>(null);

  const ponPorts = useMemo(() => ports.filter((p) => p.group === 'PON'), [ports]);

  const customerByOnuId = useMemo(() => {
    const map = new Map<string, CustomerProfile>();
    for (const c of customers) {
      if (c.linkedOnuId) map.set(c.linkedOnuId, c);
    }
    return map;
  }, [customers]);

  const filteredOnus = useMemo(() => {
    const q = search.trim().toLowerCase();
    return onus.filter((o) => {
      if (selectedPonFilter !== 'All' && o.ponPortId !== selectedPonFilter) return false;
      if (
        onlyFaults &&
        !o.hasAlarm &&
        o.status === 'Online' &&
        o.trafficActive &&
        (o.rxPowerDbm === null || o.rxPowerDbm >= -25)
      ) {
        return false;
      }
      if (!q) return true;
      const cust = customerByOnuId.get(o.id);
      return (
        o.name.toLowerCase().includes(q) ||
        o.mac.toLowerCase().includes(q) ||
        o.sn.toLowerCase().includes(q) ||
        o.location.toLowerCase().includes(q) ||
        o.ponPortId.toLowerCase().includes(q) ||
        (cust?.fullName.toLowerCase().includes(q) ?? false) ||
        (cust?.customerCode.toLowerCase().includes(q) ?? false) ||
        (cust?.phone.toLowerCase().includes(q) ?? false)
      );
    });
  }, [onus, customers, customerByOnuId, selectedPonFilter, onlyFaults, search]);

  const effectivePageSize = pageSize <= 0 ? Math.max(1, filteredOnus.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredOnus.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const pagedOnus = useMemo(() => {
    const start = (safePage - 1) * effectivePageSize;
    return filteredOnus.slice(start, start + effectivePageSize);
  }, [filteredOnus, safePage, effectivePageSize]);

  const totalDownMbps = onus.reduce((sum, o) => sum + o.rxMbps, 0);
  const totalUpMbps = onus.reduce((sum, o) => sum + o.txMbps, 0);
  const onlineCount = onus.filter((o) => o.status === 'Online').length;
  const faultCount = onus.filter(
    (o) => o.hasAlarm || o.status !== 'Online' || !o.trafficActive
  ).length;

  return (
    <div className="space-y-4">
      {/* System Banner */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Server className="w-5 h-5 text-cyan-400" />
            <h1 className="text-base sm:text-lg font-semibold text-white">
              Home Systems — {systemInfo.model} ({systemInfo.hostname})
            </h1>
            <span className="font-mono text-xs text-emerald-300">
              SN: {systemInfo.serialNumber}
            </span>
          </div>
          <p className="text-xs text-[#9E97C8]">
            সকল ৪টি PON লাইন ও সব অনুর বিস্তারিত এখানে দেখুন। যে কোনো লাইন বা অনুর ওপর চাপ (Click) দিলে RX, TX, Length, কোন TJ-তে ও Splitter-এ পাওয়ার কত এবং কোথায় সমস্যা তা দেখতে পারবেন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {!readOnly && onOpenSyncModal && (
            <button
              type="button"
              onClick={onOpenSyncModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync OLT + Billing</span>
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                setPreselectSnapTargetId('olt-chassis');
                snapshotSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Snap OLT / TJ Photo</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigateTab('live-olt')}
            className="px-3.5 py-2 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
          >
            Live OLT ({systemInfo.mgmtIp})
          </button>
          <a
            href={primaryCustomerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-400/40 font-semibold"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Customers Web</span>
          </a>
          {onOpenWebLinks && (
            <button
              type="button"
              onClick={onOpenWebLinks}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>App & Web Links</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigateTab('maintenance')}
            className="px-3.5 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
          >
            Google Drive Backup
          </button>
        </div>
      </div>

      {/* Hardware Health Camera Snapshot Tool */}
      <div ref={snapshotSectionRef}>
        <HardwareHealthSnapshotTool
          systemInfo={systemInfo}
          ports={ports}
          onus={onus}
          snapshots={snapshots}
          onAddSnapshot={onAddSnapshot}
          onDeleteSnapshot={onDeleteSnapshot}
          preselectedTargetId={preselectSnapTargetId}
          onClearPreselect={() => setPreselectSnapTargetId(null)}
          readOnly={readOnly}
        />
      </div>

      {/* Hardware & Aggregate Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="text-[#9E97C8] flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-emerald-400" /> Total ONUs Online
          </div>
          <div className="text-xl font-mono font-semibold text-white tabular-nums mt-1">
            {onlineCount} <span className="text-xs text-[#9E97C8]">/ {onus.length}</span>
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="text-[#9E97C8] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> Attention / Fault Lines
          </div>
          <div className="text-xl font-mono font-semibold text-amber-300 tabular-nums mt-1">
            {faultCount}
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="text-[#9E97C8] flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-cyan-400" /> CPU / Memory / Temp
          </div>
          <div className="text-sm font-mono font-semibold text-white tabular-nums mt-1.5">
            {systemInfo.cpuPercent}% · {systemInfo.memoryFreeMb}/{systemInfo.memoryTotalMb}MB ·{' '}
            {systemInfo.temperatureC.toFixed(1)}°C
          </div>
        </div>

        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4">
          <div className="text-[#9E97C8] flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-violet-400" /> Live PON Throughput
          </div>
          <div className="text-sm font-mono font-semibold text-violet-300 tabular-nums mt-1.5">
            {totalDownMbps.toFixed(1)}↓ / {totalUpMbps.toFixed(1)}↑ Mbps
          </div>
        </div>
      </div>

      {/* 4 PON Line Cards (Click to filter ONUs by PON Line) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {ponPorts.map((pon) => {
          const ponOnus = onus.filter((o) => o.ponPortId === pon.id);
          const ponOnline = ponOnus.filter((o) => o.status === 'Online').length;
          const ponIssues = ponOnus.filter(
            (o) => o.hasAlarm || o.status !== 'Online' || !o.trafficActive
          ).length;
          const isSelected = selectedPonFilter === pon.id;

          return (
            <button
              key={pon.id}
              type="button"
              onClick={() => setSelectedPonFilter(isSelected ? 'All' : pon.id)}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#251E5F] border-cyan-400'
                  : 'bg-[#181242] border-[#2C2366] hover:border-[#493D9E]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-semibold text-white">
                  {pon.label} ({pon.slotPort})
                </span>
                <span
                  className={`text-xs font-mono font-semibold ${
                    pon.status === 'Up' ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {pon.status}
                </span>
              </div>
              <div className="text-xs text-[#9E97C8] truncate mt-0.5">{pon.description}</div>
              <div className="grid grid-cols-3 gap-2 mt-3 pt-2.5 border-t border-[#2A2260] text-[11px] font-mono tabular-nums">
                <div>
                  <div className="text-[#8D85BA]">OLT Tx</div>
                  <div className="text-cyan-300 font-semibold">
                    {pon.txPowerDbm !== null ? `+${pon.txPowerDbm} dBm` : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[#8D85BA]">ONUs</div>
                  <div className="text-white font-semibold">
                    {ponOnline}/{ponOnus.length}
                  </div>
                </div>
                <div>
                  <div className="text-[#8D85BA]">Issues</div>
                  <div className={ponIssues > 0 ? 'text-amber-300 font-semibold' : 'text-emerald-400'}>
                    {ponIssues}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* All Lines & ONUs Master Inspector Table */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              সকল লাইন ও অনুর বিস্তারিত ({filteredOnus.length} ONUs) — যে কোনো লাইনের ওপর চাপ দিন
            </h2>
            <p className="text-xs text-[#9E97C8]">
              প্রতিটি অনুর RX, TX, Length, কোন TJ-তে ও Splitter-এ পাওয়ার কত এবং কোথায় পাওয়ার হাই/লস আছে তা দেখতে চাপ দিন
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setOnlyFaults((v) => !v);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg border cursor-pointer font-medium ${
                onlyFaults
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-[#110C2E] border-[#342B75] text-[#C4BEE8] hover:text-white'
              }`}
            >
              {onlyFaults ? '✓ Problem Lines Only' : 'Problem Lines Only'}
            </button>

            <select
              value={selectedPonFilter}
              onChange={(e) => {
                setSelectedPonFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-1.5 text-xs text-white"
            >
              <option value="All">All 4 PON Lines</option>
              {ponPorts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.description})
                </option>
              ))}
            </select>

            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-xs text-cyan-300 font-mono"
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
              <option value={0}>Show All ({filteredOnus.length})</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search MAC, name, area..."
                className="w-56 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-[#7870A6]"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#2D2468] bg-[#140E38] text-[#B5AFDA]">
                <th className="py-2.5 px-3 whitespace-nowrap">PON / ID</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Line / ONU & MAC</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">ONU Rx / Tx</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">Length</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Splitter Power</th>
                <th className="py-2.5 px-3 whitespace-nowrap">TJ Boxes</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">Down / Up</th>
                <th className="py-2.5 px-3 whitespace-nowrap text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251E58]">
              {pagedOnus.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-[#9E97C8]">
                    কোনো ONU ফিল্টারের সাথে মিলেনি।
                  </td>
                </tr>
              ) : (
                pagedOnus.map((onu) => {
                const pon = ponPorts.find((p) => p.id === onu.ponPortId);
                const path = analyzeLineOpticalPath(onu, pon);
                const lastSplitter = path.splitterStages[path.splitterStages.length - 1];
                const badTjCount = path.tjBoxes.filter(
                  (t) => t.status === 'High Loss' || t.status === 'Cut / LOS'
                ).length;
                const cust = customerByOnuId.get(onu.id);

                return (
                  <tr
                    key={onu.id}
                    onClick={() => onInspectLine(onu)}
                    className="hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-3 font-mono text-cyan-300 whitespace-nowrap tabular-nums">
                      {onu.ponPortId} / {onu.onuIndex}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-white">
                        {cust ? `${cust.fullName} (${cust.customerCode})` : onu.name}
                      </div>
                      <div className="text-[11px] font-mono text-[#9E97C8]">
                        {onu.mac}
                        {cust
                          ? ` · ৳${cust.monthlyFeeBdt} (${cust.billingStatus}) · ${cust.phone}`
                          : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          onu.status === 'Online'
                            ? 'text-emerald-400'
                            : onu.status === 'LOS'
                            ? 'text-rose-400'
                            : onu.status === 'Dying Gasp'
                            ? 'text-amber-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {onu.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                      <div
                        className={
                          onu.rxPowerDbm === null || onu.rxPowerDbm < -25
                            ? 'text-rose-400 font-semibold'
                            : 'text-emerald-300'
                        }
                      >
                        {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'LOS'}
                      </div>
                      <div className="text-[10.5px] text-[#8D85BA]">
                        Tx: {onu.txPowerDbm !== null ? `${onu.txPowerDbm} dBm` : '--'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-white whitespace-nowrap tabular-nums">
                      {Math.round(onu.distanceKm * 1000).toLocaleString()} m
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap tabular-nums">
                      <span className="text-slate-200">{onu.splitterRatio}</span>{' '}
                      <span className="text-cyan-300">
                        ({lastSplitter?.outPowerDbm ?? '--'} dBm)
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-mono text-[11px] ${
                          badTjCount > 0 ? 'text-rose-400 font-semibold' : 'text-emerald-300'
                        }`}
                      >
                        {onu.tjCount} TJ{' '}
                        {badTjCount > 0 ? `(${badTjCount} Fault)` : '(OK)'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap tabular-nums">
                      <span className="inline-flex items-center gap-0.5 text-violet-300">
                        <ArrowDown className="w-3 h-3" />
                        {onu.rxMbps.toFixed(1)}
                      </span>
                      <span className="text-[#6F669E] mx-1">/</span>
                      <span className="inline-flex items-center gap-0.5 text-cyan-300">
                        <ArrowUp className="w-3 h-3" />
                        {onu.txMbps.toFixed(1)}
                      </span>
                    </td>
                    <td
                      className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onInspectLine(onu)}
                        className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white font-medium cursor-pointer"
                      >
                        সমস্যা দেখুন
                      </button>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreselectSnapTargetId(onu.id);
                            snapshotSectionRef.current?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'start',
                            });
                          }}
                          title="Capture TJ Box / ONU Camera Snapshot"
                          className="p-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 cursor-pointer align-middle"
                        >
                          <Camera className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenFiberAudit(onu.id)}
                        title="Open Full MAC Auditor"
                        className="p-1.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 cursor-pointer align-middle"
                      >
                        <Activity className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#251E58] text-xs text-[#9E97C8]">
          <div className="font-mono tabular-nums">
            Showing {filteredOnus.length === 0 ? 0 : (safePage - 1) * effectivePageSize + 1}–
            {Math.min(safePage * effectivePageSize, filteredOnus.length)} of{' '}
            <span className="text-white font-semibold">{filteredOnus.length}</span> ONUs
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
    </div>
  );
};
