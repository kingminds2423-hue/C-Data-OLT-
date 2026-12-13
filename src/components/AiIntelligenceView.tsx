import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Globe,
  ImagePlus,
  Link2,
  Loader2,
  Network,
  Radio,
  Scale,
  Search,
  Send,
  Sparkles,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import {
  AlarmEntry,
  CustomerProfile,
  FiberHealthAlert,
  FiberSplitterUnit,
  FieldWorkOrder,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';

interface AiIntelligenceViewProps {
  lang: 'en' | 'bn';
  onus: OnuDevice[];
  customers: CustomerProfile[];
  alarms: AlarmEntry[];
  fiberHealthAlerts: FiberHealthAlert[];
  fieldTasks: FieldWorkOrder[];
  fiberSplitters: FiberSplitterUnit[];
  systemInfo: OltSystemInfo;
  onInspectLine: (onu: OnuDevice) => void;
  onOpenFiberAudit: (onuId: string) => void;
  onOpenCustomersTab?: () => void;
  onOpenFieldStaffTab?: () => void;
  onNotify: (msg: string) => void;
}

type AiSubTab = 'search' | 'decisions' | 'research';
type SearchScope = 'all' | 'onu' | 'customer' | 'alert' | 'workorder' | 'splitter';

interface SmartSearchResult {
  id: string;
  entityType: 'onu' | 'customer' | 'alert' | 'workorder' | 'splitter';
  title: string;
  subtitle: string;
  similarity: number;
  matchPercent: number;
  meta: Record<string, unknown>;
}

interface DecisionAnswerNoul {
  type: 'noul';
  noul: number;
  confidence: number;
}

interface DecisionAnswerChoice {
  type: 'choice';
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
}

interface DecisionAnswerScore {
  type: 'score';
  score: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
  confidence: number;
}

interface EvaluatedDecisionItem {
  itemId: string;
  label: string;
  answers: Record<string, DecisionAnswerNoul | DecisionAnswerChoice | DecisionAnswerScore>;
  totalOutputTokens: number;
  contextMeta?: {
    onuId?: string;
    subtitle?: string;
    rxPowerDbm?: number | null;
    status?: string;
  };
}

interface ResearchTurn {
  id: string;
  interactionId?: string;
  prompt: string;
  thoughts: string;
  toolActivity: Array<{ type: string; summary: string }>;
  output: string;
  totalTokens: number | null;
  status: 'streaming' | 'completed' | 'error';
  error?: string;
}

function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      resolve({
        base64,
        mimeType: file.type || 'image/jpeg',
        previewUrl: dataUrl,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

export const AiIntelligenceView: React.FC<AiIntelligenceViewProps> = ({
  lang,
  onus,
  customers,
  alarms,
  fiberHealthAlerts,
  fieldTasks,
  fiberSplitters,
  systemInfo,
  onInspectLine,
  onOpenFiberAudit,
  onOpenCustomersTab,
  onOpenFieldStaffTab,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<AiSubTab>('search');

  // ===============================================================
  // 1. Smart Search & Match State (gemini-embedding-2)
  // ===============================================================
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<SearchScope>('all');
  const [searchTopK, setSearchTopK] = useState(12);
  const [searchImage, setSearchImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<SmartSearchResult[]>([]);
  const [searchStats, setSearchStats] = useState<{
    evaluatedCount: number;
    cacheHits: number;
    freshEmbeddings: number;
  } | null>(null);
  const searchFileRef = useRef<HTMLInputElement | null>(null);

  // ===============================================================
  // 2. Sort, Score & Decide State (gemini-decision-1)
  // ===============================================================
  const [decisionMode, setDecisionMode] = useState<'batch' | 'custom'>('batch');
  const [batchPreset, setBatchPreset] = useState<
    'faulty-onus' | 'fiber-alerts' | 'due-customers' | 'work-orders'
  >('faulty-onus');
  const [evaluatingBatch, setEvaluatingBatch] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [batchResults, setBatchResults] = useState<EvaluatedDecisionItem[]>([]);

  const [customIncidentText, setCustomIncidentText] = useState('');
  const [customIncidentImage, setCustomIncidentImage] = useState<{
    base64: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [evaluatingCustom, setEvaluatingCustom] = useState(false);
  const [customResult, setCustomResult] = useState<EvaluatedDecisionItem | null>(null);
  const customFileRef = useRef<HTMLInputElement | null>(null);

  // ===============================================================
  // 3. Web-Grounded Research State (gemini-4-hydrogen + Google Search + URL Context)
  // ===============================================================
  const [researchInput, setResearchInput] = useState('');
  const [referenceUrlsText, setReferenceUrlsText] = useState('');
  const [includeOltContext, setIncludeOltContext] = useState(true);
  const [researchTurns, setResearchTurns] = useState<ResearchTurn[]>([]);
  const [researchBusy, setResearchBusy] = useState(false);
  const [followUpInput, setFollowUpInput] = useState('');

  const onuById = useMemo(() => {
    const map: Record<string, OnuDevice> = {};
    for (const o of onus) map[o.id] = o;
    return map;
  }, [onus]);

  // Pre-build searchable corpus from live OLT/CRM/Field state
  const fullSearchCorpus = useMemo(() => {
    const items: Array<{
      id: string;
      entityType: SearchCandidateType;
      title: string;
      subtitle: string;
      searchableText: string;
      meta: Record<string, unknown>;
    }> = [];

    if (searchScope === 'all' || searchScope === 'onu') {
      for (const o of onus) {
        items.push({
          id: `onu:${o.id}`,
          entityType: 'onu',
          title: `${o.name} (${o.ponPortId} #${o.onuIndex})`,
          subtitle: `MAC ${o.mac} · Status ${o.status} · RX ${
            o.rxPowerDbm !== null ? `${o.rxPowerDbm.toFixed(2)} dBm` : 'LOS'
          } · ${(o.distanceKm * 1000).toFixed(0)}m · ${o.location}`,
          searchableText: [
            `ONU device ${o.name} model ${o.model}`,
            `PON port ${o.ponPortId} index ${o.onuIndex}`,
            `MAC ${o.mac} SN ${o.sn} IP ${o.ip}`,
            `Status ${o.status} RX power ${o.rxPowerDbm ?? 'LOS'} dBm TX ${o.txPowerDbm ?? 'N/A'} dBm`,
            `Fiber distance ${o.distanceKm} km VLAN ${o.vlanId} Location ${o.location}`,
            `Splitter ${o.splitterRatio} TJ count ${o.tjCount} Packet loss ${o.packetLossPct}% CRC ${o.crcErrors}`,
          ].join(' | '),
          meta: { onuId: o.id, ponPortId: o.ponPortId, status: o.status, rxPowerDbm: o.rxPowerDbm },
        });
      }
    }

    if (searchScope === 'all' || searchScope === 'customer') {
      for (const c of customers) {
        const linked = c.linkedOnuId ? onuById[c.linkedOnuId] : undefined;
        items.push({
          id: `customer:${c.id}`,
          entityType: 'customer',
          title: `${c.fullName} (${c.customerCode})`,
          subtitle: `${c.areaZone} · ${c.packageName} · Billing: ${c.billingStatus} · Connection: ${
            c.connectionStatus || linked?.status || 'Unknown'
          } · Phone: ${c.phone}`,
          searchableText: [
            `Subscriber customer ${c.fullName} code ${c.customerCode} NAS ${c.nasServer || ''}`,
            `Area ${c.areaZone} address ${c.address} phone ${c.phone}`,
            `Package ${c.packageName} speed ${c.lastSpeedDownMbps ?? linked?.downLimitMbps ?? 'N/A'}/${
              c.lastSpeedUpMbps ?? linked?.upLimitMbps ?? 'N/A'
            } Mbps`,
            `Billing ${c.billingStatus} monthly ${c.monthlyFeeBdt} BDT balance ${c.balanceBdt ?? 0} BDT`,
            `Connection ${c.connectionStatus || linked?.status || 'Unknown'} RX ${
              linked?.rxPowerDbm ?? 'N/A'
            } dBm Router MAC ${c.routerMac || ''}`,
          ].join(' | '),
          meta: {
            customerId: c.id,
            linkedOnuId: c.linkedOnuId || null,
            billingStatus: c.billingStatus,
          },
        });
      }
    }

    if (searchScope === 'all' || searchScope === 'alert') {
      for (const a of alarms) {
        items.push({
          id: `alarm:${a.id}`,
          entityType: 'alert',
          title: `[${a.level}] ${a.name} · ${a.source}`,
          subtitle: `${a.details} · ${a.time}`,
          searchableText: `OLT Alarm level ${a.level} name ${a.name} device ${a.deviceType} source ${a.source} details ${a.details} time ${a.time}`,
          meta: { level: a.level },
        });
      }
      for (const fh of fiberHealthAlerts) {
        items.push({
          id: `falert:${fh.id}`,
          entityType: 'alert',
          title: `[Fiber ${fh.severity}] ${fh.onuName} (${fh.ponPortId})`,
          subtitle: `${fh.reason} · Drop ${fh.dropDbm.toFixed(2)} dB · ${fh.distanceMeters}m`,
          searchableText: `Fiber Health Alert ${fh.severity} ONU ${fh.onuName} ${fh.ponPortId} MAC ${fh.onuMac} distance ${fh.distanceMeters}m drop ${fh.dropDbm} dB previous ${fh.previousRxDbm} dBm current ${fh.currentRxDbm} dBm ${fh.reason}`,
          meta: { onuId: fh.onuId, severity: fh.severity },
        });
      }
    }

    if (searchScope === 'all' || searchScope === 'workorder') {
      for (const t of fieldTasks) {
        items.push({
          id: `workorder:${t.id}`,
          entityType: 'workorder',
          title: `${t.customerName || t.title} — ${t.issueType} (${t.status})`,
          subtitle: `${t.areaZone} · Assigned: ${t.assignedStaffName || 'Unassigned'} · ${t.fieldNotes}`,
          searchableText: `Field Work Order ${t.title} ${t.issueType} priority ${t.priority} status ${t.status} customer ${
            t.customerName || ''
          } area ${t.areaZone} staff ${t.assignedStaffName || ''} notes ${t.fieldNotes} ${
            t.repairAction || ''
          }`,
          meta: { onuId: t.onuId || null, status: t.status, priority: t.priority },
        });
      }
    }

    if (searchScope === 'all' || searchScope === 'splitter') {
      for (const s of fiberSplitters) {
        items.push({
          id: `splitter:${s.id}`,
          entityType: 'splitter',
          title: `${s.name} (${s.ratio} · ${s.ponPortId})`,
          subtitle: `${s.tgBoxName} · ${s.locationArea} · Capacity ${s.capacity} legs${
            s.inputSource ? ` · Input ${s.inputSource}` : ''
          }`,
          searchableText: `Fiber Splitter ${s.name} ratio ${s.ratio} PON ${s.ponPortId} TJ Box ${s.tgBoxName} area ${s.locationArea} capacity ${s.capacity} input ${
            s.inputSource || ''
          } loss ${s.feederLossDb ?? ''} dB ${s.notes || ''}`,
          meta: { ponPortId: s.ponPortId },
        });
      }
    }

    return items;
  }, [onus, onuById, customers, alarms, fiberHealthAlerts, fieldTasks, fiberSplitters, searchScope]);

  const handleRunSmartSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q && !searchImage) {
      setSearchError(
        lang === 'bn'
          ? 'সার্চ করার জন্য কিছু লিখুন অথবা ছবি সংযুক্ত করুন।'
          : 'Enter a semantic query or attach a photo to search.'
      );
      return;
    }
    if (overrideQuery !== undefined) {
      setSearchQuery(overrideQuery);
    }
    setSearching(true);
    setSearchError(null);
    try {
      const resp = await fetch('/api/ai/smart-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queryText: q,
          queryImageBase64: searchImage?.base64,
          queryImageMimeType: searchImage?.mimeType,
          topK: searchTopK,
          items: fullSearchCorpus,
        }),
      });
      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        results?: SmartSearchResult[];
        evaluatedCount?: number;
        cacheHits?: number;
        freshEmbeddings?: number;
      } | null;

      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Smart Search failed (HTTP ${resp.status})`);
      }

      setSearchResults(data.results || []);
      setSearchStats({
        evaluatedCount: data.evaluatedCount ?? fullSearchCorpus.length,
        cacheHits: data.cacheHits ?? 0,
        freshEmbeddings: data.freshEmbeddings ?? 0,
      });
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Smart Search request failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleEvaluateBatch = async () => {
    setEvaluatingBatch(true);
    setDecisionError(null);

    let batchItems: Array<{
      itemId: string;
      label: string;
      payload: Record<string, unknown>;
      contextMeta: EvaluatedDecisionItem['contextMeta'];
    }> = [];

    if (batchPreset === 'faulty-onus') {
      const candidates = [...onus]
        .sort((a, b) => {
          const scoreA =
            (a.status !== 'Online' ? 10 : 0) +
            (a.rxPowerDbm !== null && a.rxPowerDbm < -25 ? 5 : 0) +
            a.crcErrors;
          const scoreB =
            (b.status !== 'Online' ? 10 : 0) +
            (b.rxPowerDbm !== null && b.rxPowerDbm < -25 ? 5 : 0) +
            b.crcErrors;
          return scoreB - scoreA;
        })
        .slice(0, 12);

      batchItems = candidates.map((o) => ({
        itemId: o.id,
        label: `${o.name} (${o.ponPortId} #${o.onuIndex})`,
        payload: {
          type: 'onu_telemetry',
          name: o.name,
          ponPortId: o.ponPortId,
          status: o.status,
          active: o.active,
          rxPowerDbm: o.rxPowerDbm,
          txPowerDbm: o.txPowerDbm,
          oltRxPowerDbm: o.oltRxPowerDbm,
          distanceMeters: Math.round(o.distanceKm * 1000),
          packetLossPct: o.packetLossPct,
          crcErrors: o.crcErrors,
          location: o.location,
          splitterRatio: o.splitterRatio,
        },
        contextMeta: {
          onuId: o.id,
          subtitle: `${o.ponPortId} · ${o.location} · ${(o.distanceKm * 1000).toFixed(0)}m`,
          rxPowerDbm: o.rxPowerDbm,
          status: o.status,
        },
      }));
    } else if (batchPreset === 'fiber-alerts') {
      batchItems = fiberHealthAlerts.slice(0, 12).map((a) => ({
        itemId: a.id,
        label: `${a.onuName} (${a.ponPortId})`,
        payload: {
          type: 'fiber_health_alert',
          severity: a.severity,
          ponPortId: a.ponPortId,
          dropDbm: a.dropDbm,
          currentRxDbm: a.currentRxDbm,
          previousRxDbm: a.previousRxDbm,
          distanceMeters: a.distanceMeters,
          reason: a.reason,
          acknowledged: a.acknowledged,
        },
        contextMeta: {
          onuId: a.onuId,
          subtitle: `${a.ponPortId} · Drop ${a.dropDbm.toFixed(2)} dB · ${a.distanceMeters}m`,
          rxPowerDbm: a.currentRxDbm,
          status: a.severity,
        },
      }));
    } else if (batchPreset === 'due-customers') {
      const candidates = customers
        .filter(
          (c) =>
            c.billingStatus !== 'Active' ||
            c.connectionStatus !== 'Online' ||
            (typeof c.balanceBdt === 'number' && c.balanceBdt < 0)
        )
        .slice(0, 12);
      batchItems = candidates.map((c) => {
        const linked = c.linkedOnuId ? onuById[c.linkedOnuId] : undefined;
        return {
          itemId: c.id,
          label: `${c.fullName} (${c.customerCode})`,
          payload: {
            type: 'subscriber_record',
            customerCode: c.customerCode,
            areaZone: c.areaZone,
            packageName: c.packageName,
            billingStatus: c.billingStatus,
            monthlyFeeBdt: c.monthlyFeeBdt,
            balanceBdt: c.balanceBdt ?? 0,
            connectionStatus: c.connectionStatus || linked?.status || 'Unknown',
            rxPowerDbm: linked?.rxPowerDbm ?? null,
            lastSpeedPingMs: c.lastSpeedPingMs ?? null,
          },
          contextMeta: {
            onuId: c.linkedOnuId || undefined,
            subtitle: `${c.areaZone} · Billing: ${c.billingStatus} (৳${c.monthlyFeeBdt})`,
            rxPowerDbm: linked?.rxPowerDbm ?? null,
            status: c.connectionStatus || linked?.status || 'Unknown',
          },
        };
      });
    } else {
      batchItems = fieldTasks.slice(0, 12).map((t) => ({
        itemId: t.id,
        label: `${t.customerName || t.title} — ${t.issueType}`,
        payload: {
          type: 'field_work_order',
          title: t.title,
          issueType: t.issueType,
          priority: t.priority,
          status: t.status,
          areaZone: t.areaZone,
          assignedStaffName: t.assignedStaffName || 'Unassigned',
          fieldNotes: t.fieldNotes,
          rxPowerDbm: t.beforeSnapshot?.rxPowerDbm ?? null,
        },
        contextMeta: {
          onuId: t.onuId || undefined,
          subtitle: `${t.areaZone} · ${t.assignedStaffName || 'Unassigned'} · ${t.status}`,
          rxPowerDbm: t.beforeSnapshot?.rxPowerDbm ?? null,
          status: t.priority,
        },
      }));
    }

    if (batchItems.length === 0) {
      setEvaluatingBatch(false);
      setDecisionError(
        lang === 'bn'
          ? 'নির্বাচিত ক্যাটাগরিতে মূল্যায়নের জন্য কোনো রেকর্ড পাওয়া যায়নি।'
          : 'No matching records found in this preset to evaluate.'
      );
      return;
    }

    const metaById = new Map(batchItems.map((b) => [b.itemId, b.contextMeta]));

    try {
      const resp = await fetch('/api/ai/decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: batchItems.map(({ itemId, label, payload }) => ({ itemId, label, payload })),
          questions: {
            needs_dispatch: {
              type: 'noul',
              instructions:
                'Does this FTTH OLT/subscriber record require urgent field technician or NOC intervention?',
              criteria: {
                true_description:
                  'Active outage (LOS/Offline), critical optical loss (< -26 dBm), severe drop >= 3 dB, or unresolved high-priority work order.',
                false_description:
                  'Healthy optical signal (-15 to -24.5 dBm) or pure billing hold without physical fiber fault.',
              },
            },
            fault_domain: {
              type: 'choice',
              instructions: 'Classify the primary operational root cause or handling domain.',
              criteria: {
                optical_fiber_cut: 'LOS disconnection, sudden huge drop, or suspected fiber break/splice break.',
                weak_rx_splice_loss: 'Online or flapping ONU with high attenuation (RX worse than -25 dBm).',
                olt_pon_hardware: 'CRC errors, high packet loss, or SFP/PON board anomaly.',
                power_adapter_outage: 'Dying Gasp or local customer CPE/adapter power loss.',
                billing_or_suspension: 'Due invoice, suspended PPPoE account, or administrative disconnect.',
                other: 'Healthy device or unrelated maintenance note.',
              },
            },
            priority_level: {
              type: 'score',
              instructions: 'Rate overall operational urgency on the 0-to-4 SLA rubric.',
              criteria: [
                'Healthy: normal optical telemetry and billing.',
                'Low: minor monitoring note or overdue billing follow-up.',
                'Moderate: mild attenuation (-24.5 to -26 dBm) or preventative splice check.',
                'High: customer offline, severe attenuation (< -26 dBm), or active alert.',
                'Critical: LOS backbone/feeder cut risk or urgent multi-impact fault.',
              ],
            },
          },
        }),
      });

      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        results?: EvaluatedDecisionItem[];
      } | null;

      if (!resp.ok || !data?.ok) {
        throw new Error(data?.error || `Decisions API failed (HTTP ${resp.status})`);
      }

      const enriched = (data.results || [])
        .map((r) => ({
          ...r,
          contextMeta: metaById.get(r.itemId),
        }))
        .sort((a, b) => {
          const sa = a.answers?.priority_level?.type === 'score' ? a.answers.priority_level.score : 0;
          const sb = b.answers?.priority_level?.type === 'score' ? b.answers.priority_level.score : 0;
          return sb - sa;
        });

      setBatchResults(enriched);
      onNotify(
        lang === 'bn'
          ? `${enriched.length}টি রেকর্ড gemini-decision-1 দিয়ে স্কোর ও র‍্যাঙ্ক করা হয়েছে।`
          : `Scored and sorted ${enriched.length} items with gemini-decision-1.`
      );
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Decisions evaluation failed.');
    } finally {
      setEvaluatingBatch(false);
    }
  };

  const handleEvaluateCustomIncident = async () => {
    if (!customIncidentText.trim() && !customIncidentImage) {
      setDecisionError(
        lang === 'bn'
          ? 'ঘটনার বিবরণ লিখুন অথবা ছবি আপলোড করুন।'
          : 'Enter an incident/ticket description or attach a field photo.'
      );
      return;
    }

    setEvaluatingCustom(true);
    setDecisionError(null);
    try {
      const resp = await fetch('/api/ai/decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              itemId: 'custom-ticket',
              label: 'Custom Incident Evaluation',
              payload:
                customIncidentText.trim() ||
                'Inspect attached field equipment or fiber splice photo.',
              imageBase64: customIncidentImage?.base64,
              imageMimeType: customIncidentImage?.mimeType,
            },
          ],
          questions: {
            physical_damage_or_fault: {
              type: 'noul',
              instructions:
                'Does the description or photo show physical fiber damage, connector fault, or urgent service outage?',
              criteria: {
                true_description: 'Broken/bent fiber, LOS red LED, damaged splitter/TJ, or hard outage.',
                false_description: 'Billing inquiry, speed upgrade request, or healthy equipment.',
              },
            },
            route_team: {
              type: 'choice',
              instructions: 'Which ISP operations team should receive this ticket?',
              criteria: {
                fiber_splicing_team: 'Physical drop cable cut, TJ splice loss, or outdoor distribution fault.',
                noc_olt_engineering: 'OLT PON port, VLAN profile, PPPoE session, or SFP uplink issue.',
                billing_and_accounts: 'Package renewal, invoice due, or account suspension.',
                customer_support_desk: 'Router Wi-Fi password, basic reboot guidance, or general inquiry.',
                other: 'Unclassified or non-operational request.',
              },
            },
            sla_urgency: {
              type: 'score',
              instructions: 'Rate SLA escalation urgency from 0 (lowest) to 4 (critical).',
              criteria: [
                'Routine informational request.',
                'Low priority: schedule during regular business hours.',
                'Moderate: resolve within 24 hours.',
                'High: customer hard down, dispatch today.',
                'Critical: backbone/distribution outage or safety hazard.',
              ],
            },
          },
        }),
      });

      const data = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        results?: EvaluatedDecisionItem[];
      } | null;

      if (!resp.ok || !data?.ok || !data.results?.[0]) {
        throw new Error(data?.error || `Decisions API failed (HTTP ${resp.status})`);
      }

      setCustomResult(data.results[0]);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Custom decision evaluation failed.');
    } finally {
      setEvaluatingCustom(false);
    }
  };

  const buildSnapshotSummary = () => {
    const onlineCount = onus.filter((o) => o.status === 'Online').length;
    const losCount = onus.filter((o) => o.status === 'LOS').length;
    const weakCount = onus.filter((o) => o.rxPowerDbm !== null && o.rxPowerDbm < -25).length;
    return [
      `OLT Hostname: ${systemInfo.hostname} (${systemInfo.model}, FW ${systemInfo.firmwareVersion})`,
      `ONUs: ${onus.length} total (${onlineCount} Online, ${losCount} LOS, ${weakCount} Weak RX < -25 dBm)`,
      `Subscribers: ${customers.length} (${customers.filter((c) => c.billingStatus === 'Due').length} Due)`,
      `Active Fiber Alerts: ${fiberHealthAlerts.length}, Open Field Work Orders: ${fieldTasks.filter((t) => t.status !== 'verified-resolved').length}`,
    ].join('\n');
  };

  const handleRunResearch = async (promptText: string, previousInteractionId?: string) => {
    const q = promptText.trim();
    if (!q || researchBusy) return;

    const turnId = `turn-${Date.now()}`;
    const urls = referenceUrlsText
      .split(/[\n,\s]+/)
      .map((u) => u.trim())
      .filter((u) => /^https?:\/\//i.test(u))
      .slice(0, 5);

    setResearchBusy(true);
    setResearchTurns((prev) => [
      ...prev,
      {
        id: turnId,
        prompt: q,
        thoughts: '',
        toolActivity: [],
        output: '',
        totalTokens: null,
        status: 'streaming',
      },
    ]);

    if (!previousInteractionId) {
      setResearchInput('');
    } else {
      setFollowUpInput('');
    }

    try {
      const resp = await fetch('/api/ai/research/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          urls,
          previousInteractionId,
          contextSummary: includeOltContext ? buildSnapshotSummary() : '',
        }),
      });

      if (!resp.ok || !resp.body) {
        const errPayload = (await resp.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errPayload?.error || `Research request failed (HTTP ${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const payloadStr = line.slice(5).trim();
            if (!payloadStr) continue;
            try {
              const payload = JSON.parse(payloadStr) as Record<string, unknown>;
              if (currentEvent === 'created' && typeof payload.interactionId === 'string') {
                setResearchTurns((prev) =>
                  prev.map((t) =>
                    t.id === turnId ? { ...t, interactionId: String(payload.interactionId) } : t
                  )
                );
              } else if (currentEvent === 'thought_delta' && typeof payload.text === 'string') {
                setResearchTurns((prev) =>
                  prev.map((t) =>
                    t.id === turnId ? { ...t, thoughts: t.thoughts + payload.text } : t
                  )
                );
              } else if (currentEvent === 'tool_step' && typeof payload.summary === 'string') {
                setResearchTurns((prev) =>
                  prev.map((t) =>
                    t.id === turnId
                      ? {
                          ...t,
                          toolActivity: [
                            ...t.toolActivity,
                            {
                              type: String(payload.type || 'tool'),
                              summary: String(payload.summary),
                            },
                          ],
                        }
                      : t
                  )
                );
              } else if (currentEvent === 'text_delta' && typeof payload.text === 'string') {
                setResearchTurns((prev) =>
                  prev.map((t) =>
                    t.id === turnId ? { ...t, output: t.output + payload.text } : t
                  )
                );
              } else if (currentEvent === 'completed') {
                setResearchTurns((prev) =>
                  prev.map((t) =>
                    t.id === turnId
                      ? {
                          ...t,
                          interactionId:
                            typeof payload.interactionId === 'string' && payload.interactionId
                              ? payload.interactionId
                              : t.interactionId,
                          output:
                            typeof payload.fullOutput === 'string' && payload.fullOutput
                              ? payload.fullOutput
                              : t.output,
                          thoughts:
                            Array.isArray(payload.thoughtSummaries) &&
                            payload.thoughtSummaries.length > 0
                              ? (payload.thoughtSummaries as string[]).join('\n\n')
                              : t.thoughts,
                          toolActivity:
                            Array.isArray(payload.toolActivity) && payload.toolActivity.length > 0
                              ? (payload.toolActivity as Array<{ type: string; summary: string }>)
                              : t.toolActivity,
                          totalTokens:
                            typeof payload.totalTokens === 'number' ? payload.totalTokens : null,
                          status: 'completed',
                        }
                      : t
                  )
                );
              } else if (currentEvent === 'error') {
                setResearchTurns((prev) =>
                  prev.map((t) =>
                    t.id === turnId
                      ? {
                          ...t,
                          status: 'error',
                          error: String(payload.error || 'Research stream failed.'),
                        }
                      : t
                  )
                );
              }
            } catch {
              // ignore malformed chunk
            }
          }
        }
      }

      setResearchTurns((prev) =>
        prev.map((t) =>
          t.id === turnId && t.status === 'streaming'
            ? { ...t, status: t.error ? 'error' : 'completed' }
            : t
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Research request failed.';
      setResearchTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, status: 'error', error: msg } : t))
      );
    } finally {
      setResearchBusy(false);
    }
  };

  const latestCompletedInteractionId = useMemo(() => {
    for (let i = researchTurns.length - 1; i >= 0; i--) {
      if (researchTurns[i].interactionId && researchTurns[i].status === 'completed') {
        return researchTurns[i].interactionId;
      }
    }
    return undefined;
  }, [researchTurns]);

  return (
    <div className="space-y-4">
      {/* Header Strip */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-cyan-400" />
            <span>
              {lang === 'bn'
                ? 'এআই অপারেশন ও নেটওয়ার্ক ইন্টেলিজেন্স'
                : 'AI Network Operations & Decision Suite'}
            </span>
          </h2>
          <p className="text-xs text-[#A59ED2] mt-1">
            {lang === 'bn'
              ? 'স্মার্ট সিমান্টিক সার্চ, ক্যালিব্রেটেড ফল্ট স্কোরিং এবং গুগল সার্চ-গ্রাউন্ডেড রিসার্চ।'
              : 'Semantic multimodal search, calibrated zero-token fault scoring, and web-grounded technical research.'}
          </p>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 bg-[#100B2C] p-1 rounded-xl border border-[#2D2468]">
          {(
            [
              {
                id: 'search',
                icon: Search,
                en: 'Smart Search',
                bn: 'স্মার্ট সার্চ',
              },
              {
                id: 'decisions',
                icon: Scale,
                en: 'Sort, Score & Decide',
                bn: 'স্কোর ও ডিসিশন',
              },
              {
                id: 'research',
                icon: Globe,
                en: 'Grounded Research',
                bn: 'রিসার্চ',
              },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-[#B8B1DF] hover:text-white hover:bg-[#1B1449]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? t.bn : t.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =============================================================== */}
      {/* TAB 1: SMART SEARCH & MATCH (gemini-embedding-2)                */}
      {/* =============================================================== */}
      {subTab === 'search' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Search className="w-4 h-4" />
                <span>Semantic &amp; Multimodal Matching · gemini-embedding-2</span>
              </div>
              <span className="text-[11px] font-mono text-[#9E97C8] tabular-nums">
                Corpus: {fullSearchCorpus.length} live records
              </span>
            </div>

            <div className="flex flex-col md:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#8E86BE] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleRunSmartSearch();
                  }}
                  placeholder={
                    lang === 'bn'
                      ? 'যেমন: দুর্বল অপটিক্যাল সিগন্যাল ও লস কাস্টমার বা বকেয়া বিল...'
                      : 'Describe what to find: e.g., weak optical signal ONUs near splice loss or due subscribers...'
                  }
                  className="w-full rounded-xl bg-[#100B2C] border border-[#342B75] pl-9 pr-3 py-2.5 text-sm text-white placeholder-[#7C74AC] focus:outline-none focus:border-cyan-400"
                />
              </div>

              <select
                value={searchScope}
                onChange={(e) => setSearchScope(e.target.value as SearchScope)}
                aria-label="Search Scope"
                className="rounded-xl bg-[#100B2C] border border-[#342B75] px-3 py-2 text-xs text-white"
              >
                <option value="all">All Records ({onus.length + customers.length + fiberHealthAlerts.length + fieldTasks.length + fiberSplitters.length})</option>
                <option value="onu">ONUs Only ({onus.length})</option>
                <option value="customer">Customers Only ({customers.length})</option>
                <option value="alert">Alarms &amp; Fiber Alerts ({alarms.length + fiberHealthAlerts.length})</option>
                <option value="workorder">Field Work Orders ({fieldTasks.length})</option>
                <option value="splitter">Fiber Splitters ({fiberSplitters.length})</option>
              </select>

              <select
                value={searchTopK}
                onChange={(e) => setSearchTopK(Number(e.target.value))}
                aria-label="Top Results"
                className="rounded-xl bg-[#100B2C] border border-[#342B75] px-3 py-2 text-xs text-white font-mono"
              >
                <option value={8}>Top 8</option>
                <option value={12}>Top 12</option>
                <option value={25}>Top 25</option>
              </select>

              <input
                ref={searchFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const read = await readFileAsBase64(file);
                  setSearchImage({ ...read, name: file.name });
                }}
              />
              <button
                type="button"
                onClick={() => searchFileRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#100B2C] hover:bg-[#1E1752] border border-[#342B75] text-xs font-medium text-cyan-200 cursor-pointer shrink-0"
              >
                <ImagePlus className="w-4 h-4" />
                <span>{searchImage ? 'Change Photo' : 'Match Photo'}</span>
              </button>

              <button
                type="button"
                disabled={searching}
                onClick={() => void handleRunSmartSearch()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-bold text-xs cursor-pointer shrink-0"
              >
                {searching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
                <span>{searching ? 'Matching...' : 'Run Match'}</span>
              </button>
            </div>

            {searchImage && (
              <div className="flex items-center gap-3 rounded-lg bg-[#100B2C] border border-[#2F266D] p-2.5 text-xs">
                <img
                  src={searchImage.previewUrl}
                  alt="Query preview"
                  className="w-12 h-12 rounded object-cover border border-[#3A3180]"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-white font-medium truncate">{searchImage.name}</div>
                  <div className="text-[11px] text-[#9E97C8]">
                    Multimodal image + text embedding match enabled
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSearchImage(null)}
                  className="p-1.5 rounded text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Quick Semantic Query Chips */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[#8E86BE] mr-1">Try:</span>
              {[
                'Weak optical signal below -26 dBm needing splice inspection',
                'LOS disconnection or fiber break emergency',
                'Due or suspended billing subscribers',
                'High CRC error or packet loss on PON port',
                'Near capacity 1:8 splitter needing expansion',
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => void handleRunSmartSearch(sample)}
                  className="px-2.5 py-1 rounded-lg bg-[#110C2E] hover:bg-[#231B59] border border-[#312872] text-[#C8C2EC] cursor-pointer transition-colors"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>

          {searchError && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/50 p-4 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Smart Search Error</div>
                <div className="mt-0.5">{searchError}</div>
              </div>
            </div>
          )}

          {searchResults.length > 0 && (
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold text-white">
                  Top {searchResults.length} Semantic Matches
                </div>
                {searchStats && (
                  <div className="font-mono text-[11px] text-[#9E97C8] tabular-nums">
                    Evaluated {searchStats.evaluatedCount} · Cache hits {searchStats.cacheHits} · Fresh{' '}
                    {searchStats.freshEmbeddings}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {searchResults.map((res) => {
                  const onuId =
                    typeof res.meta?.onuId === 'string'
                      ? res.meta.onuId
                      : typeof res.meta?.linkedOnuId === 'string'
                      ? res.meta.linkedOnuId
                      : null;
                  const linkedOnu = onuId ? onuById[onuId] : undefined;

                  return (
                    <div
                      key={res.id}
                      className="rounded-xl bg-[#100B2C] border border-[#2D2468] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-[10px] font-mono uppercase text-cyan-300">
                              {res.entityType}
                            </span>
                            <h4 className="font-bold text-xs sm:text-sm text-white truncate">
                              {res.title}
                            </h4>
                          </div>
                          <p className="text-[11px] text-[#A59ED2] mt-1">{res.subtitle}</p>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="font-mono text-sm font-bold text-cyan-300 tabular-nums">
                            {(res.similarity * 100).toFixed(1)}%
                          </div>
                          <div className="text-[10px] text-[#8E86BE]">cosine</div>
                        </div>
                      </div>

                      <div className="w-full h-1.5 rounded-full bg-[#1C1647] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-500 to-emerald-400"
                          style={{
                            width: `${Math.max(8, Math.min(100, Math.round(res.similarity * 100)))}%`,
                          }}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                        {linkedOnu && (
                          <>
                            <button
                              type="button"
                              onClick={() => onInspectLine(linkedOnu)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1B144D] hover:bg-[#281F6C] border border-[#3B308C] text-cyan-200 cursor-pointer"
                            >
                              <Activity className="w-3 h-3" />
                              <span>Line / TJ</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenFiberAudit(linkedOnu.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-violet-600/30 hover:bg-violet-600/50 border border-violet-400/40 text-violet-100 cursor-pointer"
                            >
                              <Radio className="w-3 h-3" />
                              <span>OTDR Audit</span>
                            </button>
                          </>
                        )}
                        {res.entityType === 'customer' && onOpenCustomersTab && (
                          <button
                            type="button"
                            onClick={onOpenCustomersTab}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 cursor-pointer"
                          >
                            <Users className="w-3 h-3" />
                            <span>Open CRM</span>
                          </button>
                        )}
                        {res.entityType === 'workorder' && onOpenFieldStaffTab && (
                          <button
                            type="button"
                            onClick={onOpenFieldStaffTab}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 cursor-pointer"
                          >
                            <Wrench className="w-3 h-3" />
                            <span>Field Staff</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =============================================================== */}
      {/* TAB 2: SORT, SCORE & DECIDE (gemini-decision-1)                 */}
      {/* =============================================================== */}
      {subTab === 'decisions' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Scale className="w-4 h-4" />
                <span>Calibrated Decisions &amp; Rubric Ranking · gemini-decision-1</span>
              </div>

              <div className="flex items-center gap-1.5 bg-[#100B2C] p-1 rounded-lg border border-[#2D2468] text-xs">
                <button
                  type="button"
                  onClick={() => setDecisionMode('batch')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    decisionMode === 'batch' ? 'bg-cyan-500 text-slate-950' : 'text-[#B8B1DF]'
                  }`}
                >
                  Live Network Triage
                </button>
                <button
                  type="button"
                  onClick={() => setDecisionMode('custom')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    decisionMode === 'custom' ? 'bg-cyan-500 text-slate-950' : 'text-[#B8B1DF]'
                  }`}
                >
                  Single Incident / Photo
                </button>
              </div>
            </div>

            {decisionMode === 'batch' ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {(
                    [
                      { id: 'faulty-onus', label: `Faulty / Weak ONUs (${onus.length})` },
                      { id: 'fiber-alerts', label: `Fiber Health Alerts (${fiberHealthAlerts.length})` },
                      { id: 'due-customers', label: `Due / Offline Subscribers` },
                      { id: 'work-orders', label: `Field Work Orders (${fieldTasks.length})` },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setBatchPreset(p.id)}
                      className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-colors ${
                        batchPreset === p.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                          : 'bg-[#100B2C] border-[#322975] text-[#B8B1DF] hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={evaluatingBatch}
                  onClick={() => void handleEvaluateBatch()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {evaluatingBatch ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Cpu className="w-4 h-4" />
                  )}
                  <span>{evaluatingBatch ? 'Scoring Batch...' : 'Score & Rank Batch'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3 pt-1">
                <textarea
                  rows={3}
                  value={customIncidentText}
                  onChange={(e) => setCustomIncidentText(e.target.value)}
                  placeholder="Paste customer complaint, OLT syslog alert, or field inspection note..."
                  className="w-full rounded-xl bg-[#100B2C] border border-[#342B75] p-3 text-xs sm:text-sm text-white placeholder-[#7C74AC] focus:outline-none focus:border-cyan-400"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      ref={customFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const read = await readFileAsBase64(file);
                        setCustomIncidentImage({ ...read, name: file.name });
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => customFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#100B2C] hover:bg-[#1E1752] border border-[#342B75] text-xs text-cyan-200 cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4" />
                      <span>
                        {customIncidentImage ? customIncidentImage.name : 'Attach Field Photo (Optional)'}
                      </span>
                    </button>
                    {customIncidentImage && (
                      <button
                        type="button"
                        onClick={() => setCustomIncidentImage(null)}
                        className="text-xs text-rose-300 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={evaluatingCustom}
                    onClick={() => void handleEvaluateCustomIncident()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    {evaluatingCustom ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Scale className="w-4 h-4" />
                    )}
                    <span>{evaluatingCustom ? 'Evaluating...' : 'Run Decision Rubric'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {decisionError && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/50 p-4 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Decisions API Error</div>
                <div className="mt-0.5">{decisionError}</div>
              </div>
            </div>
          )}

          {/* Batch Results Ranked List */}
          {decisionMode === 'batch' && batchResults.length > 0 && (
            <div className="space-y-2.5">
              {batchResults.map((item, idx) => {
                const dispatch = item.answers.needs_dispatch as DecisionAnswerNoul | undefined;
                const domain = item.answers.fault_domain as DecisionAnswerChoice | undefined;
                const priority = item.answers.priority_level as DecisionAnswerScore | undefined;
                const scoreVal = priority?.type === 'score' ? priority.score : 0;
                const linkedOnu = item.contextMeta?.onuId
                  ? onuById[item.contextMeta.onuId]
                  : undefined;

                const severityBadge =
                  scoreVal >= 3
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                    : scoreVal >= 2
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200';

                return (
                  <div
                    key={item.itemId}
                    className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#100B2C] text-cyan-300 border border-[#322975]">
                          #{idx + 1}
                        </span>
                        <h4 className="font-bold text-sm text-white truncate">{item.label}</h4>
                        <span
                          className={`px-2 py-0.5 rounded border font-mono text-[11px] font-bold tabular-nums ${severityBadge}`}
                        >
                          Urgency {scoreVal.toFixed(2)} / 4.00
                        </span>
                      </div>

                      {item.contextMeta?.subtitle && (
                        <div className="text-xs text-[#A59ED2]">{item.contextMeta.subtitle}</div>
                      )}

                      <div className="flex flex-wrap items-center gap-3 text-[11px] pt-1">
                        {dispatch && (
                          <span className="font-mono text-slate-200">
                            Dispatch Gate:{' '}
                            <strong
                              className={
                                dispatch.noul >= 0.65 ? 'text-rose-300' : 'text-emerald-300'
                              }
                            >
                              {dispatch.noul >= 0.65 ? 'YES' : 'NO'} ({Math.round(dispatch.noul * 100)}%)
                            </strong>
                          </span>
                        )}
                        {domain && (
                          <span className="font-mono text-slate-200">
                            Root Domain:{' '}
                            <strong className="text-cyan-300">
                              {domain.choice.replace(/_/g, ' ')}
                            </strong>{' '}
                            ({Math.round(domain.confidence * 100)}%)
                          </span>
                        )}
                        <span className="font-mono text-[#8E86BE]">
                          Output Tokens: {item.totalOutputTokens}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {linkedOnu && (
                        <>
                          <button
                            type="button"
                            onClick={() => onInspectLine(linkedOnu)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#100B2C] hover:bg-[#231B59] border border-[#362D7B] text-xs font-semibold text-cyan-200 cursor-pointer"
                          >
                            <Activity className="w-3.5 h-3.5" />
                            <span>Inspect Line</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenFiberAudit(linkedOnu.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 border border-violet-400/40 text-xs font-semibold text-violet-100 cursor-pointer"
                          >
                            <Radio className="w-3.5 h-3.5" />
                            <span>OTDR Audit</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Custom Single Evaluation Result */}
          {decisionMode === 'custom' && customResult && (
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm text-white">Calibrated Evaluation Breakdown</h4>
                <span className="text-[11px] font-mono text-[#9E97C8]">
                  Output tokens: {customResult.totalOutputTokens}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {Object.entries(customResult.answers).map(([key, ans]) => (
                  <div
                    key={key}
                    className="rounded-xl bg-[#100B2C] border border-[#2D2468] p-3.5 space-y-2"
                  >
                    <div className="text-[11px] font-mono uppercase text-cyan-300">
                      {key.replace(/_/g, ' ')}
                    </div>
                    {ans.type === 'noul' && (
                      <div>
                        <div className="text-lg font-bold text-white tabular-nums">
                          {ans.noul >= 0.5 ? 'YES' : 'NO'} · {Math.round(ans.noul * 100)}%
                        </div>
                        <div className="text-[11px] text-[#9E97C8]">
                          Confidence: {Math.round(ans.confidence * 100)}%
                        </div>
                      </div>
                    )}
                    {ans.type === 'choice' && (
                      <div className="space-y-1.5">
                        <div className="text-sm font-bold text-white">
                          {ans.choice.replace(/_/g, ' ')} ({Math.round(ans.confidence * 100)}%)
                        </div>
                        <div className="space-y-1">
                          {Object.entries(ans.probabilities)
                            .sort(([, a], [, b]) => b - a)
                            .slice(0, 4)
                            .map(([k, p]) => (
                              <div
                                key={k}
                                className="flex items-center justify-between text-[10.5px] font-mono text-[#B8B1DF]"
                              >
                                <span className="truncate">{k.replace(/_/g, ' ')}</span>
                                <span>{Math.round(p * 100)}%</span>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                    {ans.type === 'score' && (
                      <div className="space-y-1.5">
                        <div className="text-lg font-bold text-cyan-300 tabular-nums">
                          {ans.score.toFixed(2)} / {Math.max(1, Object.keys(ans.legend).length - 1)}
                        </div>
                        <div className="space-y-1">
                          {Object.entries(ans.probabilities).map(([lvl, p]) => (
                            <div
                              key={lvl}
                              className="flex items-center justify-between text-[10.5px] text-[#B8B1DF] gap-2"
                            >
                              <span className="truncate">{ans.legend[lvl] || `Level ${lvl}`}</span>
                              <span className="font-mono shrink-0">{Math.round(p * 100)}%</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =============================================================== */}
      {/* TAB 3: WEB-GROUNDED TECHNICAL RESEARCH (gemini-4-hydrogen)      */}
      {/* =============================================================== */}
      {subTab === 'research' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Globe className="w-4 h-4" />
                <span>Web-Grounded Research · gemini-4-hydrogen (Search &amp; URL Context)</span>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#C8C2EC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeOltContext}
                  onChange={(e) => setIncludeOltContext(e.target.checked)}
                  className="rounded border-[#40368A]"
                />
                <span>Include live OLT snapshot summary</span>
              </label>
            </div>

            <textarea
              rows={3}
              value={researchInput}
              onChange={(e) => setResearchInput(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'OLT, GPON SFP, ফাইবার লস বাজেট বা Mikrotik নিয়ে যেকোনো রিসার্চ প্রশ্ন লিখুন...'
                  : 'Ask a technical or ISP engineering research question (live Google Search & URL reading enabled)...'
              }
              className="w-full rounded-xl bg-[#100B2C] border border-[#342B75] p-3 text-xs sm:text-sm text-white placeholder-[#7C74AC] focus:outline-none focus:border-cyan-400"
            />

            <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-[#8E86BE] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={referenceUrlsText}
                  onChange={(e) => setReferenceUrlsText(e.target.value)}
                  placeholder="Optional reference URLs (space or comma separated)..."
                  className="w-full rounded-xl bg-[#100B2C] border border-[#342B75] pl-9 pr-3 py-2 text-xs text-white placeholder-[#7C74AC] focus:outline-none focus:border-cyan-400"
                />
              </div>

              <button
                type="button"
                disabled={researchBusy || !researchInput.trim()}
                onClick={() => void handleRunResearch(researchInput)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-bold text-xs cursor-pointer shrink-0"
              >
                {researchBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>{researchBusy ? 'Researching...' : 'Start Research'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[#8E86BE] mr-1">Presets:</span>
              {[
                'C-DATA FD1608S-B0 GPON Class C+ SFP DOM optical budget and RX threshold best practices',
                'Calculate 1:8 into 1:16 two-stage FTTH splitter insertion loss budget at 1490nm/1310nm',
                'Troubleshooting ONU Dying Gasp vs LOS alerts on GPON OLT networks',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setResearchInput(preset)}
                  className="px-2.5 py-1 rounded-lg bg-[#110C2E] hover:bg-[#231B59] border border-[#312872] text-[#C8C2EC] cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Research Proof-of-Work & Output Timeline */}
          {researchTurns.map((turn) => (
            <div
              key={turn.id}
              className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2 border-b border-[#2B2263] pb-2.5">
                <div className="font-semibold text-sm text-white">{turn.prompt}</div>
                <span
                  className={`shrink-0 px-2 py-0.5 rounded font-mono text-[10.5px] font-semibold ${
                    turn.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : turn.status === 'error'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-cyan-500/20 text-cyan-300'
                  }`}
                >
                  {turn.status === 'streaming'
                    ? 'Running...'
                    : turn.status === 'completed'
                    ? turn.totalTokens
                      ? `Completed · ${turn.totalTokens} tokens`
                      : 'Completed'
                    : 'Error'}
                </span>
              </div>

              {turn.toolActivity.length > 0 && (
                <div className="rounded-lg bg-[#100B2C] border border-[#2D2468] p-2.5 space-y-1 text-[11px]">
                  <div className="font-mono uppercase text-cyan-300 text-[10px]">
                    Grounding Tool Calls
                  </div>
                  {turn.toolActivity.map((act, idx) => (
                    <div key={idx} className="flex items-center gap-1.5 text-[#C8C2EC]">
                      <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className="truncate">{act.summary}</span>
                    </div>
                  ))}
                </div>
              )}

              {turn.thoughts && (
                <details className="rounded-lg bg-[#100B2C] border border-[#2D2468] p-2.5 text-[11px] text-[#A59ED2]">
                  <summary className="cursor-pointer font-semibold text-cyan-200 select-none">
                    Reasoning Steps
                  </summary>
                  <pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed">
                    {turn.thoughts}
                  </pre>
                </details>
              )}

              {turn.error ? (
                <div className="rounded-lg bg-rose-950/60 border border-rose-500/50 p-3 text-xs text-rose-200">
                  {turn.error}
                </div>
              ) : (
                <div className="rounded-lg bg-[#0E0927] border border-[#271F5B] p-3.5 text-xs sm:text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                  {turn.output || (turn.status === 'streaming' ? 'Gathering grounded sources...' : '')}
                </div>
              )}
            </div>
          ))}

          {latestCompletedInteractionId && (
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-3 flex items-center gap-2.5">
              <input
                type="text"
                value={followUpInput}
                onChange={(e) => setFollowUpInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && followUpInput.trim()) {
                    void handleRunResearch(followUpInput, latestCompletedInteractionId);
                  }
                }}
                placeholder="Ask a follow-up question in this research thread..."
                className="flex-1 rounded-xl bg-[#100B2C] border border-[#342B75] px-3 py-2 text-xs sm:text-sm text-white placeholder-[#7C74AC] focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                disabled={researchBusy || !followUpInput.trim()}
                onClick={() =>
                  void handleRunResearch(followUpInput, latestCompletedInteractionId)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>Follow Up</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

type SearchCandidateType = 'onu' | 'customer' | 'alert' | 'workorder' | 'splitter';
