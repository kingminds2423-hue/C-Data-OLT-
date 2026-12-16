import { inferPonTechnology } from './ponTechUtils.ts';

export interface OnuProvisioningInput {
  id?: string;
  ponPortId?: string;
  onuIndex?: number;
  name?: string;
  model?: string;
  mac?: string;
  sn?: string;
  ponTechnology?: string;
  vlanId?: number;
  lineProfile?: string;
  downLimitMbps?: number;
  upLimitMbps?: number;
  oltHost?: string;
}

export interface ProvisioningCommandStep {
  step: number;
  key: 'interface' | 'authorize' | 'vlan' | 'sla' | 'description' | 'commit';
  label: string;
  command: string;
}

export interface SanitizedOnuProvisioningSpec {
  id: string;
  ponPortId: string;
  portNumber: number;
  onuIndex: number;
  tech: 'EPON' | 'GPON' | 'XPON';
  mac: string;
  sn: string;
  name: string;
  vlanId: number;
  lineProfile: string;
  srvProfile: string;
  downLimitMbps: number;
  upLimitMbps: number;
  oltHost?: string;
}

export function stripCliControlChars(value: unknown, maxLen = 64): string {
  return String(value ?? '')
    .replace(/[\r\n\x00-\x1f\x7f"'`;|&$<>\\]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function extractPonPortNumber(ponPortId: unknown): number {
  const raw = String(ponPortId ?? 'PON1').trim().toUpperCase();
  const ponMatch = raw.match(/PON\s*0*(\d+)/);
  if (ponMatch) {
    const n = Number(ponMatch[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 64) return Math.floor(n);
  }
  const slashMatch = raw.match(/(\d+)\s*$/);
  if (slashMatch) {
    const n = Number(slashMatch[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 64) return Math.floor(n);
  }
  return 1;
}

export function sanitizeMacForOlt(rawMac: unknown): string {
  const hex = String(rawMac ?? '')
    .replace(/[^0-9a-fA-F]/g, '')
    .toUpperCase();
  if (hex.length !== 12) return '00:00:00:00:00:00';
  return hex.match(/.{2}/g)?.join(':') || '00:00:00:00:00:00';
}

export function sanitizeSnForOlt(rawSn: unknown, fallbackMac: string): string {
  const cleaned = String(rawSn ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  if (cleaned.length >= 4) return cleaned;
  const macHex = fallbackMac.replace(/[^0-9A-F]/g, '');
  return `CDTA${macHex.slice(-8) || '00000001'}`;
}

export function sanitizeOnuProvisioningSpec(
  input: OnuProvisioningInput
): SanitizedOnuProvisioningSpec {
  const portNumber = extractPonPortNumber(input.ponPortId);
  const ponPortId = `PON${portNumber}`;
  const rawIdx = Number(input.onuIndex);
  const onuIndex =
    Number.isFinite(rawIdx) && rawIdx >= 1 ? Math.min(256, Math.floor(rawIdx)) : 1;

  const tech = inferPonTechnology({
    ponTechnology: input.ponTechnology,
    model: input.model,
    sn: input.sn,
    ponPortLabel: ponPortId,
    lineProfile: input.lineProfile,
  });

  const mac = sanitizeMacForOlt(input.mac);
  const sn = sanitizeSnForOlt(input.sn, mac);
  const rawName = stripCliControlChars(input.name || `ONU-${ponPortId}-${onuIndex}`, 48);
  const name = rawName || `ONU-${ponPortId}-${onuIndex}`;

  const rawVlan = Number(input.vlanId);
  const vlanId =
    Number.isFinite(rawVlan) && rawVlan >= 1 && rawVlan <= 4094
      ? Math.floor(rawVlan)
      : 201;

  const safeProfile = String(input.lineProfile || '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 36);
  const lineProfile = safeProfile || (tech === 'GPON' ? 'GPON-LINE-1G' : 'EPON-LINE-1G');
  const srvProfile = `SRV-V${vlanId}`;

  const rawDown = Number(input.downLimitMbps);
  const downLimitMbps =
    Number.isFinite(rawDown) && rawDown >= 1 ? Math.min(10000, Math.round(rawDown)) : 100;
  const rawUp = Number(input.upLimitMbps);
  const upLimitMbps =
    Number.isFinite(rawUp) && rawUp >= 1 ? Math.min(10000, Math.round(rawUp)) : 50;

  const oltHost = input.oltHost ? stripCliControlChars(input.oltHost, 120) : undefined;

  return {
    id: stripCliControlChars(input.id || `${ponPortId}-${onuIndex}`, 80),
    ponPortId,
    portNumber,
    onuIndex,
    tech,
    mac,
    sn,
    name,
    vlanId,
    lineProfile,
    srvProfile,
    downLimitMbps,
    upLimitMbps,
    ...(oltHost ? { oltHost } : {}),
  };
}

export function buildOnuProvisioningQueue(input: OnuProvisioningInput): {
  spec: SanitizedOnuProvisioningSpec;
  commands: ProvisioningCommandStep[];
} {
  const spec = sanitizeOnuProvisioningSpec(input);
  const isGponStyle = spec.tech === 'GPON' || spec.tech === 'XPON';
  const downKbps = spec.downLimitMbps * 1024;
  const upKbps = spec.upLimitMbps * 1024;

  const commands: ProvisioningCommandStep[] = isGponStyle
    ? [
        {
          step: 1,
          key: 'interface',
          label: 'Select PON Slot Interface',
          command: 'interface gpon 0/0',
        },
        {
          step: 2,
          key: 'authorize',
          label: `Re-authorize ${spec.tech} SN & Bind Line Profile`,
          command: `ont confirm ${spec.portNumber} ontid ${spec.onuIndex} sn-auth ${spec.sn} omci ont-lineprofile-name ${spec.lineProfile} ont-srvprofile-name ${spec.srvProfile}`,
        },
        {
          step: 3,
          key: 'vlan',
          label: `Bind Service VLAN ${spec.vlanId}`,
          command: `ont port native-vlan ${spec.portNumber} ${spec.onuIndex} eth 1 vlan ${spec.vlanId}`,
        },
        {
          step: 4,
          key: 'sla',
          label: `Enforce Rate Limits (${spec.downLimitMbps}M / ${spec.upLimitMbps}M)`,
          command: `ont car ${spec.portNumber} ${spec.onuIndex} inbound cir ${upKbps} outbound cir ${downKbps}`,
        },
        {
          step: 5,
          key: 'description',
          label: 'Sync Subscriber Label',
          command: `ont desc ${spec.portNumber} ${spec.onuIndex} ${spec.name.replace(/\s+/g, '_')}`,
        },
        {
          step: 6,
          key: 'commit',
          label: 'Exit & Commit PON Config',
          command: 'quit',
        },
      ]
    : [
        {
          step: 1,
          key: 'interface',
          label: 'Select EPON Slot Interface',
          command: 'interface epon 0/0',
        },
        {
          step: 2,
          key: 'authorize',
          label: 'Re-authorize EPON MAC & Bind Line Profile',
          command: `ont reauthorize ${spec.portNumber} ${spec.onuIndex} mac-auth ${spec.mac} ont-lineprofile-name ${spec.lineProfile} ont-srvprofile-name ${spec.srvProfile}`,
        },
        {
          step: 3,
          key: 'vlan',
          label: `Bind Service VLAN ${spec.vlanId}`,
          command: `ont port native-vlan ${spec.portNumber} ${spec.onuIndex} eth 1 vlan ${spec.vlanId}`,
        },
        {
          step: 4,
          key: 'sla',
          label: `Enforce SLA Limits (${spec.downLimitMbps}M / ${spec.upLimitMbps}M)`,
          command: `ont sla-profile ${spec.portNumber} ${spec.onuIndex} down-pir ${downKbps} up-pir ${upKbps}`,
        },
        {
          step: 5,
          key: 'description',
          label: 'Sync Subscriber Label',
          command: `ont desc ${spec.portNumber} ${spec.onuIndex} ${spec.name.replace(/\s+/g, '_')}`,
        },
        {
          step: 6,
          key: 'commit',
          label: 'Exit & Commit PON Config',
          command: 'quit',
        },
      ];

  return { spec, commands };
}
