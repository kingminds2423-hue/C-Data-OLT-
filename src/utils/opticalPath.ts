import { OltPort, OnuDevice } from '../types/olt';

export interface TjBoxTelemetry {
  id: string;
  name: string;
  location: string;
  distanceMeters: number;
  inPowerDbm: number;
  outPowerDbm: number;
  lossDb: number;
  splitterApplied?: string;
  status: 'OK' | 'High Loss' | 'High Power' | 'Cut / LOS';
  noteBn: string;
}

export interface SplitterStageTelemetry {
  stage: string;
  ratio: string;
  location: string;
  inPowerDbm: number;
  lossDb: number;
  outPowerDbm: number;
  status: 'Optimal' | 'High Power' | 'Weak';
}

export interface OpticalGraphPoint {
  step: number;
  label: string;
  distanceMeters: number;
  powerDbm: number;
  expectedDbm: number;
  hopLossDb: number;
  stageType: 'OLT' | 'TJ' | 'SPLITTER' | 'ONU';
  splitterNote?: string;
}

export interface LineOpticalAnalysis {
  oltTxDbm: number;
  onuRxDbm: number | null;
  onuTxDbm: number | null;
  oltRxDbm: number | null;
  cableLengthMeters: number;
  cableLengthKm: number;
  rxMbps: number;
  txMbps: number;
  effectiveTjCount: number;
  effectiveSplitterRatio: string;
  pingLatencyMs: number | null;
  pingStatus: 'Reachable' | 'High Latency' | 'Packet Loss' | 'Unreachable (Timeout)';
  splitterStages: SplitterStageTelemetry[];
  splitterComparison: Array<{ ratio: string; lossDb: number; estimatedOutDbm: number }>;
  splitterFaultsBn: string[];
  tjBoxes: TjBoxTelemetry[];
  opticalGraphPoints: OpticalGraphPoint[];
  faultFindingsBn: string[];
  highPowerAlertsBn: string[];
  overallHealth: 'Optimal' | 'Warning' | 'Critical';
}

export const SPLITTER_LOSS_DB: Record<string, number> = {
  None: 0,
  '1:2': 3.5,
  '1:4': 7.2,
  '1:8': 10.5,
  '1:16': 13.8,
  '1:32': 17.2,
  '1:64': 20.5,
};

export interface OpticalPathOverrides {
  tjCount?: number;
  splitterRatio?: string;
  oltTxDbm?: number;
  distanceMeters?: number;
  actualRxDbm?: number | null;
}

