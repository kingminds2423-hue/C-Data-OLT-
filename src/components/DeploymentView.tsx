import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Cable,
  CheckCircle2,
  ChevronDown,
  Compass,
  FlaskConical,
  GitBranch,
  Layers,
  MapPin,
  Network,
  Plus,
  Radar,
  RefreshCw,
  Settings2,
  Trash2,
} from 'lucide-react';
import {
  CustomerProfile,
  DiscoveredOnu,
  FiberCableCoreCount,
  FiberSplitterUnit,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  SnmpScannerConfig,
  SnmpScannerStatus,
  VlanEntry,
} from '../types/olt';
import { OpticalFiberAudit } from './OpticalFiberAudit';
import { OpticalCableRouteDirectory } from './OpticalCableRouteDirectory';
import { DeploymentFiberMap } from './DeploymentFiberMap';
import { NetworkTopologyMap } from './NetworkTopologyMap';
import { PonTgSplitterTree } from './PonTgSplitterTree';
import { SplitterDetailExplorer } from './SplitterDetailExplorer';
import { SplitterManagementView } from './SplitterManagementView';
import { FiberCoreDistributionSchematic } from './FiberCoreDistributionSchematic';
import { CustomerFiberPathMapView } from './CustomerFiberPathMapView';
import { OnuPolarClusterChart } from './OnuPolarClusterChart';

