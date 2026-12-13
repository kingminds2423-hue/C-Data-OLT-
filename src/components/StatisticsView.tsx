import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  Layers,
  Network,
  RotateCcw,
  Save,
  Sliders,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlarmEntry,
  BillingPortalSummary,
  CustomerProfile,
  FiberHealthAlert,
  FieldWorkOrder,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  PonBandwidthSample,
  PonThresholdConfig,
  VlanEntry,
} from '../types/olt';
import {
  DEFAULT_PON_THRESHOLDS,
  evaluatePonPort,
  getEffectivePonThreshold,
} from '../utils/ponThresholds';
import { OltSmsAlertLogEntry } from '../utils/oltSmsAlerts';
import { buildVlanTraffic60mDataset, exportVlanTraffic60mCsv } from '../utils/vlanTrafficExport';
import { DailyReportGeneratorPanel } from './DailyReportGeneratorPanel';
import { VlanThroughputLineChart } from './VlanThroughputLineChart';
import { TIA_FIBER_COLORS, buildCustomerOpticalCableTrace } from '../utils/fiberCoreMap';

interface StatisticsViewProps {
  lang?: 'en' | 'bn';
  canEditReportConfig?: boolean;
  systemInfo?: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  alarms?: AlarmEntry[];
  fiberHealthAlerts?: FiberHealthAlert[];
  fieldTasks?: FieldWorkOrder[];
  recentSmsAlerts?: OltSmsAlertLogEntry[];
  customers?: CustomerProfile[];
  billingSummary?: BillingPortalSummary | null;
  ponHistory?: PonBandwidthSample[];
  vlans?: VlanEntry[];
  thresholds: PonThresholdConfig;
  onUpdateThresholds: (next: PonThresholdConfig) => void;
  onResetCounters: () => void;
  onNotify?: (msg: string) => void;
}

