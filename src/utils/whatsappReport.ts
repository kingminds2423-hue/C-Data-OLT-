import { CustomerProfile, FiberHealthAlert, OnuDevice } from '../types/olt';
import { LineOpticalAnalysis } from './opticalPath';
import { buildCustomerOpticalCableTrace } from './fiberCoreMap';

export const DEFAULT_WHATSAPP_GROUP_URL =
  'https://chat.whatsapp.com/JcHGALRR7mY39ILnKjL1kn?s=cl&p=a&iam=2';

const STORAGE_KEY = 'olt_whatsapp_group_url_v1';

export function getWhatsAppGroupUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && saved.trim().startsWith('http')) {
      return saved.trim();
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_WHATSAPP_GROUP_URL;
}

export function saveWhatsAppGroupUrl(url: string): string {
  const clean = url.trim() || DEFAULT_WHATSAPP_GROUP_URL;
  try {
    localStorage.setItem(STORAGE_KEY, clean);
  } catch {
    // ignore storage errors
  }
  return clean;
}

export async function copyFaultReportToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function buildWhatsAppDirectTextUrl(reportText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(reportText)}`;
}

export interface ProblemBadge {
  logo: string;
  tagBn: string;
}

/**
 * Maps any detected OLT / fiber / optical / speed / billing issue to its own visual logo & Bengali tag
 * so WhatsApp Group SMS messages and in-app fault summaries look clean, scannable, and attractive.
 */
export function resolveProblemBadge(problemText: string): ProblemBadge {
  const t = problemText.toLowerCase();

  if (
    t.includes('los') ||
    t.includes('fiber cut') ||
    t.includes('cut') ||
    t.includes('কাট') ||
    t.includes('বিচ্ছিন্ন') ||
    t.includes('no signal') ||
    t.includes('লিংক ডাউন') ||
    t.includes('offline') ||
    t.includes('অফলাইন')
  ) {
    return { logo: '✂️', tagBn: 'ফাইবার কাট / LOS' };
  }

  if (
    t.includes('dying gasp') ||
    t.includes('power off') ||
    t.includes('বিদ্যুৎ') ||
    t.includes('কারেন্ট') ||
    t.includes('ব্যাটারি') ||
    t.includes('অ্যাডাপ্টার')
  ) {
    return { logo: '🪫', tagBn: 'বিদ্যুৎ / Dying Gasp' };
  }

  if (
    t.includes('overload') ||
    t.includes('high power') ||
    t.includes('অতিরিক্ত পাওয়ার') ||
    t.includes('বেশি পাওয়ার') ||
    t.includes('ওভারলোড')
  ) {
    return { logo: '🔥', tagBn: 'হাই পাওয়ার সতর্কতা' };
  }

  if (
    t.includes('splitter') ||
    t.includes('স্প্লিটার')
  ) {
    return { logo: '🔀', tagBn: 'স্প্লিটার লস' };
  }

  if (
    t.includes('tj') ||
    t.includes('joint') ||
    t.includes('জয়েন্ট') ||
    t.includes('bend') ||
    t.includes('বেন্ড') ||
    t.includes('কানেক্টর') ||
    t.includes('connector') ||
    t.includes('patch')
  ) {
    return { logo: '📦', tagBn: 'TJ বক্স / কানেক্টর' };
  }

  if (
    t.includes('crc') ||
    t.includes('frame') ||
    t.includes('error') ||
    t.includes('এরর')
  ) {
    return { logo: '🛠️', tagBn: 'CRC / লাইন এরর' };
  }

  if (
    t.includes('mac') ||
    t.includes('mismatch') ||
    t.includes('অমিল') ||
    t.includes('ম্যাক')
  ) {
    return { logo: '🪪', tagBn: 'MAC / SN অমিল' };
  }

  if (
    t.includes('billing') ||
    t.includes('due') ||
    t.includes('বকেয়া') ||
    t.includes('বিল') ||
    t.includes('expired') ||
    t.includes('disabled') ||
    t.includes('suspend') ||
    t.includes('মেয়াদ') ||
    t.includes('বন্ধ')
  ) {
    return { logo: '💳', tagBn: 'বিলিং / অ্যাকাউন্ট' };
  }

  if (
    t.includes('ping') ||
    t.includes('latency') ||
    t.includes('timeout') ||
    t.includes('slow') ||
    t.includes('স্পিড') ||
    t.includes('ধীর') ||
    t.includes('প্যাকেট') ||
    t.includes('loss')
  ) {
    return { logo: '🐢', tagBn: 'পিং / স্পিড লস' };
  }

  if (
    t.includes('temp') ||
    t.includes('তাপমাত্রা') ||
    t.includes('গরম')
  ) {
    return { logo: '🌡️', tagBn: 'হাই টেম্পারেচার' };
  }

  if (
    t.includes('low') ||
    t.includes('weak') ||
    t.includes('drop') ||
    t.includes('ড্রপ') ||
    t.includes('কম') ||
    t.includes('দুর্বল') ||
    t.includes('অ্যাটেনুয়েশন') ||
    t.includes('dbm') ||
    t.includes('সিগন্যাল') ||
    t.includes('পাওয়ার')
  ) {
    return { logo: '📉', tagBn: 'লো সিগন্যাল / ড্রপ' };
  }

  return { logo: '⚠️', tagBn: 'শনাক্তকৃত সমস্যা' };
}

export interface FaultReportInput {
  customer?: CustomerProfile | null;
  onu?: OnuDevice | null;
  optical?: LineOpticalAnalysis | null;
  problemNotes?: string[];
  downMbps?: number;
  upMbps?: number;
  pingMs?: number | null;
  fiberAlert?: FiberHealthAlert | null;
}

function getBillingLogo(status?: CustomerProfile['billingStatus']): string {
  if (status === 'Active') return '✅';
  if (status === 'Due') return '⏳';
  if (status === 'Suspended') return '🚫';
  return '💳';
}

function getOnuStatusLogo(status?: OnuDevice['status']): string {
  if (status === 'Online') return '🟢';
  if (status === 'LOS') return '✂️';
  if (status === 'Dying Gasp') return '🪫';
  if (status === 'Offline') return '🔴';
  return '⚪';
}

function getRxPowerLogo(rxDbm: number | null): string {
  if (rxDbm === null || rxDbm <= -27) return '🔴';
  if (rxDbm < -25) return '🟡';
  if (rxDbm > -8) return '🔥';
  return '🟢';
}

export function extractDetectedProblems({
  customer,
  onu,
  optical,
  problemNotes = [],
  downMbps,
  pingMs,
  fiberAlert,
}: FaultReportInput): string[] {
  const detected: string[] = [];
  const pushUnique = (txt: string) => {
    const clean = txt.trim();
    if (!clean) return;
    if (!detected.some((d) => d.toLowerCase() === clean.toLowerCase())) {
      detected.push(clean);
    }
  };

  for (const note of problemNotes) {
    pushUnique(note);
  }

  if (fiberAlert?.reason) {
    pushUnique(fiberAlert.reason);
  }

  if (optical && optical.overallHealth !== 'Optimal') {
    const extraFindings = [
      ...optical.faultFindingsBn,
      ...optical.highPowerAlertsBn,
      ...optical.splitterFaultsBn,
    ];
    for (const item of extraFindings) {
      pushUnique(item);
    }
    if (extraFindings.length === 0) {
      pushUnique(`Optical Health ${optical.overallHealth} · Ping: ${optical.pingStatus}`);
    }
  }

  // Auto-detect device/billing issues if no explicit problem notes covered them
  if (onu) {
    if (onu.status === 'LOS' && !detected.some((d) => /los|cut|কাট|বিচ্ছিন্ন/i.test(d))) {
      pushUnique(`পোর্ট ${onu.ponPortId} · ONU #${onu.onuIndex}-এ ফাইবার সংযোগ বিচ্ছিন্ন (LOS)`);
    } else if (
      onu.status === 'Dying Gasp' &&
      !detected.some((d) => /dying gasp|বিদ্যুৎ|কারেন্ট/i.test(d))
    ) {
      pushUnique(`গ্রাহকের প্রান্তে বিদ্যুৎ সংযোগ বন্ধ হয়েছে (Dying Gasp)`);
    } else if (onu.status === 'Offline' && !detected.some((d) => /offline|অফলাইন|los/i.test(d))) {
      pushUnique(`ONU বর্তমানে অফলাইন অবস্থায় রয়েছে`);
    }

    if (
      onu.rxPowerDbm !== null &&
      onu.rxPowerDbm < -27 &&
      !detected.some((d) => /rx|পাওয়ার|signal|সিগন্যাল|ড্রপ/i.test(d))
    ) {
      pushUnique(`ক্রিটিক্যাল লো অপটিক্যাল পাওয়ার (${onu.rxPowerDbm.toFixed(2)} dBm)`);
    } else if (
      onu.rxPowerDbm !== null &&
      onu.rxPowerDbm < -25 &&
      !detected.some((d) => /rx|পাওয়ার|signal|সিগন্যাল|ড্রপ/i.test(d))
    ) {
      pushUnique(`দুর্বল অপটিক্যাল সিগন্যাল (${onu.rxPowerDbm.toFixed(2)} dBm)`);
    } else if (
      onu.rxPowerDbm !== null &&
      onu.rxPowerDbm > -8 &&
      !detected.some((d) => /overload|high power|অতিরিক্ত পাওয়ার/i.test(d))
    ) {
      pushUnique(`হাই পাওয়ার ওভারলোড সতর্কতা (${onu.rxPowerDbm.toFixed(2)} dBm)`);
    }

    if (
      (onu.crcErrors > 0 || onu.packetLossPct > 1) &&
      !detected.some((d) => /crc|loss|প্যাকেট/i.test(d))
    ) {
      pushUnique(`লাইন CRC এরর (${onu.crcErrors}) ও প্যাকেট লস (${onu.packetLossPct}%)`);
    }

    if (
      onu.temperatureC !== null &&
      onu.temperatureC >= 60 &&
      !detected.some((d) => /temp|তাপমাত্রা/i.test(d))
    ) {
      pushUnique(`ONU তাপমাত্রা স্বাভাবিকের চেয়ে বেশি (${onu.temperatureC.toFixed(1)}°C)`);
    }
  }

  if (
    pingMs !== undefined &&
    (pingMs === null || pingMs > 80) &&
    !detected.some((d) => /ping|timeout|latency|পিং/i.test(d))
  ) {
    pushUnique(
      pingMs === null
        ? 'রাউটার/ONU পিং রেসপন্স পাওয়া যাচ্ছে না (Ping Timeout)'
        : `উচ্চ পিং ল্যাটেন্সি (${pingMs} ms)`
    );
  }

  if (
    downMbps !== undefined &&
    onu &&
    onu.active &&
    downMbps === 0 &&
    !detected.some((d) => /স্পিড|slow|down|ব্যান্ডউইথ/i.test(d))
  ) {
    pushUnique('ডাউনলোড ট্রাফিক ০ Mbps (সার্ভিস ব্রাউজিং চেক প্রয়োজন)');
  }

  if (
    customer &&
    customer.billingStatus !== 'Active' &&
    !detected.some((d) => /billing|due|বকেয়া|বিল|suspend|disabled/i.test(d))
  ) {
    pushUnique(`বিলিং স্ট্যাটাস: ${customer.billingStatus} (বিল/প্যাকেজ যাচাই করুন)`);
  }

  return detected;
}

