import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CheckSquare,
  Download,
  ExternalLink,
  Network,
  PieChart as PieChartIcon,
  Plus,
  Search,
  ShieldCheck,
  Sliders,
  Square,
  Trash2,
} from 'lucide-react';
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { DbaProfile, OltPort, OnuDevice, VlanEntry } from '../types/olt';
import { BulkVlanUtility } from './BulkVlanUtility';

const VLAN_PIE_COLORS = [
  '#22D3EE',
  '#8B5CF6',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#3B82F6',
  '#14B8A6',
  '#F97316',
];

function formatOnuLinkSpeed(onu: OnuDevice): {
  speedText: string;
  subText: string;
  isUp: boolean;
} {
  const upPorts = (onu.lanPorts || []).filter(
    (lp) => lp.link === 'Up' && lp.speed && lp.speed !== '-'
  );
  if (upPorts.length > 0) {
    const primary = upPorts[0];
    return {
      speedText: primary.speed,
      subText:
        upPorts.length > 1
          ? `ETH${primary.port} +${upPorts.length - 1} Up`
          : `ETH${primary.port} Up`,
      isUp: true,
    };
  }
  if (onu.status === 'Online') {
    const inferred = onu.downLimitMbps >= 500 ? '1000M' : onu.downLimitMbps >= 100 ? '1000M' : '100M';
    return {
      speedText: inferred,
      subText: `Plan ${onu.downLimitMbps}M`,
      isUp: true,
    };
  }
  return {
    speedText: 'Down',
    subText: `${onu.downLimitMbps}M profile`,
    isUp: false,
  };
}

interface ConfigurationViewProps {
  ports: OltPort[];
  vlans: VlanEntry[];
  dbaProfiles: DbaProfile[];
  onus?: OnuDevice[];
  onCreateVlan: (vlan: VlanEntry) => void;
  onDeleteVlan: (vlanId: number) => void;
  onToggleVlanPort: (vlanId: number, portId: string) => void;
  onCreateDbaProfile: (profile: DbaProfile) => void;
  onBatchMigrateVlan?: (onuIds: string[], targetVlanId: number) => void;
  onNavigateToOnuConfig?: (onuId: string) => void;
  onNotify: (msg: string) => void;
  readOnly?: boolean;
}

