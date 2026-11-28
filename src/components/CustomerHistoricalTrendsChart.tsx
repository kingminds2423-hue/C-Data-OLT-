import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cloud,
  Database,
  Gauge,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  TrendingUp,
  Wifi,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CustomerHistoricalTelemetryPoint,
  subscribeToCustomerFirestoreHistory,
  syncCustomersToFirestore,
} from '../lib/firebaseSyncService';
import { CustomerProfile, OnuDevice, SpeedTestResult } from '../types/olt';

interface CustomerHistoricalTrendsChartProps {
  customers: CustomerProfile[];
  selectedCustomer: CustomerProfile | null;
  onSelectCustomer: (customerId: string) => void;
  onuById: Map<string, OnuDevice>;
  allOnus: OnuDevice[];
  firebaseUserEmail?: string | null;
  onSignInFirebase?: () => void;
  onRunSpeedTest?: (customer: CustomerProfile, onu?: OnuDevice) => void;
}

export const CustomerHistoricalTrendsChart: React.FC<CustomerHistoricalTrendsChartProps> = ({
  customers,
  selectedCustomer,
  onSelectCustomer,
  onuById,
  allOnus,
  firebaseUserEmail,
  onSignInFirebase,
  onRunSpeedTest,
}) => {
  const [firestorePoints, setFirestorePoints] = useState<CustomerHistoricalTelemetryPoint[]>([]);
  const [speedDocsCount, setSpeedDocsCount] = useState(0);
  const [syncedDocsCount, setSyncedDocsCount] = useState(0);
  const [loadingFirestore, setLoadingFirestore] = useState(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const [pushingSnapshot, setPushingSnapshot] = useState(false);
  const [chartFocus, setChartFocus] = useState<'both' | 'speed' | 'health'>('both');
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');

  const linkedOnu = useMemo(
    () =>
      selectedCustomer?.linkedOnuId
        ? onuById.get(selectedCustomer.linkedOnuId)
        : undefined,
    [selectedCustomer, onuById]
  );

  // Subscribe to real-time Firestore historical records (`speed_test_results` + `synced_customers`)
  useEffect(() => {
    if (!selectedCustomer || !firebaseUserEmail) {
      setFirestorePoints([]);
      setSpeedDocsCount(0);
      setSyncedDocsCount(0);
      setLoadingFirestore(false);
      setFirestoreError(null);
      return;
    }

    setLoadingFirestore(true);
    setFirestoreError(null);
    const unsub = subscribeToCustomerFirestoreHistory(
      selectedCustomer,
      linkedOnu,
      ({ points, speedTestDocsCount, syncedCustomerDocsCount, errorMessage }) => {
        setFirestorePoints(points);
        setSpeedDocsCount(speedTestDocsCount);
        setSyncedDocsCount(syncedCustomerDocsCount);
        setFirestoreError(errorMessage || null);
        setLoadingFirestore(false);
      }
    );

    return () => unsub();
  }, [selectedCustomer, linkedOnu, firebaseUserEmail]);

  // Local speed test archive fallback so users can inspect local measurements even before Firebase login,
  // and merged cleanly (deduped by id) if signed in.
  const localHistoryPoints = useMemo<CustomerHistoricalTelemetryPoint[]>(() => {
    if (!selectedCustomer) return [];
    try {
      const raw = localStorage.getItem('olt_speed_tests_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw) as SpeedTestResult[];
      if (!Array.isArray(parsed)) return [];
      const custCodeLower = selectedCustomer.customerCode.trim().toLowerCase();
      return parsed
        .filter(
          (r) =>
            r.customerId === selectedCustomer.id ||
            (r.customerCode && r.customerCode.trim().toLowerCase() === custCodeLower)
        )
        .map((r) => {
          const ms = Date.parse(r.measuredAt) || Date.now();
          const d = new Date(ms);
          return {
            id: r.id,
            source: 'speed_test' as const,
            timestampMs: ms,
            timestampIso: new Date(ms).toISOString(),
            timeLabel: `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}`,
            downloadMbps: Number(r.downloadMbps.toFixed(1)),
            uploadMbps: Number(r.uploadMbps.toFixed(1)),
            pingMs: r.pingMs >= 999 ? null : Math.round(r.pingMs),
            rxPowerDbm: Number.isFinite(r.rxPowerDbm) ? Number(r.rxPowerDbm.toFixed(2)) : null,
            txPowerDbm: Number.isFinite(r.txPowerDbm) ? Number(r.txPowerDbm.toFixed(2)) : null,
            jitterMs: r.jitterMs,
            packetLossPct: r.packetLossPct,
            losStatus: r.losStatus,
            ponPort: r.ponPortId,
            mac: r.mac,
          };
        })
        .sort((a, b) => a.timestampMs - b.timestampMs);
    } catch {
      return [];
    }
  }, [selectedCustomer]);

  const chartSeries = useMemo(() => {
    if (firebaseUserEmail) {
      if (firestorePoints.length === 0) return localHistoryPoints;
      // Merge Firestore points + any local speed tests not yet present by sanitized ID
      const seen = new Set(firestorePoints.map((p) => p.id.replace(/[^a-zA-Z0-9_-]/g, '_')));
      const extra = localHistoryPoints.filter(
        (lp) => !seen.has(lp.id.replace(/[^a-zA-Z0-9_-]/g, '_'))
      );
      return [...firestorePoints, ...extra].sort((a, b) => a.timestampMs - b.timestampMs);
    }
    return localHistoryPoints;
  }, [firebaseUserEmail, firestorePoints, localHistoryPoints]);

  const summaryStats = useMemo(() => {
    if (chartSeries.length === 0) {
      return {
        avgDown: selectedCustomer?.lastSpeedDownMbps ?? (linkedOnu ? linkedOnu.rxMbps : 0),
        avgUp: selectedCustomer?.lastSpeedUpMbps ?? (linkedOnu ? linkedOnu.txMbps : 0),
        avgPing: selectedCustomer?.lastSpeedPingMs ?? null,
        latestRx: linkedOnu?.rxPowerDbm ?? null,
        latestTx: linkedOnu?.txPowerDbm ?? null,
      };
    }
    const downSum = chartSeries.reduce((s, p) => s + p.downloadMbps, 0);
    const upSum = chartSeries.reduce((s, p) => s + p.uploadMbps, 0);
    const validPings = chartSeries.filter((p): p is CustomerHistoricalTelemetryPoint & { pingMs: number } => p.pingMs !== null);
    const avgPing =
      validPings.length > 0
        ? Math.round(validPings.reduce((s, p) => s + p.pingMs, 0) / validPings.length)
        : null;
    const latestWithRx = [...chartSeries].reverse().find((p) => p.rxPowerDbm !== null);
    const latestWithTx = [...chartSeries].reverse().find((p) => p.txPowerDbm !== null);
    return {
      avgDown: Number((downSum / chartSeries.length).toFixed(1)),
      avgUp: Number((upSum / chartSeries.length).toFixed(1)),
      avgPing,
      latestRx: latestWithRx?.rxPowerDbm ?? linkedOnu?.rxPowerDbm ?? null,
      latestTx: latestWithTx?.txPowerDbm ?? linkedOnu?.txPowerDbm ?? null,
    };
  }, [chartSeries, selectedCustomer, linkedOnu]);

  const filteredCustomerOptions = useMemo(() => {
    const q = customerSearchQuery.trim().toLowerCase();
    const list = q
      ? customers.filter(
          (c) =>
            c.fullName.toLowerCase().includes(q) ||
            c.customerCode.toLowerCase().includes(q) ||
            c.phone.toLowerCase().includes(q)
        )
      : customers;
    return list.slice(0, 80);
  }, [customers, customerSearchQuery]);

  const handleSyncSingleCustomer = async () => {
    if (!selectedCustomer || !firebaseUserEmail) return;
    setPushingSnapshot(true);
    try {
      await syncCustomersToFirestore([selectedCustomer], allOnus);
    } catch {
      // handled cleanly by handleFirestoreError logging
    } finally {
      setPushingSnapshot(false);
    }
  };

  if (customers.length === 0) return null;

  return (
    <section
      id="customer-firestore-trends-section"
      aria-label="Customer Historical Trends from Firebase Firestore"
      className="rounded-xl bg-[#181242] border border-cyan-500/35 p-4 sm:p-5 space-y-4"
    >
      {/* Header & Customer Selector */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-[#2D2468]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="w-4 h-4 text-cyan-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-semibold text-white">
              Customer Historical Download / Upload, Ping &amp; Optical Power Trends
            </h2>
            {firebaseUserEmail ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10.5px] font-mono">
                <Database className="w-3 h-3" />
                <span>
                  Firestore Synced ({speedDocsCount} Tests · {syncedDocsCount} Snapshots)
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10.5px] font-mono">
                <Cloud className="w-3 h-3" />
                <span>Local Cache (Sign in to sync Firestore)</span>
              </span>
            )}
          </div>
          <p className="text-[11.5px] text-[#9E97C8]">
            Firebase Firestore (`speed_test_results` ও `synced_customers`) থেকে নির্দিষ্ট কাস্টমারের historical Download, Upload, Ping (ms) ও Optical Rx/Tx Power (dBm) লাইন চার্ট।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="text"
            value={customerSearchQuery}
            onChange={(e) => setCustomerSearchQuery(e.target.value)}
            placeholder="Filter customer..."
            className="w-36 rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#7870A6]"
          />
          <select
            value={selectedCustomer?.id || ''}
            onChange={(e) => onSelectCustomer(e.target.value)}
            className="w-56 sm:w-64 rounded-lg bg-[#110C2E] border border-cyan-500/45 px-2.5 py-1.5 text-white font-medium"
          >
            {filteredCustomerOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName} ({c.customerCode})
              </option>
            ))}
          </select>

          {!firebaseUserEmail && onSignInFirebase && (
            <button
              type="button"
              onClick={onSignInFirebase}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Connect Firestore</span>
            </button>
          )}

          {firebaseUserEmail && selectedCustomer && (
            <button
              type="button"
              onClick={handleSyncSingleCustomer}
              disabled={pushingSnapshot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] disabled:opacity-60 text-cyan-200 border border-[#3E3394] font-medium cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pushingSnapshot ? 'animate-spin' : ''}`} />
              <span>{pushingSnapshot ? 'Syncing...' : 'Sync Snapshot'}</span>
            </button>
          )}

          {selectedCustomer && onRunSpeedTest && (
            <button
              type="button"
              onClick={() => onRunSpeedTest(selectedCustomer, linkedOnu)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Record Speed Test</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Metrics Row for Selected Customer */}
      {selectedCustomer && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg bg-[#110C2E] border border-[#2C2366] p-3">
            <div className="text-[#9E97C8] flex items-center justify-between">
              <span>Avg Download</span>
              <Gauge className="w-3.5 h-3.5 text-cyan-400" />
            </div>
            <div className="text-lg font-mono font-bold text-cyan-300 tabular-nums mt-1">
              {summaryStats.avgDown.toFixed(1)} Mbps
            </div>
          </div>

          <div className="rounded-lg bg-[#110C2E] border border-[#2C2366] p-3">
            <div className="text-[#9E97C8] flex items-center justify-between">
              <span>Avg Upload</span>
              <Activity className="w-3.5 h-3.5 text-violet-400" />
            </div>
            <div className="text-lg font-mono font-bold text-violet-300 tabular-nums mt-1">
              {summaryStats.avgUp.toFixed(1)} Mbps
            </div>
          </div>

          <div className="rounded-lg bg-[#110C2E] border border-[#2C2366] p-3">
            <div className="text-[#9E97C8] flex items-center justify-between">
              <span>Avg Ping Latency</span>
              <Wifi className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="text-lg font-mono font-bold text-amber-300 tabular-nums mt-1">
              {summaryStats.avgPing !== null ? `${summaryStats.avgPing} ms` : 'N/A'}
            </div>
          </div>

          <div className="rounded-lg bg-[#110C2E] border border-[#2C2366] p-3">
            <div className="text-[#9E97C8] flex items-center justify-between">
              <span>Optical Power (Rx / Tx)</span>
              <Radio className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div
              className={`text-lg font-mono font-bold tabular-nums mt-1 ${
                summaryStats.latestRx === null || summaryStats.latestRx < -25
                  ? 'text-rose-400'
                  : 'text-emerald-300'
              }`}
            >
              {summaryStats.latestRx !== null ? `${summaryStats.latestRx.toFixed(2)} dBm` : 'LOS / N/A'}
              <span className="text-[11px] font-normal text-[#9E97C8] ml-1.5">
                (Tx {summaryStats.latestTx !== null ? `${summaryStats.latestTx.toFixed(1)}` : '--'})
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Chart Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="text-[#C4BEE8]">
          Showing{' '}
          <strong className="text-white font-mono tabular-nums">{chartSeries.length}</strong>{' '}
          historical data points for{' '}
          <strong className="text-cyan-300">{selectedCustomer?.fullName}</strong> (
          <span className="font-mono text-violet-300">{selectedCustomer?.customerCode}</span>)
        </div>
        <div className="inline-flex rounded-lg bg-[#110C2E] border border-[#2C2366] p-0.5">
          {[
            { id: 'both', label: 'All Metrics (Down/Up + Ping/Power)' },
            { id: 'speed', label: 'Download / Upload Only' },
            { id: 'health', label: 'Ping / Power Only' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setChartFocus(opt.id as 'both' | 'speed' | 'health')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                chartFocus === opt.id
                  ? 'bg-cyan-600 text-white'
                  : 'text-[#9E97C8] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {firestoreError && (
        <div className="rounded-lg bg-rose-500/15 border border-rose-400/40 px-3.5 py-2.5 text-xs text-rose-200 font-mono break-all">
          Firestore Query Notice: {firestoreError}
        </div>
      )}

      {loadingFirestore ? (
        <div className="h-56 rounded-xl bg-[#110C2E] border border-[#2C2366] flex items-center justify-center gap-2 text-xs text-cyan-300">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading historical customer telemetry from Firebase Firestore...</span>
        </div>
      ) : chartSeries.length === 0 ? (
        <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-6 text-center space-y-2.5 text-xs text-[#9E97C8]">
          <div>
            এই কাস্টমারের (<strong className="text-white">{selectedCustomer?.fullName}</strong>) জন্য এখনো কোনো historical speed test বা synced Firestore snapshot পাওয়া যায়নি।
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {selectedCustomer && onRunSpeedTest && (
              <button
                type="button"
                onClick={() => onRunSpeedTest(selectedCustomer, linkedOnu)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Speed Test to Record Point</span>
              </button>
            )}
            {firebaseUserEmail && selectedCustomer && (
              <button
                type="button"
                onClick={handleSyncSingleCustomer}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Push Customer Snapshot to Firestore</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Chart 1: Historical Download & Upload Trends (Recharts LineChart) */}
          {(chartFocus === 'both' || chartFocus === 'speed') && (
            <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-3.5">
              <div className="text-xs font-semibold text-white mb-2 flex items-center justify-between">
                <span>Historical Download &amp; Upload Trends (Mbps)</span>
                <span className="text-[10.5px] font-mono text-[#9E97C8]">
                  Cyan = Download · Violet = Upload
                </span>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartSeries}
                    syncId="customerFirestoreTrends"
                    margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid stroke="#251E58" strokeDasharray="3 3" />
                    <XAxis dataKey="timeLabel" stroke="#8D85BA" fontSize={10.5} />
                    <YAxis stroke="#22D3EE" fontSize={11} unit="M" width={48} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#130D3A',
                        borderColor: '#3B317A',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#F8FAFC',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Line
                      type="monotone"
                      dataKey="downloadMbps"
                      name="Download (Mbps)"
                      stroke="#22D3EE"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: '#22D3EE' }}
                      activeDot={{ r: 5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="uploadMbps"
                      name="Upload (Mbps)"
                      stroke="#A78BFA"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: '#A78BFA' }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Chart 2: Historical Ping (ms) & Optical Power (Rx / Tx dBm) Trends */}
          {(chartFocus === 'both' || chartFocus === 'health') && (
            <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] p-3.5">
              <div className="text-xs font-semibold text-white mb-2 flex items-center justify-between">
                <span>Historical Ping (ms) &amp; Optical Rx / Tx Power (dBm) Trends</span>
                <span className="text-[10.5px] font-mono text-[#9E97C8]">
                  Left = Ping (ms) · Right = Optical Power (dBm)
                </span>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartSeries}
                    syncId="customerFirestoreTrends"
                    margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid stroke="#251E58" strokeDasharray="3 3" />
                    <XAxis dataKey="timeLabel" stroke="#8D85BA" fontSize={10.5} />
                    <YAxis yAxisId="ping" stroke="#FBBF24" fontSize={11} unit="ms" width={48} />
                    <YAxis
                      yAxisId="power"
                      orientation="right"
                      stroke="#34D399"
                      fontSize={11}
                      domain={[-35, 10]}
                      unit=" dBm"
                      width={60}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#130D3A',
                        borderColor: '#3B317A',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#F8FAFC',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <ReferenceLine
                      yAxisId="power"
                      y={-25}
                      stroke="#FB7185"
                      strokeDasharray="4 4"
                      label={{ value: '-25 dBm Weak', fill: '#FB7185', fontSize: 10 }}
                    />
                    <Line
                      yAxisId="ping"
                      type="monotone"
                      dataKey="pingMs"
                      name="Ping (ms)"
                      stroke="#FBBF24"
                      strokeWidth={2.2}
                      connectNulls
                      dot={{ r: 3.5, fill: '#FBBF24' }}
                    />
                    <Line
                      yAxisId="power"
                      type="monotone"
                      dataKey="rxPowerDbm"
                      name="ONU Rx Power (dBm)"
                      stroke="#34D399"
                      strokeWidth={2.4}
                      connectNulls
                      dot={{ r: 3.5, fill: '#34D399' }}
                    />
                    <Line
                      yAxisId="power"
                      type="monotone"
                      dataKey="txPowerDbm"
                      name="ONU Tx Power (dBm)"
                      stroke="#38BDF8"
                      strokeWidth={1.8}
                      strokeDasharray="4 2"
                      connectNulls
                      dot={{ r: 2.5, fill: '#38BDF8' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Compact Recent Firestore Measurement History Table */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2C2366] overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px] font-mono">
              <thead>
                <tr className="border-b border-[#251E58] text-[#9E97C8] font-sans">
                  <th className="py-2 px-3">Timestamp</th>
                  <th className="py-2 px-3">Source</th>
                  <th className="py-2 px-3 text-right">Download</th>
                  <th className="py-2 px-3 text-right">Upload</th>
                  <th className="py-2 px-3 text-right">Ping</th>
                  <th className="py-2 px-3 text-right">Rx Power</th>
                  <th className="py-2 px-3 text-right">Tx Power</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#20194D]">
                {[...chartSeries]
                  .reverse()
                  .slice(0, 6)
                  .map((pt) => (
                    <tr key={pt.id} className="hover:bg-white/[0.02]">
                      <td className="py-2 px-3 text-slate-200 whitespace-nowrap">{pt.timeLabel}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={
                            pt.source === 'speed_test' ? 'text-cyan-300' : 'text-emerald-300'
                          }
                        >
                          {pt.source === 'speed_test' ? 'Speed Test' : 'Synced Snapshot'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right text-cyan-300 tabular-nums">
                        {pt.downloadMbps.toFixed(1)} Mbps
                      </td>
                      <td className="py-2 px-3 text-right text-violet-300 tabular-nums">
                        {pt.uploadMbps.toFixed(1)} Mbps
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300 tabular-nums">
                        {pt.pingMs !== null ? `${pt.pingMs} ms` : 'Timeout'}
                      </td>
                      <td
                        className={`py-2 px-3 text-right tabular-nums ${
                          pt.rxPowerDbm === null || pt.rxPowerDbm < -25
                            ? 'text-rose-400'
                            : 'text-emerald-300'
                        }`}
                      >
                        {pt.rxPowerDbm !== null ? `${pt.rxPowerDbm.toFixed(2)} dBm` : 'LOS'}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-300 tabular-nums">
                        {pt.txPowerDbm !== null ? `${pt.txPowerDbm.toFixed(2)} dBm` : '--'}
                      </td>
                      <td className="py-2 px-3 text-slate-300 truncate max-w-[180px]">
                        {pt.losStatus}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
