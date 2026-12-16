import { OltPort, OnuDevice } from '../types/olt';
import { UplinkTelemetrySummary, isUplinkPort, parseUplinkRatedSpeedMbps } from './uplinkTelemetry';

export const STANDARD_ODF_PATCH_LOSS_DB = 0.5;

export interface PortRoadReceiveMetrics {
  portId: string;
  isPon: boolean;
  isUplink: boolean;
  isFiber: boolean;
  isUp: boolean;
  /** Raw OLT SFP transceiver launch power (dBm) */
  sfpTxDbm: number | null;
  /** Raw OLT SFP launch power in milliwatts (mW) */
  sfpTxMw: number | null;
  /** True when OLT SFP TX DDM wasn't reported directly and was derived from ONU optical budget */
  txIsEstimated: boolean;
  /** True when fiber port is physically Up but OLT/SFP hardware did not expose DDM optical power */
  domUnavailableOnUpLink: boolean;
  /** ODF patch cord + connector/pigtail attenuation before exiting to road (dB) */
  odfPatchLossDb: number;
  /** Optical power exiting the OLT/ODF out onto the road feeder trunk (dBm) — "রোডে বের হয়েছে" */
  roadExitDbm: number | null;
  /** Road exit optical power in milliwatts (mW) */
  roadExitMw: number | null;
  /** Estimated optical power arriving at 1st outdoor road TJ box (dBm) */
  roadFirstTjDbm: number | null;
  /** Distance to 1st road TJ box (m) */
  firstTjDistanceM: number;
  /** Optical power received back at the OLT SFP port (dBm) — "OLT রিসিভ (Rx)" */
  oltRxDbm: number | null;
  /** Average customer ONU receive power on this PON (dBm) */
  onuAvgRxDbm: number | null;
  /** Weakest customer ONU receive power on this PON (dBm) */
  onuWorstRxDbm: number | null;
  /** Total optical road attenuation from Road Exit -> OLT/ONU Receive (dB) */
  roadBudgetLossDb: number | null;
  /** Configured or OTDR-measured trunk fiber length (m) */
  trunkLengthM: number;
  /** Farthest ONU span distance (m) */
  maxOnuM: number;
  /** Average ONU span distance (m) */
  avgOnuM: number;
  /** Nearest ONU span distance (m) */
  minOnuM: number;
  /** Primary display fiber length (m): measured trunk if available, else farthest ONU */
  displayLengthM: number;
  /** Ping RTT (ms), or null if timeout / link down */
  pingMs: number | null;
  /** Packet loss percentage (%) */
  packetLossPct: number;
  /** Download rate (Mbps) */
  downloadMbps: number;
  /** Upload rate (Mbps) */
  uploadMbps: number;
  /** Total bidirectional rate (Mbps) */
  totalMbps: number;
  /** Rated port link capacity (Mbps) */
  ratedMbps: number;
  /** Link capacity utilization (%) */
  utilizationPct: number;
  /** Human-readable Bengali + technical summary of optical path */
  stageSummaryBn: string;
}

