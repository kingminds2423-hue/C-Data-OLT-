import React from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Gauge,
  RefreshCw,
  Server,
  Sparkles,
} from 'lucide-react';
import { CustomerProfile, OnuDevice } from '../types/olt';
import { CustomerSpeedDiagnostics } from '../utils/customerSpeedDiagnostics';
import { resolveProblemBadge } from '../utils/whatsappReport';
import { WhatsAppFaultShareButton } from './WhatsAppFaultShareButton';

interface CustomerSpeedCheckGridProps {
  diagnostics: CustomerSpeedDiagnostics;
  customer: CustomerProfile | null;
  onu: OnuDevice | null;
  onReCheck?: () => void;
  onOpenVisualGraph?: () => void;
  showHeader?: boolean;
  showWhatsAppButton?: boolean;
}

const healthBadgeClass = (health: 'Healthy' | 'Warning' | 'Critical' | 'Unlinked') => {
  if (health === 'Healthy') {
    return 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35';
  }
  if (health === 'Warning' || health === 'Unlinked') {
    return 'bg-amber-500/20 text-amber-300 border border-amber-400/35';
  }
  return 'bg-rose-500/20 text-rose-300 border border-rose-400/35';
};

export const CustomerSpeedCheckGrid: React.FC<CustomerSpeedCheckGridProps> = ({
  diagnostics,
  customer,
  onu,
  onReCheck,
  onOpenVisualGraph,
  showHeader = true,
  showWhatsAppButton = true,
}) => {
  const { olt, billing, totally, optical } = diagnostics;

  return (
    <div className="rounded-xl bg-[#181242] border border-cyan-500/35 p-3.5 sm:p-4 space-y-3">
      {showHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#251E58]">
          <div className="flex flex-wrap items-center gap-2">
            <Gauge className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-xs sm:text-[13.5px] font-semibold text-white">
              Customer Speed Check System (OLT &amp; BILLING আলাদা আলাদা + Totally)
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10.5px] font-semibold ${healthBadgeClass(
                totally.overallHealth
              )}`}
            >
              {totally.verdictLabel}
            </span>
          </div>

          {(onReCheck || onOpenVisualGraph) && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {onReCheck && (
                <button
                  type="button"
                  onClick={onReCheck}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Re-Check Speed</span>
                </button>
              )}
              {onOpenVisualGraph && (
                <button
                  type="button"
                  onClick={onOpenVisualGraph}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Full Visual Speed Graph</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3 Separated Columns: OLT SIDE | BILLING SIDE | TOTALLY SUMMARY */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
        {/* Card 1: OLT SIDE (Separated) */}
        <div className="rounded-xl bg-[#110C2E] border border-cyan-500/40 p-3.5 space-y-2.5 flex flex-col justify-between">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-[#251E58] pb-2">
              <span className="font-semibold text-cyan-300 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 shrink-0" />
                <span>OLT SPEED CHECK (অপটিক্যাল আলাদা)</span>
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${healthBadgeClass(olt.health)}`}>
                {olt.statusLabel}
              </span>
            </div>

            {/* Totally (OLT) */}
            <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-2">
              <div className="text-[10px] text-[#9E97C8]">Totally (OLT সারসংক্ষেপ)</div>
              <div className="font-mono font-semibold text-white text-[11.5px] mt-0.5 tabular-nums">
                {olt.totallySummary}
              </div>
            </div>

            {/* Download, Upload, Ping, Power (OLT) */}
            <div className="grid grid-cols-2 gap-2 font-mono">
              <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Download (OLT)</div>
                <div className="text-cyan-300 font-bold text-xs tabular-nums mt-0.5">
                  ↓ {olt.maxDownMbps.toFixed(1)} Mbps
                </div>
                <div className="text-[10px] text-[#9E97C8] tabular-nums">
                  Live: {olt.liveDownMbps.toFixed(1)} Mbps
                </div>
              </div>

              <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Upload (OLT)</div>
                <div className="text-violet-300 font-bold text-xs tabular-nums mt-0.5">
                  ↑ {olt.maxUpMbps.toFixed(1)} Mbps
                </div>
                <div className="text-[10px] text-[#9E97C8] tabular-nums">
                  Live: {olt.liveUpMbps.toFixed(1)} Mbps
                </div>
              </div>

              <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Ping (OLT / PON)</div>
                <div
                  className={`font-bold text-xs tabular-nums mt-0.5 ${
                    olt.pingMs === null
                      ? 'text-rose-400'
                      : olt.pingMs > 20
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {olt.pingMs !== null ? `${olt.pingMs} ms` : 'TIMEOUT'}
                </div>
                <div className="text-[10px] text-[#9E97C8] tabular-nums">
                  CRC {olt.crcErrors} · Loss {olt.packetLossPct}%
                </div>
              </div>

              <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Power (Optical)</div>
                <div
                  className={`font-bold text-xs tabular-nums mt-0.5 ${
                    olt.rxPowerDbm === null || olt.rxPowerDbm < -25
                      ? 'text-rose-400'
                      : 'text-emerald-300'
                  }`}
                >
                  {olt.rxPowerDbm !== null ? `${olt.rxPowerDbm.toFixed(2)} dBm` : 'LOS'}
                </div>
                <div className="text-[10px] text-[#9E97C8] tabular-nums truncate">
                  Tx: {olt.txPowerDbm !== null ? `${olt.txPowerDbm.toFixed(1)}` : '--'} · OLT:{' '}
                  {olt.oltRxPowerDbm !== null ? `${olt.oltRxPowerDbm}` : '--'}
                </div>
              </div>
            </div>
          </div>

          {/* Problem (OLT) */}
          <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-2 text-[11px]">
            <div className="text-[10px] font-semibold text-cyan-300 mb-0.5">
              OLT Problem (অপটিক্যাল সমস্যা):
            </div>
            {olt.problems.length === 0 ? (
              <div className="text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>কোনো OLT/Optical সমস্যা নেই</span>
              </div>
            ) : (
              <ul className="space-y-0.5 text-amber-200 list-disc pl-4">
                {olt.problems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Card 2: BILLING SIDE (Separated) */}
        <div className="rounded-xl bg-[#110C2E] border border-violet-500/40 p-3.5 space-y-2.5 flex flex-col justify-between">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-[#251E58] pb-2">
              <span className="font-semibold text-violet-300 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                <span>BILLING SPEED CHECK (বিলিং আলাদা)</span>
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${healthBadgeClass(billing.health)}`}>
                {billing.portalStatusLabel} · {billing.connectionLabel}
              </span>
            </div>

            {/* Totally (Billing) */}
            <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-2">
              <div className="text-[10px] text-[#9E97C8]">Totally (Billing সারসংক্ষেপ)</div>
              <div className="font-mono font-semibold text-white text-[11.5px] mt-0.5 tabular-nums truncate" title={billing.totallySummary}>
                {billing.totallySummary}
              </div>
            </div>

            {/* Download, Upload, Ping, Power (Billing) */}
            <div className="grid grid-cols-2 gap-2 font-mono">
              <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Download (Billing)</div>
                <div className="text-violet-300 font-bold text-xs tabular-nums mt-0.5">
                  ↓ {billing.downloadLimitMbps.toFixed(1)} Mbps
                </div>
                <div className="text-[10px] text-[#9E97C8] font-sans truncate">
                  {customer?.packageName || 'No Package'}
                </div>
              </div>

              <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Upload (Billing)</div>
                <div className="text-sky-300 font-bold text-xs tabular-nums mt-0.5">
                  ↑ {billing.uploadLimitMbps.toFixed(1)} Mbps
                </div>
                <div className="text-[10px] text-[#9E97C8] truncate">
                  {billing.nasServer || 'NAS Auto'}
                </div>
              </div>

              <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Ping (PPPoE / NAS)</div>
                <div
                  className={`font-bold text-xs tabular-nums mt-0.5 ${
                    billing.pingMs === null ? 'text-rose-400' : 'text-emerald-300'
                  }`}
                >
                  {billing.pingMs !== null ? `${billing.pingMs} ms` : 'TIMEOUT'}
                </div>
                <div className="text-[10px] text-[#9E97C8] truncate">
                  IP: {billing.sessionIp || '--'}
                </div>
              </div>

              <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Power (Bill &amp; Account)</div>
                <div
                  className={`font-bold text-xs tabular-nums mt-0.5 ${
                    billing.health === 'Critical'
                      ? 'text-rose-400'
                      : billing.health === 'Warning'
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                  }`}
                >
                  ৳{billing.monthlyFeeBdt} · {billing.portalStatusLabel}
                </div>
                <div className="text-[10px] text-[#9E97C8] tabular-nums truncate">
                  {billing.balanceBdt !== undefined ? `Bal ৳${billing.balanceBdt}` : ''}
                  {billing.balanceBdt !== undefined && billing.expiryDate ? ' · ' : ''}
                  {billing.expiryDate ? `Exp ${billing.expiryDate}` : ''}
                  {billing.balanceBdt === undefined && !billing.expiryDate ? 'Portal Synced' : ''}
                </div>
              </div>
            </div>
          </div>

          {/* Problem (Billing) */}
          <div className="rounded-lg bg-[#16103D] border border-[#2A2166] px-2.5 py-2 text-[11px]">
            <div className="text-[10px] font-semibold text-violet-300 mb-0.5">
              Billing Problem (বিলিং সমস্যা):
            </div>
            {billing.problems.length === 0 ? (
              <div className="text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>কোনো বিলিং / PPPoE সমস্যা নেই</span>
              </div>
            ) : (
              <ul className="space-y-0.5 text-amber-200 list-disc pl-4">
                {billing.problems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Card 3: TOTALLY SUMMARY (Combined OLT + Billing: Totally, Download, Upload, Ping, Power, Problem) */}
        <div className="rounded-xl bg-gradient-to-br from-[#16103D] to-[#0F1B3D] border border-emerald-400/40 p-3.5 space-y-2.5 flex flex-col justify-between">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-[#251E58] pb-2">
              <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>TOTALLY (সর্বমোট ফলাফল)</span>
              </span>
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${healthBadgeClass(totally.overallHealth)}`}>
                {totally.overallHealth}
              </span>
            </div>

            {/* Combined Totally Summary */}
            <div className="rounded-lg bg-[#110C2E]/90 border border-[#2A2166] px-2.5 py-2">
              <div className="text-[10px] text-[#9E97C8]">Totally (OLT + Billing একত্রে)</div>
              <div className="font-semibold text-white text-[11.5px] mt-0.5">
                {totally.verdictLabel}
              </div>
            </div>

            {/* Combined Download, Upload, Ping, Power */}
            <div className="grid grid-cols-2 gap-2 font-mono">
              <div className="rounded-lg bg-[#110C2E]/90 border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Download (Total)</div>
                <div className="text-emerald-300 font-bold text-xs tabular-nums mt-0.5">
                  ↓ {totally.effectiveDownMbps.toFixed(1)} Mbps
                </div>
              </div>

              <div className="rounded-lg bg-[#110C2E]/90 border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Upload (Total)</div>
                <div className="text-cyan-300 font-bold text-xs tabular-nums mt-0.5">
                  ↑ {totally.effectiveUpMbps.toFixed(1)} Mbps
                </div>
              </div>

              <div className="rounded-lg bg-[#110C2E]/90 border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Ping (End-to-End)</div>
                <div
                  className={`font-bold text-xs tabular-nums mt-0.5 ${
                    totally.effectivePingMs === null
                      ? 'text-rose-400'
                      : totally.effectivePingMs > 25
                      ? 'text-amber-300'
                      : 'text-white'
                  }`}
                >
                  {totally.effectivePingMs !== null ? `${totally.effectivePingMs} ms` : 'TIMEOUT'}
                </div>
              </div>

              <div className="rounded-lg bg-[#110C2E]/90 border border-[#2A2166] px-2.5 py-1.5">
                <div className="text-[10px] text-[#9E97C8] font-sans">Power (Rx | Bill)</div>
                <div
                  className={`font-bold text-[11px] tabular-nums mt-0.5 truncate ${
                    olt.rxPowerDbm === null || olt.rxPowerDbm < -25
                      ? 'text-rose-400'
                      : 'text-emerald-300'
                  }`}
                  title={totally.powerSummary}
                >
                  {totally.powerSummary}
                </div>
              </div>
            </div>
          </div>

          {/* Combined Problem + WhatsApp Share */}
          <div className="rounded-lg bg-[#110C2E]/95 border border-[#2A2166] px-2.5 py-2 text-[11px] leading-snug space-y-2">
            <div className="text-[10px] font-semibold text-amber-300 flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>Combined Problem (সমস্যা সহ বিস্তারিত):</span>
            </div>
            {totally.combinedProblems.length === 0 ? (
              <div className="text-emerald-300 flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>কোনো সমস্যা নেই — লাইন ও বিলিং ১০০% সচল।</span>
              </div>
            ) : (
              <ul className="space-y-1 text-amber-200">
                {totally.combinedProblems.map((item, idx) => {
                  const badge = resolveProblemBadge(item.text);
                  return (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span className="shrink-0 leading-snug" aria-hidden="true">
                        {badge.logo}
                      </span>
                      <span>
                        <span
                          className={`font-mono text-[10px] font-semibold mr-1 ${
                            item.source === 'OLT' ? 'text-cyan-300' : 'text-violet-300'
                          }`}
                        >
                          [{item.source}]
                        </span>
                        <span className="font-semibold text-white mr-1">
                          {badge.tagBn}:
                        </span>
                        {item.text}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            {showWhatsAppButton && (
              <div className="pt-1 border-t border-white/10">
                <WhatsAppFaultShareButton
                  compact
                  reportInput={{
                    customer,
                    onu,
                    optical,
                    problemNotes: totally.problemTextList,
                    downMbps: totally.effectiveDownMbps,
                    upMbps: totally.effectiveUpMbps,
                    pingMs: totally.effectivePingMs,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
