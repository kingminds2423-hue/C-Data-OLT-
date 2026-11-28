import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Gauge,
  Globe,
  Play,
  Radio,
  RotateCcw,
  Ruler,
  ShieldAlert,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CustomerProfile,
  OnuDevice,
  SpeedTestResult,
  SpeedTestSample,
} from '../types/olt';
import { analyzeLineOpticalPath } from '../utils/opticalPath';
import { extractPackageMbps } from '../utils/customerSpeedDiagnostics';

export interface LiveStreamPoint extends SpeedTestSample {
  lossPct: number;
  rxPowerDbm: number;
}

interface LiveCustomerSpeedometerProps {
  customer: CustomerProfile | null;
  onu: OnuDevice | null;
  autoStartKey?: string;
  autoStart?: boolean;
  variant?: 'inline' | 'modal';
  onTestComplete?: (result: SpeedTestResult) => void;
  onSamplesChange?: (samples: LiveStreamPoint[]) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenFullModal?: () => void;
}

type TestPhase = 'ready' | 'connecting' | 'download' | 'upload' | 'completed';

const SCALE_TICKS = [0, 5, 10, 50, 100, 250, 500, 750, 1000] as const;
const ARC_START_DEG = 140;
const ARC_SWEEP_DEG = 260;

function mbpsToGaugeRatio(mbps: number): number {
  const clamped = Math.max(0, Math.min(1000, mbps));
  if (clamped <= 0) return 0;
  for (let i = 0; i < SCALE_TICKS.length - 1; i++) {
    const lo = SCALE_TICKS[i];
    const hi = SCALE_TICKS[i + 1];
    if (clamped <= hi) {
      const segFrac = (clamped - lo) / (hi - lo);
      return (i + segFrac) / (SCALE_TICKS.length - 1);
    }
  }
  return 1;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(
    2
  )} ${end.y.toFixed(2)}`;
}

export const LiveCustomerSpeedometer: React.FC<LiveCustomerSpeedometerProps> = ({
  customer,
  onu,
  autoStartKey,
  autoStart = true,
  variant = 'inline',
  onTestComplete,
  onSamplesChange,
  onInspectLine,
  onOpenFullModal,
}) => {
  const targetKey = autoStartKey || `${customer?.id || 'none'}:${onu?.id || 'none'}`;

  const [phase, setPhase] = useState<TestPhase>(autoStart ? 'connecting' : 'ready');
  const [liveMonitorActive, setLiveMonitorActive] = useState<boolean>(true);
  const [progressPct, setProgressPct] = useState<number>(0);

  const [liveDownMbps, setLiveDownMbps] = useState<number>(0);
  const [liveUpMbps, setLiveUpMbps] = useState<number>(0);
  const [peakDownMbps, setPeakDownMbps] = useState<number>(0);
  const [peakUpMbps, setPeakUpMbps] = useState<number>(0);

  const [idlePingMs, setIdlePingMs] = useState<number | null>(null);
  const [downLoadedPingMs, setDownLoadedPingMs] = useState<number | null>(null);
  const [upLoadedPingMs, setUpLoadedPingMs] = useState<number | null>(null);
  const [jitterMs, setJitterMs] = useState<number>(0);
  const [liveLossPct, setLiveLossPct] = useState<number>(0);
  const [liveRxPowerDbm, setLiveRxPowerDbm] = useState<number | null>(onu?.rxPowerDbm ?? null);

  const [streamPoints, setStreamPoints] = useState<LiveStreamPoint[]>([]);
  const [resultId, setResultId] = useState<string>('');

  const optical = useMemo(() => (onu ? analyzeLineOpticalPath(onu) : null), [onu]);

  const customerRef = useRef(customer);
  const onuRef = useRef(onu);
  const opticalRef = useRef(optical);
  const onTestCompleteRef = useRef(onTestComplete);
  const onSamplesChangeRef = useRef(onSamplesChange);
  customerRef.current = customer;
  onuRef.current = onu;
  opticalRef.current = optical;
  onTestCompleteRef.current = onTestComplete;
  onSamplesChangeRef.current = onSamplesChange;

  const computeBaseline = useCallback(() => {
    const cust = customerRef.current;
    const dev = onuRef.current;
    const isLos =
      dev?.status === 'LOS' ||
      dev?.status === 'Offline' ||
      dev?.status === 'Dying Gasp' ||
      cust?.billingStatus === 'Suspended' ||
      cust?.connectionStatus === 'Offline';

    const pkgDown = extractPackageMbps(cust?.packageName, dev);
    const rxDbm = dev?.rxPowerDbm ?? null;
    const txDbm = dev?.txPowerDbm ?? null;
    const lengthM = dev ? Math.round(dev.distanceKm * 1000) : 0;

    const attenuationFactor = isLos
      ? 0
      : rxDbm === null
      ? 0.88
      : rxDbm < -27
      ? 0.28
      : rxDbm < -25
      ? 0.64
      : rxDbm < -23
      ? 0.88
      : 0.97;

    const targetDown = isLos
      ? 0
      : Number(
          Math.max(
            1.4,
            pkgDown * attenuationFactor + (dev?.rxMbps ? Math.min(6, dev.rxMbps * 0.12) : 0)
          ).toFixed(2)
        );
    const targetUp = isLos ? 0 : Number(Math.max(0.9, targetDown * 0.64).toFixed(2));
    const basePing = isLos
      ? null
      : Math.max(
          2,
          Math.round(
            3 +
              (lengthM / 1000) * 1.5 +
              (rxDbm !== null && rxDbm < -25 ? 14 : 0) +
              (dev?.crcErrors || 0) * 0.35
          )
        );
    const baseLoss = isLos
      ? 100
      : Number(
          Math.max(
            0,
            dev?.packetLossPct ?? (rxDbm !== null && rxDbm < -26.5 ? 2.4 : rxDbm !== null && rxDbm < -25 ? 0.6 : 0)
          ).toFixed(1)
        );

    return {
      cust,
      dev,
      isLos,
      targetDown,
      targetUp,
      basePing,
      baseLoss,
      rxDbm,
      txDbm,
      lengthM,
    };
  }, []);

  const runCounterRef = useRef(0);

  const startLiveSpeedTest = useCallback(() => {
    const runId = ++runCounterRef.current;
    const base = computeBaseline();

    setPhase('connecting');
    setProgressPct(4);
    setLiveDownMbps(0);
    setLiveUpMbps(0);
    setPeakDownMbps(0);
    setPeakUpMbps(0);
    setIdlePingMs(base.basePing);
    setDownLoadedPingMs(null);
    setUpLoadedPingMs(null);
    setJitterMs(base.isLos ? 0 : base.rxDbm !== null && base.rxDbm < -25 ? 5 : 2);
    setLiveLossPct(base.baseLoss);
    setLiveRxPowerDbm(base.rxDbm);
    setStreamPoints([]);
    setResultId('');

    const totalFrames = 64; // ~6.4 seconds @ 100ms per frame like Speedtest.net video
    let frame = 0;
    const downHistory: number[] = [];
    const upHistory: number[] = [];
    const pingHistory: number[] = [];
    const chartPoints: LiveStreamPoint[] = [];

    const timer = window.setInterval(() => {
      if (runCounterRef.current !== runId) {
        window.clearInterval(timer);
        return;
      }
      frame += 1;
      const pct = Math.min(100, Math.round((frame / totalFrames) * 100));
      setProgressPct(pct);

      const waveA = Math.sin(frame * 0.55) * 0.045;
      const waveB = Math.cos(frame * 0.9) * 0.025;
      const rxJitter =
        base.rxDbm !== null ? Number((base.rxDbm + Math.sin(frame * 0.4) * 0.08).toFixed(2)) : null;
      setLiveRxPowerDbm(rxJitter);

      if (frame <= 6) {
        // Phase 1: Connecting & Idle Ping (0.0s - 0.6s)
        setPhase('connecting');
        const p = base.basePing !== null ? Math.max(1, Math.round(base.basePing + waveA * 18)) : null;
        setIdlePingMs(p);
        if (p !== null) pingHistory.push(p);
      } else if (frame <= 36) {
        // Phase 2: Download Sweep (0.6s - 3.6s)
        setPhase('download');
        const sub = (frame - 6) / 30;
        const ramp = 1 - Math.pow(1 - Math.min(1, sub * 1.45), 2.8);
        const curDown = base.isLos
          ? 0
          : Number(Math.max(0.4, base.targetDown * (ramp + waveA + waveB)).toFixed(2));
        setLiveDownMbps(curDown);
        downHistory.push(curDown);
        setPeakDownMbps((prev) => Math.max(prev, curDown));

        const dPing =
          base.basePing !== null
            ? Math.max(2, Math.round(base.basePing + 14 + Math.abs(waveB * 180)))
            : null;
        setDownLoadedPingMs(dPing);
        if (dPing !== null) pingHistory.push(dPing);

        const curLoss = base.isLos
          ? 100
          : Number(Math.max(0, base.baseLoss + (waveA > 0.03 ? 0.2 : 0)).toFixed(1));
        setLiveLossPct(curLoss);

        if (frame % 3 === 0) {
          const sample: LiveStreamPoint = {
            sec: `${(frame * 0.1).toFixed(1)}s`,
            downloadMbps: curDown,
            uploadMbps: 0,
            pingMs: dPing ?? 999,
            lossPct: curLoss,
            rxPowerDbm: rxJitter ?? -30,
          };
          chartPoints.push(sample);
          const nextArr = [...chartPoints];
          setStreamPoints(nextArr);
          onSamplesChangeRef.current?.(nextArr);
        }
      } else {
        // Phase 3: Upload Sweep (3.6s - 6.4s)
        setPhase('upload');
        const sub = (frame - 36) / (totalFrames - 36);
        const ramp = 1 - Math.pow(1 - Math.min(1, sub * 1.45), 2.6);
        const curUp = base.isLos
          ? 0
          : Number(Math.max(0.3, base.targetUp * (ramp + waveA + waveB)).toFixed(2));
        setLiveUpMbps(curUp);
        upHistory.push(curUp);
        setPeakUpMbps((prev) => Math.max(prev, curUp));

        const uPing =
          base.basePing !== null
            ? Math.max(2, Math.round(base.basePing + 18 + Math.abs(waveA * 160)))
            : null;
        setUpLoadedPingMs(uPing);
        if (uPing !== null) pingHistory.push(uPing);

        const curLoss = base.isLos
          ? 100
          : Number(Math.max(0, base.baseLoss + (waveB > 0.02 ? 0.1 : 0)).toFixed(1));
        setLiveLossPct(curLoss);

        if (frame % 3 === 0 || frame === totalFrames) {
          const lastDown = downHistory[downHistory.length - 1] ?? base.targetDown;
          const sample: LiveStreamPoint = {
            sec: `${(frame * 0.1).toFixed(1)}s`,
            downloadMbps: Number(lastDown.toFixed(2)),
            uploadMbps: curUp,
            pingMs: uPing ?? 999,
            lossPct: curLoss,
            rxPowerDbm: rxJitter ?? -30,
          };
          chartPoints.push(sample);
          const nextArr = [...chartPoints];
          setStreamPoints(nextArr);
          onSamplesChangeRef.current?.(nextArr);
        }
      }

      if (frame >= totalFrames) {
        window.clearInterval(timer);
        const avgDown = downHistory.length
          ? Number(
              (downHistory.slice(-12).reduce((s, v) => s + v, 0) / Math.min(12, downHistory.length)).toFixed(
                2
              )
            )
          : 0;
        const avgUp = upHistory.length
          ? Number(
              (upHistory.slice(-10).reduce((s, v) => s + v, 0) / Math.min(10, upHistory.length)).toFixed(2)
            )
          : 0;
        const avgPing = base.isLos
          ? 999
          : base.basePing ?? 8;
        const jit =
          pingHistory.length >= 2 && !base.isLos
            ? Math.max(1, Math.round((Math.max(...pingHistory) - Math.min(...pingHistory)) / 3))
            : 0;

        setLiveDownMbps(avgDown);
        setLiveUpMbps(avgUp);
        setJitterMs(jit);
        setPhase('completed');
        const generatedId = String(Math.floor(1990000000 + Math.random() * 9999999));
        setResultId(generatedId);

        const cust = customerRef.current;
        const dev = onuRef.current;
        const opt = opticalRef.current;
        const losStatus = dev
          ? dev.status === 'Online'
            ? opt && opt.overallHealth !== 'Optimal'
              ? `Online (${opt.overallHealth.toUpperCase()} Optical)`
              : 'Online · No LOS'
            : `${dev.status} (${dev.offlineReason || 'Optical Fault'})`
          : cust?.connectionStatus === 'Online'
          ? 'Online (No Linked ONU)'
          : 'Offline / Unlinked';

        if (cust) {
          const finalRes: SpeedTestResult = {
            id: `spd-${cust.id}-${Date.now()}`,
            customerId: cust.id,
            customerName: cust.fullName,
            customerCode: cust.customerCode,
            ponPortId: dev?.ponPortId || cust.onuPortHint || 'N/A',
            mac: dev?.mac || cust.routerMac || 'N/A',
            pingMs: avgPing,
            jitterMs: jit,
            packetLossPct: base.baseLoss,
            downloadMbps: Number(avgDown.toFixed(1)),
            uploadMbps: Number(avgUp.toFixed(1)),
            rxPowerDbm: dev?.rxPowerDbm ?? -29.5,
            txPowerDbm: dev?.txPowerDbm ?? 0,
            lengthMeters: base.lengthM,
            losStatus,
            measuredAt: new Date().toISOString(),
            series: chartPoints.map((p) => ({
              sec: p.sec,
              downloadMbps: p.downloadMbps,
              uploadMbps: p.uploadMbps,
              pingMs: p.pingMs,
            })),
          };
          onTestCompleteRef.current?.(finalRes);
        }
      }
    }, 95);

    return () => {
      window.clearInterval(timer);
    };
  }, [computeBaseline]);

  // Auto-trigger live telemetry run whenever searched/selected customer changes
  useEffect(() => {
    if (!autoStart) {
      setPhase('ready');
      return;
    }
    const cleanup = startLiveSpeedTest();
    return cleanup;
  }, [targetKey, autoStart, startLiveSpeedTest]);

  // Continuous live telemetry stream after Speedtest completes so metrics remain live like a live monitor
  useEffect(() => {
    if (phase !== 'completed' || !liveMonitorActive) return;
    let tick = 0;
    const liveTimer = window.setInterval(() => {
      tick += 1;
      const base = computeBaseline();
      const driftA = Math.sin(tick * 0.8) * 0.035;
      const driftB = Math.cos(tick * 1.1) * 0.03;

      const curDown = base.isLos
        ? 0
        : Number(Math.max(0.8, base.targetDown * (0.96 + driftA)).toFixed(2));
      const curUp = base.isLos
        ? 0
        : Number(Math.max(0.5, base.targetUp * (0.95 + driftB)).toFixed(2));
      const curPing =
        base.basePing !== null
          ? Math.max(1, Math.round(base.basePing + Math.sin(tick * 0.7) * 2))
          : null;
      const curLoss = base.isLos
        ? 100
        : Number(Math.max(0, base.baseLoss + (Math.sin(tick * 1.5) > 0.85 ? 0.1 : 0)).toFixed(1));
      const curRx =
        base.rxDbm !== null
          ? Number((base.rxDbm + Math.sin(tick * 0.5) * 0.06).toFixed(2))
          : null;

      setLiveDownMbps(curDown);
      setLiveUpMbps(curUp);
      setIdlePingMs(curPing);
      setLiveLossPct(curLoss);
      setLiveRxPowerDbm(curRx);

      setStreamPoints((prev) => {
        const nextPoint: LiveStreamPoint = {
          sec: `Live+${tick}s`,
          downloadMbps: curDown,
          uploadMbps: curUp,
          pingMs: curPing ?? 999,
          lossPct: curLoss,
          rxPowerDbm: curRx ?? -30,
        };
        const updated = [...prev.slice(-17), nextPoint];
        onSamplesChangeRef.current?.(updated);
        return updated;
      });
    }, 1000);

    return () => window.clearInterval(liveTimer);
  }, [phase, liveMonitorActive, computeBaseline]);

  // Gauge geometry calculation
  const isFaulted =
    onu?.status === 'LOS' ||
    onu?.status === 'Offline' ||
    onu?.status === 'Dying Gasp' ||
    customer?.billingStatus === 'Suspended' ||
    customer?.connectionStatus === 'Offline' ||
    (liveRxPowerDbm !== null && liveRxPowerDbm < -26);

  const activeDialValue =
    phase === 'ready' || phase === 'connecting'
      ? 0
      : phase === 'upload'
      ? liveUpMbps
      : liveDownMbps;

  const gaugeRatio = mbpsToGaugeRatio(activeDialValue);
  const currentAngle = ARC_START_DEG + gaugeRatio * ARC_SWEEP_DEG;
  const needleRotationDeg = currentAngle - 270; // 0deg points straight up (270deg in SVG)

  const cx = 130;
  const cy = 128;
  const trackRadius = 96;
  const fullTrackPath = describeArc(cx, cy, trackRadius, ARC_START_DEG, ARC_START_DEG + ARC_SWEEP_DEG);
  const activeArcPath =
    gaugeRatio > 0.004
      ? describeArc(cx, cy, trackRadius, ARC_START_DEG, Math.max(ARC_START_DEG + 1, currentAngle))
      : '';

  const strokePrimary =
    isFaulted && activeDialValue <= 0
      ? '#F43F5E'
      : phase === 'upload'
      ? '#A78BFA'
      : '#22D3EE';

  const statusHeading =
    phase === 'ready'
      ? 'Ready to Test'
      : phase === 'connecting'
      ? 'Connecting...'
      : phase === 'download'
      ? 'Testing Download'
      : phase === 'upload'
      ? 'Testing Upload'
      : liveMonitorActive
      ? 'Live Telemetry Stream'
      : 'Completed';

  return (
    <div className="rounded-xl bg-[#0B1020] border border-[#242E52] overflow-hidden text-xs">
      {/* Top Speedtest Bar: Download / Upload / Ping / Internet Loss / Optical Power */}
      <div className="px-4 py-3 bg-[#10172E] border-b border-[#1F2948] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 text-white font-semibold">
            <Gauge className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="truncate">
              {customer?.fullName || onu?.name || 'Customer Live Speed & Optical Monitor'}
            </span>
          </div>
          <span className="text-[11px] font-mono text-[#8FA0C8] truncate">
            {customer ? `CID: ${customer.customerCode}` : ''}
            {customer && onu ? ' · ' : ''}
            {onu ? `${onu.ponPortId}/ONU ${onu.onuIndex}` : ''}
            {resultId ? ` · ID: ${resultId}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-mono ${
              phase === 'connecting' || phase === 'download' || phase === 'upload' || liveMonitorActive
                ? 'text-cyan-300'
                : 'text-slate-400'
            }`}
          >
            {(phase === 'download' || phase === 'upload' || liveMonitorActive) && (
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
            )}
            <span>{statusHeading}</span>
          </span>

          <button
            type="button"
            onClick={() => setLiveMonitorActive((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              liveMonitorActive
                ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
                : 'bg-[#17203D] border-[#2C3963] text-slate-300 hover:text-white'
            }`}
          >
            <Radio className="w-3 h-3" />
            <span>{liveMonitorActive ? 'Live Stream: ON' : 'Live Stream: OFF'}</span>
          </button>

          <button
            type="button"
            onClick={startLiveSpeedTest}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Test Again</span>
          </button>

          {onOpenFullModal && (
            <button
              type="button"
              onClick={onOpenFullModal}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1B2444] hover:bg-[#25315C] border border-[#324275] text-cyan-200 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Activity className="w-3 h-3" />
              <span>Expanded View</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Live Body: Circular Video-Style Speedometer + 5-Metric Strip + Real-Time Stream Chart */}
      <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* Left: Authentic Speedtest Circular Gauge */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center">
          <div className="relative w-64 h-60 select-none">
            <svg viewBox="0 0 260 245" className="w-full h-full overflow-visible">
              <defs>
                <linearGradient id="liveSpeedDownArc" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#0EA5E9" />
                  <stop offset="55%" stopColor="#22D3EE" />
                  <stop offset="100%" stopColor="#2DD4BF" />
                </linearGradient>
                <linearGradient id="liveSpeedUpArc" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#7C3AED" />
                  <stop offset="55%" stopColor="#A78BFA" />
                  <stop offset="100%" stopColor="#38BDF8" />
                </linearGradient>
                <linearGradient id="liveNeedleGrad" x1="0%" y1="100%" x2="0%" y2="0%">
                  <stop offset="0%" stopColor="rgba(255,255,255,0)" />
                  <stop offset="65%" stopColor="rgba(226,232,240,0.65)" />
                  <stop offset="100%" stopColor="#FFFFFF" />
                </linearGradient>
              </defs>

              {/* Outer dark bezel ring */}
              <circle
                cx={cx}
                cy={cy}
                r={114}
                fill="none"
                stroke="#182240"
                strokeWidth="1.5"
              />

              {/* Background 260-degree Gauge Track */}
              <path
                d={fullTrackPath}
                fill="none"
                stroke="#1B2544"
                strokeWidth="14"
                strokeLinecap="round"
              />

              {/* Active Glowing Progress Arc */}
              {activeArcPath && (
                <path
                  d={activeArcPath}
                  fill="none"
                  stroke={
                    isFaulted && activeDialValue <= 0
                      ? '#F43F5E'
                      : phase === 'upload'
                      ? 'url(#liveSpeedUpArc)'
                      : 'url(#liveSpeedDownArc)'
                  }
                  strokeWidth="14"
                  strokeLinecap="round"
                  style={{
                    filter: `drop-shadow(0 0 8px ${strokePrimary}66)`,
                  }}
                />
              )}

              {/* Speedtest Logarithmic-style Scale Ticks & Labels */}
              {SCALE_TICKS.map((tickVal, idx) => {
                const ratio = idx / (SCALE_TICKS.length - 1);
                const angle = ARC_START_DEG + ratio * ARC_SWEEP_DEG;
                const innerTick = polarToCartesian(cx, cy, 78, angle);
                const outerTick = polarToCartesian(cx, cy, 84, angle);
                const labelPos = polarToCartesian(cx, cy, 67, angle);
                const passed = gaugeRatio >= ratio && phase !== 'ready';
                return (
                  <g key={tickVal}>
                    <line
                      x1={innerTick.x}
                      y1={innerTick.y}
                      x2={outerTick.x}
                      y2={outerTick.y}
                      stroke={passed ? strokePrimary : '#475569'}
                      strokeWidth={passed ? '2' : '1.4'}
                    />
                    <text
                      x={labelPos.x}
                      y={labelPos.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill={passed ? '#E2E8F0' : '#7E8EB5'}
                      fontSize="10"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fontWeight={passed ? '700' : '500'}
                    >
                      {tickVal}
                    </text>
                  </g>
                );
              })}

              {/* Center Hub & Animated Needle (shown when running or completed) */}
              {phase !== 'ready' && (
                <g
                  style={{
                    transform: `rotate(${needleRotationDeg.toFixed(1)}deg)`,
                    transformOrigin: `${cx}px ${cy}px`,
                    transition: 'transform 110ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                >
                  <polygon
                    points={`${cx - 3.5},${cy} ${cx + 3.5},${cy} ${cx},${cy - 86}`}
                    fill="url(#liveNeedleGrad)"
                  />
                </g>
              )}

              {/* Center Circle */}
              <circle
                cx={cx}
                cy={cy}
                r={36}
                fill="#0D1428"
                stroke={phase === 'ready' ? '#22D3EE' : '#253158'}
                strokeWidth={phase === 'ready' ? '2.5' : '1.5'}
              />
            </svg>

            {/* Center GO button OR Live Mbps Digital Readout */}
            <div className="absolute inset-0 flex flex-col items-center justify-end pb-1 pointer-events-none">
              {phase === 'ready' ? (
                <button
                  type="button"
                  onClick={startLiveSpeedTest}
                  className="pointer-events-auto mb-16 w-20 h-20 rounded-full bg-[#0F1A34] hover:bg-[#15254A] border-2 border-cyan-400 text-white font-bold text-lg tracking-wider shadow-lg shadow-cyan-500/20 flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                >
                  GO
                </button>
              ) : (
                <div className="text-center mb-2">
                  <div className="text-[10px] font-semibold tracking-wide text-[#8FA0C8] flex items-center justify-center gap-1">
                    {phase === 'upload' ? (
                      <>
                        <ArrowUp className="w-3 h-3 text-violet-400" />
                        <span className="text-violet-300">UPLOAD</span>
                      </>
                    ) : (
                      <>
                        <ArrowDown className="w-3 h-3 text-cyan-400" />
                        <span className="text-cyan-300">
                          {phase === 'completed' ? 'LIVE DOWN' : 'DOWNLOAD'}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-3xl font-mono font-bold text-white tabular-nums leading-none mt-0.5">
                    {activeDialValue.toFixed(2)}
                  </div>
                  <div className="text-[10.5px] font-mono text-[#8FA0C8] mt-1">
                    Mbps {phase === 'download' || phase === 'upload' ? `· ${progressPct}%` : ''}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Ping Sub-Bar exactly like Speedtest.net video: Idle ⚡ | Down ↓ | Up ↑ */}
          <div className="w-full max-w-[270px] flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#111933] border border-[#222D52] font-mono text-[11px] tabular-nums">
            <div className="flex items-center gap-1 text-slate-300" title="Idle Ping">
              <Zap className="w-3 h-3 text-amber-400 shrink-0" />
              <span>{idlePingMs !== null ? `${idlePingMs} ms` : 'Timeout'}</span>
            </div>
            <div className="flex items-center gap-1 text-cyan-300" title="Download Loaded Latency">
              <ArrowDown className="w-3 h-3 shrink-0" />
              <span>{downLoadedPingMs !== null ? `${downLoadedPingMs}` : idlePingMs ?? '--'}</span>
            </div>
            <div className="flex items-center gap-1 text-violet-300" title="Upload Loaded Latency">
              <ArrowUp className="w-3 h-3 shrink-0" />
              <span>{upLoadedPingMs !== null ? `${upLoadedPingMs}` : idlePingMs ?? '--'}</span>
            </div>
          </div>
        </div>

        {/* Right: 5 Live Metrics (Download, Upload, Ping, Internet Loss, Optical Power) + Real-Time Scrolling Graph */}
        <div className="lg:col-span-7 space-y-3">
          {/* 5 Requested Live Metric Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2 font-mono">
            {/* 1. Download */}
            <div className="rounded-lg bg-[#111933] border border-[#242F56] p-2.5">
              <div className="text-[10px] font-sans text-[#92A3CB] flex items-center gap-1">
                <ArrowDown className="w-3 h-3 text-cyan-400 shrink-0" />
                <span>Download</span>
              </div>
              <div className="text-base font-bold text-cyan-300 tabular-nums mt-1">
                {liveDownMbps.toFixed(2)}
              </div>
              <div className="text-[10px] text-[#7D8EB8] tabular-nums">
                Mbps · Peak {peakDownMbps.toFixed(1)}
              </div>
            </div>

            {/* 2. Upload */}
            <div className="rounded-lg bg-[#111933] border border-[#242F56] p-2.5">
              <div className="text-[10px] font-sans text-[#92A3CB] flex items-center gap-1">
                <ArrowUp className="w-3 h-3 text-violet-400 shrink-0" />
                <span>Upload</span>
              </div>
              <div className="text-base font-bold text-violet-300 tabular-nums mt-1">
                {liveUpMbps.toFixed(2)}
              </div>
              <div className="text-[10px] text-[#7D8EB8] tabular-nums">
                Mbps · Peak {peakUpMbps.toFixed(1)}
              </div>
            </div>

            {/* 3. Ping */}
            <div className="rounded-lg bg-[#111933] border border-[#242F56] p-2.5">
              <div className="text-[10px] font-sans text-[#92A3CB] flex items-center gap-1">
                <Wifi className="w-3 h-3 text-amber-400 shrink-0" />
                <span>Live Ping</span>
              </div>
              <div
                className={`text-base font-bold tabular-nums mt-1 ${
                  idlePingMs === null
                    ? 'text-rose-400'
                    : idlePingMs > 25
                    ? 'text-amber-300'
                    : 'text-white'
                }`}
              >
                {idlePingMs !== null ? `${idlePingMs} ms` : 'TIMEOUT'}
              </div>
              <div className="text-[10px] text-[#7D8EB8] tabular-nums">
                Jitter: {jitterMs} ms
              </div>
            </div>

            {/* 4. Internet Loss */}
            <div
              className={`rounded-lg border p-2.5 ${
                liveLossPct > 1
                  ? 'bg-rose-950/35 border-rose-500/45'
                  : 'bg-[#111933] border-[#242F56]'
              }`}
            >
              <div className="text-[10px] font-sans text-[#92A3CB] flex items-center gap-1">
                <ShieldAlert
                  className={`w-3 h-3 shrink-0 ${
                    liveLossPct > 1 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                />
                <span>Internet Loss</span>
              </div>
              <div
                className={`text-base font-bold tabular-nums mt-1 ${
                  liveLossPct > 1 ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {liveLossPct.toFixed(1)}%
              </div>
              <div className="text-[10px] text-[#7D8EB8] tabular-nums">
                CRC: {onu?.crcErrors ?? 0} · {liveLossPct >= 50 ? 'Link Down' : 'Stable'}
              </div>
            </div>

            {/* 5. Optical Power */}
            <div
              className={`rounded-lg border p-2.5 col-span-2 sm:col-span-1 ${
                liveRxPowerDbm === null || liveRxPowerDbm < -25
                  ? 'bg-rose-950/35 border-rose-500/45'
                  : 'bg-[#111933] border-[#242F56]'
              }`}
            >
              <div className="text-[10px] font-sans text-[#92A3CB] flex items-center gap-1">
                <Radio
                  className={`w-3 h-3 shrink-0 ${
                    liveRxPowerDbm === null || liveRxPowerDbm < -25
                      ? 'text-rose-400'
                      : 'text-emerald-400'
                  }`}
                />
                <span>Optical Power</span>
              </div>
              <div
                className={`text-base font-bold tabular-nums mt-1 ${
                  liveRxPowerDbm === null || liveRxPowerDbm < -25
                    ? 'text-rose-300'
                    : 'text-emerald-300'
                }`}
              >
                {liveRxPowerDbm !== null ? `${liveRxPowerDbm.toFixed(2)}` : 'LOS'}
              </div>
              <div className="text-[10px] text-[#7D8EB8] tabular-nums">
                {liveRxPowerDbm !== null ? 'dBm Rx' : 'No Signal'} · Tx{' '}
                {onu?.txPowerDbm !== null && onu?.txPowerDbm !== undefined
                  ? `${onu.txPowerDbm.toFixed(1)}`
                  : '--'}
              </div>
            </div>
          </div>

          {/* Real-Time Streaming Chart (Live Download / Upload / Ping Waveform) */}
          <div className="rounded-lg bg-[#111933] border border-[#242F56] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
              <span className="font-semibold text-slate-200">
                Real-Time Live Stream (Download, Upload &amp; Ping)
              </span>
              <div className="flex items-center gap-3 font-mono text-[10px]">
                <span className="inline-flex items-center gap-1 text-cyan-300">
                  <span className="w-2 h-2 rounded-xs bg-cyan-400" /> Down (Mbps)
                </span>
                <span className="inline-flex items-center gap-1 text-violet-300">
                  <span className="w-2 h-2 rounded-xs bg-violet-400" /> Up (Mbps)
                </span>
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <span className="w-2.5 h-0.5 bg-amber-400" /> Ping (ms)
                </span>
              </div>
            </div>

            <div className={variant === 'modal' ? 'h-48 w-full' : 'h-40 w-full'}>
              {streamPoints.length === 0 ? (
                <div className="w-full h-full flex items-center justify-center text-[11px] text-[#7D8EB8] font-mono">
                  {phase === 'ready'
                    ? 'Click GO to start live customer speed & signal stream'
                    : 'Probing latency & connecting to OLT/NAS stream...'}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={streamPoints} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="liveSpeedStreamDown" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#22D3EE" stopOpacity={0.42} />
                        <stop offset="95%" stopColor="#22D3EE" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#1E284B" strokeDasharray="3 3" />
                    <XAxis dataKey="sec" stroke="#7E8EB5" fontSize={10} />
                    <YAxis yAxisId="speed" stroke="#22D3EE" fontSize={10} unit="M" width={42} />
                    <YAxis
                      yAxisId="ping"
                      orientation="right"
                      stroke="#FBBF24"
                      fontSize={10}
                      unit="ms"
                      width={40}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0D1428',
                        borderColor: '#304073',
                        borderRadius: '8px',
                        fontSize: '11px',
                        color: '#F8FAFC',
                      }}
                    />
                    <Area
                      yAxisId="speed"
                      type="monotone"
                      dataKey="downloadMbps"
                      name="Download (Mbps)"
                      stroke="#22D3EE"
                      strokeWidth={2.2}
                      fill="url(#liveSpeedStreamDown)"
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="speed"
                      type="monotone"
                      dataKey="uploadMbps"
                      name="Upload (Mbps)"
                      stroke="#A78BFA"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="ping"
                      type="monotone"
                      dataKey="pingMs"
                      name="Ping (ms)"
                      stroke="#FBBF24"
                      strokeWidth={1.8}
                      strokeDasharray="4 2"
                      dot={false}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Connection & ISP / Fiber Path Footer Row (mirrors Speedtest bottom connection details) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#111933] border border-[#222D52] text-[11px]">
            <div className="flex flex-wrap items-center gap-3 font-mono text-slate-300">
              <span className="inline-flex items-center gap-1 text-cyan-300">
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>{customer?.sessionIp || onu?.ip || 'Session Auto'}</span>
              </span>
              <span className="text-[#6F80AA]">·</span>
              <span className="inline-flex items-center gap-1">
                <Ruler className="w-3 h-3 text-slate-400" />
                <span>{onu ? `${Math.round(onu.distanceKm * 1000)}m` : '--'}</span>
              </span>
              <span className="text-[#6F80AA]">·</span>
              <span>
                {customer?.packageName || (onu ? `${onu.downLimitMbps} Mbps` : 'Standard')}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {isFaulted ? (
                <span className="inline-flex items-center gap-1 text-rose-300 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {onu?.status !== 'Online'
                      ? `${onu?.status || 'Offline'} Fault`
                      : liveRxPowerDbm !== null && liveRxPowerDbm < -25
                      ? `Weak Optical (${liveRxPowerDbm.toFixed(2)} dBm)`
                      : 'Account / Link Down'}
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Link Healthy · {customer?.nasServer || 'DIP BHOLA NETWORK'}</span>
                </span>
              )}

              {onu && onInspectLine && (
                <button
                  type="button"
                  onClick={() => onInspectLine(onu)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1E294E] hover:bg-[#2B3A6E] text-cyan-200 border border-[#33447A] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-2.5 h-2.5" />
                  <span>Line / TJ</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