export const ConfigurationView: React.FC<ConfigurationViewProps> = ({
  ports,
  vlans,
  dbaProfiles,
  onus = [],
  onCreateVlan,
  onDeleteVlan,
  onToggleVlanPort,
  onCreateDbaProfile,
  onBatchMigrateVlan,
  onNavigateToOnuConfig,
  onNotify,
  readOnly = false,
}) => {
  const [subTab, setSubTab] = useState<'vlan' | 'bulk-vlan' | 'dba' | 'l2'>('vlan');

  // New VLAN state
  const [newVlanId, setNewVlanId] = useState(400);
  const [newVlanName, setNewVlanName] = useState('');
  const [newVlanDesc, setNewVlanDesc] = useState('');

  // VLAN Mapping Table & Bulk-Move state
  const [vlanFilter, setVlanFilter] = useState<number | 'All'>('All');
  const [onuSearch, setOnuSearch] = useState('');
  const [bulkMoveMode, setBulkMoveMode] = useState(false);
  const [selectedOnuIds, setSelectedOnuIds] = useState<Set<string>>(() => new Set());
  const [targetMigrateVlan, setTargetMigrateVlan] = useState<number>(() => vlans[0]?.id ?? 201);

  // New DBA state
  const [dbaName, setDbaName] = useState('');
  const [dbaAssured, setDbaAssured] = useState(20480);
  const [dbaMax, setDbaMax] = useState(102400);

  // Layer 2 Protocols
  const [igmpSnooping, setIgmpSnooping] = useState(true);
  const [rstpEnabled, setRstpEnabled] = useState(true);
  const [loopDetect, setLoopDetect] = useState(true);
  const [stormControl, setStormControl] = useState(true);

  const switchPorts = ports.filter((p) => p.group !== 'CONSOLE' && p.group !== 'MGMT');

  const vlanSegmentationData = useMemo(() => {
    const totalOnus = onus.length;
    const byVlan = new Map<number, { total: number; online: number; offline: number }>();
    for (const o of onus) {
      const cur = byVlan.get(o.vlanId) || { total: 0, online: 0, offline: 0 };
      cur.total += 1;
      if (o.status === 'Online') cur.online += 1;
      else cur.offline += 1;
      byVlan.set(o.vlanId, cur);
    }

    const definedIds = new Set(vlans.map((v) => v.id));
    const rows = vlans.map((v, idx) => {
      const stats = byVlan.get(v.id) || { total: 0, online: 0, offline: 0 };
      const pct = totalOnus > 0 ? Number(((stats.total / totalOnus) * 100).toFixed(1)) : 0;
      return {
        vlanId: v.id,
        name: v.name,
        label: `VLAN ${v.id} · ${v.name}`,
        type: v.type,
        value: stats.total,
        online: stats.online,
        offline: stats.offline,
        pct,
        color: VLAN_PIE_COLORS[idx % VLAN_PIE_COLORS.length],
      };
    });

    // Include any ONUs assigned to VLAN IDs not yet in the VLAN table
    let extraIdx = rows.length;
    for (const [vlanId, stats] of byVlan.entries()) {
      if (!definedIds.has(vlanId)) {
        const pct = totalOnus > 0 ? Number(((stats.total / totalOnus) * 100).toFixed(1)) : 0;
        rows.push({
          vlanId,
          name: `Unlisted VLAN ${vlanId}`,
          label: `VLAN ${vlanId} · Unlisted`,
          type: 'Service',
          value: stats.total,
          online: stats.online,
          offline: stats.offline,
          pct,
          color: VLAN_PIE_COLORS[extraIdx % VLAN_PIE_COLORS.length],
        });
        extraIdx += 1;
      }
    }

    return rows;
  }, [vlans, onus]);

  const activePieSlices = useMemo(
    () => vlanSegmentationData.filter((d) => d.value > 0),
    [vlanSegmentationData]
  );

  const vlanNameMap = useMemo(() => {
    const m = new Map<number, VlanEntry>();
    for (const v of vlans) m.set(v.id, v);
    return m;
  }, [vlans]);

  const filteredMappingOnus = useMemo(() => {
    const q = onuSearch.trim().toLowerCase();
    return onus.filter((o) => {
      if (vlanFilter !== 'All' && o.vlanId !== vlanFilter) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.mac.toLowerCase().includes(q) ||
        o.sn.toLowerCase().includes(q) ||
        o.ponPortId.toLowerCase().includes(q) ||
        String(o.vlanId).includes(q) ||
        o.location.toLowerCase().includes(q)
      );
    });
  }, [onus, vlanFilter, onuSearch]);

  const handleDownloadVlanCsv = () => {
    const esc = (v: string | number) => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };
    const header = 'VLAN_ID,VLAN_Name,Type,ONU_Count,Online_ONUs,Offline_ONUs,Share_Percent\n';
    const body = vlanSegmentationData
      .map((row) =>
        [
          row.vlanId,
          esc(row.name),
          esc(row.type),
          row.value,
          row.online,
          row.offline,
          `${row.pct}%`,
        ].join(',')
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vlan_distribution_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('VLAN segmentation CSV downloaded.');
  };

  const toggleBulkSelectOne = (onuId: string) => {
    setSelectedOnuIds((prev) => {
      const next = new Set(prev);
      if (next.has(onuId)) next.delete(onuId);
      else next.add(onuId);
      return next;
    });
  };

  const allFilteredSelected =
    filteredMappingOnus.length > 0 && filteredMappingOnus.every((o) => selectedOnuIds.has(o.id));

  const toggleBulkSelectAll = () => {
    setSelectedOnuIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const o of filteredMappingOnus) next.delete(o.id);
      } else {
        for (const o of filteredMappingOnus) next.add(o.id);
      }
      return next;
    });
  };

  const handleBulkMigrate = () => {
    const ids = Array.from(selectedOnuIds);
    if (ids.length === 0) return;
    if (onBatchMigrateVlan) {
      onBatchMigrateVlan(ids, Number(targetMigrateVlan));
    }
    setSelectedOnuIds(new Set());
  };

  const handleAddVlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (vlans.some((v) => v.id === Number(newVlanId))) {
      onNotify(`VLAN ${newVlanId} already exists.`);
      return;
    }
    onCreateVlan({
      id: Number(newVlanId),
      name: newVlanName.trim() || `VLAN-${newVlanId}`,
      type: 'Service',
      taggedPorts: ['GE_SFP_2'],
      untaggedPorts: [],
      description: newVlanDesc.trim() || 'Subscriber service VLAN',
    });
    setNewVlanId((prev) => prev + 1);
    setNewVlanName('');
    setNewVlanDesc('');
  };

  const handleAddDba = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateDbaProfile({
      id: Math.max(10, ...dbaProfiles.map((d) => d.id)) + 10,
      name: dbaName.trim() || `DBA-${dbaMax / 1024}M`,
      type: 'Type 5 (Hybrid)',
      fixedKbps: 2048,
      assuredKbps: Number(dbaAssured),
      maxKbps: Number(dbaMax),
    });
    setDbaName('');
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
          {(
            [
              { id: 'vlan', label: 'VLAN & Port Matrix' },
              { id: 'bulk-vlan', label: 'Bulk VLAN by PON' },
              { id: 'dba', label: 'DBA Bandwidth Profiles' },
              { id: 'l2', label: 'Layer 2 (IGMP / RSTP)' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#2A2166] text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'vlan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Create VLAN Form */}
          {!readOnly && (
            <form
              onSubmit={handleAddVlan}
              className="lg:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-3 h-fit"
            >
              <h3 className="text-sm font-semibold text-white">Create VLAN</h3>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-[#9E97C8] mb-1">VLAN ID (1–4094)</label>
                  <input
                    type="number"
                    min={2}
                    max={4094}
                    required
                    value={newVlanId}
                    onChange={(e) => setNewVlanId(Number(e.target.value))}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9E97C8] mb-1">VLAN Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. PPPoE-PON2"
                    value={newVlanName}
                    onChange={(e) => setNewVlanName(e.target.value)}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[#9E97C8] mb-1">Description</label>
                  <input
                    type="text"
                    placeholder="Service description"
                    value={newVlanDesc}
                    onChange={(e) => setNewVlanDesc(e.target.value)}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add VLAN</span>
                </button>
              </div>
            </form>
          )}

          {/* VLAN Membership Matrix */}
          <div
            className={`${
              readOnly ? 'lg:col-span-12' : 'lg:col-span-8'
            } rounded-xl bg-[#181242] border border-[#2C2366] p-5 overflow-x-auto`}
          >
            <h3 className="text-sm font-semibold text-white mb-3">
              VLAN Port Tagging Matrix (Click port cell to cycle: Untag → Tag → None)
            </h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                  <th className="py-2 pr-3">VLAN</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Ports Membership</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#251E58]">
                {vlans.map((v) => (
                  <tr key={v.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 pr-3 font-mono font-semibold text-cyan-300 tabular-nums">
                      {v.id}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-medium text-white">{v.name}</div>
                      <div className="text-[11px] text-[#8D85BA]">{v.description}</div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {switchPorts.slice(0, 12).map((p) => {
                          const isTagged = v.taggedPorts.includes(p.id);
                          const isUntagged = v.untaggedPorts.includes(p.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              disabled={readOnly}
                              onClick={() => !readOnly && onToggleVlanPort(v.id, p.id)}
                              title={`${p.label}: ${
                                isTagged ? 'Tagged' : isUntagged ? 'Untagged' : 'Not Member'
                              }`}
                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                                readOnly ? 'cursor-default opacity-80' : 'cursor-pointer'
                              } ${
                                isTagged
                                  ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                                  : isUntagged
                                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                                  : 'bg-[#110C2E] border-[#28205C] text-[#6E679B] hover:text-white'
                              }`}
                            >
                              {p.label}
                              {isTagged ? '(T)' : isUntagged ? '(U)' : ''}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                    <td className="py-3 text-right">
                      {!readOnly && v.id !== 1 ? (
                        <button
                          type="button"
                          onClick={() => onDeleteVlan(v.id)}
                          className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded cursor-pointer"
                          title="Delete VLAN"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#7870A6]">
                          {readOnly ? 'Read-Only' : 'System'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* VLAN Segmentation Pie Chart & Interactive VLAN Mapping Table */}
          <div className="lg:col-span-5 rounded-xl bg-[#181242] border border-[#2C2366] p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <PieChartIcon className="w-4 h-4 text-cyan-300" />
                  <h3 className="text-sm font-semibold text-white">VLAN ONU Distribution</h3>
                </div>
                <p className="text-[11px] text-[#9E97C8] mt-0.5">
                  Segmentation across {vlans.length} defined VLANs ({onus.length} total ONUs)
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadVlanCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600/85 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer shrink-0"
                title="Export VLAN segmentation data as CSV"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Chart</span>
              </button>
            </div>

            {activePieSlices.length === 0 ? (
              <div className="h-56 flex items-center justify-center rounded-lg bg-[#110C2E] border border-[#28205C] text-xs text-[#9E97C8]">
                No ONUs loaded yet. Sync OLT ONUs to view VLAN distribution.
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activePieSlices}
                      dataKey="value"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={88}
                      paddingAngle={2}
                      onClick={(_entry, index) => {
                        const slice = activePieSlices[index];
                        if (slice) {
                          setVlanFilter((prev) => (prev === slice.vlanId ? 'All' : slice.vlanId));
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {activePieSlices.map((slice) => (
                        <Cell
                          key={slice.vlanId}
                          fill={slice.color}
                          stroke="#110C2E"
                          strokeWidth={2}
                          opacity={vlanFilter === 'All' || vlanFilter === slice.vlanId ? 1 : 0.35}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#110C2E',
                        borderColor: '#3B3085',
                        borderRadius: '0.75rem',
                        fontSize: '12px',
                        color: '#F8FAFC',
                      }}
                      formatter={(val, _name, item) => {
                        const payload = item?.payload as
                          | { online?: number; offline?: number; pct?: number }
                          | undefined;
                        return [
                          `${val} ONUs (${payload?.pct ?? 0}% · ${payload?.online ?? 0} Online)`,
                          'Count',
                        ];
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
              {vlanSegmentationData.map((row) => {
                const isActive = vlanFilter === row.vlanId;
                return (
                  <button
                    key={row.vlanId}
                    type="button"
                    onClick={() => setVlanFilter((prev) => (prev === row.vlanId ? 'All' : row.vlanId))}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-cyan-500/15 border-cyan-400 text-white'
                        : 'bg-[#110C2E] border-[#28205C] text-[#C4BEE8] hover:border-indigo-400/50'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="truncate font-mono text-[11px]">
                        V{row.vlanId} · {row.name}
                      </span>
                    </span>
                    <span className="font-mono font-semibold text-white tabular-nums shrink-0">
                      {row.value} ({row.pct}%)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Interactive VLAN Mapping Table */}
          <div className="lg:col-span-7 rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Network className="w-4 h-4 text-violet-300" />
                  <h3 className="text-sm font-semibold text-white">VLAN Mapping Table</h3>
                </div>
                <p className="text-[11px] text-[#9E97C8] mt-0.5">
                  Click any ONU row or Configure button to jump straight to its ONU configuration modal
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubTab('bulk-vlan')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-400/40 text-cyan-200 transition-colors cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Bulk by PON</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkMoveMode((v) => !v);
                    setSelectedOnuIds(new Set());
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    bulkMoveMode
                      ? 'bg-violet-600 border-violet-400 text-white'
                      : 'bg-[#251E5D] hover:bg-[#31287A] border-[#3E3394] text-violet-200'
                  }`}
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>{bulkMoveMode ? 'Bulk Move: ON' : 'Bulk Move'}</span>
                </button>
              </div>
            </div>

            {/* Filters & Search */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={vlanFilter === 'All' ? 'All' : String(vlanFilter)}
                  onChange={(e) =>
                    setVlanFilter(e.target.value === 'All' ? 'All' : Number(e.target.value))
                  }
                  className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 font-mono text-white focus:outline-none focus:border-violet-400"
                >
                  <option value="All">All VLANs ({onus.length})</option>
                  {vlanSegmentationData.map((v) => (
                    <option key={v.vlanId} value={v.vlanId}>
                      VLAN {v.vlanId} — {v.name} ({v.value})
                    </option>
                  ))}
                </select>
                {vlanFilter !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setVlanFilter('All')}
                    className="px-2 py-1 rounded bg-[#251E5D] hover:bg-[#31287A] text-cyan-300 cursor-pointer"
                  >
                    Show All
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={onuSearch}
                  onChange={(e) => setOnuSearch(e.target.value)}
                  placeholder="Search ONU, MAC, SN, PON..."
                  className="w-56 rounded-lg bg-[#110C2E] border border-[#342B75] pl-8 pr-3 py-1.5 text-white placeholder:text-[#7870A6] focus:outline-none focus:border-violet-400"
                />
              </div>
            </div>

            {/* Bulk Move Action Bar */}
            {bulkMoveMode && (
              <div className="rounded-lg bg-[#110C2E] border border-violet-400/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleBulkSelectAll}
                    className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-white cursor-pointer"
                  >
                    {allFilteredSelected ? (
                      <CheckSquare className="w-4 h-4" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                    <span>{allFilteredSelected ? 'Deselect All' : `Select All (${filteredMappingOnus.length})`}</span>
                  </button>
                  <span className="font-mono text-white font-semibold tabular-nums">
                    · {selectedOnuIds.size} selected
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[#9E97C8]">Target VLAN:</span>
                  <select
                    value={targetMigrateVlan}
                    onChange={(e) => setTargetMigrateVlan(Number(e.target.value))}
                    className="rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1 font-mono text-white focus:outline-none"
                  >
                    {vlans.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.id} ({v.name})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={selectedOnuIds.size === 0 || !onBatchMigrateVlan}
                    onClick={handleBulkMigrate}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white font-semibold cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>Migrate ({selectedOnuIds.size})</span>
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto max-h-96 overflow-y-auto rounded-lg border border-[#28205C]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-[#140E38] z-10">
                  <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                    {bulkMoveMode && (
                      <th className="py-2.5 px-3 w-9 text-center">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleBulkSelectAll}
                          aria-label="Select all filtered ONUs"
                          className="w-4 h-4 accent-violet-500 cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="py-2.5 px-3 whitespace-nowrap">ONU / Subscriber</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">PON / Index</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Assigned VLAN</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Link Speed</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 whitespace-nowrap text-right">Config</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#251E58]">
                  {filteredMappingOnus.length === 0 ? (
                    <tr>
                      <td
                        colSpan={bulkMoveMode ? 7 : 6}
                        className="py-8 text-center text-[#9E97C8]"
                      >
                        No ONUs match the selected VLAN filter or search query.
                      </td>
                    </tr>
                  ) : (
                    filteredMappingOnus.slice(0, 120).map((onu) => {
                      const assignedVlan = vlanNameMap.get(onu.vlanId);
                      const speedInfo = formatOnuLinkSpeed(onu);
                      const isChecked = selectedOnuIds.has(onu.id);
                      return (
                        <tr
                          key={onu.id}
                          onClick={() => {
                            if (bulkMoveMode) {
                              toggleBulkSelectOne(onu.id);
                            } else {
                              onNavigateToOnuConfig?.(onu.id);
                            }
                          }}
                          className={`transition-colors cursor-pointer ${
                            isChecked ? 'bg-violet-500/15 hover:bg-violet-500/20' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          {bulkMoveMode && (
                            <td
                              className="py-2 px-3 text-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleBulkSelectOne(onu.id)}
                                aria-label={`Select ${onu.name}`}
                                className="w-4 h-4 accent-violet-500 cursor-pointer"
                              />
                            </td>
                          )}
                          <td className="py-2 px-3">
                            <div className="font-medium text-white truncate max-w-[180px]">
                              {onu.name}
                            </div>
                            <div className="font-mono text-[10.5px] text-[#8D85BA] tabular-nums">
                              {onu.mac} · {onu.sn}
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono text-cyan-300 whitespace-nowrap tabular-nums">
                            {onu.ponPortId} / {onu.onuIndex}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 font-mono text-cyan-200 tabular-nums">
                              V{onu.vlanId}
                            </span>
                            {assignedVlan && (
                              <span className="ml-1.5 text-[11px] text-[#9E97C8]">
                                {assignedVlan.name}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap font-mono tabular-nums">
                            <div
                              className={`font-semibold ${
                                speedInfo.isUp ? 'text-emerald-300' : 'text-slate-400'
                              }`}
                            >
                              {speedInfo.speedText}
                            </div>
                            <div className="text-[10px] text-[#8D85BA]">{speedInfo.subText}</div>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span
                              className={`font-medium ${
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
                          <td
                            className="py-2 px-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => onNavigateToOnuConfig?.(onu.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-violet-600/80 hover:bg-violet-500 text-white font-medium cursor-pointer"
                              title="Open ONU Configuration Modal"
                            >
                              <Sliders className="w-3 h-3" />
                              <span>Configure</span>
                              <ExternalLink className="w-2.5 h-2.5 opacity-80" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {filteredMappingOnus.length > 120 && (
              <div className="text-[11px] text-[#9E97C8] text-right font-mono">
                Showing first 120 of {filteredMappingOnus.length} matching ONUs (use search or VLAN filter to narrow)
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'bulk-vlan' && (
        <BulkVlanUtility
          ports={ports}
          vlans={vlans}
          onus={onus}
          onCreateVlan={onCreateVlan}
          onBatchMigrateVlan={onBatchMigrateVlan}
          onNotify={onNotify}
        />
      )}

      {subTab === 'dba' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form
            onSubmit={handleAddDba}
            className="lg:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-3 h-fit text-xs"
          >
            <h3 className="text-sm font-semibold text-white">Add DBA Profile</h3>
            <div>
              <label className="block text-[#9E97C8] mb-1">Profile Name</label>
              <input
                type="text"
                required
                placeholder="e.g. DBA-CORP-300M"
                value={dbaName}
                onChange={(e) => setDbaName(e.target.value)}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-[#9E97C8] mb-1">Assured Bandwidth (Kbps)</label>
              <input
                type="number"
                value={dbaAssured}
                onChange={(e) => setDbaAssured(Number(e.target.value))}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[#9E97C8] mb-1">Max Bandwidth (Kbps)</label>
              <input
                type="number"
                value={dbaMax}
                onChange={(e) => setDbaMax(Number(e.target.value))}
                className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 font-mono text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
            >
              Create DBA Profile
            </button>
          </form>

          <div className="lg:col-span-8 rounded-xl bg-[#181242] border border-[#2C2366] p-5 overflow-x-auto">
            <h3 className="text-sm font-semibold text-white mb-3">GPON / EPON DBA Profiles</h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                  <th className="py-2 pr-3">ID</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3 text-right">Fixed (Kbps)</th>
                  <th className="py-2 pr-3 text-right">Assured (Kbps)</th>
                  <th className="py-2 text-right">Max (Kbps)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#251E58] font-mono tabular-nums">
                {dbaProfiles.map((d) => (
                  <tr key={d.id} className="hover:bg-white/[0.03]">
                    <td className="py-2.5 pr-3 text-cyan-300">{d.id}</td>
                    <td className="py-2.5 pr-3 font-sans font-medium text-white">{d.name}</td>
                    <td className="py-2.5 pr-3 font-sans text-[#C4BEE8]">{d.type}</td>
                    <td className="py-2.5 pr-3 text-right text-slate-300">{d.fixedKbps}</td>
                    <td className="py-2.5 pr-3 text-right text-emerald-300">{d.assuredKbps}</td>
                    <td className="py-2.5 text-right text-white">{d.maxKbps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'l2' && (
        <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">Layer 2 Switching & Protection</h3>
            </div>
            <button
              type="button"
              onClick={() => onNotify('Layer 2 protocol policies applied to running config.')}
              className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer"
            >
              Apply L2 Policies
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {[
              {
                label: 'IGMP Snooping (v2/v3)',
                desc: 'Prevents multicast IPTV flooding across PON distribution ports',
                val: igmpSnooping,
                set: setIgmpSnooping,
              },
              {
                label: 'RSTP (IEEE 802.1w)',
                desc: 'Rapid Spanning Tree protection on uplink GE & XGE ring ports',
                val: rstpEnabled,
                set: setRstpEnabled,
              },
              {
                label: 'ONU Loopback Detection',
                desc: 'Automatically shuts down UNI port if customer creates Ethernet loop',
                val: loopDetect,
                set: setLoopDetect,
              },
              {
                label: 'Broadcast Storm Control',
                desc: 'Caps broadcast/multicast PPS at 10% uplink threshold',
                val: stormControl,
                set: setStormControl,
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-lg bg-[#110C2E] border border-[#28205C] p-4 flex items-center justify-between gap-4"
              >
                <div>
                  <div className="font-semibold text-white">{item.label}</div>
                  <div className="text-[#9E97C8] mt-0.5">{item.desc}</div>
                </div>
                <button
                  type="button"
                  onClick={() => item.set(!item.val)}
                  className={`px-3 py-1 rounded-md font-mono font-semibold cursor-pointer ${
                    item.val
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  {item.val ? 'ENABLED' : 'DISABLED'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