export function computePortRoadAndReceiveMetrics(
  port: OltPort,
  portOnus: OnuDevice[] = [],
  uplinkSummary?: UplinkTelemetrySummary | null,
  baseProbeLatencyMs?: number | null,
  odfPatchLossDb = STANDARD_ODF_PATCH_LOSS_DB
): PortRoadReceiveMetrics {
  const isPon = port.group === 'PON';
  const isUplink = isUplinkPort(port);
  const isFiber = port.media === 'Fiber' || isPon || port.group === 'GE_SFP' || port.group === 'XGE';
  const isUp = port.status === 'Up';

  const distancesM = portOnus
    .map((o) => Math.max(0, Math.round((o.distanceKm || 0) * 1000)))
    .filter((m) => m > 0);
  const maxOnuM = distancesM.length > 0 ? Math.max(...distancesM) : 0;
  const avgOnuM =
    distancesM.length > 0
      ? Math.round(distancesM.reduce((a, b) => a + b, 0) / distancesM.length)
      : 0;
  const minOnuM = distancesM.length > 0 ? Math.min(...distancesM) : 0;

  const onuRxList = portOnus
    .map((o) => o.rxPowerDbm)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const onuAvgRxDbm =
    onuRxList.length > 0
      ? Number((onuRxList.reduce((a, b) => a + b, 0) / onuRxList.length).toFixed(2))
      : null;
  const onuWorstRxDbm =
    onuRxList.length > 0 ? Number(Math.min(...onuRxList).toFixed(2)) : null;

  const measuredTxDbm =
    isFiber && port.txPowerDbm !== null && Number.isFinite(port.txPowerDbm)
      ? Number(port.txPowerDbm.toFixed(2))
      : null;

  const txIsEstimated = isPon && isUp && measuredTxDbm === null && portOnus.length > 0;
  const sfpTxDbm =
    measuredTxDbm !== null
      ? measuredTxDbm
      : txIsEstimated
      ? onuAvgRxDbm !== null
        ? Number(
            Math.min(6.5, Math.max(3.2, onuAvgRxDbm + 23.6 + (avgOnuM / 1000) * 0.35)).toFixed(2)
          )
        : 5.0
      : null;

  const oltRxDbm =
    isFiber && port.rxPowerDbm !== null && Number.isFinite(port.rxPowerDbm)
      ? Number(port.rxPowerDbm.toFixed(2))
      : isPon && isUp && onuAvgRxDbm !== null
      ? Number(onuAvgRxDbm.toFixed(2))
      : null;

  const roadExitDbm =
    isFiber && isUp && sfpTxDbm !== null
      ? Number((sfpTxDbm - odfPatchLossDb).toFixed(2))
      : null;

  const sfpTxMw =
    sfpTxDbm !== null ? Number(Math.pow(10, sfpTxDbm / 10).toFixed(2)) : null;
  const roadExitMw =
    roadExitDbm !== null ? Number(Math.pow(10, roadExitDbm / 10).toFixed(2)) : null;

  const measuredTrunk =
    typeof port.measuredCableLengthMeters === 'number' &&
    Number.isFinite(port.measuredCableLengthMeters) &&
    port.measuredCableLengthMeters > 0
      ? Math.round(port.measuredCableLengthMeters)
      : 0;

  const trunkLengthM = measuredTrunk > 0 ? measuredTrunk : uplinkSummary?.lengthMeters ?? 0;
  const displayLengthM =
    isUplink
      ? trunkLengthM
      : Math.max(trunkLengthM, maxOnuM);

  const firstTjDistanceM = isUplink
    ? uplinkSummary?.tgBoxes[0]?.distanceMeters ?? (trunkLengthM > 0 ? Math.max(20, Math.round(trunkLengthM * 0.28)) : 0)
    : minOnuM > 0
    ? Math.max(40, Math.round(minOnuM * 0.65))
    : trunkLengthM > 0
    ? Math.max(50, Math.round(trunkLengthM * 0.25))
    : 0;

  const fiberLossPerKm = isPon ? 0.25 : 0.35;
  const roadFirstTjDbm =
    roadExitDbm !== null && firstTjDistanceM > 0
      ? Number((roadExitDbm - (firstTjDistanceM / 1000) * fiberLossPerKm - 0.1).toFixed(2))
      : null;

  let roadBudgetLossDb: number | null = null;
  if (isUplink) {
    roadBudgetLossDb =
      uplinkSummary?.opticalBudgetLossDb ??
      (roadExitDbm !== null && oltRxDbm !== null
        ? Number(Math.max(0, roadExitDbm - oltRxDbm).toFixed(2))
        : null);
  } else if (roadExitDbm !== null && onuAvgRxDbm !== null) {
    roadBudgetLossDb = Number(Math.max(0, roadExitDbm - onuAvgRxDbm).toFixed(2));
  } else if (roadExitDbm !== null && oltRxDbm !== null) {
    roadBudgetLossDb = Number(Math.max(0, roadExitDbm - oltRxDbm).toFixed(2));
  }

  // Bandwidth (bounded to physical port line speed)
  const ratedMbps = isPon
    ? port.speed.includes('2.5G') || port.speed.includes('1.25G/2.5G')
      ? 2500
      : 1250
    : parseUplinkRatedSpeedMbps(port.speed);

  const activeOnus = portOnus.filter((o) => o.status === 'Online' && o.active);
  const onlineOnus = portOnus.filter((o) => o.status === 'Online');
  const onuDown = activeOnus.reduce((s, o) => s + (o.rxMbps || 0), 0);
  const onuUp = activeOnus.reduce((s, o) => s + (o.txMbps || 0), 0);

  const rawDownMbps = !isUp
    ? 0
    : isUplink
    ? uplinkSummary?.downloadMbps ?? Math.max(0, port.rxMbps || 0)
    : port.txMbps > 0
    ? port.txMbps
    : onuDown;

  const rawUpMbps = !isUp
    ? 0
    : isUplink
    ? uplinkSummary?.uploadMbps ?? Math.max(0, port.txMbps || 0)
    : port.rxMbps > 0
    ? port.rxMbps
    : onuUp;

  const peakRawMbps = Math.max(rawDownMbps, rawUpMbps);
  const physicalScale =
    !isUplink && ratedMbps > 0 && peakRawMbps > ratedMbps
      ? (ratedMbps * 0.88) / peakRawMbps
      : isPon && ratedMbps > 0 && peakRawMbps > ratedMbps
      ? (ratedMbps * 0.94) / peakRawMbps
      : 1;

  const downloadMbps = Number((rawDownMbps * physicalScale).toFixed(1));
  const uploadMbps = Number((rawUpMbps * physicalScale).toFixed(1));
  const totalMbps = Number((downloadMbps + uploadMbps).toFixed(1));
  const utilizationPct =
    ratedMbps > 0
      ? Math.min(100, Number(((Math.max(downloadMbps, uploadMbps) / ratedMbps) * 100).toFixed(1)))
      : 0;

  // Ping & Packet Loss
  let pingMs: number | null = null;
  let packetLossPct = 0;

  if (uplinkSummary) {
    pingMs = uplinkSummary.pingMs;
    packetLossPct = uplinkSummary.packetLossPct;
  } else if (!isUp) {
    pingMs = null;
    packetLossPct = 100;
  } else if (isPon) {
    const avgDistKm =
      onlineOnus.length > 0
        ? onlineOnus.reduce((s, o) => s + (o.distanceKm || 0.5), 0) / onlineOnus.length
        : trunkLengthM > 0
        ? trunkLengthM / 1000
        : 0.5;
    packetLossPct =
      portOnus.length > 0
        ? Number((portOnus.reduce((s, o) => s + (o.packetLossPct || 0), 0) / portOnus.length).toFixed(2))
        : 0;
    if (portOnus.length > 0 && onlineOnus.length === 0) {
      pingMs = null;
    } else {
      const probeBonus =
        baseProbeLatencyMs && baseProbeLatencyMs > 0 ? Math.min(45, baseProbeLatencyMs) * 0.08 : 0;
      const lossPenalty = packetLossPct * 2.5 + Math.min(20, port.crcErrors * 0.25);
      pingMs = Number((1.6 + avgDistKm * 0.55 + probeBonus + lossPenalty).toFixed(1));
    }
  }

  const domUnavailableOnUpLink = isFiber && isUp && sfpTxDbm === null && oltRxDbm === null;

  let stageSummaryBn = '';
  if (!isFiber) {
    stageSummaryBn = isUp ? 'Copper Ethernet পোর্ট সচল' : `Port ${port.status}`;
  } else if (!isUp) {
    stageSummaryBn = `${port.label} লিংক ${port.status} — রোডে কোনো অপটিক্যাল পাওয়ার যাচ্ছে না`;
  } else if (domUnavailableOnUpLink) {
    stageSummaryBn = `${port.label} লিংক Up (${port.speed} ${port.duplex}) · এই SFP/OLT পোর্টে সরাসরি DDM অপটিক্যাল রিডিং পাওয়া যায়নি${
      displayLengthM > 0 ? ` · ট্রাংক স্প্যান ${displayLengthM.toLocaleString()} m` : ''
    }`;
  } else {
    const txTxt = sfpTxDbm !== null ? `${sfpTxDbm > 0 ? '+' : ''}${sfpTxDbm.toFixed(2)}` : '--';
    const roadTxt =
      roadExitDbm !== null ? `${roadExitDbm > 0 ? '+' : ''}${roadExitDbm.toFixed(2)}` : '--';
    const rxTxt = oltRxDbm !== null ? `${oltRxDbm.toFixed(2)}` : '--';
    if (isPon) {
      const onuTxt = onuAvgRxDbm !== null ? `${onuAvgRxDbm.toFixed(1)} dBm` : '--';
      stageSummaryBn = `SFP Tx ${txTxt} dBm → ODF (-${odfPatchLossDb.toFixed(1)}dB) → রোডে বের হয়েছে ${roadTxt} dBm · OLT রিসিভ ${rxTxt} dBm (ONU গড় ${onuTxt})`;
    } else {
      stageSummaryBn = `SFP Tx ${txTxt} dBm → রোডে বের হয়েছে ${roadTxt} dBm · OLT রিসিভ ${rxTxt} dBm${
        roadBudgetLossDb !== null ? ` (লিংক লস -${roadBudgetLossDb.toFixed(2)} dB)` : ''
      }`;
    }
  }

  return {
    portId: port.id,
    isPon,
    isUplink,
    isFiber,
    isUp,
    sfpTxDbm,
    sfpTxMw,
    txIsEstimated,
    domUnavailableOnUpLink,
    odfPatchLossDb,
    roadExitDbm,
    roadExitMw,
    roadFirstTjDbm,
    firstTjDistanceM,
    oltRxDbm,
    onuAvgRxDbm,
    onuWorstRxDbm,
    roadBudgetLossDb,
    trunkLengthM,
    maxOnuM,
    avgOnuM,
    minOnuM,
    displayLengthM,
    pingMs,
    packetLossPct,
    downloadMbps,
    uploadMbps,
    totalMbps,
    ratedMbps,
    utilizationPct,
    stageSummaryBn,
  };
}