function buildRecommendedAction(
  detected: string[],
  onu?: OnuDevice | null,
  fiberAlert?: FiberHealthAlert | null
): string {
  const joined = detected.join(' ').toLowerCase();
  if (joined.includes('los') || joined.includes('কাট') || joined.includes('বিচ্ছিন্ন')) {
    const dist = onu ? Math.round(onu.distanceKm * 1000) : fiberAlert?.distanceMeters;
    return dist
      ? `প্রায় ${dist} মিটারের মধ্যে ফাইবার ড্রপ কেবল/প্যাচ কর্ড ও পোর্ট কানেক্টর চেক করুন`
      : 'ড্রপ কেবল, প্যাচ কর্ড ও সংশ্লিষ্ট TJ বক্সের স্প্লাইস পরীক্ষা করুন';
  }
  if (joined.includes('dying gasp') || joined.includes('বিদ্যুৎ')) {
    return 'গ্রাহকের বাসার বিদ্যুৎ ও ONU অ্যাডাপ্টার সংযোগ নিশ্চিত করুন';
  }
  if (joined.includes('স্প্লিটার') || joined.includes('tj') || joined.includes('ড্রপ') || joined.includes('কম')) {
    return 'TJ বক্সের রিস্প্লাইস, স্প্লিটার পোর্ট ও বেন্ডিং ক্ষতি পরীক্ষা করুন';
  }
  if (joined.includes('বকেয়া') || joined.includes('due') || joined.includes('disabled')) {
    return 'বিলিং প্যানেল থেকে বকেয়া পরিশোধ ও পোর্ট স্ট্যাটাস রিফ্রেশ করুন';
  }
  if (joined.includes('পিং') || joined.includes('crc') || joined.includes('লস')) {
    return 'প্যাচ কর্ড পরিষ্কার করে ONU রিবুট ও ব্যান্ডউইথ লোড পরীক্ষা করুন';
  }
  return 'ফিল্ড টিম দ্বারা লাইন ও গ্রাহক রাউটার যাচাই করুন';
}