export function analyzeLineOpticalPath(
  onu: OnuDevice,
  ponPort?: OltPort | null,
  overrides?: OpticalPathOverrides
): LineOpticalAnalysis {
  const oltTxDbm = overrides?.oltTxDbm ?? ponPort?.txPowerDbm ?? 5.0;
  const cableLengthMeters = Math.max(
    50,
    Math.round(overrides?.distanceMeters ?? onu.distanceKm * 1000)
  );
  const splitterRatio = overrides?.splitterRatio || onu.splitterRatio || '1:8';
  const splitterLoss = SPLITTER_LOSS_DB[splitterRatio] ?? 10.5;
  const tjCount = Math.max(1, Math.min(24, Math.round(overrides?.tjCount ?? (onu.tjCount || 2))));

  // Fiber attenuation at 1490nm (~0.25 dB/km) + 2 connectors (~0.6 dB)
  const totalFiberAttenuation = +((cableLengthMeters / 1000) * 0.25).toFixed(2);
  const connectorLoss = 0.6;
  const standardSpliceLoss = +(tjCount * 0.1).toFixed(2);
  const expectedRx = +(
    oltTxDbm -
    totalFiberAttenuation -
    splitterLoss -
    standardSpliceLoss -
    connectorLoss
  ).toFixed(2);

  const actualRx = overrides?.actualRxDbm !== undefined ? overrides.actualRxDbm : onu.rxPowerDbm;
  const extraLoss =
    actualRx !== null ? +Math.max(0, expectedRx - actualRx).toFixed(2) : 14.5;

  // Determine single vs cascaded splitter stages according to chosen Splitter Ratio
  const splitterDistMeters = Math.round(cableLengthMeters * 0.55);
  const feederFiberLossToSplitter = +((splitterDistMeters / 1000) * 0.25).toFixed(2);
  const splitterStages: SplitterStageTelemetry[] = [];
  const cleanArea = (onu.location || onu.ponPortId).split('(')[0].trim();

  if (splitterRatio === '1:16' || splitterRatio === '1:32' || splitterRatio === '1:64') {
    const primaryRatio =
      splitterRatio === '1:64' ? '1:8' : splitterRatio === '1:32' ? '1:4' : '1:2';
    const subRatio = '1:8';
    const pLoss = SPLITTER_LOSS_DB[primaryRatio];
    const sLoss = SPLITTER_LOSS_DB[subRatio];
    const pIn = +(oltTxDbm - 0.4).toFixed(2);
    const pOut = +(pIn - pLoss).toFixed(2);
    const sIn = +(pOut - feederFiberLossToSplitter).toFixed(2);
    const sOut = +(sIn - sLoss).toFixed(2);

    splitterStages.push(
      {
        stage: `Primary Splitter (${primaryRatio})`,
        ratio: primaryRatio,
        location: `${onu.ponPortId} Main Junction (${Math.round(cableLengthMeters * 0.28)}m)`,
        inPowerDbm: pIn,
        lossDb: pLoss,
        outPowerDbm: pOut,
        status: pOut > -8 ? 'High Power' : 'Optimal',
      },
      {
        stage: `Sub Splitter (${subRatio})`,
        ratio: subRatio,
        location: `${cleanArea} Sector (${splitterDistMeters}m)`,
        inPowerDbm: sIn,
        lossDb: sLoss,
        outPowerDbm: sOut,
        status: sOut > -8 ? 'High Power' : sOut < -25 ? 'Weak' : 'Optimal',
      }
    );
  } else {
    const splitterInPower = +(oltTxDbm - feederFiberLossToSplitter - 0.3).toFixed(2);
    const splitterOutPower = +(splitterInPower - splitterLoss).toFixed(2);
    const splitterStatus: SplitterStageTelemetry['status'] =
      splitterOutPower > -8
        ? 'High Power'
        : splitterOutPower < -24
        ? 'Weak'
        : 'Optimal';

    splitterStages.push({
      stage:
        splitterRatio === 'None'
          ? 'Direct P2P (No Splitter)'
          : `Distribution Splitter (${splitterRatio})`,
      ratio: splitterRatio,
      location: `${cleanArea} Pole Box (${splitterDistMeters}m)`,
      inPowerDbm: splitterInPower,
      lossDb: splitterLoss,
      outPowerDbm: splitterOutPower,
      status: splitterStatus,
    });
  }

  // Reference comparison across all splitter ratios
  const feederRefIn = splitterStages[0].inPowerDbm;
  const splitterComparison = (['None', '1:2', '1:4', '1:8', '1:16', '1:32', '1:64'] as const).map(
    (ratio) => {
      const lossDb = SPLITTER_LOSS_DB[ratio];
      return {
        ratio,
        lossDb,
        estimatedOutDbm: +(feederRefIn - lossDb).toFixed(2),
      };
    }
  );

  // Build ALL N TJ Boxes dynamically (works cleanly for 1, 2, 3, 4, 5, 8, 12, 16+ TJs!)
  const tjBoxes: TjBoxTelemetry[] = [];
  const opticalGraphPoints: OpticalGraphPoint[] = [
    {
      step: 0,
      label: `OLT ${onu.ponPortId}`,
      distanceMeters: 0,
      powerDbm: Number(oltTxDbm.toFixed(2)),
      expectedDbm: Number(oltTxDbm.toFixed(2)),
      hopLossDb: 0,
      stageType: 'OLT',
    },
  ];

  let runningPower = oltTxDbm;
  let runningExpected = oltTxDbm;
  const lastTjIndex = tjCount - 1;
  const primarySplitTjIndex =
    splitterStages.length === 2
      ? Math.max(0, Math.min(lastTjIndex, Math.floor((tjCount - 1) * 0.3)))
      : -1;
  const mainSplitTjIndex =
    splitterStages.length === 2
      ? Math.max(
          Math.min(lastTjIndex, primarySplitTjIndex + 1),
          Math.floor((tjCount - 1) * 0.65)
        )
      : Math.max(0, Math.min(lastTjIndex, Math.floor(tjCount * 0.5)));

  const perSpanMeters = cableLengthMeters / (tjCount + 0.35);
  const spanFiberLoss = +((perSpanMeters / 1000) * 0.25).toFixed(2);
  const midTroubleIndex = tjCount >= 3 ? Math.floor(tjCount / 2) : 0;

  for (let i = 0; i < tjCount; i++) {
    const distAtTj = Math.round(((i + 1) / (tjCount + 0.35)) * cableLengthMeters);
    let splitHereLoss = 0;
    let splitHereLabel = '';

    if (splitterStages.length === 2) {
      if (i === primarySplitTjIndex) {
        splitHereLoss += splitterStages[0].lossDb;
        splitHereLabel = splitterStages[0].stage;
      }
      if (i === mainSplitTjIndex) {
        splitHereLoss += splitterStages[1].lossDb;
        splitHereLabel = splitHereLabel
          ? `${splitHereLabel} + ${splitterStages[1].stage}`
          : splitterStages[1].stage;
      }
    } else if (i === mainSplitTjIndex && splitterLoss > 0) {
      splitHereLoss = splitterLoss;
      splitHereLabel = `Splitter ${splitterRatio}`;
    }

    const inPower = +(runningPower - spanFiberLoss - splitHereLoss).toFixed(2);
    const expIn = +(runningExpected - spanFiberLoss - splitHereLoss).toFixed(2);

    let spliceLoss = 0.1;
    let status: TjBoxTelemetry['status'] = 'OK';
    let noteBn = splitHereLabel
      ? `${splitHereLabel} ও ফিউশন স্প্লাইস স্বাভাবিক`
      : 'ফিউশন স্প্লাইস ও পাওয়ার স্বাভাবিক';

    if (onu.status === 'LOS' && i === lastTjIndex) {
      spliceLoss = +Math.max(8.5, extraLoss).toFixed(2);
      status = 'Cut / LOS';
      noteBn = 'এই TJ-এর পর ফাইবার কাটা বা হিট-স্লিভ ভাঙা (LOS)!';
    } else if (extraLoss > 1.5 && i === lastTjIndex) {
      spliceLoss = +(0.1 + extraLoss * 0.68).toFixed(2);
      status = 'High Loss';
      noteBn = `এই TJ-তে অতিরিক্ত লস (${spliceLoss} dB) — রি-স্প্লাইস বা পরিষ্কার প্রয়োজন`;
    } else if (extraLoss > 3.0 && i === midTroubleIndex && i !== lastTjIndex) {
      spliceLoss = +(0.1 + extraLoss * 0.32).toFixed(2);
      status = 'High Loss';
      noteBn = `TJ-${i + 1} জয়েন্টে পাওয়ার ড্রপ বেশি (${spliceLoss} dB)`;
    } else if (inPower > -8 && i > 0) {
      status = 'High Power';
      noteBn = 'স্প্লিটারের আগে হাই পাওয়ার জোন (High Power > -8 dBm)';
    }

    const outPower = +(inPower - spliceLoss).toFixed(2);
    const expOut = +(expIn - 0.1).toFixed(2);
    runningPower = outPower;
    runningExpected = expOut;

    const roleLabel =
      i === 0
        ? 'Feeder Box'
        : i === lastTjIndex
        ? 'Drop TJ Box'
        : splitHereLabel
        ? 'Splitter TJ'
        : `Distribution TJ #${i + 1}`;

    tjBoxes.push({
      id: `tj-${i + 1}`,
      name: `TJ-${i + 1} (${roleLabel})`,
      location: `${distAtTj}m পয়েন্ট${splitHereLabel ? ` · ${splitHereLabel}` : ''}`,
      distanceMeters: distAtTj,
      inPowerDbm: inPower,
      outPowerDbm: outPower,
      lossDb: spliceLoss,
      splitterApplied: splitHereLabel || undefined,
      status,
      noteBn,
    });

    opticalGraphPoints.push({
      step: i + 1,
      label: `TJ-${i + 1}`,
      distanceMeters: distAtTj,
      powerDbm: outPower,
      expectedDbm: expOut,
      hopLossDb: +(spanFiberLoss + splitHereLoss + spliceLoss).toFixed(2),
      stageType: splitHereLabel ? 'SPLITTER' : 'TJ',
      splitterNote: splitHereLabel || undefined,
    });
  }

  // Final ONU Rx termination node in Digital Graph
  const finalMeasuredRx =
    actualRx !== null
      ? Number(actualRx.toFixed(2))
      : onu.status === 'LOS'
      ? -36.0
      : Number((runningPower - 0.65).toFixed(2));

  opticalGraphPoints.push({
    step: tjCount + 1,
    label: `ONU Rx`,
    distanceMeters: cableLengthMeters,
    powerDbm: finalMeasuredRx,
    expectedDbm: expectedRx,
    hopLossDb: connectorLoss,
    stageType: 'ONU',
  });

  // Diagnostic Findings & High Power / High Loss Locations
  const faultFindingsBn: string[] = [];
  const highPowerAlertsBn: string[] = [];

  if (oltTxDbm >= 5.0) {
    highPowerAlertsBn.push(
      `OLT ${onu.ponPortId} SFP Tx আউটপুট +${oltTxDbm} dBm (হাই-পাওয়ার Class C+ ট্রান্সসিভার) — প্রথম TJ-এর আগে পাওয়ার বেশি থাকে।`
    );
  }
  splitterStages.forEach((sp) => {
    if (sp.outPowerDbm > -8) {
      highPowerAlertsBn.push(
        `${sp.stage} আউটপুট ${sp.outPowerDbm} dBm (> -8 dBm) — অ্যাটেনুয়েটর ছাড়া সরাসরি অনুতে লাগালে হাই পাওয়ার ওভারলোড হতে পারে।`
      );
    }
  });
  if (actualRx !== null && actualRx > -10) {
    highPowerAlertsBn.push(
      `অনুর Rx পাওয়ার ${actualRx} dBm (অতিরিক্ত হাই পাওয়ার)! অপটিক্যাল ওভারলোড এড়াতে অন্তত 1:8 স্প্লিটার ব্যবহার করুন।`
    );
  }

  if (onu.status === 'LOS') {
    faultFindingsBn.push(
      `ফাইবার বিচ্ছিন্ন (LOS): অনুর Rx পাওয়ার ${actualRx ?? '--'} dBm। শেষ TJ (${
        tjBoxes[lastTjIndex]?.name
      }) থেকে গ্রাহকের ড্রপ ক্যাবল পরীক্ষা করুন।`
    );
  } else if (onu.status === 'Dying Gasp') {
    faultFindingsBn.push(
      `গ্রাহকের অনুতে পাওয়ার নেই (Dying Gasp): ফাইবার লাইন ও ${tjCount}টি TJ ঠিক ছিল (${actualRx} dBm), গ্রাহকের ১২ ভোল্ট অ্যাডাপ্টার/বিদ্যুৎ চেক করুন।`
    );
  } else if (onu.status === 'Offline') {
    faultFindingsBn.push(
      `অনু অফলাইন: OLT-তে সিগন্যাল পাওয়া যাচ্ছে না। প্যাচ কর্ড বা অনু পাওয়ার চেক করুন।`
    );
  } else if (extraLoss > 1.5) {
    faultFindingsBn.push(
      `হিসাবের চেয়ে ${extraLoss} dB অতিরিক্ত লস! ${
        tjBoxes.find((t) => t.status === 'High Loss')?.name || 'TJ জয়েন্ট'
      }-এ দুর্বল ফিউশন বা কানেক্টরে ধুলা জমেছে।`
    );
  }

  if (!onu.trafficActive && onu.status === 'Online') {
    faultFindingsBn.push(
      `অপটিক্যাল পাওয়ার ঠিক আছে (${actualRx} dBm), তবে অনুর LAN পোর্ট Down বা রাউটার বন্ধ থাকায় কোনো ট্রাফিক (0 Mbps) পাস হচ্ছে না।`
    );
  }
  if (onu.crcErrors > 5) {
    faultFindingsBn.push(
      `লাইনে ${onu.crcErrors}টি CRC এরর এবং ${onu.packetLossPct}% প্যাকেট লস হচ্ছে — ড্রপ ফাইবারে বাঁক বা লুজ SC কানেক্টর থাকতে পারে।`
    );
  }

  if (faultFindingsBn.length === 0) {
    faultFindingsBn.push(
      `লাইন সম্পূর্ণ সুস্থ আছে (${tjCount}টি TJ, স্প্লিটার ${splitterRatio}): Rx ${actualRx} dBm এবং ট্রাফিক স্বাভাবিক (${onu.rxMbps}↓ / ${onu.txMbps}↑ Mbps)।`
    );
  }

  // Compute realistic Ping RTT (ms) & Splitter fault diagnosis
  const isUnreachable =
    onu.status === 'LOS' ||
    onu.status === 'Offline' ||
    onu.status === 'Dying Gasp' ||
    (actualRx !== null && actualRx < -30);

  let pingLatencyMs: number | null = null;
  let pingStatus: LineOpticalAnalysis['pingStatus'] = 'Unreachable (Timeout)';
  if (!isUnreachable) {
    const baseMs = 2.1 + (cableLengthMeters / 1000) * 0.65;
    const lossPenalty = onu.packetLossPct * 3.5 + Math.min(25, onu.crcErrors * 0.35);
    const weakPenalty = actualRx !== null && actualRx < -25 ? (-25 - actualRx) * 2.2 : 0;
    pingLatencyMs = +(baseMs + lossPenalty + weakPenalty).toFixed(1);
    pingStatus =
      onu.packetLossPct > 1
        ? 'Packet Loss'
        : pingLatencyMs > 18
        ? 'High Latency'
        : 'Reachable';
  }

  const splitterFaultsBn: string[] = [];
  splitterStages.forEach((sp) => {
    if (sp.status === 'High Power') {
      splitterFaultsBn.push(
        `${sp.stage}-এ ইনপুট ${sp.inPowerDbm} dBm এবং আউটপুট ${sp.outPowerDbm} dBm (> -8 dBm হাই পাওয়ার)। অপটিক্যাল ওভারলোড এড়াতে বড় রেশিওর (যেমন 1:8 বা 1:16) স্প্লিটার ব্যবহার করুন।`
      );
    } else if (sp.status === 'Weak') {
      splitterFaultsBn.push(
        `${sp.stage} আউটপুট দুর্বল (${sp.outPowerDbm} dBm)। স্প্লিটারের পোর্ট ড্যামেজ, ডার্টি অ্যাডাপ্টার অথবা স্প্লিটার ইনপুট ফাইবারে লস থাকতে পারে।`
      );
    }
  });
  if (extraLoss > 1.5 && onu.status === 'Online') {
    splitterFaultsBn.push(
      `স্প্লিটার (${splitterRatio}) ও অনুর মাঝে ${extraLoss} dB অতিরিক্ত লস দেখা যাচ্ছে — স্প্লিটার আউটপুট পোর্ট বা প্যাচ কর্ড পরিষ্কার/বদল করে পরীক্ষা করুন।`
    );
  }
  if (splitterFaultsBn.length === 0) {
    splitterFaultsBn.push(
      `স্প্লিটার (${splitterRatio}) পাওয়ার স্বাভাবিক আছে — ইনপুট ${splitterStages[0]?.inPowerDbm} dBm, আউটপুট ${splitterStages[splitterStages.length - 1]?.outPowerDbm} dBm (Optimal)।`
    );
  }

  const overallHealth: LineOpticalAnalysis['overallHealth'] =
    onu.status === 'LOS' || onu.status === 'Offline' || (actualRx !== null && actualRx < -27)
      ? 'Critical'
      : extraLoss > 1.5 || onu.crcErrors > 5 || !onu.trafficActive || onu.status === 'Dying Gasp'
      ? 'Warning'
      : 'Optimal';

  return {
    oltTxDbm,
    onuRxDbm: actualRx,
    onuTxDbm: onu.txPowerDbm,
    oltRxDbm: onu.oltRxPowerDbm,
    cableLengthMeters,
    cableLengthKm: +(cableLengthMeters / 1000).toFixed(3),
    rxMbps: onu.rxMbps,
    txMbps: onu.txMbps,
    effectiveTjCount: tjCount,
    effectiveSplitterRatio: splitterRatio,
    pingLatencyMs,
    pingStatus,
    splitterStages,
    splitterComparison,
    splitterFaultsBn,
    tjBoxes,
    opticalGraphPoints,
    faultFindingsBn,
    highPowerAlertsBn,
    overallHealth,
  };
}
