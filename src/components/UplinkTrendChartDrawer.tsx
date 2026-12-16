import React from 'react';
import { TrendingUp, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export type UplinkChartMetricTab = 'bandwidth' | 'optical' | 'ping';

export interface UplinkTrendPoint {
  time: string;
  timestampMs: number;
  downloadMbps: number;
  uploadMbps: number;
  totalMbps: number;
  rxPowerDbm: number | null;
  txPowerDbm: number | null;
  pingMs: number | null;
}

interface UplinkTrendChartDrawerProps {
  title: string;
  sampleCount: number;
  peakMbps: number;
  avgMbps: number;
  chartTab: UplinkChartMetricTab;
  onChangeChartTab: (tab: UplinkChartMetricTab) => void;
  onClose: () => void;
  trendSeries15m: UplinkTrendPoint[];
}

export const UplinkTrendChartDrawer: React.FC<UplinkTrendChartDrawerProps> = ({
  title,
  sampleCount,
  peakMbps,
  avgMbps,
  chartTab,
  onChangeChartTab,
  onClose,
  trendSeries15m,
}) => {
  return (
    <div className="rounded-lg bg-[#090C24] border border-cyan-500/40 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <TrendingUp className="w-3.5 h-3.5 text-cyan-300" />
          <span className="font-semibold text-white">{title}</span>
          <span className="text-[11px] text-[#9E97C8]">
            · Auto-Syncing Graph ({sampleCount} samples)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
          <div className="flex items-center gap-1 p-0.5 bg-[#12163D] rounded-md border border-[#262E66]">
            {(
              [
                { id: 'bandwidth', label: 'DL / UL / Total' },
                { id: 'optical', label: 'Power (dBm)' },
                { id: 'ping', label: 'Ping (ms)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeChartTab(tab.id)}
                className={`px-2 py-0.5 rounded text-[10.5px] cursor-pointer transition-colors ${
                  chartTab === tab.id
                    ? 'bg-cyan-600 text-white font-semibold'
                    : 'text-[#9E97C8] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-cyan-200">Peak {peakMbps}M</span>
          <span className="text-[#9E97C8]">Avg {avgMbps}M</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trend graph"
            className="p-1 rounded hover:bg-[#1E265C] text-[#9E97C8] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="h-[160px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chartTab === 'bandwidth' ? (
            <AreaChart
              data={trendSeries15m}
              margin={{ top: 6, right: 10, left: -12, bottom: 0 }}
            >
              <defs>
                <linearGradient id="uplinkBarTotGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#22D3EE" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#22D3EE" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="uplinkBarDlGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#34D399" stopOpacity={0.36} />
                  <stop offset="95%" stopColor="#34D399" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="uplinkBarUlGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#FBBF24" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#FBBF24" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E2556" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fill: '#8B83B8', fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: '#252D63' }}
                minTickGap={28}
              />
              <YAxis
                tick={{ fill: '#8B83B8', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `${v}M`}
                width={46}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0E1233',
                  border: '1px solid #35418C',
                  borderRadius: '8px',
                  fontSize: '11px',
                  color: '#E2E8F0',
                }}
                formatter={(value, name) => [
                  `${Number(value ?? 0).toFixed(1)} Mbps`,
                  name === 'totalMbps'
                    ? 'Total BW'
                    : name === 'downloadMbps'
                    ? 'Download (RX)'
                    : 'Upload (TX)',
                ]}
              />
              <Area
                type="monotone"
                dataKey="totalMbps"
                name="totalMbps"
                stroke="#22D3EE"
                strokeWidth={1.6}
                strokeDasharray="4 2"
                fill="url(#uplinkBarTotGrad)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="downloadMbps"
                name="downloadMbps"
                stroke="#34D399"
                strokeWidth={2}
                fill="url(#uplinkBarDlGrad)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="uploadMbps"
                name="uploadMbps"
                stroke="#FBBF24"
                strokeWidth={1.8}
                fill="url(#uplinkBarUlGrad)"
                isAnimationActive={false}
              />
            </AreaChart>
          ) : chartTab === 'optical' ? (
            <AreaChart
              data={trendSeries15m}
              margin={{ top: 6, right: 10, left: -10, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1E2556" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fill: '#8B83B8', fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: '#252D63' }}
                minTickGap={28}
              />
              <YAxis
                tick={{ fill: '#8B83B8', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                domain={['auto', 'auto']}
                tickFormatter={(v: number) => `${v}dBm`}
                width={52}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0E1233',
                  border: '1px solid #35418C',
                  borderRadius: '8px',
                  fontSize: '11px',
                  color: '#E2E8F0',
                }}
                formatter={(value, name) => [
                  value !== null && value !== undefined ? `${Number(value).toFixed(2)} dBm` : '--',
                  name === 'rxPowerDbm' ? 'SFP RX Power' : 'SFP TX Power',
                ]}
              />
              <Area
                type="monotone"
                dataKey="txPowerDbm"
                name="txPowerDbm"
                stroke="#34D399"
                strokeWidth={1.8}
                fill="transparent"
                connectNulls
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="rxPowerDbm"
                name="rxPowerDbm"
                stroke="#22D3EE"
                strokeWidth={2}
                fill="#22D3EE"
                fillOpacity={0.14}
                connectNulls
                isAnimationActive={false}
              />
            </AreaChart>
          ) : (
            <AreaChart
              data={trendSeries15m}
              margin={{ top: 6, right: 10, left: -12, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1E2556" vertical={false} />
              <XAxis
                dataKey="time"
                tick={{ fill: '#8B83B8', fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: '#252D63' }}
                minTickGap={28}
              />
              <YAxis
                tick={{ fill: '#8B83B8', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `${v}ms`}
                width={48}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0E1233',
                  border: '1px solid #35418C',
                  borderRadius: '8px',
                  fontSize: '11px',
                  color: '#E2E8F0',
                }}
                formatter={(value) => [
                  value !== null && value !== undefined ? `${Number(value).toFixed(1)} ms` : 'Unreachable',
                  'Ping RTT',
                ]}
              />
              <Area
                type="monotone"
                dataKey="pingMs"
                name="pingMs"
                stroke="#A78BFA"
                strokeWidth={2}
                fill="#A78BFA"
                fillOpacity={0.16}
                connectNulls
                isAnimationActive={false}
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
};