export const StatisticsView: React.FC<StatisticsViewProps> = React.memo(({
  lang = 'bn',
  canEditReportConfig = true,
  systemInfo,
  ports,
  onus,
  alarms = [],
  fiberHealthAlerts = [],
  fieldTasks = [],
  recentSmsAlerts = [],
  customers = [],
  billingSummary = null,
  ponHistory = [],
  vlans = [],
  thresholds,
  onUpdateThresholds,
  onResetCounters,
  onNotify,
}) => {
  const activePorts = ports.filter((p) => p.group !== 'CONSOLE');
  const ponPorts = useMemo(() => ports.filter((p) => p.group === 'PON'), [ports]);
  const onlineOnus = onus.filter((o) => o.rxPowerDbm !== null);
  const currentHour = new Date().getHours();
  const [hoveredHeatCell, setHoveredHeatCell] = useState<{
    ponId: string;
    hour: number;
    mbps: number;
    pct: number;
  } | null>(null);

  const [draft, setDraft] = useState<PonThresholdConfig>(thresholds);
  const [savedBanner, setSavedBanner] = useState(false);
  const [activeSection, setActiveSection] = useState<
    'all' | 'vlan-traffic' | 'billing-status' | 'port-density' | 'daily-reports'
  >('all');

  useEffect(() => {
    setDraft(thresholds);
  }, [thresholds]);

  const evaluations = useMemo(
    () =>
      ponPorts.map((port) => {
        const portOnus = onus.filter((o) => o.ponPortId === port.id);
        return {
          port,
          evalInfo: evaluatePonPort(port, portOnus, draft),
        };
      }),
    [ponPorts, onus, draft]
  );

  const handleApplyPreset = (preset: 'epon-1g' | 'gpon-2.5g' | 'strict') => {
    if (preset === 'epon-1g') {
      setDraft({
        defaultMinRxDbm: -25,
        defaultMaxRxDbm: -8,
        defaultMaxMbps: 800,
        perPon: {},
      });
    } else if (preset === 'gpon-2.5g') {
      setDraft({
        defaultMinRxDbm: -27,
        defaultMaxRxDbm: -8,
        defaultMaxMbps: 1800,
        perPon: {},
      });
    } else {
      setDraft({
        defaultMinRxDbm: -23,
        defaultMaxRxDbm: -10,
        defaultMaxMbps: 500,
        perPon: {},
      });
    }
  };

  const handleUpdatePonField = (
    ponId: string,
    field: 'minRxDbm' | 'maxRxDbm' | 'maxMbps',
    rawVal: string
  ) => {
    const parsed = parseFloat(rawVal);
    setDraft((prev) => {
      const currentOverride = { ...(prev.perPon[ponId] || {}) };
      if (!rawVal.trim() || !Number.isFinite(parsed)) {
        delete currentOverride[field];
      } else {
        currentOverride[field] = parsed;
      }
      const nextPerPon = { ...prev.perPon };
      if (Object.keys(currentOverride).length === 0) {
        delete nextPerPon[ponId];
      } else {
        nextPerPon[ponId] = currentOverride;
      }
      return { ...prev, perPon: nextPerPon };
    });
  };

  const handleSaveThresholds = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateThresholds(draft);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2200);
  };

  const handleResetThresholds = () => {
    setDraft(DEFAULT_PON_THRESHOLDS);
    onUpdateThresholds(DEFAULT_PON_THRESHOLDS);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2200);
  };

  const vlan60mDataset = useMemo(
    () => buildVlanTraffic60mDataset(ponHistory, vlans, onus),
    [ponHistory, vlans, onus]
  );

  const handleExportVlan60mCsv = () => {
    const result = exportVlanTraffic60mCsv(ponHistory, vlans, onus);
    if (!result.exported) {
      onNotify?.('No 60-minute VLAN traffic samples available yet to export.');
      return;
    }
    onNotify?.(
      `Exported ${result.rowCount} VLAN telemetry samples (${result.vlanCount} VLANs, last 60m) to ${result.filename}`
    );
  };

  const handleExportCsv = () => {
    const header = 'Port,Slot,Media,Status,Speed,RX_Mbps,TX_Mbps,Packets_RX,Packets_TX,CRC_Errors\n';
    const rows = activePorts
      .map(
        (p) =>
          `${p.label},${p.slotPort},${p.media},${p.status},${p.speed},${p.rxMbps.toFixed(
            2
          )},${p.txMbps.toFixed(2)},${p.packetsRx},${p.packetsTx},${p.crcErrors}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `FD1204S-B0_Port_Statistics_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Statistics View Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
          <button
            type="button"
            onClick={() => setActiveSection('all')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSection === 'all'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 text-cyan-400" />
            <span>All Statistics &amp; Thresholds</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('vlan-traffic')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSection === 'vlan-traffic'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Network className="w-3.5 h-3.5 text-sky-400" />
            <span>VLAN Traffic (60m)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('billing-status')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSection === 'billing-status'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
            <span>Billing Status (Monthly)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('port-density')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSection === 'port-density'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-emerald-400" />
            <span>Port Density (Capacity Planning)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('daily-reports')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSection === 'daily-reports'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>Daily WhatsApp Reports</span>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
            {ponPorts.length} PON Ports · {onus.length} ONUs · {customers.length} Customers
          </span>
          <button
            type="button"
            onClick={handleExportVlan60mCsv}
            disabled={vlan60mDataset.timelineRows.length === 0 || vlan60mDataset.vlanSeries.length === 0}
            title="Download the last 60 minutes of per-VLAN traffic throughput (Total, Download, Upload Mbps) as CSV"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1650] hover:bg-[#2A206E] disabled:opacity-50 border border-[#342A73] text-xs font-medium text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Export VLAN 60m CSV</span>
          </button>
        </div>
      </div>

      {/* Real-Time D3.js Per-VLAN Throughput Line Chart (Last 60 Minutes) */}
      {(activeSection === 'all' || activeSection === 'vlan-traffic') && (
        <VlanThroughputLineChart
          ponHistory={ponHistory}
          vlans={vlans}
          onus={onus}
          onNotify={onNotify}
        />
      )}

      {/* Automated Daily OLT Health, Alarms & Pending Tasks WhatsApp Report */}
      {systemInfo && (activeSection === 'all' || activeSection === 'daily-reports') && (
        <DailyReportGeneratorPanel
          lang={lang}
          canEditConfig={canEditReportConfig}
          systemInfo={systemInfo}
          ports={ports}
          onus={onus}
          alarms={alarms}
          fiberHealthAlerts={fiberHealthAlerts}
          tasks={fieldTasks}
          recentSmsAlerts={recentSmsAlerts}
          onNotify={onNotify}
        />
      )}

      {/* Monthly Billing Status Breakdown (Recharts) */}
      {(activeSection === 'all' || activeSection === 'billing-status') && (
        <BillingStatusMonthlyView customers={customers} billingSummary={billingSummary} />
      )}

      {/* Port Density Summary View (Always accessible on All view and focused on Port Density tab) */}
      {(activeSection === 'all' || activeSection === 'port-density') && (
        <PortDensitySummaryView ports={ports} onus={onus} />
      )}

      {activeSection === 'all' && (
        <>
          {/* PON Port Threshold Configuration (dBm & Mbps Alerts for OLT Chassis & Bandwidth) */}
          <form
            onSubmit={handleSaveThresholds}
            className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4"
          >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-white">
                PON Port Alert Thresholds (dBm Optical & Mbps Bandwidth Limits)
              </h2>
            </div>
            <p className="text-xs text-[#9E97C8] mt-0.5">
              এখানে নির্ধারিত dBm এবং Mbps সীমা অতিক্রম করলে OLT Chassis ভিউ ও Bandwidth ট্যাবে সাথে সাথে সতর্কতা আইকন (Alert) দেখাবে
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => handleApplyPreset('epon-1g')}
              className="px-2.5 py-1 rounded-md bg-[#110C2E] hover:bg-[#251E5D] text-cyan-200 border border-[#342B75] cursor-pointer"
            >
              Preset: 1G EPON (800M / -25 dBm)
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('gpon-2.5g')}
              className="px-2.5 py-1 rounded-md bg-[#110C2E] hover:bg-[#251E5D] text-violet-200 border border-[#342B75] cursor-pointer"
            >
              Preset: 2.5G GPON (1800M / -27 dBm)
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('strict')}
              className="px-2.5 py-1 rounded-md bg-[#110C2E] hover:bg-[#251E5D] text-amber-200 border border-[#342B75] cursor-pointer"
            >
              Strict (500M / -23 dBm)
            </button>
          </div>
        </div>

        {/* Global Default Thresholds */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-[#110C2E] border border-[#28205C] p-3.5 text-xs">
          <div>
            <label className="block text-[#9E97C8] mb-1">
              Default Min Rx Power Alert (dBm)
            </label>
            <input
              type="number"
              step="0.5"
              min={-40}
              max={-10}
              value={draft.defaultMinRxDbm}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  defaultMinRxDbm: Number(e.target.value),
                }))
              }
              className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 font-mono text-white tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[#9E97C8] mb-1">
              Default Max Rx Overload Alert (dBm)
            </label>
            <input
              type="number"
              step="0.5"
              min={-20}
              max={5}
              value={draft.defaultMaxRxDbm}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  defaultMaxRxDbm: Number(e.target.value),
                }))
              }
              className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 font-mono text-white tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[#9E97C8] mb-1">
              Default Traffic Spike Limit (Mbps)
            </label>
            <input
              type="number"
              step="10"
              min={10}
              max={10000}
              value={draft.defaultMaxMbps}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  defaultMaxMbps: Number(e.target.value),
                }))
              }
              className="w-full rounded-lg bg-[#181242] border border-[#342B75] px-3 py-1.5 font-mono text-white tabular-nums"
            />
          </div>
        </div>

        {/* Per-PON Override & Live Breach Preview Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                <th className="py-2 pr-3">PON Port</th>
                <th className="py-2 pr-3 text-right">Live Traffic (Down + Up)</th>
                <th className="py-2 pr-3 text-right">Avg / Worst ONU Rx</th>
                <th className="py-2 pr-3">Min Rx Limit (dBm)</th>
                <th className="py-2 pr-3">Max Rx Limit (dBm)</th>
                <th className="py-2 pr-3">Traffic Limit (Mbps)</th>
                <th className="py-2">Threshold Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251E58] tabular-nums">
              {evaluations.map(({ port, evalInfo }) => {
                const eff = getEffectivePonThreshold(draft, port.id);
                const ov = draft.perPon[port.id] || {};
                return (
                  <tr key={port.id} className="hover:bg-white/[0.03]">
                    <td className="py-2.5 pr-3 font-mono font-semibold text-white">
                      {port.label}{' '}
                      <span className="text-[10.5px] font-normal text-[#8D85BA]">
                        ({port.slotPort})
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      <span
                        className={
                          evalInfo.mbpsExceeded ? 'text-rose-400 font-semibold' : 'text-cyan-300'
                        }
                      >
                        {evalInfo.aggregateMbps.toFixed(1)} Mbps
                      </span>
                      <div className="text-[10px] text-[#8D85BA]">
                        ↓{evalInfo.downMbps} / ↑{evalInfo.upMbps}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      <span
                        className={
                          evalInfo.rxDbmBreached ? 'text-rose-400 font-semibold' : 'text-emerald-300'
                        }
                      >
                        {evalInfo.avgOnuRxDbm !== null ? `${evalInfo.avgOnuRxDbm} dBm` : '--'}
                      </span>
                      <div className="text-[10px] text-[#8D85BA]">
                        Worst:{' '}
                        {evalInfo.worstOnuRxDbm !== null
                          ? `${evalInfo.worstOnuRxDbm.toFixed(1)} dBm`
                          : '--'}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <input
                        type="number"
                        step="0.5"
                        min={-40}
                        max={-10}
                        value={ov.minRxDbm ?? ''}
                        placeholder={String(eff.minRxDbm)}
                        onChange={(e) => handleUpdatePonField(port.id, 'minRxDbm', e.target.value)}
                        className="w-24 rounded bg-[#110C2E] border border-[#342B75] px-2 py-1 font-mono text-white placeholder:text-[#7B73A8]"
                      />
                    </td>
                    <td className="py-2.5 pr-3">
                      <input
                        type="number"
                        step="0.5"
                        min={-20}
                        max={5}
                        value={ov.maxRxDbm ?? ''}
                        placeholder={String(eff.maxRxDbm)}
                        onChange={(e) => handleUpdatePonField(port.id, 'maxRxDbm', e.target.value)}
                        className="w-24 rounded bg-[#110C2E] border border-[#342B75] px-2 py-1 font-mono text-white placeholder:text-[#7B73A8]"
                      />
                    </td>
                    <td className="py-2.5 pr-3">
                      <input
                        type="number"
                        step="10"
                        min={10}
                        max={10000}
                        value={ov.maxMbps ?? ''}
                        placeholder={String(eff.maxMbps)}
                        onChange={(e) => handleUpdatePonField(port.id, 'maxMbps', e.target.value)}
                        className="w-28 rounded bg-[#110C2E] border border-[#342B75] px-2 py-1 font-mono text-white placeholder:text-[#7B73A8]"
                      />
                    </td>
                    <td className="py-2.5">
                      {evalInfo.hasAlert ? (
                        <span className="inline-flex items-center gap-1.5 text-rose-300 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span>{evalInfo.alertSummary.join(' · ')}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Within Threshold</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#28205C] text-xs">
          <div className="text-[#9E97C8]">
            {savedBanner ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>Thresholds saved! OLT Chassis alerts updated.</span>
              </span>
            ) : (
              <span>Per-PON fields left blank inherit the global default limits above.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetThresholds}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Threshold Alerts</span>
            </button>
          </div>
        </div>
      </form>

      {/* Optical Signal Distribution Bar Chart */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-white">
              ONU Optical RX Power Distribution (dBm)
            </h2>
            <p className="text-xs text-[#9E97C8]">
              Real-time received optical signal levels across active & alarmed ONUs
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-mono">
            <span className="text-emerald-300">Optimal (-14 to {draft.defaultMinRxDbm} dBm)</span>
            <span className="text-amber-300">Marginal ({draft.defaultMinRxDbm} to -27 dBm)</span>
            <span className="text-rose-400">Critical (&lt; -27 dBm)</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {onlineOnus.map((o) => {
            const rx = o.rxPowerDbm ?? -30;
            const widthPct = Math.max(8, Math.min(100, ((rx + 36) / 26) * 100));
            const ponMin = getEffectivePonThreshold(draft, o.ponPortId).minRxDbm;
            const colorClass =
              rx < -27 || rx < ponMin - 2
                ? 'bg-rose-500'
                : rx < ponMin
                ? 'bg-amber-400'
                : 'bg-emerald-400';
            return (
              <div
                key={o.id}
                className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3.5 py-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-white truncate pr-2">
                    {o.ponPortId}/ONU {o.onuIndex} · {o.name}
                  </span>
                  <span className="font-mono text-slate-200 tabular-nums shrink-0">
                    {rx.toFixed(2)} dBm
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#241C57] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${colorClass} transition-all duration-300`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Interface Counters Table */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold text-white">Interface Packet & Traffic Counters</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetCounters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Counters</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                <th className="py-2 pr-3">Port</th>
                <th className="py-2 pr-3">Slot</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3 text-right">RX Rate</th>
                <th className="py-2 pr-3 text-right">TX Rate</th>
                <th className="py-2 pr-3 text-right">RX Packets</th>
                <th className="py-2 pr-3 text-right">TX Packets</th>
                <th className="py-2 text-right">CRC / Drop</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#251E58] font-mono tabular-nums">
              {activePorts.map((p) => (
                <tr key={p.id} className="hover:bg-white/[0.03]">
                  <td className="py-2 pr-3 font-semibold text-white">{p.label}</td>
                  <td className="py-2 pr-3 text-[#9E97C8]">{p.slotPort}</td>
                  <td
                    className={`py-2 pr-3 font-sans font-medium ${
                      p.status === 'Up' ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    {p.status}
                  </td>
                  <td className="py-2 pr-3 text-right text-violet-300">{p.rxMbps.toFixed(2)} Mbps</td>
                  <td className="py-2 pr-3 text-right text-cyan-300">{p.txMbps.toFixed(2)} Mbps</td>
                  <td className="py-2 pr-3 text-right text-slate-200">
                    {p.packetsRx.toLocaleString()}
                  </td>
                  <td className="py-2 pr-3 text-right text-slate-200">
                    {p.packetsTx.toLocaleString()}
                  </td>
                  <td className="py-2 text-right text-[#B5AFDA]">
                    {p.crcErrors} / {p.dropErrors}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

          {/* 24-Hour PON Traffic Density Heatmap */}
          <Statistics24hHeatmap
            ponPorts={ponPorts}
            onus={onus}
            ponHistory={ponHistory}
            thresholds={draft}
            currentHour={currentHour}
            hoveredCell={hoveredHeatCell}
            onHoverCell={setHoveredHeatCell}
          />
        </>
      )}
    </div>
  );
});

const PORT_CAPACITY_STORAGE_KEY = 'olt_port_core_capacity_v1';

function loadPortCoreCapacities(): Record<string, number> {
  try {
    const raw = localStorage.getItem(PORT_CAPACITY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const num = Number(v);
        if (Number.isFinite(num) && num >= 1 && num <= 288) {
          out[k] = Math.round(num);
        }
      }
      return out;
    }
  } catch {
    // ignore storage failures
  }
  return {};
}

const PortDensitySummaryView: React.FC<{
  ports: OltPort[];
  onus: OnuDevice[];
}> = ({ ports, onus }) => {
  const [capacityOverrides, setCapacityOverrides] = useState<Record<string, number>>(() =>
    loadPortCoreCapacities()
  );

  const fiberPorts = useMemo(
    () => ports.filter((p) => p.media === 'Fiber' && p.group !== 'CONSOLE'),
    [ports]
  );

  const handleSetPortCapacity = (portId: string, totalCores: number) => {
    const safe = Math.max(2, Math.min(288, Math.round(totalCores || 24)));
    setCapacityOverrides((prev) => {
      const next = { ...prev, [portId]: safe };
      try {
        localStorage.setItem(PORT_CAPACITY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const densityRows = useMemo(() => {
    return fiberPorts.map((port) => {
      const isPon = port.group === 'PON';
      const portOnus = isPon ? onus.filter((o) => o.ponPortId === port.id) : [];

      const utilizedCoreSlots = new Set<string>();
      const activeColorNumbers = new Set<number>();

      if (isPon) {
        for (const onu of portOnus) {
          const trace = buildCustomerOpticalCableTrace(onu, port);
          utilizedCoreSlots.add(`trunk:${trace.tubeNumber}:${trace.oltCoreNumber}`);
          activeColorNumbers.add(trace.oltCoreNumber);
          activeColorNumbers.add(trace.dropCoreNumber);
          for (const hop of trace.hops) {
            utilizedCoreSlots.add(`hop${hop.stepIndex}:${hop.toCoreNumber}`);
            activeColorNumbers.add(hop.toCoreNumber);
          }
        }
      } else if (port.status === 'Up') {
        utilizedCoreSlots.add('uplink:tx:1');
        utilizedCoreSlots.add('uplink:rx:2');
        activeColorNumbers.add(1);
        activeColorNumbers.add(2);
      }

      const defaultAvailableCores = isPon ? 24 : 2;
      const totalAvailableCores = capacityOverrides[port.id] ?? defaultAvailableCores;
      const rawUtilized = utilizedCoreSlots.size;
      const utilizedCores = Math.min(totalAvailableCores, rawUtilized);
      const freeCores = Math.max(0, totalAvailableCores - utilizedCores);
      const utilizationPct =
        totalAvailableCores > 0
          ? Number(((utilizedCores / totalAvailableCores) * 100).toFixed(1))
          : 0;
      const onuSplitLoadPct = isPon
        ? Number(((portOnus.length / 64) * 100).toFixed(1))
        : null;

      let planningBadge: { label: string; cls: string } = {
        label: 'Headroom OK',
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      };
      if (utilizationPct >= 85) {
        planningBadge = {
          label: 'Expand Fiber / Split',
          cls: 'bg-rose-500/20 text-rose-200 border-rose-400/50',
        };
      } else if (utilizationPct >= 65) {
        planningBadge = {
          label: 'Plan Expansion',
          cls: 'bg-amber-500/20 text-amber-200 border-amber-400/50',
        };
      }

      return {
        port,
        isPon,
        portOnusCount: portOnus.length,
        onlineOnusCount: portOnus.filter((o) => o.status === 'Online').length,
        utilizedCores,
        rawUtilized,
        totalAvailableCores,
        freeCores,
        utilizationPct,
        onuSplitLoadPct,
        activeColorNumbers,
        planningBadge,
      };
    });
  }, [fiberPorts, onus, capacityOverrides]);

  const totals = useMemo(() => {
    const ponOnly = densityRows.filter((r) => r.isPon);
    const totalUtilized = densityRows.reduce((s, r) => s + r.utilizedCores, 0);
    const totalAvailable = densityRows.reduce((s, r) => s + r.totalAvailableCores, 0);
    const totalFree = Math.max(0, totalAvailable - totalUtilized);
    const overallPct =
      totalAvailable > 0 ? Number(((totalUtilized / totalAvailable) * 100).toFixed(1)) : 0;
    const highDensityPorts = densityRows.filter((r) => r.utilizationPct >= 75).length;
    const ponUtilized = ponOnly.reduce((s, r) => s + r.utilizedCores, 0);
    const ponAvailable = ponOnly.reduce((s, r) => s + r.totalAvailableCores, 0);
    const ponPct =
      ponAvailable > 0 ? Number(((ponUtilized / ponAvailable) * 100).toFixed(1)) : 0;

    return {
      totalUtilized,
      totalAvailable,
      totalFree,
      overallPct,
      highDensityPorts,
      ponUtilized,
      ponAvailable,
      ponPct,
    };
  }, [densityRows]);

  const handleExportDensityCsv = () => {
    const header =
      'Port,Slot,Group,Status,Utilized_Cores,Total_Available_Cores,Free_Cores,Core_Utilization_Pct,Connected_ONUs,Capacity_Status\n';
    const body = densityRows
      .map(
        (r) =>
          `${r.port.label},${r.port.slotPort},${r.port.group},${r.port.status},${r.utilizedCores},${r.totalAvailableCores},${r.freeCores},${r.utilizationPct}%,${r.portOnusCount},${r.planningBadge.label}`
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `OLT_Port_Density_Capacity_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">
              Port Density — Fiber Core Utilization &amp; Capacity Planning
            </h2>
          </div>
          <p className="text-xs text-[#9E97C8] mt-0.5">
            প্রতিটি OLT পোর্টে মোট উপলব্ধ ফাইবার কোরের তুলনায় কত শতাংশ কোর ব্যবহৃত হচ্ছে তা হিসাব করে ভবিষ্যৎ নেটওয়ার্ক সম্প্রসারণ (Capacity Planning) সহজ করে।
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportDensityCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#110C2E] hover:bg-[#231B5E] border border-[#362C7A] text-cyan-200 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Density CSV</span>
        </button>
      </div>

      {/* Aggregate KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#110C2E] border border-[#2A2262] px-3.5 py-2.5">
          <div className="text-[11px] text-[#9E97C8]">Overall Fiber Core Density</div>
          <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-0.5">
            {totals.overallPct}%
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
            {totals.totalUtilized} / {totals.totalAvailable} Cores Utilized
          </div>
        </div>

        <div className="rounded-xl bg-[#110C2E] border border-[#2A2262] px-3.5 py-2.5">
          <div className="text-[11px] text-[#9E97C8]">PON Distribution Density</div>
          <div className="text-xl font-bold font-mono text-white tabular-nums mt-0.5">
            {totals.ponPct}%
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
            {totals.ponUtilized} / {totals.ponAvailable} PON Cores Active
          </div>
        </div>

        <div className="rounded-xl bg-[#110C2E] border border-emerald-500/30 px-3.5 py-2.5">
          <div className="text-[11px] text-emerald-300/80">Available Spare Cores</div>
          <div className="text-xl font-bold font-mono text-emerald-400 tabular-nums mt-0.5">
            {totals.totalFree}
          </div>
          <div className="text-[11px] text-[#9E97C8]">Ready for new drop/TJ splices</div>
        </div>

        <div className="rounded-xl bg-[#110C2E] border border-amber-500/30 px-3.5 py-2.5">
          <div className="text-[11px] text-amber-300/90">High-Density Ports (&ge; 75%)</div>
          <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-0.5">
            {totals.highDensityPorts}
          </div>
          <div className="text-[11px] text-[#9E97C8]">Out of {densityRows.length} fiber ports</div>
        </div>
      </div>

      {/* Per-Port Density Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
              <th className="py-2 pr-3">OLT Port</th>
              <th className="py-2 pr-3">Utilized / Total Cores</th>
              <th className="py-2 pr-3">Available Capacity</th>
              <th className="py-2 pr-3 min-w-[180px]">Core Utilization (%)</th>
              <th className="py-2 pr-3">Active Core Colors</th>
              <th className="py-2 pr-3 text-right">ONU Load</th>
              <th className="py-2 text-right">Capacity Planning</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#251E58] tabular-nums">
            {densityRows.map((row) => {
              const barColor =
                row.utilizationPct >= 85
                  ? 'bg-rose-500'
                  : row.utilizationPct >= 65
                  ? 'bg-amber-400'
                  : 'bg-emerald-400';

              const capacityOptions = row.isPon
                ? [6, 12, 24, 36, 48, 64, 96]
                : [2, 4, 8, 12, 24];

              return (
                <tr key={row.port.id} className="hover:bg-white/[0.03]">
                  <td className="py-3 pr-3">
                    <div className="font-mono font-bold text-white">{row.port.label}</div>
                    <div className="text-[10.5px] font-mono text-[#9E97C8]">
                      {row.port.slotPort} · {row.port.speed}
                    </div>
                  </td>

                  <td className="py-3 pr-3 font-mono">
                    <div className="text-white font-semibold">
                      {row.utilizedCores} / {row.totalAvailableCores} Cores
                    </div>
                    <div className="text-[10.5px] text-emerald-300">
                      {row.freeCores} Spare Free
                    </div>
                  </td>

                  <td className="py-3 pr-3">
                    <select
                      value={row.totalAvailableCores}
                      onChange={(e) => handleSetPortCapacity(row.port.id, Number(e.target.value))}
                      aria-label={`Total available fiber cores for ${row.port.label}`}
                      className="rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1 font-mono text-xs text-white"
                    >
                      {capacityOptions.map((cap) => (
                        <option key={cap} value={cap}>
                          {cap}F Cable
                        </option>
                      ))}
                    </select>
                  </td>

                  <td className="py-3 pr-3">
                    <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                      <span
                        className={`font-bold ${
                          row.utilizationPct >= 85
                            ? 'text-rose-300'
                            : row.utilizationPct >= 65
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {row.utilizationPct}%
                      </span>
                      <span className="text-[#9E97C8]">
                        {row.utilizedCores} used
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#241C57] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor} transition-all duration-300`}
                        style={{ width: `${Math.min(100, row.utilizationPct)}%` }}
                      />
                    </div>
                  </td>

                  <td className="py-3 pr-3">
                    <div className="flex flex-wrap items-center gap-1 max-w-[160px]">
                      {TIA_FIBER_COLORS.map((c) => {
                        const used = row.activeColorNumbers.has(c.number);
                        return (
                          <span
                            key={c.number}
                            title={`Core #${c.number} ${c.nameBn} (${c.nameEn}): ${
                              used ? 'Utilized' : 'Free'
                            }`}
                            className={`w-3 h-3 rounded-full border transition-opacity ${
                              used ? 'opacity-100 scale-105' : 'opacity-20'
                            }`}
                            style={{
                              backgroundColor: c.hex,
                              borderColor: c.isLight ? '#64748B' : '#FFFFFF88',
                            }}
                          />
                        );
                      })}
                    </div>
                  </td>

                  <td className="py-3 pr-3 text-right font-mono">
                    {row.isPon ? (
                      <>
                        <div className="text-white font-semibold">
                          {row.portOnusCount} / 64 ONUs
                        </div>
                        <div className="text-[10.5px] text-cyan-300">
                          {row.onlineOnusCount} Online ({row.onuSplitLoadPct}%)
                        </div>
                      </>
                    ) : (
                      <span
                        className={
                          row.port.status === 'Up' ? 'text-emerald-400 font-semibold' : 'text-slate-400'
                        }
                      >
                        {row.port.status} Uplink
                      </span>
                    )}
                  </td>

                  <td className="py-3 text-right">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${row.planningBadge.cls}`}
                    >
                      {row.planningBadge.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const DIURNAL_PROFILE = [
  0.42, 0.31, 0.22, 0.17, 0.15, 0.19,
  0.28, 0.41, 0.54, 0.62, 0.68, 0.72,
  0.75, 0.71, 0.67, 0.70, 0.76, 0.84,
  0.93, 1.00, 1.08, 1.05, 0.89, 0.63,
];

const Statistics24hHeatmap: React.FC<{
  ponPorts: OltPort[];
  onus: OnuDevice[];
  ponHistory: PonBandwidthSample[];
  thresholds: PonThresholdConfig;
  currentHour: number;
  hoveredCell: { ponId: string; hour: number; mbps: number; pct: number } | null;
  onHoverCell: (cell: { ponId: string; hour: number; mbps: number; pct: number } | null) => void;
}> = ({ ponPorts, onus, ponHistory, thresholds, currentHour, hoveredCell, onHoverCell }) => {
  const latestSample = ponHistory[ponHistory.length - 1];
  const currentWeight = DIURNAL_PROFILE[currentHour] || 0.75;

  const matrix = useMemo(() => {
    const rows = ponPorts.map((port) => {
      const portOnus = onus.filter(
        (o) => o.ponPortId === port.id && o.status === 'Online' && o.active
      );
      const evalInfo = evaluatePonPort(port, portOnus, thresholds);
      const liveMbps =
        latestSample?.perPon[port.id]?.totalMbps ?? evalInfo.aggregateMbps;
      const limitMbps = Math.max(10, getEffectivePonThreshold(thresholds, port.id).maxMbps);

      const cells = Array.from({ length: 24 }, (_, hour) => {
        const portSeed = port.id.charCodeAt(port.id.length - 1) || 1;
        const microVar = 0.94 + 0.12 * Math.sin(hour * 1.15 + portSeed);
        const estimatedMbps =
          hour === currentHour
            ? liveMbps
            : Number(
                Math.max(0, (liveMbps / Math.max(0.25, currentWeight)) * DIURNAL_PROFILE[hour] * microVar).toFixed(1)
              );
        const pct = Math.min(130, Math.round((estimatedMbps / limitMbps) * 100));
        return { hour, mbps: estimatedMbps, pct };
      });

      return {
        ponId: port.id,
        limitMbps,
        cells,
      };
    });

    const totalLimit = rows.reduce((s, r) => s + r.limitMbps, 0) || 3200;
    const totalCells = Array.from({ length: 24 }, (_, hour) => {
      const mbps = Number(
        rows.reduce((s, r) => s + (r.cells[hour]?.mbps || 0), 0).toFixed(1)
      );
      const pct = Math.min(130, Math.round((mbps / totalLimit) * 100));
      return { hour, mbps, pct };
    });

    const peakCell = totalCells.reduce(
      (best, cur) => (cur.mbps > best.mbps ? cur : best),
      totalCells[0] || { hour: 20, mbps: 0, pct: 0 }
    );

    return { rows, totalCells, peakCell };
  }, [ponPorts, onus, thresholds, latestSample, currentHour, currentWeight]);

  const cellStyle = (pct: number) => {
    if (pct >= 100) return 'bg-rose-500/85 border-rose-300/60 text-white';
    if (pct >= 80) return 'bg-amber-500/80 border-amber-300/60 text-slate-950 font-semibold';
    if (pct >= 55) return 'bg-emerald-500/75 border-emerald-300/50 text-slate-950';
    if (pct >= 30) return 'bg-cyan-600/60 border-cyan-400/40 text-cyan-50';
    return 'bg-[#1D164E] border-[#2E2569] text-[#9E97C8]';
  };

  return (
    <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            24-Hour PON Traffic Density Heatmap (Congestion Pattern)
          </h2>
          <p className="text-xs text-[#9E97C8] mt-0.5">
            প্রতিটি PON পোর্টের ২৪ ঘণ্টার (00:00–23:00) ট্রাফিক ঘনত্ব ও Peak Hour বিশ্লেষণ · Peak Hour:{' '}
            <strong className="text-amber-300 font-mono">
              {String(matrix.peakCell.hour).padStart(2, '0')}:00 ({matrix.peakCell.mbps.toFixed(0)} Mbps)
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono">
          {hoveredCell && (
            <span className="px-2.5 py-1 rounded bg-[#110C2E] border border-cyan-400/50 text-cyan-200">
              {hoveredCell.ponId} @ {String(hoveredCell.hour).padStart(2, '0')}:00 →{' '}
              {hoveredCell.mbps} Mbps ({hoveredCell.pct}%)
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-[#9E97C8]">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#1D164E] border border-[#2E2569]" /> &lt;30%
          </span>
          <span className="inline-flex items-center gap-1 text-cyan-300">
            <span className="w-2.5 h-2.5 rounded-xs bg-cyan-600/70" /> 30-54%
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-300">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500/80" /> 55-79%
          </span>
          <span className="inline-flex items-center gap-1 text-amber-300">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500/85" /> 80-99%
          </span>
          <span className="inline-flex items-center gap-1 text-rose-300">
            <span className="w-2.5 h-2.5 rounded-xs bg-rose-500/90" /> ≥100%
          </span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="min-w-[780px] space-y-1.5">
          {/* Hour header */}
          <div className="grid grid-cols-[96px_repeat(24,minmax(0,1fr))] gap-1 items-center text-[10px] font-mono text-[#9E97C8]">
            <div>Interface</div>
            {Array.from({ length: 24 }, (_, h) => (
              <div
                key={h}
                className={`text-center ${
                  h === currentHour ? 'text-cyan-300 font-bold underline' : ''
                }`}
              >
                {String(h).padStart(2, '0')}
              </div>
            ))}
          </div>

          {matrix.rows.map((row) => (
            <div
              key={row.ponId}
              className="grid grid-cols-[96px_repeat(24,minmax(0,1fr))] gap-1 items-center"
            >
              <div className="text-xs font-mono font-semibold text-white truncate pr-2">
                {row.ponId}
                <span className="block text-[9.5px] font-normal text-[#8D85BA]">
                  Max {row.limitMbps}M
                </span>
              </div>
              {row.cells.map((cell) => (
                <div
                  key={cell.hour}
                  onMouseEnter={() =>
                    onHoverCell({ ponId: row.ponId, hour: cell.hour, mbps: cell.mbps, pct: cell.pct })
                  }
                  onMouseLeave={() => onHoverCell(null)}
                  title={`${row.ponId} · ${String(cell.hour).padStart(2, '0')}:00 — ${cell.mbps} Mbps (${cell.pct}% of ${row.limitMbps}M)`}
                  className={`h-7 rounded border flex items-center justify-center text-[9.5px] font-mono tabular-nums transition-transform hover:scale-105 cursor-default ${cellStyle(
                    cell.pct
                  )} ${cell.hour === currentHour ? 'ring-1 ring-cyan-300' : ''}`}
                >
                  {cell.pct}
                </div>
              ))}
            </div>
          ))}

          {/* Total Row */}
          <div className="grid grid-cols-[96px_repeat(24,minmax(0,1fr))] gap-1 items-center pt-1.5 border-t border-[#28205C]">
            <div className="text-xs font-mono font-semibold text-cyan-300">Total</div>
            {matrix.totalCells.map((cell) => (
              <div
                key={cell.hour}
                onMouseEnter={() =>
                  onHoverCell({ ponId: 'Total', hour: cell.hour, mbps: cell.mbps, pct: cell.pct })
                }
                onMouseLeave={() => onHoverCell(null)}
                title={`Total OLT · ${String(cell.hour).padStart(2, '0')}:00 — ${cell.mbps} Mbps (${cell.pct}%)`}
                className={`h-7 rounded border flex items-center justify-center text-[9.5px] font-mono tabular-nums ${cellStyle(
                  cell.pct
                )} ${cell.hour === currentHour ? 'ring-1 ring-cyan-300' : ''}`}
              >
                {cell.mbps >= 1000 ? `${(cell.mbps / 1000).toFixed(1)}G` : Math.round(cell.mbps)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

type BillingBucket = 'Active' | 'Suspended' | 'Pending';

interface MonthlyBillingPoint {
  monthKey: string;
  monthLabel: string;
  Active: number;
  Pending: number;
  Suspended: number;
  total: number;
  activeBdt: number;
  pendingBdt: number;
  suspendedBdt: number;
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function classifyBillingBucket(customer: CustomerProfile): BillingBucket {
  const portalLabel = (customer.portalStatusLabel || '').trim().toLowerCase();
  if (portalLabel) {
    if (
      portalLabel.includes('suspend') ||
      portalLabel.includes('expir') ||
      portalLabel.includes('block') ||
      portalLabel.includes('disconn') ||
      portalLabel.includes('inact') ||
      portalLabel.includes('deact') ||
      portalLabel.includes('lock') ||
      portalLabel.includes('off')
    ) {
      return 'Suspended';
    }
    if (
      portalLabel.includes('pend') ||
      portalLabel.includes('due') ||
      portalLabel.includes('wait') ||
      portalLabel.includes('unpaid') ||
      portalLabel.includes('hold') ||
      portalLabel.includes('grace') ||
      portalLabel.includes('new')
    ) {
      return 'Pending';
    }
    if (
      portalLabel.includes('active') ||
      portalLabel.includes('paid') ||
      portalLabel.includes('valid') ||
      portalLabel.includes('running') ||
      portalLabel.includes('ok')
    ) {
      return 'Active';
    }
  }

  if (customer.billingStatus === 'Suspended') return 'Suspended';
  if (customer.billingStatus === 'Due') return 'Pending';
  return 'Active';
}

function parseBillingMonthKey(raw?: string): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;

  const isoMatch = val.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
  }

  const dmyMatch = val.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
  }

  const parsedMs = Date.parse(val);
  if (Number.isFinite(parsedMs)) {
    const dt = new Date(parsedMs);
    const year = dt.getFullYear();
    const month = dt.getMonth() + 1;
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}`;
    }
  }
  return null;
}

function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const mIdx = Number(mStr) - 1;
  const mon = MONTH_SHORT_NAMES[mIdx] || mStr;
  return `${mon} '${String(yStr).slice(-2)}`;
}

function isPortalSyncedCustomer(c: CustomerProfile): boolean {
  return Boolean(c.portalUrl || c.portalStatusLabel || c.expiryDate || c.sessionIp || c.nasServer);
}

const BillingStatusTooltip: React.FC<{
  active?: boolean;
  payload?: Array<{ payload?: MonthlyBillingPoint }>;
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const pct = (n: number) => (row.total > 0 ? ((n / row.total) * 100).toFixed(1) : '0.0');

  return (
    <div className="rounded-lg bg-[#0D0924] border border-[#3B3085] px-3.5 py-2.5 text-xs shadow-xl space-y-1.5 min-w-[210px]">
      <div className="flex items-center justify-between border-b border-[#2A2262] pb-1">
        <span className="font-semibold text-white">{row.monthLabel}</span>
        <span className="font-mono text-[#9E97C8] tabular-nums">{row.total} Customers</span>
      </div>
      <div className="flex items-center justify-between font-mono tabular-nums">
        <span className="text-emerald-300">Active</span>
        <span className="text-white">
          {row.Active} ({pct(row.Active)}%) · ৳{row.activeBdt.toLocaleString()}
        </span>
      </div>
      <div className="flex items-center justify-between font-mono tabular-nums">
        <span className="text-amber-300">Pending</span>
        <span className="text-white">
          {row.Pending} ({pct(row.Pending)}%) · ৳{row.pendingBdt.toLocaleString()}
        </span>
      </div>
      <div className="flex items-center justify-between font-mono tabular-nums">
        <span className="text-rose-300">Suspended</span>
        <span className="text-white">
          {row.Suspended} ({pct(row.Suspended)}%) · ৳{row.suspendedBdt.toLocaleString()}
        </span>
      </div>
    </div>
  );
};

const BillingStatusMonthlyView: React.FC<{
  customers: CustomerProfile[];
  billingSummary: BillingPortalSummary | null;
}> = ({ customers, billingSummary }) => {
  const portalTaggedCount = useMemo(
    () => customers.filter(isPortalSyncedCustomer).length,
    [customers]
  );

  const [scope, setScope] = useState<'portal' | 'all'>(() =>
    portalTaggedCount > 0 ? 'portal' : 'all'
  );
  const [dateBasis, setDateBasis] = useState<'activation' | 'expiry'>('activation');
  const [chartMode, setChartMode] = useState<'stacked' | 'grouped'>('stacked');

  const scopedCustomers = useMemo(() => {
    if (scope === 'portal' && portalTaggedCount > 0) {
      return customers.filter(isPortalSyncedCustomer);
    }
    return customers;
  }, [customers, scope, portalTaggedCount]);

  const { monthlyData, totals } = useMemo(() => {
    const now = new Date();
    const fallbackMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const byMonth = new Map<string, MonthlyBillingPoint>();

    let activeCount = 0;
    let pendingCount = 0;
    let suspendedCount = 0;
    let activeBdt = 0;
    let pendingBdt = 0;
    let suspendedBdt = 0;

    for (const c of scopedCustomers) {
      const primaryKey =
        dateBasis === 'expiry'
          ? parseBillingMonthKey(c.expiryDate) || parseBillingMonthKey(c.installationDate)
          : parseBillingMonthKey(c.installationDate) || parseBillingMonthKey(c.expiryDate);
      const monthKey = primaryKey || fallbackMonthKey;

      let entry = byMonth.get(monthKey);
      if (!entry) {
        entry = {
          monthKey,
          monthLabel: formatMonthLabel(monthKey),
          Active: 0,
          Pending: 0,
          Suspended: 0,
          total: 0,
          activeBdt: 0,
          pendingBdt: 0,
          suspendedBdt: 0,
        };
        byMonth.set(monthKey, entry);
      }

      const bucket = classifyBillingBucket(c);
      const fee = Number.isFinite(c.monthlyFeeBdt) ? Math.max(0, c.monthlyFeeBdt) : 0;

      entry[bucket] += 1;
      entry.total += 1;

      if (bucket === 'Active') {
        activeCount += 1;
        activeBdt += fee;
        entry.activeBdt += fee;
      } else if (bucket === 'Pending') {
        pendingCount += 1;
        pendingBdt += fee;
        entry.pendingBdt += fee;
      } else {
        suspendedCount += 1;
        suspendedBdt += fee;
        entry.suspendedBdt += fee;
      }
    }

    const sorted = Array.from(byMonth.values()).sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey)
    );

    const totalCount = scopedCustomers.length;
    return {
      monthlyData: sorted,
      totals: {
        totalCount,
        activeCount,
        pendingCount,
        suspendedCount,
        activePct: totalCount > 0 ? Number(((activeCount / totalCount) * 100).toFixed(1)) : 0,
        pendingPct: totalCount > 0 ? Number(((pendingCount / totalCount) * 100).toFixed(1)) : 0,
        suspendedPct: totalCount > 0 ? Number(((suspendedCount / totalCount) * 100).toFixed(1)) : 0,
        activeBdt,
        pendingBdt,
        suspendedBdt,
      },
    };
  }, [scopedCustomers, dateBasis]);

  const handleExportBillingCsv = () => {
    const header =
      'Month_Key,Month_Label,Active,Pending,Suspended,Total,Active_BDT,Pending_BDT,Suspended_BDT\n';
    const body = monthlyData
      .map(
        (m) =>
          `${m.monthKey},${m.monthLabel},${m.Active},${m.Pending},${m.Suspended},${m.total},${m.activeBdt},${m.pendingBdt},${m.suspendedBdt}`
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Billing_Status_Monthly_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">
              Monthly Billing Status Breakdown (Active vs. Pending vs. Suspended)
            </h2>
          </div>
          <p className="text-xs text-[#9E97C8] mt-0.5">
            বিলিং পোর্টাল থেকে সিঙ্ক হওয়া গ্রাহকদের মাসভিত্তিক সক্রিয় (Active), বকেয়া/অপেক্ষমাণ (Pending) ও স্থগিত (Suspended) হিসাব
            {billingSummary?.fetchedAt
              ? ` · Portal Sync: ${new Date(billingSummary.fetchedAt).toLocaleString()}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Basis Toggle */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
            <button
              type="button"
              onClick={() => setDateBasis('activation')}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                dateBasis === 'activation'
                  ? 'bg-[#2A2166] text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Activation Month
            </button>
            <button
              type="button"
              onClick={() => setDateBasis('expiry')}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                dateBasis === 'expiry'
                  ? 'bg-[#2A2166] text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Expiry Month
            </button>
          </div>

          {/* Stacked vs Grouped Toggle */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
            <button
              type="button"
              onClick={() => setChartMode('stacked')}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chartMode === 'stacked'
                  ? 'bg-[#2A2166] text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Stacked
            </button>
            <button
              type="button"
              onClick={() => setChartMode('grouped')}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                chartMode === 'grouped'
                  ? 'bg-[#2A2166] text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              Grouped
            </button>
          </div>

          {/* Portal Scope Filter */}
          {portalTaggedCount > 0 && portalTaggedCount < customers.length && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
              <button
                type="button"
                onClick={() => setScope('portal')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === 'portal'
                    ? 'bg-[#2A2166] text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                Portal Synced ({portalTaggedCount})
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  scope === 'all'
                    ? 'bg-[#2A2166] text-white'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                All ({customers.length})
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportBillingCsv}
            disabled={monthlyData.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#110C2E] hover:bg-[#231B5E] border border-[#362C7A] text-cyan-200 cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#110C2E] border border-[#2A2262] px-3.5 py-2.5">
          <div className="text-[11px] text-[#9E97C8]">Synced Billing Customers</div>
          <div className="text-xl font-bold font-mono text-white tabular-nums mt-0.5">
            {totals.totalCount.toLocaleString()}
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
            {monthlyData.length} {monthlyData.length === 1 ? 'Month' : 'Months'} Tracked
          </div>
        </div>

        <div className="rounded-xl bg-[#110C2E] border border-emerald-500/30 px-3.5 py-2.5">
          <div className="text-[11px] text-emerald-300/90">Active Accounts</div>
          <div className="text-xl font-bold font-mono text-emerald-400 tabular-nums mt-0.5">
            {totals.activeCount.toLocaleString()}{' '}
            <span className="text-xs font-normal text-emerald-300">({totals.activePct}%)</span>
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
            Monthly Fee: ৳{totals.activeBdt.toLocaleString()}
          </div>
        </div>

        <div className="rounded-xl bg-[#110C2E] border border-amber-500/30 px-3.5 py-2.5">
          <div className="text-[11px] text-amber-300/90">Pending / Due Accounts</div>
          <div className="text-xl font-bold font-mono text-amber-400 tabular-nums mt-0.5">
            {totals.pendingCount.toLocaleString()}{' '}
            <span className="text-xs font-normal text-amber-300">({totals.pendingPct}%)</span>
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
            Pending Dues: ৳{totals.pendingBdt.toLocaleString()}
          </div>
        </div>

        <div className="rounded-xl bg-[#110C2E] border border-rose-500/30 px-3.5 py-2.5">
          <div className="text-[11px] text-rose-300/90">Suspended / Expired</div>
          <div className="text-xl font-bold font-mono text-rose-400 tabular-nums mt-0.5">
            {totals.suspendedCount.toLocaleString()}{' '}
            <span className="text-xs font-normal text-rose-300">({totals.suspendedPct}%)</span>
          </div>
          <div className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
            Inactive MRR: ৳{totals.suspendedBdt.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Recharts Monthly Bar Chart */}
      {monthlyData.length === 0 ? (
        <div className="rounded-xl bg-[#110C2E] border border-[#2A2262] px-6 py-10 text-center space-y-2">
          <p className="text-sm font-medium text-white">No billing portal customer records available yet</p>
          <p className="text-xs text-[#9E97C8]">
            Sync customers from the Billing Portal (Customers tab or OLT + Billing Sync) to visualize monthly Active, Pending, and Suspended trends.
          </p>
        </div>
      ) : (
        <div className="rounded-xl bg-[#110C2E] border border-[#2A2262] p-4">
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={monthlyData}
                margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#28205C" vertical={false} />
                <XAxis
                  dataKey="monthLabel"
                  stroke="#9E97C8"
                  tick={{ fill: '#B5AFDA', fontSize: 11 }}
                  axisLine={{ stroke: '#342B75' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  stroke="#9E97C8"
                  tick={{ fill: '#B5AFDA', fontSize: 11 }}
                  axisLine={{ stroke: '#342B75' }}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(255, 255, 255, 0.04)' }}
                  content={<BillingStatusTooltip />}
                />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                  iconType="square"
                />
                <Bar
                  dataKey="Active"
                  name="Active"
                  stackId={chartMode === 'stacked' ? 'billing' : undefined}
                  fill="#22C55E"
                  radius={chartMode === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                  maxBarSize={42}
                />
                <Bar
                  dataKey="Pending"
                  name="Pending / Due"
                  stackId={chartMode === 'stacked' ? 'billing' : undefined}
                  fill="#F59E0B"
                  radius={chartMode === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                  maxBarSize={42}
                />
                <Bar
                  dataKey="Suspended"
                  name="Suspended"
                  stackId={chartMode === 'stacked' ? 'billing' : undefined}
                  fill="#EF4444"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={42}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
};
