import type { OnuDevice } from '../types/olt.ts';

export type PonTechnology = 'EPON' | 'GPON' | 'XPON';

export interface PonTechInferenceInput {
  ponTechnology?: string | null;
  model?: string | null;
  sn?: string | null;
  ponPortLabel?: string | null;
  location?: string | null;
  lineProfile?: string | null;
  oltModel?: string | null;
}

const XPON_TOKEN_RE =
  /\bx\s*-?\s*pon\b|dual[\s/_-]*mode|epon\s*[\/+&]\s*gpon|gpon\s*[\/+&]\s*epon|gepon\s*\/\s*gpon|511g|fd511g|fd512g|fd514g|fd504g|fd604g-x|v2801sg|v2802wt|hg323rgw|xgs?-pon/i;

const GPON_MODEL_RE =
  /\b(?:gpon|f660|f601|f612|f670|f680|hg8\d{2,3}|eg8\d{2,3}|hs8\d{2,3}|fd60\d|fd61\d|fd62\d|fd68\d|an5506-\d{2}-f|g-?240|g-?140|g97)\b/i;

const EPON_MODEL_RE =
  /\b(?:gepon|epon|hg102\w*|245q|fd10\d|fd11\d|fd20\d|fd30\d|fd40\d|fd502|v2801e|f401|f460|px20\+?)\b/i;

const GPON_OLT_MODEL_RE = /\b(?:fd16\d{2}|gpon|ma56\d{2}|ma58\d{2}|zxa10|c300|c320|c600|c650)\b/i;
const EPON_OLT_MODEL_RE = /\b(?:fd12\d{2}|fd11\d{2}|epon|gepon)\b/i;

const GPON_SN_VENDOR_RE = /^(?:HWTC|ZTEG|ALCL|FHTT|TPLG|PTIN|GPON|UBNT|CDTG|VSOL)[0-9A-F]{6,12}$/i;

export function normalizePonTechnology(raw?: string | null): PonTechnology | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (XPON_TOKEN_RE.test(s)) return 'XPON';
  if (/\bgpon\b/i.test(s)) return 'GPON';
  if (/\b(?:g)?epon\b/i.test(s)) return 'EPON';
  return null;
}

export function inferPonTechnology(input: PonTechInferenceInput): PonTechnology {
  const explicit = normalizePonTechnology(input.ponTechnology);
  const model = String(input.model || '').trim();
  const sn = String(input.sn || '').trim().toUpperCase();
  const portLabel = String(input.ponPortLabel || '').trim();
  const location = String(input.location || '').trim();
  const lineProfile = String(input.lineProfile || '').trim();
  const oltModel = String(input.oltModel || '').trim();

  const portHint = normalizePonTechnology(`${portLabel} ${location} ${lineProfile}`);
  const modelIsXpon = Boolean(model && XPON_TOKEN_RE.test(model));
  const modelIsGpon = Boolean(model && !modelIsXpon && GPON_MODEL_RE.test(model));
  const modelIsEpon = Boolean(model && !modelIsXpon && !modelIsGpon && EPON_MODEL_RE.test(model));
  const snIsGpon = Boolean(sn && GPON_SN_VENDOR_RE.test(sn));

  if (explicit === 'GPON') return 'GPON';

  if (explicit === 'XPON') {
    if (modelIsGpon && !XPON_TOKEN_RE.test(`${portLabel} ${location} ${lineProfile}`)) {
      return 'GPON';
    }
    return 'XPON';
  }

  // If explicit is EPON (often set as legacy default) or missing, check stronger domain signals
  if (portHint === 'GPON') return 'GPON';
  if (portHint === 'XPON') return 'XPON';

  if (modelIsXpon) return 'XPON';
  if (modelIsGpon) return 'GPON';
  if (modelIsEpon) return 'EPON';

  if (portHint === 'EPON') return 'EPON';

  // If no explicit EPON tag was provided and SN matches known GPON vendor prefix
  if (snIsGpon && explicit !== 'EPON') return 'GPON';

  // If OLT hardware chassis is a GPON-only OLT (e.g. C-DATA FD1608S-B0), default to GPON when not explicitly EPON/XPON
  if (oltModel && GPON_OLT_MODEL_RE.test(oltModel) && explicit !== 'EPON') {
    return 'GPON';
  }
  if (oltModel && EPON_OLT_MODEL_RE.test(oltModel) && !explicit) {
    return 'EPON';
  }

  return explicit || 'EPON';
}

export function resolveOnuPonTechnology(
  onu: Pick<OnuDevice, 'ponTechnology' | 'model' | 'sn' | 'location' | 'lineProfile' | 'ponPortId'>,
  oltModel?: string
): PonTechnology {
  return inferPonTechnology({
    ponTechnology: onu.ponTechnology,
    model: onu.model,
    sn: onu.sn,
    ponPortLabel: onu.ponPortId,
    location: onu.location,
    lineProfile: onu.lineProfile,
    oltModel,
  });
}

export function getDefaultModelForPonTech(tech: PonTechnology): string {
  if (tech === 'GPON') return 'FD-GPON-ONT';
  if (tech === 'XPON') return 'FD511G-X';
  return 'FD-EPON-ONU';
}

export function getPonTechBadgeClass(tech: PonTechnology): string {
  if (tech === 'XPON') {
    return 'bg-violet-500/20 text-violet-200 border-violet-400/40';
  }
  if (tech === 'GPON') {
    return 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40';
  }
  return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35';
}

export function getPonTechTextClass(tech: PonTechnology): string {
  if (tech === 'XPON') return 'text-violet-300';
  if (tech === 'GPON') return 'text-cyan-300';
  return 'text-emerald-300';
}

export function deriveSyntheticMacFromSn(sn: string): string {
  const clean = sn.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  // Encode vendor/serial deterministically into a valid 12-hex locally administered MAC
  const hexChars = clean
    .split('')
    .map((ch) => {
      if (/[0-9A-F]/.test(ch)) return ch;
      return ch.charCodeAt(0).toString(16).slice(-1).toUpperCase();
    })
    .join('');
  const padded = (hexChars + '000000000000').slice(-12);
  // Set locally administered bit on first octet (02) when derived from non-hex SN
  const rawOctets = padded.match(/.{2}/g) || ['02', '00', '00', '00', '00', '01'];
  if (!/^[0-9A-F]{12}$/i.test(clean)) {
    rawOctets[0] = '02';
  }
  return rawOctets.join(':');
}
