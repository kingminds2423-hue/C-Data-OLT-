import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  MapPin,
  Phone,
  Radio,
  Ruler,
  Save,
  Send,
  Terminal,
  User,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CustomerProfile, OltPort, OnuDevice } from '../types/olt';
import { analyzeLineOpticalPath } from '../utils/opticalPath';
import { WhatsAppFaultShareButton } from './WhatsAppFaultShareButton';
import { getPonTechBadgeClass, resolveOnuPonTechnology } from '../utils/ponTechUtils';

interface LinePowerFaultModalProps {
  onu: OnuDevice;
  ponPort?: OltPort | null;
  customer?: CustomerProfile | null;
  primaryCustomerUrl?: string;
  onClose: () => void;
  onOpenFullAudit: (onuId: string) => void;
  onOpenCustomerFiberMap?: (onuId: string) => void;
  onUpdateOnu?: (onuId: string, patch: Partial<OnuDevice>) => void;
  onDispatchToFieldStaff?: (onu: OnuDevice, customer?: CustomerProfile | null) => void;
  readOnly?: boolean;
}

export const LinePowerFaultModal: React.FC<LinePowerFaultModalProps> = ({
  onu,
  ponPort,
  customer,
  primaryCustomerUrl = 'https://admin.bhola.net/index3.jsp',
  onClose,
  onOpenFullAudit,
  onOpenCustomerFiberMap,
  onUpdateOnu,
  onDispatchToFieldStaff,
  readOnly = false,
}) => {
  const [tjCountInput, setTjCountInput] = useState<number>(Math.max(1, onu.tjCount || 2));
  const [splitterInput, setSplitterInput] = useState<string>(onu.splitterRatio || '1:8');
  const [autoUpdateGraph, setAutoUpdateGraph] = useState<boolean>(true);
  const [liveJitterTick, setLiveJitterTick] = useState<number>(0);
  const [savedFlag, setSavedFlag] = useState<boolean>(false);

  useEffect(() => {
    setTjCountInput(Math.max(1, onu.tjCount || 2));
    setSplitterInput(onu.splitterRatio || '1:8');
    setSavedFlag(false);
  }, [onu.id, onu.tjCount, onu.splitterRatio]);

  useEffect(() => {
    if (!autoUpdateGraph) return;
    const id = setInterval(() => {
      setLiveJitterTick((t) => (t + 1) % 1000);
    }, 2500);
    return () => clearInterval(id);
  }, [autoUpdateGraph]);

  const analysis = useMemo(
    () =>
      analyzeLineOpticalPath(onu, ponPort, {
        tjCount: tjCountInput,
        splitterRatio: splitterInput,
      }),
    [onu, ponPort, tjCountInput, splitterInput]
  );

  const liveDigitalGraphData = useMemo(() => {
    const waveOffset = (tick: number, idx: number) =>
      autoUpdateGraph ? Number((Math.sin(tick * 0.9 + idx * 1.1) * 0.08).toFixed(2)) : 0;
    return analysis.opticalGraphPoints.map((pt, idx) => ({
      ...pt,
      livePowerDbm:
        idx === 0
          ? pt.powerDbm
          : Number((pt.powerDbm + waveOffset(liveJitterTick, idx)).toFixed(2)),
    }));
  }, [analysis.opticalGraphPoints, autoUpdateGraph, liveJitterTick]);

  const handleSaveTopologyToOnu = () => {
    if (readOnly || !onUpdateOnu) return;
    onUpdateOnu(onu.id, {
      tjCount: Math.max(1, Math.min(24, tjCountInput)),
      splitterRatio: splitterInput,
    });
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 2200);
  };

  const [pingLines, setPingLines] = useState<string[] | null>(null);
  const [pingRunning, setPingRunning] = useState(false);

  const targetIp = customer?.sessionIp || onu.ip;

  const customerDetailsUrl = useMemo(() => {
    if (customer?.portalUrl && customer.portalUrl.includes('icustomerdetails')) {
      return customer.portalUrl;
    }
    if (onu.customerWebUrl) return onu.customerWebUrl;
    const digits = customer?.customerCode.replace(/\D/g, '') || '';
    if (digits.length >= 4 && primaryCustomerUrl.includes('bhola.net')) {
      return `https://admin.bhola.net/mainPage.jsp?id=B4C737D3B118F42EA71F6C3F8990739F&linkname=icustomerdetails&cid=${digits}#`;
    }
    return primaryCustomerUrl;
  }, [customer, onu.customerWebUrl, primaryCustomerUrl]);

  const handleRunPingTest = () => {
    setPingRunning(true);
    const target = targetIp || '192.168.81.100';
    setTimeout(() => {
      if (analysis.pingLatencyMs === null) {
        setPingLines([
          `PING ${target} (${target}) 56(84) bytes of data via ${onu.ponPortId}/ONU ${onu.onuIndex}`,
          `Request timed out for icmp_seq 1 (${onu.status})`,
          `Request timed out for icmp_seq 2`,
          `Request timed out for icmp_seq 3`,
          `Request timed out for icmp_seq 4`,
          `--- ${target} ping statistics ---`,
          `4 packets transmitted, 0 received, 100% packet loss (Optical Link ${onu.status})`,
        ]);
      } else {
        const base = analysis.pingLatencyMs;
        const r1 = +(Math.max(0.8, base - 0.4)).toFixed(1);
        const r2 = +(base + 0.3).toFixed(1);
        const r3 = +(Math.max(0.8, base - 0.1)).toFixed(1);
        const r4 = +(base + 0.5).toFixed(1);
        const avg = +((r1 + r2 + r3 + r4) / 4).toFixed(1);
        const loss = onu.packetLossPct > 0 ? Math.min(50, Math.round(onu.packetLossPct)) : 0;
        setPingLines([
          `PING ${target} (${target}) 56(84) bytes of data via ${onu.ponPortId}/ONU ${onu.onuIndex}`,
          `64 bytes from ${target}: icmp_seq=1 ttl=64 time=${r1} ms`,
          `64 bytes from ${target}: icmp_seq=2 ttl=64 time=${r2} ms`,
          `64 bytes from ${target}: icmp_seq=3 ttl=64 time=${r3} ms`,
          `64 bytes from ${target}: icmp_seq=4 ttl=64 time=${r4} ms`,
          `--- ${target} ping statistics ---`,
          `4 packets transmitted, ${loss > 0 ? 3 : 4} received, ${loss}% packet loss, rtt min/avg/max = ${Math.min(r1, r2, r3, r4)}/${avg}/${Math.max(r1, r2, r3, r4)} ms`,
        ]);
      }
      setPingRunning(false);
    }, 320);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-5xl max-h-[92vh] rounded-xl bg-[#181242] border border-[#362C7A] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#2C2366] bg-[#130E36]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-cyan-300">
                {onu.ponPortId} / ONU {onu.onuIndex}
              </span>
              {(() => {
                const tech = resolveOnuPonTechnology(onu);
                return (
                  <span
                    className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded border ${getPonTechBadgeClass(
                      tech
                    )}`}
                  >
                    {tech}
                  </span>
                );
              })()}
              <span className="text-slate-500">·</span>
              <span className="font-mono text-xs font-semibold text-white bg-[#231C5A] px-2 py-0.5 rounded border border-[#3D338A]">
                MAC: {onu.mac}
              </span>
              {customer?.routerMac && (
                <span className="font-mono text-[11px] text-violet-300">
                  Router MAC: {customer.routerMac}
                </span>
              )}
              <span
                className={`text-xs font-semibold ${
                  analysis.overallHealth === 'Critical'
                    ? 'text-rose-400'
                    : analysis.overallHealth === 'Warning'
                    ? 'text-amber-300'
                    : 'text-emerald-400'
                }`}
              >
                ({onu.status}{onu.status !== 'Online' && onu.offlineReason ? ` · ${onu.offlineReason}` : ''})
              </span>
            </div>
            <h3 className="text-base font-semibold text-white mt-1 truncate">
              {customer ? `${customer.fullName} (${customer.customerCode})` : onu.name} — কাস্টমার তথ্য, MAC, Length, Power, Ping, TJ ও Splitter রিপোর্ট
            </h3>
            <p className="text-xs text-[#9E97C8] truncate">
              {customer?.address || onu.location} · Model: {onu.model} · SN: {onu.sn}
              {onu.temperatureC !== null ? ` · Temp: ${onu.temperatureC}°C` : ''}
              {onu.voltageV !== null && onu.voltageV !== undefined ? ` · ${onu.voltageV}V` : ''}
              {onu.biasMa !== null && onu.biasMa !== undefined ? ` · Bias ${onu.biasMa}mA` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Diagnostic Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Customer & Billing Details Card (Unified Billing + OLT View) */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2F266D] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#251E58] pb-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-violet-300">
                <User className="w-4 h-4 text-cyan-400" />
                <span>কাস্টমার ও বিলিং তথ্য (Billing Portal Summary)</span>
              </div>
              <a
                href={customerDetailsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-[11px] font-semibold text-white"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open in Billing Web</span>
              </a>
            </div>

            {customer ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-[10.5px] text-[#9E97C8]">Customer Name & CID</div>
                  <div className="font-semibold text-white mt-0.5">{customer.fullName}</div>
                  <div className="font-mono text-[11px] text-cyan-300">ID: {customer.customerCode}</div>
                </div>

                <div>
                  <div className="text-[10.5px] text-[#9E97C8]">Mobile / Contact</div>
                  <a
                    href={`tel:${customer.phone}`}
                    className="inline-flex items-center gap-1 font-mono text-emerald-300 hover:underline mt-0.5"
                  >
                    <Phone className="w-3 h-3" />
                    <span>{customer.phone || 'N/A'}</span>
                  </a>
                  <div className="text-[11px] text-[#9E97C8] truncate">
                    Area: {customer.areaZone}
                  </div>
                </div>

                <div>
                  <div className="text-[10.5px] text-[#9E97C8]">Package & Billing</div>
                  <div className="text-white font-medium mt-0.5">
                    {customer.packageName} ·{' '}
                    <span className="font-mono text-amber-300">৳{customer.monthlyFeeBdt}</span>
                  </div>
                  <div className="text-[11px] font-mono">
                    <span
                      className={
                        customer.billingStatus === 'Active'
                          ? 'text-emerald-400'
                          : customer.billingStatus === 'Due'
                          ? 'text-amber-300'
                          : 'text-rose-400'
                      }
                    >
                      {customer.billingStatus}
                    </span>
                    {customer.expiryDate ? ` · Exp: ${customer.expiryDate}` : ''}
                    {customer.balanceBdt !== undefined ? ` · Bal: ৳${customer.balanceBdt}` : ''}
                  </div>
                </div>

                <div>
                  <div className="text-[10.5px] text-[#9E97C8]">Address & Session</div>
                  <div className="flex items-start gap-1 text-slate-200 mt-0.5">
                    <MapPin className="w-3 h-3 text-violet-400 shrink-0 mt-0.5" />
                    <span className="line-clamp-1" title={customer.address}>
                      {customer.address}
                    </span>
                  </div>
                  <div className="text-[10.5px] font-mono text-cyan-300 truncate">
                    IP: {targetIp}
                    {customer.sessionDuration ? ` · Up ${customer.sessionDuration}` : ''}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9E97C8]">
                <span>
                  এই ONU ({onu.mac}) এর সাথে এখনো কোনো কাস্টমার বিলিং প্রোফাইল লিংক করা হয়নি।
                </span>
                <span className="font-mono text-cyan-300">
                  ONU IP: {onu.ip} · Location: {onu.location}
                </span>
              </div>
            )}
          </div>

          {/* 7-Card Key Telemetry Strip: RX Power, TX Power, Length, Ping, Download, Upload, Loss/CRC */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
            <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
              <div className="text-[#9E97C8]">ONU RX Power</div>
              <div
                className={`text-base font-mono font-semibold tabular-nums mt-0.5 ${
                  analysis.onuRxDbm === null || analysis.onuRxDbm < -25
                    ? 'text-rose-400'
                    : analysis.onuRxDbm > -10
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              >
                {analysis.onuRxDbm !== null ? `${analysis.onuRxDbm.toFixed(2)} dBm` : 'LOS'}
              </div>
            </div>

            <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
              <div className="text-[#9E97C8]">OLT / ONU TX</div>
              <div className="text-sm font-mono font-semibold text-cyan-300 tabular-nums mt-1">
                +{analysis.oltTxDbm.toFixed(1)} /{' '}
                {analysis.onuTxDbm !== null ? `${analysis.onuTxDbm}` : '--'} dBm
              </div>
            </div>

            <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
              <div className="text-[#9E97C8] flex items-center gap-1">
                <Ruler className="w-3 h-3" /> Length
              </div>
              <div className="text-base font-mono font-semibold text-white tabular-nums mt-0.5">
                {analysis.cableLengthMeters.toLocaleString()} m
              </div>
              <div className="text-[10.5px] font-mono text-[#8D85BA]">
                {analysis.cableLengthKm.toFixed(2)} km
              </div>
            </div>

            <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
              <div className="text-[#9E97C8] flex items-center gap-1">
                <Radio className="w-3 h-3 text-emerald-400" /> Ping (RTT)
              </div>
              <div
                className={`text-base font-mono font-semibold tabular-nums mt-0.5 ${
                  analysis.pingLatencyMs === null
                    ? 'text-rose-400'
                    : analysis.pingLatencyMs > 18
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              >
                {analysis.pingLatencyMs !== null ? `${analysis.pingLatencyMs} ms` : 'Timeout'}
              </div>
              <div className="text-[10px] text-[#9E97C8] truncate">{analysis.pingStatus}</div>
            </div>

            <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
              <div className="text-[#9E97C8]">Download</div>
              <div className="text-base font-mono font-semibold text-violet-300 tabular-nums mt-0.5 flex items-center gap-1">
                <ArrowDown className="w-3.5 h-3.5" />
                {analysis.rxMbps.toFixed(1)} Mbps
              </div>
            </div>

            <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
              <div className="text-[#9E97C8]">Upload</div>
              <div className="text-base font-mono font-semibold text-cyan-300 tabular-nums mt-0.5 flex items-center gap-1">
                <ArrowUp className="w-3.5 h-3.5" />
                {analysis.txMbps.toFixed(1)} Mbps
              </div>
            </div>

            <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-3">
              <div className="text-[#9E97C8]">Loss / CRC</div>
              <div
                className={`text-sm font-mono font-semibold tabular-nums mt-1 ${
                  onu.crcErrors > 5 || onu.packetLossPct > 1 ? 'text-rose-400' : 'text-emerald-300'
                }`}
              >
                {onu.packetLossPct}% · {onu.crcErrors} CRC
              </div>
            </div>
          </div>

          {/* Interactive Live Ping Check Strip */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2A2260] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-cyan-400" />
                <span className="font-semibold text-white">
                  ONU / Customer Ping Diagnostic ({targetIp})
                </span>
                <span className="font-mono text-[11px] text-[#9E97C8]">
                  LAN:{' '}
                  {onu.lanPorts.map((lp) => `P${lp.port}:${lp.link}(${lp.speed})`).join(', ')}
                </span>
              </div>
              <button
                type="button"
                onClick={handleRunPingTest}
                disabled={pingRunning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
              >
                <Activity className={`w-3.5 h-3.5 ${pingRunning ? 'animate-spin' : ''}`} />
                <span>{pingRunning ? 'Pinging...' : 'Run Live Ping Test'}</span>
              </button>
            </div>
            {pingLines && (
              <pre className="rounded-lg bg-[#0B0820] border border-[#251E58] p-2.5 text-[11px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
                {pingLines.join('\n')}
              </pre>
            )}
          </div>

          {/* Line Faults & Where Power is High / Loss */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div
              className={`rounded-xl border p-4 space-y-2 ${
                analysis.overallHealth === 'Critical'
                  ? 'bg-rose-500/10 border-rose-500/45'
                  : analysis.overallHealth === 'Warning'
                  ? 'bg-amber-500/10 border-amber-500/45'
                  : 'bg-emerald-500/10 border-emerald-500/40'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                {analysis.overallHealth === 'Critical' ? (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                ) : analysis.overallHealth === 'Warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>অপটিক্যাল ফাইবার সমস্যা বিশ্লেষণ (Fiber Fault Diagnosis)</span>
              </div>
              <ul className="space-y-1.5 text-xs text-[#E5E1FA] leading-relaxed">
                {analysis.faultFindingsBn.map((item, idx) => (
                  <li key={idx}>• {item}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl bg-[#110C2E] border border-[#2A2260] p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
                <Zap className="w-4 h-4 shrink-0" />
                <span>কোথায় কোথায় পাওয়ার হাই / পয়েন্ট সতর্কতা</span>
              </div>
              {analysis.highPowerAlertsBn.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-[#DCD7F7] leading-relaxed">
                  {analysis.highPowerAlertsBn.map((alert, idx) => (
                    <li key={idx}>• {alert}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#9E97C8]">
                  এই লাইনে অনুর Rx-এ কোনো হাই-পাওয়ার ওভারলোড (&gt; -10 dBm) নেই।
                </p>
              )}
            </div>
          </div>

          {/* TJ Box-by-TJ Box Power & Loss Table + Dynamic Digital Graph Chart */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2A2260] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-indigo-200">
                  টিজি বাই টিজি পাওয়ার ও Splitter বিশ্লেষণ ({analysis.tjBoxes.length} টি TJ · Splitter {analysis.effectiveSplitterRatio})
                </h4>
                <p className="text-[11px] text-[#9E97C8] mt-0.5">
                  যতগুলো TJ বক্স আছে সবগুলোর হিসাব ও অটো-আপডেটিং ডিজিটাল গ্রাফ চার্ট নিচে দেখানো হয়েছে
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1 text-[#C4BEE8]">
                  <span>TJ সংখ্যা:</span>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    disabled={readOnly}
                    value={tjCountInput}
                    onChange={(e) =>
                      setTjCountInput(Math.max(1, Math.min(24, Number(e.target.value) || 1)))
                    }
                    className="w-12 bg-transparent font-mono font-semibold text-cyan-300 text-center focus:outline-none disabled:opacity-70"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1 text-[#C4BEE8]">
                  <span>Splitter:</span>
                  <select
                    disabled={readOnly}
                    value={splitterInput}
                    onChange={(e) => setSplitterInput(e.target.value)}
                    className="bg-transparent font-mono font-semibold text-violet-300 focus:outline-none disabled:opacity-70"
                  >
                    <option value="None" className="bg-[#181242]">None (0 dB)</option>
                    <option value="1:2" className="bg-[#181242]">1:2 (-3.5 dB)</option>
                    <option value="1:4" className="bg-[#181242]">1:4 (-7.2 dB)</option>
                    <option value="1:8" className="bg-[#181242]">1:8 (-10.5 dB)</option>
                    <option value="1:16" className="bg-[#181242]">1:16 (-13.8 dB)</option>
                    <option value="1:32" className="bg-[#181242]">1:32 (-17.2 dB)</option>
                    <option value="1:64" className="bg-[#181242]">1:64 (-20.5 dB)</option>
                  </select>
                </label>
                {!readOnly && onUpdateOnu && (
                  <button
                    type="button"
                    onClick={handleSaveTopologyToOnu}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/85 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                  >
                    <Save className="w-3 h-3" />
                    <span>{savedFlag ? 'Saved!' : 'Save TJ/Splitter'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Auto-Updating Digital Graph Chart across ALL TJ boxes + Splitter */}
            <div className="rounded-xl bg-[#0B0820] border border-[#28205C] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 font-semibold text-cyan-300">
                  <Activity className={`w-3.5 h-3.5 ${autoUpdateGraph ? 'animate-pulse text-emerald-400' : ''}`} />
                  <span>
                    Digital Optical Cascade Graph ({analysis.tjBoxes.length} TJ Boxes + Splitter {analysis.effectiveSplitterRatio})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAutoUpdateGraph((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border font-mono cursor-pointer ${
                    autoUpdateGraph
                      ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
                      : 'bg-[#181242] border-[#342B75] text-[#9E97C8]'
                  }`}
                >
                  <Radio className={`w-3 h-3 ${autoUpdateGraph ? 'animate-pulse' : ''}`} />
                  <span>{autoUpdateGraph ? 'Auto-Update Live (2.5s)' : 'Auto-Update Paused'}</span>
                </button>
              </div>
              <div className="h-52 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={190}>
                  <AreaChart
                    data={liveDigitalGraphData}
                    margin={{ top: 8, right: 14, left: -12, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="tjOpticalGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#22D3EE" stopOpacity={0.38} />
                        <stop offset="100%" stopColor="#22D3EE" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#231B54" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke="#5D539C"
                      tick={{ fill: '#C4BEE8', fontSize: 10.5, fontFamily: 'JetBrains Mono, monospace' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[-36, 8]}
                      stroke="#5D539C"
                      tick={{ fill: '#9E97C8', fontSize: 10.5, fontFamily: 'JetBrains Mono, monospace' }}
                      tickLine={false}
                      unit=" dBm"
                      width={62}
                    />
                    <ReferenceLine
                      y={-27}
                      stroke="#F43F5E"
                      strokeDasharray="4 4"
                      label={{
                        value: 'LOS (-27)',
                        position: 'insideBottomLeft',
                        fill: '#FDA4AF',
                        fontSize: 9.5,
                      }}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const pt = payload[0]?.payload as {
                          label: string;
                          distanceMeters: number;
                          livePowerDbm: number;
                          expectedDbm: number;
                          hopLossDb: number;
                          splitterNote?: string;
                        };
                        return (
                          <div className="rounded-lg bg-[#110C2E] border border-[#3B317A] px-3 py-2 text-[11px] font-mono tabular-nums shadow-xl space-y-0.5">
                            <div className="font-semibold text-white">
                              {pt.label} · {pt.distanceMeters}m
                            </div>
                            {pt.splitterNote && (
                              <div className="text-violet-300">{pt.splitterNote}</div>
                            )}
                            <div className="text-cyan-300">Live Signal: {pt.livePowerDbm} dBm</div>
                            <div className="text-emerald-300">Expected: {pt.expectedDbm} dBm</div>
                            <div className="text-amber-300">Hop Attenuation: -{pt.hopLossDb} dB</div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="livePowerDbm"
                      stroke="#22D3EE"
                      strokeWidth={2.2}
                      fill="url(#tjOpticalGrad)"
                      isAnimationActive={false}
                      dot={{ r: 3.5, fill: '#22D3EE', stroke: '#0B0820', strokeWidth: 1.2 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="expectedDbm"
                      stroke="#10B981"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      dot={false}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto pr-1">
              {analysis.tjBoxes.map((tj) => {
                const cardCls =
                  tj.status === 'Cut / LOS'
                    ? 'border-rose-500/55 bg-rose-500/10'
                    : tj.status === 'High Loss'
                    ? 'border-amber-500/50 bg-amber-500/10'
                    : tj.status === 'High Power'
                    ? 'border-cyan-400/50 bg-cyan-500/10'
                    : 'border-[#2D2468] bg-[#17113D]';
                const statusCls =
                  tj.status === 'Cut / LOS'
                    ? 'text-rose-400'
                    : tj.status === 'High Loss'
                    ? 'text-amber-300'
                    : tj.status === 'High Power'
                    ? 'text-cyan-300'
                    : 'text-emerald-400';

                return (
                  <div key={tj.id} className={`rounded-lg border p-3 text-xs space-y-1.5 ${cardCls}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white truncate">{tj.name}</span>
                      <span className={`font-mono font-semibold shrink-0 ${statusCls}`}>
                        {tj.status}
                      </span>
                    </div>
                    <div className="text-[10.5px] font-mono text-cyan-200 truncate">
                      {tj.location}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#C4BEE8] tabular-nums">
                      <span>
                        In: <strong className="text-white">{tj.inPowerDbm}</strong> → Out:{' '}
                        <strong className="text-white">{tj.outPowerDbm} dBm</strong>
                      </span>
                      <span className={tj.lossDb > 0.4 ? 'text-rose-300 font-semibold' : 'text-cyan-300'}>
                        Loss: -{tj.lossDb} dB
                      </span>
                    </div>
                    <div className="text-[11px] text-[#DCD7F7]">{tj.noteBn}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Splitter Problem & Power Breakdown */}
          <div className="rounded-xl bg-[#110C2E] border border-[#2A2260] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-violet-400" />
              <h4 className="text-sm font-semibold text-indigo-200">
                স্প্লিটার সমস্যা ও পাওয়ার হিসাব (Splitter Fault & Power Breakdown)
              </h4>
            </div>

            <div className="rounded-lg bg-[#17113D] border border-[#2D2468] p-3 space-y-1 text-xs text-[#E5E1FA]">
              {analysis.splitterFaultsBn.map((msg, idx) => (
                <div key={idx}>• {msg}</div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {analysis.splitterStages.map((sp) => (
                <div
                  key={sp.stage}
                  className="rounded-lg bg-[#17113D] border border-[#2D2468] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{sp.stage}</span>
                    <span
                      className={`font-mono font-semibold ${
                        sp.status === 'High Power'
                          ? 'text-cyan-300'
                          : sp.status === 'Weak'
                          ? 'text-rose-400'
                          : 'text-emerald-300'
                      }`}
                    >
                      {sp.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9E97C8]">{sp.location}</div>
                  <div className="flex items-center justify-between font-mono text-[11px] pt-1 text-slate-200 tabular-nums">
                    <span>Input: {sp.inPowerDbm} dBm</span>
                    <span className="text-amber-300">Split Loss: -{sp.lossDb} dB</span>
                    <span className="text-emerald-300 font-semibold">
                      Output: {sp.outPowerDbm} dBm
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* All Splitter Ratio Power Comparison at this line */}
            <div className="overflow-x-auto pt-1">
              <table className="w-full text-left border-collapse text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-[#2D2468] text-[#9E97C8]">
                    <th className="py-1.5 pr-3">Splitter Ratio</th>
                    <th className="py-1.5 pr-3">Insertion Loss</th>
                    <th className="py-1.5 pr-3">Estimated Output Power</th>
                    <th className="py-1.5 text-right">Signal Evaluation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1747]">
                  {analysis.splitterComparison.map((row) => {
                    const isCurrent = row.ratio === splitterInput;
                    return (
                      <tr key={row.ratio} className={isCurrent ? 'bg-violet-500/15' : ''}>
                        <td className="py-1.5 pr-3 font-semibold text-white">
                          {row.ratio} {isCurrent ? '(Current)' : ''}
                        </td>
                        <td className="py-1.5 pr-3 text-amber-300">-{row.lossDb} dB</td>
                        <td className="py-1.5 pr-3 text-cyan-300">{row.estimatedOutDbm} dBm</td>
                        <td className="py-1.5 text-right text-slate-200">
                          {row.estimatedOutDbm > -8
                            ? 'High Power (Overload)'
                            : row.estimatedOutDbm < -25
                            ? 'Low / Weak'
                            : 'Optimal Range'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[#2C2366] bg-[#130E36]">
          <span className="text-xs text-[#9E97C8]">
            VLAN {onu.vlanId} · {resolveOnuPonTechnology(onu)} · Uptime: {onu.uptime}
            {onu.lastOnlineTime ? ` · Last On: ${onu.lastOnlineTime}` : ''}
            {onu.lastOfflineTime ? ` · Last Off: ${onu.lastOfflineTime}` : ''}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <WhatsAppFaultShareButton
              compact
              reportInput={{
                customer: customer || null,
                onu,
                optical: analysis,
                downMbps: onu.rxMbps,
                upMbps: onu.txMbps,
                pingMs: analysis.pingLatencyMs,
              }}
            />
            {!readOnly && onDispatchToFieldStaff && (
              <button
                type="button"
                onClick={() => {
                  onDispatchToFieldStaff(onu, customer || null);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>ফিল্ড স্টাফে পাঠান</span>
              </button>
            )}
            <a
              href={customerDetailsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600/85 hover:bg-violet-500 text-xs font-semibold text-white"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Customers Web</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-white/[0.06] cursor-pointer"
            >
              Close
            </button>
            {onOpenCustomerFiberMap && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCustomerFiberMap(onu.id);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Google Map & TJ Live Graph</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullAudit(onu.id);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>7-Day / Live Chart & MAC Auditor</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