interface DeploymentViewProps {
  systemInfo?: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  discoveredOnus: DiscoveredOnu[];
  vlans: VlanEntry[];
  fiberSplitters?: FiberSplitterUnit[];
  initialSubTab?:
    | 'topology'
    | 'core-schematic'
    | 'polar-clusters'
    | 'discovery'
    | 'splitters'
    | 'splitter-management'
    | 'audit'
    | 'cable-routes'
    | 'map'
    | 'customer-fiber-map';
  preselectedAuditOnuId?: string | null;
  snmpScannerConfig?: SnmpScannerConfig;
  snmpScannerStatus?: SnmpScannerStatus | null;
  snmpScanning?: boolean;
  onUpdateSnmpScannerConfig?: (next: Partial<SnmpScannerConfig>, runImmediate?: boolean) => Promise<void> | void;
  onTriggerSnmpScan?: (options?: { simulateTestOnu?: boolean }) => Promise<void> | void;
  onDismissPendingOnu?: (discId: string) => Promise<void> | void;
  onClearDismissedPendingMacs?: () => Promise<void> | void;
  onAddSplitter?: (splitter: Omit<FiberSplitterUnit, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateSplitter?: (
    splitterId: string,
    patch: Partial<Omit<FiberSplitterUnit, 'id' | 'createdAt'>>
  ) => void;
  onDeleteSplitter?: (splitterId: string) => void;
  onAutoGenerateSplitters?: () => void;
  onAssignOnuToSplitter?: (onuId: string, splitter: FiberSplitterUnit, coreSlot?: number) => void;
  onUnassignOnuFromSplitter?: (onuId: string) => void;
  onReconcileCustomerLinks?: () => void;
  onAuthorizeOnu: (
    discId: string,
    config: { name: string; location: string; vlanId: number; lineProfile: string }
  ) => void;
  onScanPonPorts: () => void;
  onUpdateOnu?: (onuId: string, patch: Partial<OnuDevice>) => void;
  onChangePonCableCores?: (ponPortId: string, cores: FiberCableCoreCount) => void;
  onApplyAllPonCableCores?: (cores: FiberCableCoreCount) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenCableAuditor?: (onuId?: string | null) => void;
  readOnly?: boolean;
}

export const DeploymentView: React.FC<DeploymentViewProps> = ({
  systemInfo,
  ports,
  onus,
  customers = [],
  discoveredOnus,
  vlans,
  fiberSplitters = [],
  initialSubTab = 'topology',
  preselectedAuditOnuId = null,
  snmpScannerConfig,
  snmpScannerStatus,
  snmpScanning = false,
  onUpdateSnmpScannerConfig,
  onTriggerSnmpScan,
  onDismissPendingOnu,
  onClearDismissedPendingMacs,
  onAddSplitter,
  onUpdateSplitter,
  onDeleteSplitter,
  onAutoGenerateSplitters,
  onAssignOnuToSplitter,
  onUnassignOnuFromSplitter,
  onReconcileCustomerLinks,
  onAuthorizeOnu,
  onScanPonPorts,
  onUpdateOnu,
  onChangePonCableCores,
  onApplyAllPonCableCores,
  onInspectLine,
  onOpenCableAuditor,
  readOnly = false,
}) => {
  const [subTab, setSubTab] = useState<
    | 'topology'
    | 'core-schematic'
    | 'polar-clusters'
    | 'discovery'
    | 'splitters'
    | 'splitter-management'
    | 'audit'
    | 'cable-routes'
    | 'map'
    | 'customer-fiber-map'
  >(
    initialSubTab
  );
  const [localAuditOnuId, setLocalAuditOnuId] = useState<string | null>(preselectedAuditOnuId);
  const [focusRouteKey, setFocusRouteKey] = useState<string | null>(null);
  const [focusSplitterKey, setFocusSplitterKey] = useState<string | null>(null);
  const [selectedPonId, setSelectedPonId] = useState<string>('PON1');
  const [authModalOnu, setAuthModalOnu] = useState<DiscoveredOnu | null>(null);
  const [authName, setAuthName] = useState('');
  const [authLocation, setAuthLocation] = useState('');
  const [authVlan, setAuthVlan] = useState(201);
  const [authProfile, setAuthProfile] = useState('LP-FTTH-100M');
  const [showAdvancedOids, setShowAdvancedOids] = useState(false);

  const [draftOltIp, setDraftOltIp] = useState(snmpScannerConfig?.oltIp || '103.148.72.28');
  const [draftPort, setDraftPort] = useState(String(snmpScannerConfig?.snmpPort ?? 161));
  const [draftCommunity, setDraftCommunity] = useState('');
  const [draftIntervalSec, setDraftIntervalSec] = useState(
    String(snmpScannerConfig?.intervalSec ?? 60)
  );
  const [draftMacOid, setDraftMacOid] = useState(
    snmpScannerConfig?.oids?.onuMac || '1.3.6.1.4.1.25355.3.2.6.3.2.1.11'
  );
  const [draftStatusOid, setDraftStatusOid] = useState(
    snmpScannerConfig?.oids?.onuStatus || '1.3.6.1.4.1.25355.3.2.6.3.2.1.39'
  );
  const [draftRxOid, setDraftRxOid] = useState(
    snmpScannerConfig?.oids?.onuRxPower || '1.3.6.1.4.1.25355.3.2.6.14.2.1.8'
  );
  const [draftUnauthOid, setDraftUnauthOid] = useState(
    snmpScannerConfig?.oids?.unauthMac || ''
  );

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setLocalAuditOnuId(preselectedAuditOnuId);
  }, [preselectedAuditOnuId]);

  useEffect(() => {
    if (!snmpScannerConfig) return;
    setDraftOltIp(snmpScannerConfig.oltIp || '103.148.72.28');
    setDraftPort(String(snmpScannerConfig.snmpPort ?? 161));
    setDraftIntervalSec(String(snmpScannerConfig.intervalSec ?? 60));
    if (snmpScannerConfig.oids) {
      setDraftMacOid(snmpScannerConfig.oids.onuMac || '1.3.6.1.4.1.25355.3.2.6.3.2.1.11');
      setDraftStatusOid(snmpScannerConfig.oids.onuStatus || '1.3.6.1.4.1.25355.3.2.6.3.2.1.39');
      setDraftRxOid(snmpScannerConfig.oids.onuRxPower || '1.3.6.1.4.1.25355.3.2.6.14.2.1.8');
      setDraftUnauthOid(snmpScannerConfig.oids.unauthMac || '');
    }
  }, [snmpScannerConfig]);

  const ponPorts = ports.filter((p) => p.group === 'PON');
  const activePon = ponPorts.find((p) => p.id === selectedPonId) || ponPorts[0];
  const ponOnus = onus.filter((o) => o.ponPortId === activePon.id);

  const openAuthModal = (d: DiscoveredOnu) => {
    setAuthModalOnu(d);
    setAuthName(`${d.model}-Customer-${onus.length + 1}`);
    setAuthLocation('Bhola Sadar Sector');
    setAuthVlan(201);
    setAuthProfile('LP-FTTH-100M');
  };

  const handleConfirmAuthorize = (e: React.FormEvent) => {
    e.preventDefault();
    if (!authModalOnu) return;
    onAuthorizeOnu(authModalOnu.id, {
      name: authName.trim() || `${authModalOnu.model}-ONU`,
      location: authLocation.trim() || 'Bhola',
      vlanId: authVlan,
      lineProfile: authProfile,
    });
    setAuthModalOnu(null);
  };

  return (
    <div className="space-y-4">
      {/* Sub-Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#181242] border border-[#2C2366] px-4 py-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#110C2E] border border-[#2B2261]">
          <button
            type="button"
            onClick={() => setSubTab('topology')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'topology'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Network className="w-3.5 h-3.5 text-cyan-300" />
            <span>Visual Topology Map</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('core-schematic')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'core-schematic'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 text-cyan-300" />
            <span>Core Distribution (D3)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('polar-clusters')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'polar-clusters'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-amber-300" />
            <span>ONU Polar Distance</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('discovery')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'discovery'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Radar className="w-3.5 h-3.5 text-amber-300" />
            <span>Pending Authorization</span>
            {discoveredOnus.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-200 text-[10px] font-mono font-bold tabular-nums">
                {discoveredOnus.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('splitter-management')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'splitter-management'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-emerald-300" />
            <span>Splitter Management</span>
            {fiberSplitters.length > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-mono font-bold tabular-nums">
                {fiberSplitters.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('splitters')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'splitters'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5 text-cyan-300" />
            <span>স্প্লিটার তথ্য (ছবির মতন)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'audit'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span>Optical Fiber Audit & TJ Checklist</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('cable-routes')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'cable-routes'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <Cable className="w-3.5 h-3.5 text-emerald-400" />
            <span>অফিস অপটিক্যাল ক্যাবল (Optical Cable Info)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('map')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'map'
                ? 'bg-[#2A2166] text-white'
                : 'text-[#9E97C8] hover:text-white'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 text-amber-300" />
            <span>ফাইবার ও ONU ম্যাপ (Google Maps)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('customer-fiber-map')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'customer-fiber-map'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-cyan-200 hover:text-white bg-cyan-500/10 border border-cyan-500/25'
            }`}
          >
            <Cable className="w-3.5 h-3.5 text-cyan-300" />
            <span>কাস্টমার লাইন ও Google Map (TJ + Live Graph)</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenCableAuditor && (
            <button
              type="button"
              onClick={() => onOpenCableAuditor(localAuditOnuId)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EA580C] hover:bg-[#F97316] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Cable className="w-3.5 h-3.5" />
              <span>OTDR-5500 Auditor</span>
            </button>
          )}
          {(subTab === 'topology' || subTab === 'discovery') && (
            <button
              type="button"
              disabled={snmpScanning}
              onClick={() => {
                setSubTab('discovery');
                if (onTriggerSnmpScan) {
                  void onTriggerSnmpScan();
                } else {
                  onScanPonPorts();
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${snmpScanning ? 'animate-spin' : ''}`} />
              <span>
                {snmpScanning ? 'SNMP Scanning...' : 'SNMP Scan Now'}
                {discoveredOnus.length > 0 ? ` (${discoveredOnus.length})` : ''}
              </span>
            </button>
          )}
        </div>
      </div>

      {subTab === 'topology' ? (
        <NetworkTopologyMap
          systemInfo={systemInfo}
          ports={ports}
          onus={onus}
          customers={customers}
          fiberSplitters={fiberSplitters}
          onInspectLine={onInspectLine}
          onInspectSplitter={(splitterId) => {
            setFocusSplitterKey(splitterId);
            setSubTab('splitters');
          }}
          onOpenAuditForOnu={(onuId) => {
            setLocalAuditOnuId(onuId);
            setSubTab('audit');
          }}
        />
      ) : subTab === 'core-schematic' ? (
        <FiberCoreDistributionSchematic
          ponPorts={ponPorts}
          onus={onus}
          customers={customers}
          fiberSplitters={fiberSplitters}
          onChangePonCableCores={readOnly ? undefined : onChangePonCableCores}
          onInspectLine={onInspectLine}
          onOpenAuditForOnu={(onuId) => {
            setLocalAuditOnuId(onuId);
            setSubTab('audit');
          }}
          onOpenCableRoutes={() => setSubTab('cable-routes')}
        />
      ) : subTab === 'polar-clusters' ? (
        <OnuPolarClusterChart
          systemInfo={systemInfo}
          ports={ports}
          onus={onus}
          customers={customers}
          onInspectLine={onInspectLine}
          onOpenAuditForOnu={(onuId) => {
            setLocalAuditOnuId(onuId);
            setSubTab('audit');
          }}
        />
      ) : subTab === 'map' ? (
        <DeploymentFiberMap
          ports={ports}
          onus={onus}
          customers={customers}
          onInspectLine={onInspectLine}
          onOpenAuditForOnu={(onuId) => {
            setLocalAuditOnuId(onuId);
            setSubTab('audit');
          }}
          focusRouteKey={focusRouteKey}
        />
      ) : subTab === 'customer-fiber-map' ? (
        <CustomerFiberPathMapView
          systemInfo={systemInfo}
          ports={ports}
          onus={onus}
          customers={customers}
          fiberSplitters={fiberSplitters}
          preselectedOnuId={localAuditOnuId}
          onInspectLine={onInspectLine}
          onOpenAuditForOnu={(onuId) => {
            setLocalAuditOnuId(onuId);
            setSubTab('audit');
          }}
        />
      ) : subTab === 'splitter-management' ? (
        <SplitterManagementView
          ponPorts={ponPorts}
          onus={onus}
          customers={customers}
          fiberSplitters={fiberSplitters}
          onAddSplitter={(!readOnly && onAddSplitter) || (() => undefined)}
          onUpdateSplitter={(!readOnly && onUpdateSplitter) || (() => undefined)}
          onDeleteSplitter={(!readOnly && onDeleteSplitter) || (() => undefined)}
          onAutoGenerateSplitters={(!readOnly && onAutoGenerateSplitters) || (() => undefined)}
          onAssignOnuToSplitter={(!readOnly && onAssignOnuToSplitter) || (() => undefined)}
          onUnassignOnuFromSplitter={(!readOnly && onUnassignOnuFromSplitter) || (() => undefined)}
          onReconcileCustomerLinks={readOnly ? undefined : onReconcileCustomerLinks}
          onInspectLine={onInspectLine}
          onOpenSplitterDetail={(splitterKey) => {
            setFocusSplitterKey(splitterKey);
            setSubTab('splitters');
          }}
        />
      ) : subTab === 'splitters' ? (
        <SplitterDetailExplorer
          ponPorts={ponPorts}
          onus={onus}
          customers={customers}
          fiberSplitters={fiberSplitters}
          focusSplitterKey={focusSplitterKey}
          onUpdateOnu={readOnly ? undefined : onUpdateOnu}
          onInspectLine={onInspectLine}
          onOpenAuditForOnu={(onuId) => {
            setLocalAuditOnuId(onuId);
            setSubTab('audit');
          }}
          onOpenCableRoutes={() => setSubTab('cable-routes')}
        />
      ) : subTab === 'cable-routes' ? (
        <OpticalCableRouteDirectory
          onus={onus}
          ponPorts={ponPorts}
          customers={customers}
          onUpdateOnu={readOnly ? undefined : onUpdateOnu}
          onChangePonCableCores={readOnly ? undefined : onChangePonCableCores}
          onApplyAllPonCableCores={readOnly ? undefined : onApplyAllPonCableCores}
          onInspectLine={onInspectLine}
          onOpenAuditForOnu={(onuId) => {
            setLocalAuditOnuId(onuId);
            setSubTab('audit');
          }}
          onViewRouteOnMap={(routeKey) => {
            setFocusRouteKey(routeKey);
            setSubTab('map');
          }}
          onOpenSplitters={() => setSubTab('splitters')}
        />
      ) : subTab === 'audit' ? (
        <OpticalFiberAudit
          onus={onus}
          ponPorts={ponPorts}
          preselectedOnuId={localAuditOnuId}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* PON Port Selector List */}
          <div className="lg:col-span-4 rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-2">
            <h3 className="text-sm font-semibold text-white mb-3">GPON / EPON Ports (0/0/1 – 0/0/4)</h3>
            <div className="space-y-1.5">
              {ponPorts.map((pon) => {
                const count = onus.filter((o) => o.ponPortId === pon.id).length;
                const onlineCount = onus.filter(
                  (o) => o.ponPortId === pon.id && o.status === 'Online'
                ).length;
                const isSelected = pon.id === activePon.id;
                return (
                  <button
                    key={pon.id}
                    type="button"
                    onClick={() => setSelectedPonId(pon.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#241C5C] border-violet-400/60 text-white'
                        : 'bg-[#120D36] border-[#28205C] text-[#C4BEE8] hover:border-[#41368C]'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold font-mono">
                        {pon.label} ({pon.slotPort})
                      </div>
                      <div className="text-[11px] text-[#9E97C8] truncate max-w-[180px]">
                        {pon.description}
                      </div>
                    </div>
                    <div className="text-right font-mono text-[11px] tabular-nums">
                      <div
                        className={
                          pon.status === 'Up' ? 'text-emerald-400 font-semibold' : 'text-slate-400'
                        }
                      >
                        {pon.status}
                      </div>
                      <div className="text-[#9E97C8]">
                        {onlineCount}/{count} ONU
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Automated SNMP Scanner + Pending Authorization Queue + Active Split Tree */}
          <div className="lg:col-span-8 space-y-4">
            {/* Automated SNMP Scanner Controls */}
            {onUpdateSnmpScannerConfig && snmpScannerConfig && (
              <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Radar
                        className={`w-4 h-4 ${
                          snmpScannerConfig.enabled ? 'text-emerald-400 animate-pulse' : 'text-cyan-400'
                        }`}
                      />
                      <h3 className="text-sm font-semibold text-white">
                        Automated SNMP ONU MAC Scanner
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                          snmpScannerConfig.enabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : 'bg-slate-500/20 text-slate-300 border border-slate-500/30'
                        }`}
                      >
                        {snmpScannerConfig.enabled ? `AUTO (${snmpScannerConfig.intervalSec}s)` : 'MANUAL'}
                      </span>
                    </div>
                    <p className="text-xs text-[#9E97C8] mt-0.5">
                      Periodically walks OLT SNMP OIDs, compares MACs against the {onus.length} ONU(s) in your local database, and queues unseen MACs for authorization.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const nextEnabled = !snmpScannerConfig.enabled;
                        void onUpdateSnmpScannerConfig(
                          {
                            enabled: nextEnabled,
                            oltIp: draftOltIp.trim() || snmpScannerConfig.oltIp,
                            snmpPort: Math.min(65535, Math.max(1, Number(draftPort) || 161)),
                            intervalSec: Math.min(3600, Math.max(15, Number(draftIntervalSec) || 60)),
                            ...(draftCommunity.trim() ? { snmpCommunity: draftCommunity.trim() } : {}),
                            oids: {
                              onuMac: draftMacOid.trim(),
                              onuStatus: draftStatusOid.trim(),
                              onuRxPower: draftRxOid.trim(),
                              unauthMac: draftUnauthOid.trim(),
                            },
                          },
                          nextEnabled
                        );
                        setDraftCommunity('');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                        snmpScannerConfig.enabled
                          ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200 hover:bg-emerald-600/35'
                          : 'bg-[#110C2E] border-[#342B75] text-slate-200 hover:border-cyan-400/60'
                      }`}
                    >
                      <span>{snmpScannerConfig.enabled ? 'Auto-Scan ON' : 'Enable Auto-Scan'}</span>
                    </button>

                    {onTriggerSnmpScan && (
                      <button
                        type="button"
                        disabled={snmpScanning}
                        onClick={() => void onTriggerSnmpScan()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-white cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${snmpScanning ? 'animate-spin' : ''}`} />
                        <span>{snmpScanning ? 'Polling...' : 'Scan OLT Now'}</span>
                      </button>
                    )}

                    {onTriggerSnmpScan && (
                      <button
                        type="button"
                        disabled={snmpScanning}
                        onClick={() => void onTriggerSnmpScan({ simulateTestOnu: true })}
                        title="Test unseen-MAC filtering and Pending Authorization queue without live UDP 161 OLT reachability"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#110C2E] border border-[#342B75] text-[#C4BEE8] hover:text-white hover:border-amber-400/50 cursor-pointer"
                      >
                        <FlaskConical className="w-3.5 h-3.5 text-amber-300" />
                        <span>Test Probe</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Scanner Target & Interval Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void onUpdateSnmpScannerConfig(
                      {
                        oltIp: draftOltIp.trim() || snmpScannerConfig.oltIp,
                        snmpPort: Math.min(65535, Math.max(1, Number(draftPort) || 161)),
                        intervalSec: Math.min(3600, Math.max(15, Number(draftIntervalSec) || 60)),
                        ...(draftCommunity.trim() ? { snmpCommunity: draftCommunity.trim() } : {}),
                        oids: {
                          onuMac: draftMacOid.trim(),
                          onuStatus: draftStatusOid.trim(),
                          onuRxPower: draftRxOid.trim(),
                          unauthMac: draftUnauthOid.trim(),
                        },
                      },
                      false
                    );
                    setDraftCommunity('');
                  }}
                  className="space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5 text-xs">
                    <div className="xl:col-span-2">
                      <label className="block text-[11px] text-[#B5AFDA] mb-1">OLT Target IP / Host</label>
                      <input
                        type="text"
                        value={draftOltIp}
                        onChange={(e) => setDraftOltIp(e.target.value)}
                        placeholder="103.148.72.28"
                        className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#B5AFDA] mb-1">SNMP Port</label>
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={draftPort}
                        onChange={(e) => setDraftPort(e.target.value)}
                        className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono text-xs tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#B5AFDA] mb-1">
                        Community {snmpScannerStatus?.hasCommunityConfigured ? '(Saved)' : ''}
                      </label>
                      <input
                        type="password"
                        value={draftCommunity}
                        onChange={(e) => setDraftCommunity(e.target.value)}
                        placeholder={snmpScannerStatus?.hasCommunityConfigured ? '••••••' : 'public'}
                        className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#B5AFDA] mb-1">Poll Interval</label>
                      <select
                        value={draftIntervalSec}
                        onChange={(e) => setDraftIntervalSec(e.target.value)}
                        className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono text-xs tabular-nums"
                      >
                        <option value="15">Every 15s</option>
                        <option value="30">Every 30s</option>
                        <option value="60">Every 1m</option>
                        <option value="120">Every 2m</option>
                        <option value="300">Every 5m</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedOids((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-[11px] text-cyan-300 hover:text-cyan-200 cursor-pointer"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>SNMP OID Mapping (C-Data / Custom)</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${showAdvancedOids ? 'rotate-180' : ''}`}
                      />
                    </button>

                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-[#241C5C] hover:bg-[#31267A] border border-[#41368C] text-xs font-medium text-white cursor-pointer"
                    >
                      Save Scanner Settings
                    </button>
                  </div>

                  {showAdvancedOids && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#28205C] text-xs">
                      <div>
                        <label className="block text-[11px] text-[#B5AFDA] mb-1">ONU MAC Table OID</label>
                        <input
                          type="text"
                          value={draftMacOid}
                          onChange={(e) => setDraftMacOid(e.target.value)}
                          className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#B5AFDA] mb-1">
                          Optional Unauth / Auto-Find MAC OID
                        </label>
                        <input
                          type="text"
                          value={draftUnauthOid}
                          onChange={(e) => setDraftUnauthOid(e.target.value)}
                          placeholder="Leave blank to diff full ONU MAC table"
                          className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#B5AFDA] mb-1">ONU Status OID</label>
                        <input
                          type="text"
                          value={draftStatusOid}
                          onChange={(e) => setDraftStatusOid(e.target.value)}
                          className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#B5AFDA] mb-1">ONU Rx Power OID</label>
                        <input
                          type="text"
                          value={draftRxOid}
                          onChange={(e) => setDraftRxOid(e.target.value)}
                          className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-2.5 py-1.5 text-white font-mono text-[11px]"
                        />
                      </div>
                    </div>
                  )}
                </form>

                {/* Live SNMP Telemetry Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#28205C] text-[11px]">
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                    <div className="text-[#9E97C8]">OLT SNMP Status</div>
                    <div
                      className={`font-mono font-semibold mt-0.5 ${
                        snmpScannerStatus?.lastReachable
                          ? 'text-emerald-300'
                          : snmpScannerStatus?.lastError
                          ? 'text-amber-300'
                          : 'text-slate-300'
                      }`}
                    >
                      {snmpScannerStatus?.lastReachable
                        ? 'Reachable'
                        : snmpScannerStatus?.lastError
                        ? 'Unreachable'
                        : 'Ready'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                    <div className="text-[#9E97C8]">Last Scan</div>
                    <div className="font-mono text-white mt-0.5 tabular-nums truncate">
                      {snmpScannerStatus?.lastScanAt
                        ? new Date(snmpScannerStatus.lastScanAt).toLocaleTimeString()
                        : 'Never'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                    <div className="text-[#9E97C8]">Polled / Local DB</div>
                    <div className="font-mono text-cyan-300 mt-0.5 tabular-nums">
                      {snmpScannerStatus?.totalPolledMacs ?? 0} / {onus.length} MACs
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#110C2E] border border-[#28205C] px-3 py-2">
                    <div className="text-[#9E97C8]">Total Scans</div>
                    <div className="font-mono text-white mt-0.5 tabular-nums">
                      #{snmpScannerStatus?.scanCount ?? 0}
                    </div>
                  </div>
                </div>

                {snmpScannerStatus?.lastError && (
                  <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-xs text-amber-200">
                    <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">SNMP Poll Notice:</span>{' '}
                      <span className="font-mono text-[11px]">{snmpScannerStatus.lastError}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Pending Authorization Queue */}
            <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Pending Authorization ({discoveredOnus.length})
                  </h3>
                  <p className="text-xs text-[#9E97C8]">
                    Unregistered ONU MAC addresses detected via SNMP that are not yet in your local OLT database.
                  </p>
                </div>
                {(snmpScannerStatus?.dismissedCount ?? 0) > 0 && onClearDismissedPendingMacs && (
                  <button
                    type="button"
                    onClick={() => void onClearDismissedPendingMacs()}
                    className="px-2.5 py-1 rounded-lg bg-[#110C2E] border border-[#342B75] text-[11px] text-[#C4BEE8] hover:text-white cursor-pointer"
                  >
                    Restore Dismissed ({snmpScannerStatus?.dismissedCount})
                  </button>
                )}
              </div>

              {discoveredOnus.length === 0 ? (
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-6 text-center text-xs text-[#9E97C8]">
                  Pending Authorization queue is clear. Enable Auto-Scan or click &quot;Scan OLT Now&quot; to detect new ONU MAC addresses not in the local database.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                        <th className="py-2 pr-3">PON Port</th>
                        <th className="py-2 pr-3">MAC Address</th>
                        <th className="py-2 pr-3">Model / SN</th>
                        <th className="py-2 pr-3">RX Power</th>
                        <th className="py-2 pr-3">Detected</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#251E58]">
                      {discoveredOnus.map((d) => (
                        <tr key={d.id} className="hover:bg-white/[0.03]">
                          <td className="py-2.5 pr-3 font-mono text-cyan-300">{d.ponPortId}</td>
                          <td className="py-2.5 pr-3 font-mono font-semibold text-white tabular-nums">
                            <div>{d.mac}</div>
                            {d.source && (
                              <div className="text-[10px] font-normal text-[#9E97C8]">
                                {d.source === 'snmp-auto'
                                  ? 'SNMP Auto'
                                  : d.source === 'snmp-manual'
                                  ? 'SNMP Manual'
                                  : d.source === 'test-probe'
                                  ? 'Test Probe'
                                  : 'Manual'}
                                {d.oltIp ? ` · ${d.oltIp}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-[#C4BEE8] font-mono tabular-nums">
                            <div className="text-white font-sans font-medium">{d.model}</div>
                            <div className="text-[11px]">{d.sn}</div>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-emerald-300 tabular-nums">
                            {d.rxPowerDbm.toFixed(2)} dBm
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-[#9E97C8] tabular-nums">
                            {d.lastSeenAt
                              ? new Date(d.lastSeenAt).toLocaleTimeString()
                              : d.discoveredAt}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openAuthModal(d)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600/85 hover:bg-emerald-500 text-white text-[11px] font-medium cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Authorize</span>
                              </button>
                              {onDismissPendingOnu && (
                                <button
                                  type="button"
                                  onClick={() => void onDismissPendingOnu(d.id)}
                                  title="Dismiss from Pending Authorization list"
                                  className="inline-flex items-center justify-center p-1.5 rounded-md bg-[#110C2E] border border-[#342B75] text-[#9E97C8] hover:text-rose-300 hover:border-rose-400/50 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Active PON Optical Distribution & TG Splitter Tree */}
            <PonTgSplitterTree
              activePon={activePon}
              ponPorts={ponPorts}
              allOnus={onus}
              customers={customers}
              fiberSplitters={fiberSplitters}
              onSelectPon={setSelectedPonId}
              onInspectLine={onInspectLine}
              onInspectSplitter={(splitterId) => {
                setFocusSplitterKey(splitterId);
                setSubTab('splitters');
              }}
              onOpenAudit={(onuId) => {
                setLocalAuditOnuId(onuId);
                setSubTab('audit');
              }}
            />
          </div>
        </div>
      )}

      {/* Authorize ONU Modal */}
      {authModalOnu && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <form
            onSubmit={handleConfirmAuthorize}
            className="w-full max-w-md rounded-xl bg-[#181242] border border-[#332A73] shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-white font-semibold text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Authorize ONU on {authModalOnu.ponPortId}</span>
            </div>

            <div className="text-xs font-mono text-[#9E97C8] bg-[#110C2E] rounded-lg p-3 border border-[#28205C]">
              SN: {authModalOnu.sn} · MAC: {authModalOnu.mac} · RX: {authModalOnu.rxPowerDbm} dBm
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[#B5AFDA] mb-1">Customer / Node Name</label>
                <input
                  type="text"
                  required
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-[#B5AFDA] mb-1">Location / Area</label>
                <input
                  type="text"
                  value={authLocation}
                  onChange={(e) => setAuthLocation(e.target.value)}
                  className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#B5AFDA] mb-1">Service VLAN</label>
                  <select
                    value={authVlan}
                    onChange={(e) => setAuthVlan(Number(e.target.value))}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  >
                    {vlans.map((v) => (
                      <option key={v.id} value={v.id}>
                        VLAN {v.id} ({v.name})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[#B5AFDA] mb-1">Line Profile</label>
                  <select
                    value={authProfile}
                    onChange={(e) => setAuthProfile(e.target.value)}
                    className="w-full rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white"
                  >
                    <option value="LP-FTTH-50M">LP-FTTH-50M</option>
                    <option value="LP-FTTH-100M">LP-FTTH-100M</option>
                    <option value="LP-CORP-200M">LP-CORP-200M</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAuthModalOnu(null)}
                className="px-3.5 py-2 rounded-lg text-xs text-[#C4BEE8] hover:bg-white/[0.06] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
              >
                Confirm & Provision
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