export function buildDetailedFaultReport(input: FaultReportInput): string {
  const {
    customer,
    onu,
    downMbps,
    upMbps,
    pingMs,
    fiberAlert,
  } = input;

  const nowStr = new Date().toLocaleString();
  const titleName = customer?.fullName || onu?.name || fiberAlert?.onuName || 'Unknown Subscriber';
  const code = customer?.customerCode || (onu ? `${onu.ponPortId}/#${onu.onuIndex}` : 'N/A');
  const detectedProblems = extractDetectedProblems(input);

  const isCritical =
    onu?.status === 'LOS' ||
    fiberAlert?.severity === 'critical' ||
    (onu?.rxPowerDbm !== null && onu?.rxPowerDbm !== undefined && onu.rxPowerDbm < -27) ||
    detectedProblems.some((p) => /los|কাট|critical|ক্রিটিক্যাল/i.test(p));

  const headerLogo = detectedProblems.length === 0 ? '✅' : isCritical ? '🚨' : '⚠️';
  const reportTitle =
    detectedProblems.length === 0
      ? 'লাইন ও সিগন্যাল স্বাস্থ্য রিপোর্ট'
      : isCritical
      ? 'জরুরি লাইন সমস্যা অ্যালার্ট'
      : 'শনাক্তকৃত লাইন/বিলিং সমস্যা রিপোর্ট';

  const lines: string[] = [
    `🌐 *DIP BHOLA NETWORK · ERP OLT SYSTEM*`,
    `${headerLogo} *${reportTitle}*`,
    `━━━━━━━━━━━━━━━━━━━━━━`,
    `👤 *গ্রাহক:* ${titleName} (\`${code}\`)`,
  ];

  if (customer?.phone) {
    lines.push(`📞 *মোবাইল:* ${customer.phone}`);
  }
  if (customer?.address || customer?.areaZone || onu?.location) {
    lines.push(
      `📍 *এলাকা / ঠিকানা:* ${customer?.address || onu?.location || 'N/A'}${
        customer?.areaZone ? ` (${customer.areaZone})` : ''
      }`
    );
  }

  if (customer) {
    const bLogo = getBillingLogo(customer.billingStatus);
    lines.push(
      `💳 *বিলিং:* ${bLogo} *${customer.billingStatus}* · ${customer.packageName}${
        customer.monthlyFeeBdt ? ` · ৳${customer.monthlyFeeBdt}` : ''
      }`
    );
    if (customer.sessionIp) {
      lines.push(`🌍 *সেশন IP:* \`${customer.sessionIp}\``);
    }
  }

  if (onu) {
    const lenM = Math.round(onu.distanceKm * 1000);
    const rxStr = onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(2)} dBm` : 'LOS (No Signal)';
    const txStr = onu.txPowerDbm !== null ? `${onu.txPowerDbm.toFixed(2)} dBm` : 'N/A';
    const stLogo = getOnuStatusLogo(onu.status);
    const rxLogo = getRxPowerLogo(onu.rxPowerDbm);
    const trace = buildCustomerOpticalCableTrace(onu, null, customer);
    lines.push(
      `📡 *OLT / পোর্ট:* ${onu.ponPortId} · ONU #${onu.onuIndex} · ${stLogo} *${onu.status}*`,
      `🔗 *MAC / SN:* \`${onu.mac}\` | \`${onu.sn}\``,
      `🔦 *পাওয়ার:* RX ${rxLogo} *${rxStr}* | TX *${txStr}*`,
      `📏 *ফাইবার / TJ:* ${lenM} মিটার · 🔀 ${onu.splitterRatio} · 📦 ${trace.feederTjName}`,
      `🎨 *কালার ও কোর রুট:* ${trace.colorSummaryBn}`,
      `🧬 *কোর-টু-কোর:* ${trace.coreToCoreSummary}`,
      `📌 *লাইন কোথায় চলে:* ${trace.whereLineRuns}`,
      `📊 *কোয়ালিটি:* CRC \`${onu.crcErrors}\` · Loss \`${onu.packetLossPct}%\``
    );
    if (trace.faultSeverity !== 'Healthy') {
      lines.push(`📍 *কোথায় সমস্যা:* ${trace.faultLocationBn}`);
    }
  } else if (fiberAlert) {
    lines.push(
      `📡 *OLT / পোর্ট:* ${fiberAlert.ponPortId} · 🔗 \`${fiberAlert.onuMac}\``,
      `📉 *ফাইবার ড্রপ (5m):* ${fiberAlert.previousRxDbm.toFixed(2)} dBm → ${
        fiberAlert.currentRxDbm <= -34 ? '✂️ LOS' : `${fiberAlert.currentRxDbm.toFixed(2)} dBm`
      } (-${fiberAlert.dropDbm.toFixed(2)} dBm)`,
      `📏 *দূরত্ব:* ${fiberAlert.distanceMeters} মিটার`
    );
  }

  if (downMbps !== undefined || upMbps !== undefined || pingMs !== undefined) {
    const pingLabel = pingMs !== null && pingMs !== undefined ? `${pingMs} ms` : 'TIMEOUT';
    const pingIcon = pingMs === null || (pingMs !== undefined && pingMs > 80) ? '🔴' : '🟢';
    lines.push(
      `⚡ *স্পিড টেস্ট:* ⬇️ ${downMbps ?? 0} Mbps | ⬆️ ${upMbps ?? 0} Mbps | 📶 Ping: ${pingIcon} ${pingLabel}`
    );
  }

  lines.push(`━━━━━━━━━━━━━━━━━━━━━━`);
  lines.push(`🔍 *শনাক্তকৃত সমস্যাসমূহ (Problem Details):*`);

  if (detectedProblems.length === 0) {
    lines.push(`✅ *সব স্বাভাবিক:* কোনো মেজর সমস্যা পাওয়া যায়নি (রিভিউয়ের জন্য পাঠানো হয়েছে)`);
  } else {
    for (const p of detectedProblems) {
      const badge = resolveProblemBadge(p);
      lines.push(`${badge.logo} *${badge.tagBn}:* ${p}`);
    }
    lines.push(`🧰 *করণীয়:* ${buildRecommendedAction(detectedProblems, onu, fiberAlert)}`);
  }

  lines.push(`━━━━━━━━━━━━━━━━━━━━━━`);
  lines.push(`🕒 *সময়:* ${nowStr}`);

  return lines.join('\n');
}
