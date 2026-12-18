import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  Cable,
  CheckCircle2,
  Crosshair,
  GitBranch,
  Loader2,
  MapPin,
  Network,
  Radio,
  Router as RouterIcon,
  Search,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CustomerProfile,
  FiberSplitterUnit,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';
import { buildCustomerOnuIndex } from '../utils/customerOnuMatcher';
import {
  CustomerOpticalCableTrace,
  ResolvedTjHop,
  buildCustomerOpticalCableTrace,
} from '../utils/fiberCoreMap';

interface CustomerFiberPathMapViewProps {
  systemInfo?: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  fiberSplitters?: FiberSplitterUnit[];
  preselectedOnuId?: string | null;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
}

interface GeocodedArea {
  lat: number;
  lng: number;
  formattedAddress: string;
}

export interface FiberCustomerServingEntry {
  onu: OnuDevice;
  customer: CustomerProfile | null;
  trace: CustomerOpticalCableTrace;
  isActiveRunning: boolean;
  stopReasonBn: string;
  lat: number;
  lng: number;
  coordSource: 'customer-gps' | 'area-geocoded';
}

export interface MapTjWaypoint {
  hop: ResolvedTjHop;
  index: number;
  lat: number;
  lng: number;
  hasSplitter: boolean;
  splitterLabel: string;
  servedCustomers: FiberCustomerServingEntry[];
  activeCount: number;
  stoppedCount: number;
}

type SelectedMapMarkerState =
  | { kind: 'office'; marker: google.maps.marker.AdvancedMarkerElement | null }
  | { kind: 'tj'; tjId: string; marker: google.maps.marker.AdvancedMarkerElement | null }
  | { kind: 'customer'; onuId: string; marker: google.maps.marker.AdvancedMarkerElement | null };

const DEFAULT_OFFICE_COORDS = { lat: 22.6859, lng: 90.6482 };
const OFFICE_COORDS_STORAGE_KEY = 'olt_office_gps_origin_v1';
const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
const OUTER_BHOLA_UPAZILA_RX =
  /\b(manpura|monpura|char\s*fasson|charfasson|lalmohan|tazumuddin|burhanuddin|borhanuddin|daulatkhan)\b/i;
const GENERIC_CENTROID_PLACE_IDS = new Set([
  'ChIJRZx50D0kqzARlTbdU-Ag2Oc',
  'ChIJNdSLqHPVVDcRAQHc-jxpPTw',
]);

function isAcceptableBholaPlace(
  rawArea: string,
  lat: number,
  lng: number,
  formattedAddress?: string | null,
  placeId?: string | null
): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  const isSadarQuery = /^\s*bhola(\s+sadar(\s+upazila)?)?\s*$/i.test(rawArea.trim());
  if (placeId && GENERIC_CENTROID_PLACE_IDS.has(placeId) && !isSadarQuery) return false;
  const addr = (formattedAddress || '').trim();
  if (
    !isSadarQuery &&
    /^\s*(bhola(\s+(district|sadar(\s+upazila)?))?,?\s*)?(barishal\s+division,?\s*)?bangladesh\s*$/i.test(
      addr
    )
  ) {
    return false;
  }
  const distKm = haversineMeters(DEFAULT_OFFICE_COORDS, { lat, lng }) / 1000;
  return OUTER_BHOLA_UPAZILA_RX.test(rawArea) ? distKm <= 75 : distKm <= 22;
}

function loadSavedOfficeCoords(): { lat: number; lng: number } {
  try {
    const raw = localStorage.getItem(OFFICE_COORDS_STORAGE_KEY);
    if (!raw) return DEFAULT_OFFICE_COORDS;
    const parsed = JSON.parse(raw) as { lat?: number; lng?: number };
    if (
      typeof parsed?.lat === 'number' &&
      typeof parsed?.lng === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng)
    ) {
      return { lat: parsed.lat, lng: parsed.lng };
    }
  } catch {
    // ignore storage failures
  }
  return DEFAULT_OFFICE_COORDS;
}

function normalizeAreaText(raw?: string): string {
  const cleaned = (raw || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\bfiber\s+drop\s*\d*\b/gi, '')
    .replace(/\s+-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Bhola Sadar';
}

function evaluateCustomerRunning(
  onu: OnuDevice,
  customer: CustomerProfile | null
): { isActive: boolean; reasonBn: string } {
  if (onu.status === 'LOS') {
    return { isActive: false, reasonBn: 'বন্ধ (ফাইবার কাট / LOS)' };
  }
  if (onu.status === 'Dying Gasp') {
    return { isActive: false, reasonBn: 'বন্ধ (বাসায় বিদ্যুৎ নেই / Dying Gasp)' };
  }
  if (onu.status === 'Offline' || !onu.active) {
    return { isActive: false, reasonBn: 'বন্ধ (ONU অফলাইন)' };
  }
  if (customer?.billingStatus === 'Suspended') {
    return { isActive: false, reasonBn: 'বন্ধ (বিলিং সাসপেন্ড)' };
  }
  const lanUp = onu.lanPorts.some((p) => p.link === 'Up');
  if (!lanUp && !onu.trafficActive) {
    return { isActive: true, reasonBn: 'সচল (ONU অনলাইন · রাউটার স্ট্যান্ডবাই)' };
  }
  if (onu.rxPowerDbm !== null && onu.rxPowerDbm < -25) {
    return { isActive: true, reasonBn: `সচল (দুর্বল পাওয়ার ${onu.rxPowerDbm.toFixed(1)} dBm)` };
  }
  return { isActive: true, reasonBn: 'সচল (অ্যাক্টিভ · ট্রাফিক চলছে)' };
}

function deterministicDropOffset(
  baseLat: number,
  baseLng: number,
  index: number,
  total: number
): { lat: number; lng: number } {
  if (total <= 1 && index === 0) {
    return {
      lat: Number((baseLat + 0.00055).toFixed(6)),
      lng: Number((baseLng + 0.00065).toFixed(6)),
    };
  }
  const angle = (index / Math.max(1, total)) * Math.PI * 2 + 0.4;
  const radius = 0.00075 + (index % 3) * 0.00032;
  const cosLat = Math.max(0.25, Math.cos((baseLat * Math.PI) / 180));
  return {
    lat: Number((baseLat + radius * Math.sin(angle)).toFixed(6)),
    lng: Number((baseLng + (radius * Math.cos(angle)) / cosLat).toFixed(6)),
  };
}

function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

const OfficeMarker: React.FC<{
  position: { lat: number; lng: number };
  label: string;
  onSelect: (marker: google.maps.marker.AdvancedMarkerElement | null) => void;
}> = ({ position, label, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  return (
    <AdvancedMarker
      ref={markerRef}
      position={position}
      zIndex={950000}
      title={label}
      onClick={() => onSelect(marker)}
    >
      <div className="flex flex-col items-center cursor-pointer select-none">
        <div className="gmp-marker-pill flex items-center gap-1.5 px-2.5 py-1 rounded-lg border-2 border-sky-300 bg-[#0B1B36] text-white text-[11px] font-bold shadow-lg shadow-sky-500/40">
          <Building2 className="w-3.5 h-3.5 text-sky-300" />
          <span>OLT OFFICE POP</span>
        </div>
        <div className="w-2.5 h-2.5 rotate-45 -mt-1.5 border-r-2 border-b-2 border-sky-300 bg-[#0B1B36]" />
      </div>
    </AdvancedMarker>
  );
};

const TjWaypointMarker: React.FC<{
  waypoint: MapTjWaypoint;
  isSelected: boolean;
  onSelect: (tjId: string, marker: google.maps.marker.AdvancedMarkerElement | null) => void;
}> = ({ waypoint, isSelected, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const { hop, hasSplitter, activeCount, stoppedCount } = waypoint;
  const isFault = hop.status === 'Cut / LOS' || hop.status === 'High Loss';

  const boxStyle = isSelected
    ? 'border-cyan-300 bg-[#1B134C] text-white ring-2 ring-cyan-300 scale-105'
    : isFault
    ? 'border-rose-400 bg-rose-950/95 text-rose-100'
    : hasSplitter
    ? 'border-violet-400 bg-[#23124A]/95 text-violet-100'
    : 'border-emerald-400 bg-[#0F2438]/95 text-emerald-100';

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: waypoint.lat, lng: waypoint.lng }}
      zIndex={isSelected ? 920000 : hasSplitter ? 840000 : 800000}
      title={`${hop.tjBoxName} · ${hop.outPowerDbm} dBm (${activeCount} সচল / ${stoppedCount} বন্ধ)`}
      onClick={() => onSelect(hop.id, marker)}
    >
      <div className="flex flex-col items-center cursor-pointer select-none">
        <div
          className={`gmp-marker-pill flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10.5px] font-semibold backdrop-blur-sm shadow-md ${boxStyle}`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isFault ? 'bg-rose-400' : hasSplitter ? 'bg-violet-300' : 'bg-emerald-400'
            }`}
          />
          <span className="font-mono font-bold">TJ-{waypoint.index + 1}</span>
          {hasSplitter && (
            <span className="px-1 py-0.2 rounded bg-violet-500/35 text-violet-100 font-mono text-[9.5px]">
              {waypoint.splitterLabel}
            </span>
          )}
          <span className="font-mono text-[9.5px] px-1 rounded bg-black/40 text-cyan-200 tabular-nums">
            {hop.outPowerDbm}dBm
          </span>
        </div>
        <div
          className={`w-2 h-2 rotate-45 -mt-1 border-r border-b ${
            isFault
              ? 'border-rose-400 bg-rose-950'
              : hasSplitter
              ? 'border-violet-400 bg-[#23124A]'
              : 'border-emerald-400 bg-[#0F2438]'
          }`}
        />
      </div>
    </AdvancedMarker>
  );
};

const CustomerHomeMarker: React.FC<{
  entry: FiberCustomerServingEntry;
  isPrimaryCustomer: boolean;
  isSelected: boolean;
  onSelect: (onuId: string, marker: google.maps.marker.AdvancedMarkerElement | null) => void;
}> = ({ entry, isPrimaryCustomer, isSelected, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const label = entry.customer?.fullName || entry.onu.name;

  const badgeCls = isSelected || isPrimaryCustomer
    ? entry.isActiveRunning
      ? 'border-cyan-300 bg-[#0D2B3E] text-white ring-2 ring-cyan-300 scale-105'
      : 'border-rose-300 bg-rose-950 text-white ring-2 ring-rose-400 scale-105'
    : entry.isActiveRunning
    ? 'border-emerald-400/80 bg-[#0C2521]/95 text-emerald-100'
    : 'border-rose-400/80 bg-rose-950/90 text-rose-100';

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: entry.lat, lng: entry.lng }}
      zIndex={isPrimaryCustomer ? 910000 : isSelected ? 880000 : 720000}
      title={`${label} · ${entry.isActiveRunning ? 'সচল (Online)' : 'বন্ধ (Stopped)'}`}
      onClick={() => onSelect(entry.onu.id, marker)}
    >
      <div className="flex flex-col items-center cursor-pointer select-none">
        <div
          className={`gmp-marker-pill flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-semibold shadow-md ${badgeCls}`}
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              entry.isActiveRunning ? 'bg-emerald-400' : 'bg-rose-500'
            }`}
          />
          {isPrimaryCustomer && <RouterIcon className="w-3 h-3 text-cyan-300 shrink-0" />}
          <span className="max-w-[95px] truncate">{label}</span>
          <span className="font-mono text-[9.5px] opacity-90">
            {entry.isActiveRunning ? 'সচল' : 'বন্ধ'}
          </span>
        </div>
        <div
          className={`w-2 h-2 rotate-45 -mt-1 border-r border-b ${
            entry.isActiveRunning ? 'border-emerald-400 bg-[#0C2521]' : 'border-rose-400 bg-rose-950'
          }`}
        />
      </div>
    </AdvancedMarker>
  );
};

const SingleFiberPathCanvas: React.FC<{
  officeCoords: { lat: number; lng: number };
  officeLabel: string;
  primaryEntry: FiberCustomerServingEntry | null;
  tjWaypoints: MapTjWaypoint[];
  showCoCustomers: boolean;
  unresolvedAreas: string[];
  onResolveFallbackCoords: (updates: Record<string, GeocodedArea>) => void;
  selectedMapMarker: SelectedMapMarkerState | null;
  onSelectMapMarker: (next: SelectedMapMarkerState | null) => void;
  onSwitchSelectedOnu: (onuId: string) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  fitSeq: number;
}> = ({
  officeCoords,
  officeLabel,
  primaryEntry,
  tjWaypoints,
  showCoCustomers,
  unresolvedAreas,
  onResolveFallbackCoords,
  selectedMapMarker,
  onSelectMapMarker,
  onSwitchSelectedOnu,
  onInspectLine,
  fitSeq,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const attemptedPlacesRef = useRef<Record<string, boolean>>({});
  const lastFitOnuRef = useRef<string>('');

  // Places fallback geocoding for any areas not resolved by server proxy
  useEffect(() => {
    if (!placesLib || unresolvedAreas.length === 0) return;
    const pending = unresolvedAreas.filter((a) => !attemptedPlacesRef.current[a]);
    if (pending.length === 0) return;

    let cancelled = false;
    const runLookup = async () => {
      const updates: Record<string, GeocodedArea> = {};
      for (const area of pending.slice(0, 8)) {
        attemptedPlacesRef.current[area] = true;
        try {
          const isOuter = OUTER_BHOLA_UPAZILA_RX.test(area);
          const queryText = /bhola|bangladesh/i.test(area) ? area : `${area}, Bhola, Bangladesh`;
          const { places } = await placesLib.Place.searchByText({
            textQuery: queryText,
            fields: ['location', 'formattedAddress', 'id'],
            locationBias: { center: officeCoords, radius: isOuter ? 55000 : 18000 },
            maxResultCount: 4,
            region: 'bd',
            language: 'en',
            internalUsageAttributionIds: ATTRIBUTION_IDS,
          });
          if (cancelled) return;
          for (const place of places || []) {
            if (!place?.location) continue;
            const lat = place.location.lat();
            const lng = place.location.lng();
            if (isAcceptableBholaPlace(area, lat, lng, place.formattedAddress, place.id)) {
              updates[area] = {
                lat,
                lng,
                formattedAddress: place.formattedAddress || queryText,
              };
              break;
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err || '');
          if (/429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|quota/i.test(msg)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            break;
          }
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        onResolveFallbackCoords(updates);
      }
    };
    void runLookup();
    return () => {
      cancelled = true;
    };
  }, [placesLib, unresolvedAreas, officeCoords, onResolveFallbackCoords]);

  // Fit bounds when selected line changes or Fit button pressed
  useEffect(() => {
    if (!map || !primaryEntry) return;
    const fitKey = `${primaryEntry.onu.id}-${fitSeq}`;
    if (lastFitOnuRef.current === fitKey) return;
    lastFitOnuRef.current = fitKey;

    const bounds = new google.maps.LatLngBounds();
    bounds.extend(officeCoords);
    for (const wp of tjWaypoints) {
      bounds.extend({ lat: wp.lat, lng: wp.lng });
      if (showCoCustomers) {
        for (const sc of wp.servedCustomers) {
          bounds.extend({ lat: sc.lat, lng: sc.lng });
        }
      }
    }
    bounds.extend({ lat: primaryEntry.lat, lng: primaryEntry.lng });
    map.fitBounds(bounds, 64);
  }, [map, primaryEntry, officeCoords, tjWaypoints, showCoCustomers, fitSeq]);

  // Draw Single Fiber Trunk Polyline (Office -> TJ-1 -> TJ-2 ... -> Customer) + Branch Drop lines per TJ
  useEffect(() => {
    for (const pl of polylinesRef.current) {
      pl.setMap(null);
    }
    polylinesRef.current = [];
    if (!map || !primaryEntry || typeof google === 'undefined' || !google.maps?.Polyline) return;

    const created: google.maps.Polyline[] = [];
    const chainPoints: { lat: number; lng: number; faulted?: boolean }[] = [
      officeCoords,
      ...tjWaypoints.map((wp) => ({
        lat: wp.lat,
        lng: wp.lng,
        faulted: wp.hop.status === 'Cut / LOS' || wp.hop.status === 'High Loss',
      })),
      {
        lat: primaryEntry.lat,
        lng: primaryEntry.lng,
        faulted: !primaryEntry.isActiveRunning,
      },
    ];

    // Segment-by-segment trunk coloring so faulted spans highlight clearly
    for (let i = 0; i < chainPoints.length - 1; i++) {
      const a = chainPoints[i];
      const b = chainPoints[i + 1];
      const segmentFaulted = Boolean(b.faulted);
      const poly = new google.maps.Polyline({
        path: [
          { lat: a.lat, lng: a.lng },
          { lat: b.lat, lng: b.lng },
        ],
        geodesic: true,
        strokeColor: segmentFaulted ? '#F43F5E' : primaryEntry.trace.oltCoreColor.hex || '#38BDF8',
        strokeOpacity: 0.95,
        strokeWeight: segmentFaulted ? 5 : 4.5,
        zIndex: 650,
        map,
      });
      created.push(poly);
    }

    // Branch drop cables from Splitter/Distribution TJs to co-located TJ customers (Active vs Stopped)
    if (showCoCustomers) {
      for (const wp of tjWaypoints) {
        for (const sc of wp.servedCustomers) {
          if (sc.onu.id === primaryEntry.onu.id) continue;
          const dropPoly = new google.maps.Polyline({
            path: [
              { lat: wp.lat, lng: wp.lng },
              { lat: sc.lat, lng: sc.lng },
            ],
            geodesic: true,
            strokeColor: sc.isActiveRunning ? '#22C55E' : '#F43F5E',
            strokeOpacity: sc.isActiveRunning ? 0.72 : 0.85,
            strokeWeight: 2.2,
            zIndex: 400,
            map,
          });
          created.push(dropPoly);
        }
      }
    }

    polylinesRef.current = created;
    return () => {
      for (const pl of created) pl.setMap(null);
    };
  }, [map, officeCoords, primaryEntry, tjWaypoints, showCoCustomers]);

  // Unique customer markers to render on map
  const customerMarkers = useMemo(() => {
    if (!primaryEntry) return [];
    const seen: Record<string, boolean> = {};
    const list: FiberCustomerServingEntry[] = [primaryEntry];
    seen[primaryEntry.onu.id] = true;
    if (showCoCustomers) {
      for (const wp of tjWaypoints) {
        for (const sc of wp.servedCustomers) {
          if (!seen[sc.onu.id]) {
            seen[sc.onu.id] = true;
            list.push(sc);
          }
        }
      }
    }
    return list;
  }, [primaryEntry, tjWaypoints, showCoCustomers]);

  const activeTjInfo = useMemo(() => {
    if (selectedMapMarker?.kind !== 'tj') return null;
    return tjWaypoints.find((w) => w.hop.id === selectedMapMarker.tjId) || null;
  }, [selectedMapMarker, tjWaypoints]);

  const activeCustInfo = useMemo(() => {
    if (selectedMapMarker?.kind !== 'customer') return null;
    return customerMarkers.find((c) => c.onu.id === selectedMapMarker.onuId) || null;
  }, [selectedMapMarker, customerMarkers]);

  return (
    <GoogleMap
      mapId="DEMO_MAP_ID"
      defaultCenter={officeCoords}
      defaultZoom={13}
      gestureHandling="greedy"
      internalUsageAttributionIds={ATTRIBUTION_IDS}
      mapTypeControl={true}
      streetViewControl={false}
      fullscreenControl={true}
      style={{ width: '100%', height: '100%' }}
      onClick={() => onSelectMapMarker(null)}
    >
      <OfficeMarker
        position={officeCoords}
        label={officeLabel}
        onSelect={(marker) => onSelectMapMarker({ kind: 'office', marker })}
      />

      {tjWaypoints.map((wp) => (
        <TjWaypointMarker
          key={wp.hop.id}
          waypoint={wp}
          isSelected={
            selectedMapMarker?.kind === 'tj' && selectedMapMarker.tjId === wp.hop.id
          }
          onSelect={(tjId, marker) => onSelectMapMarker({ kind: 'tj', tjId, marker })}
        />
      ))}

      {customerMarkers.map((entry) => (
        <CustomerHomeMarker
          key={entry.onu.id}
          entry={entry}
          isPrimaryCustomer={primaryEntry?.onu.id === entry.onu.id}
          isSelected={
            selectedMapMarker?.kind === 'customer' &&
            selectedMapMarker.onuId === entry.onu.id
          }
          onSelect={(onuId, marker) => onSelectMapMarker({ kind: 'customer', onuId, marker })}
        />
      ))}

      {selectedMapMarker?.kind === 'office' && (
        <InfoWindow
          anchor={selectedMapMarker.marker || undefined}
          position={!selectedMapMarker.marker ? officeCoords : undefined}
          onCloseClick={() => onSelectMapMarker(null)}
        >
          <div className="min-w-[230px] text-slate-900 space-y-1 p-0.5 text-xs">
            <div className="font-bold text-sm">{officeLabel}</div>
            {primaryEntry && (
              <>
                <div className="font-mono text-[11px] text-sky-700">
                  Port: {primaryEntry.onu.ponPortId} · Tx: +
                  {primaryEntry.trace.opticalAnalysis.oltTxDbm.toFixed(2)} dBm
                </div>
                <div className="text-[11px] text-slate-700">
                  Core: #{primaryEntry.trace.oltCoreColor.number}{' '}
                  {primaryEntry.trace.oltCoreColor.nameBn} ({primaryEntry.trace.cableType})
                </div>
              </>
            )}
          </div>
        </InfoWindow>
      )}

      {activeTjInfo && selectedMapMarker?.kind === 'tj' && (
        <InfoWindow
          anchor={selectedMapMarker.marker || undefined}
          position={
            !selectedMapMarker.marker
              ? { lat: activeTjInfo.lat, lng: activeTjInfo.lng }
              : undefined
          }
          onCloseClick={() => onSelectMapMarker(null)}
        >
          <div className="min-w-[260px] max-w-[330px] text-slate-900 space-y-1.5 p-0.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-sm">{activeTjInfo.hop.tjBoxName}</strong>
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                  activeTjInfo.hop.status === 'OK'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                {activeTjInfo.hop.status}
              </span>
            </div>
            <div className="font-mono text-[11px] text-slate-700">
              Distance: {activeTjInfo.hop.distanceMeters}m · In:{' '}
              {activeTjInfo.hop.inPowerDbm} → Out: {activeTjInfo.hop.outPowerDbm} dBm
              (Loss: -{activeTjInfo.hop.spliceLossDb} dB)
            </div>
            {activeTjInfo.hasSplitter && (
              <div className="rounded bg-violet-100 text-violet-900 px-2 py-1 font-semibold text-[11px]">
                Splitter যুক্ত: {activeTjInfo.splitterLabel}
              </div>
            )}
            <div className="text-[11px] text-slate-700">{activeTjInfo.hop.noteBn}</div>
            <div className="border-t border-slate-200 pt-1.5 space-y-1">
              <div className="font-semibold text-[11px] text-slate-800">
                এই TJ-তে কাস্টমার ({activeTjInfo.activeCount} সচল / {activeTjInfo.stoppedCount} বন্ধ):
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {activeTjInfo.servedCustomers.map((sc) => (
                  <button
                    key={sc.onu.id}
                    type="button"
                    onClick={() => onSwitchSelectedOnu(sc.onu.id)}
                    className="w-full text-left flex items-center justify-between gap-2 px-1.5 py-1 rounded hover:bg-slate-100 cursor-pointer"
                  >
                    <span className="truncate font-medium">
                      {sc.customer?.fullName || sc.onu.name}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[10px] font-bold ${
                        sc.isActiveRunning ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {sc.isActiveRunning ? 'সচল' : 'বন্ধ'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </InfoWindow>
      )}

      {activeCustInfo && selectedMapMarker?.kind === 'customer' && (
        <InfoWindow
          anchor={selectedMapMarker.marker || undefined}
          position={
            !selectedMapMarker.marker
              ? { lat: activeCustInfo.lat, lng: activeCustInfo.lng }
              : undefined
          }
          onCloseClick={() => onSelectMapMarker(null)}
        >
          <div className="min-w-[250px] max-w-[320px] text-slate-900 space-y-1.5 p-0.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-sm">
                {activeCustInfo.customer?.fullName || activeCustInfo.onu.name}
              </strong>
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                  activeCustInfo.isActiveRunning
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                {activeCustInfo.isActiveRunning ? 'সচল' : 'বন্ধ'}
              </span>
            </div>
            <div className="font-mono text-[11px] text-slate-600">
              {activeCustInfo.onu.ponPortId}/#{activeCustInfo.onu.onuIndex} · ONU RX:{' '}
              {activeCustInfo.onu.rxPowerDbm !== null
                ? `${activeCustInfo.onu.rxPowerDbm.toFixed(2)} dBm`
                : 'LOS'}
            </div>
            <div className="text-[11px] text-slate-700">{activeCustInfo.stopReasonBn}</div>
            {activeCustInfo.customer?.routerMac && (
              <div className="font-mono text-[10.5px] text-violet-700">
                Router MAC: {activeCustInfo.customer.routerMac}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {primaryEntry?.onu.id !== activeCustInfo.onu.id && (
                <button
                  type="button"
                  onClick={() => onSwitchSelectedOnu(activeCustInfo.onu.id)}
                  className="px-2 py-1 rounded bg-sky-100 text-sky-900 font-semibold cursor-pointer"
                >
                  এই লাইন ট্রেস করুন
                </button>
              )}
              {onInspectLine && (
                <button
                  type="button"
                  onClick={() => onInspectLine(activeCustInfo.onu)}
                  className="px-2 py-1 rounded bg-indigo-100 text-indigo-900 font-semibold cursor-pointer"
                >
                  Full Line / TJ
                </button>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
};

export const CustomerFiberPathMapView: React.FC<CustomerFiberPathMapViewProps> = ({
  systemInfo,
  ports,
  onus,
  customers = [],
  fiberSplitters = [],
  preselectedOnuId = null,
  onInspectLine,
  onOpenAuditForOnu,
}) => {
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    () => import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
  );
  const [loadingConfig, setLoadingConfig] = useState(!import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  const [coordsByArea, setCoordsByArea] = useState<Record<string, GeocodedArea>>({});
  const [geocoding, setGeocoding] = useState(false);

  const [officeCoords, setOfficeCoords] = useState<{ lat: number; lng: number }>(() =>
    loadSavedOfficeCoords()
  );
  const [editingOffice, setEditingOffice] = useState(false);
  const [officeLatInput, setOfficeLatInput] = useState(String(officeCoords.lat));
  const [officeLngInput, setOfficeLngInput] = useState(String(officeCoords.lng));

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'stopped'>('all');
  const [selectedOnuId, setSelectedOnuId] = useState<string>(
    () => preselectedOnuId || onus[0]?.id || ''
  );
  const [selectedTjId, setSelectedTjId] = useState<string | null>(null);
  const [showCoCustomers, setShowCoCustomers] = useState(true);
  const [liveStreamEnabled, setLiveStreamEnabled] = useState(true);
  const [liveTick, setLiveTick] = useState(0);
  const [fitSeq, setFitSeq] = useState(0);
  const [selectedMapMarker, setSelectedMapMarker] = useState<SelectedMapMarkerState | null>(null);

  useEffect(() => {
    if (preselectedOnuId && onus.some((o) => o.id === preselectedOnuId)) {
      setSelectedOnuId(preselectedOnuId);
      setSelectedTjId(null);
      setSelectedMapMarker(null);
    }
  }, [preselectedOnuId, onus]);

  useEffect(() => {
    if (onus.length > 0 && !onus.some((o) => o.id === selectedOnuId)) {
      setSelectedOnuId(onus[0].id);
    }
  }, [onus, selectedOnuId]);

  useEffect(() => {
    if (!liveStreamEnabled) return;
    const id = setInterval(() => {
      setLiveTick((t) => (t + 1) % 10000);
    }, 2000);
    return () => clearInterval(id);
  }, [liveStreamEnabled]);

  useEffect(() => {
    if (mapsApiKey) {
      setLoadingConfig(false);
      return;
    }
    let cancelled = false;
    fetch('/api/maps/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { apiKey?: string } | null) => {
        if (!cancelled && data?.apiKey) setMapsApiKey(data.apiKey);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingConfig(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mapsApiKey]);

  const portById = useMemo(() => {
    const rec: Record<string, OltPort> = {};
    for (const p of ports) rec[p.id] = p;
    return rec;
  }, [ports]);

  const customerIndex = useMemo(
    () => buildCustomerOnuIndex(onus, customers),
    [onus, customers]
  );

  // Build traces for all ONUs so we can group customers sharing a PON/Area/TJ
  const allTraces = useMemo(() => {
    return onus.map((onu) => {
      const cust = customerIndex.getCustomerForOnu(onu);
      const port = portById[onu.ponPortId] || null;
      const trace = buildCustomerOpticalCableTrace(onu, port, cust);
      const running = evaluateCustomerRunning(onu, cust);
      return { onu, customer: cust, trace, running };
    });
  }, [onus, customerIndex, portById]);

  const filteredSelectorItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTraces.filter(({ onu, customer, trace, running }) => {
      if (statusFilter === 'active' && !running.isActive) return false;
      if (statusFilter === 'stopped' && running.isActive) return false;
      if (!q) return true;
      return (
        onu.name.toLowerCase().includes(q) ||
        onu.mac.toLowerCase().includes(q) ||
        onu.ponPortId.toLowerCase().includes(q) ||
        (customer?.fullName.toLowerCase().includes(q) ?? false) ||
        (customer?.customerCode.toLowerCase().includes(q) ?? false) ||
        (customer?.phone.toLowerCase().includes(q) ?? false) ||
        trace.feederTjName.toLowerCase().includes(q) ||
        trace.areaZone.toLowerCase().includes(q)
      );
    });
  }, [allTraces, searchQuery, statusFilter]);

  const selectedTraceItem = useMemo(
    () => allTraces.find((item) => item.onu.id === selectedOnuId) || allTraces[0] || null,
    [allTraces, selectedOnuId]
  );

  // Geocode unique areas needing coordinates
  const areaList = useMemo(() => {
    const seen: Record<string, boolean> = {};
    const list: string[] = [];
    for (const { onu, customer } of allTraces) {
      const hasGps =
        customer &&
        typeof customer.latitude === 'number' &&
        typeof customer.longitude === 'number' &&
        Number.isFinite(customer.latitude) &&
        Number.isFinite(customer.longitude);
      if (hasGps) continue;
      const area = normalizeAreaText(customer?.areaZone || onu.location);
      if (!seen[area]) {
        seen[area] = true;
        list.push(area);
      }
    }
    return list.sort();
  }, [allTraces]);

  const areaKeyStr = useMemo(() => areaList.join('|'), [areaList]);

  useEffect(() => {
    const missing = areaList.filter((a) => !coordsByArea[a]);
    if (missing.length === 0) return;

    let cancelled = false;
    setGeocoding(true);

    const runBatchedGeocode = async () => {
      try {
        for (let i = 0; i < missing.length; i += 25) {
          if (cancelled) return;
          const batch = missing.slice(i, i + 25);
          const r = await fetch('/api/maps/geocode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ queries: batch }),
          });
          if (r.status === 429) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            break;
          }
          const data = (r.ok ? await r.json().catch(() => null) : null) as {
            quotaExceeded?: boolean;
            results?: Record<string, GeocodedArea | null>;
          } | null;
          if (cancelled || !data) continue;
          if (data.quotaExceeded) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            break;
          }
          if (!data.results) continue;
          const updates: Record<string, GeocodedArea> = {};
          for (const [k, v] of Object.entries(data.results)) {
            if (v && typeof v.lat === 'number' && typeof v.lng === 'number') {
              updates[k] = v;
            }
          }
          if (Object.keys(updates).length > 0) {
            setCoordsByArea((prev) => ({ ...prev, ...updates }));
          }
        }
      } catch {
        // ignore and keep deterministic radial fallback
      } finally {
        if (!cancelled) setGeocoding(false);
      }
    };

    void runBatchedGeocode();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaKeyStr]);

  const unresolvedAreas = useMemo(
    () => areaList.filter((a) => !coordsByArea[a]),
    [areaList, coordsByArea]
  );

  const handleResolveFallbackCoords = useCallback((updates: Record<string, GeocodedArea>) => {
    setCoordsByArea((prev) => ({ ...prev, ...updates }));
  }, []);

  // Resolve primary customer GPS & construct TJ Waypoints from Office -> Customer
  const { primaryEntry, tjWaypoints } = useMemo(() => {
    if (!selectedTraceItem) {
      return { primaryEntry: null, tjWaypoints: [] as MapTjWaypoint[] };
    }
    const { onu, customer, trace, running } = selectedTraceItem;
    const area = normalizeAreaText(customer?.areaZone || onu.location);
    const hasExactGps =
      customer &&
      typeof customer.latitude === 'number' &&
      typeof customer.longitude === 'number' &&
      Number.isFinite(customer.latitude) &&
      Number.isFinite(customer.longitude);

    let endLat = DEFAULT_OFFICE_COORDS.lat + 0.008;
    let endLng = DEFAULT_OFFICE_COORDS.lng + 0.008;
    if (hasExactGps && customer) {
      endLat = customer.latitude!;
      endLng = customer.longitude!;
    } else if (coordsByArea[area]) {
      endLat = coordsByArea[area].lat;
      endLng = coordsByArea[area].lng;
    } else {
      // Deterministic geographic radial fallback based on PON + distance when geocode pending
      const distDeg = Math.max(0.004, Math.min(0.035, (onu.distanceKm || 1.2) * 0.009));
      const angle = ((onu.onuIndex % 12) / 12) * Math.PI * 1.4 - 0.5;
      endLat = Number((officeCoords.lat + distDeg * Math.sin(angle)).toFixed(6));
      endLng = Number((officeCoords.lng + distDeg * Math.cos(angle)).toFixed(6));
    }

    // If customer pin landed virtually identical to Office POP, nudge cleanly along corridor
    if (haversineMeters(officeCoords, { lat: endLat, lng: endLng }) < 120) {
      endLat = Number((officeCoords.lat + 0.0065).toFixed(6));
      endLng = Number((officeCoords.lng + 0.0075).toFixed(6));
    }

    const primaryServing: FiberCustomerServingEntry = {
      onu,
      customer,
      trace,
      isActiveRunning: running.isActive,
      stopReasonBn: running.reasonBn,
      lat: endLat,
      lng: endLng,
      coordSource: hasExactGps ? 'customer-gps' : 'area-geocoded',
    };

    // Determine customers sharing this PON corridor / TJ group
    const peerItems = allTraces.filter(
      (p) =>
        p.onu.ponPortId === onu.ponPortId &&
        (normalizeAreaText(p.customer?.areaZone || p.onu.location) === area ||
          (onu.fiberRoute?.splitterId &&
            p.onu.fiberRoute?.splitterId === onu.fiberRoute?.splitterId))
    );

    const totalLen = Math.max(100, trace.opticalAnalysis.cableLengthMeters);
    const totalTjs = Math.max(1, trace.hops.length);

    // Direction perpendicular unit vector for subtle realistic pole bend
    const dLat = endLat - officeCoords.lat;
    const dLng = endLng - officeCoords.lng;
    const waypoints: MapTjWaypoint[] = trace.hops.map((hop, idx) => {
      const frac = Math.min(0.92, Math.max(0.14, hop.distanceMeters / totalLen));
      const bend = ((idx % 2 === 0 ? 1 : -1) * 0.035) * Math.sin(frac * Math.PI);
      const wpLat = Number((officeCoords.lat + dLat * frac - dLng * bend).toFixed(6));
      const wpLng = Number((officeCoords.lng + dLng * frac + dLat * bend).toFixed(6));

      const matchedCustomSplitter =
        onu.fiberRoute?.splitterId
          ? fiberSplitters.find((s) => s.id === onu.fiberRoute?.splitterId)
          : null;
      const hasSplitter = Boolean(hop.splitterApplied);
      const splitterLabel = hasSplitter
        ? matchedCustomSplitter
          ? `${matchedCustomSplitter.name} (${matchedCustomSplitter.ratio})`
          : hop.splitterApplied || trace.opticalAnalysis.effectiveSplitterRatio
        : '';

      // Assign peer customers deterministically across TJ hops (splitter / distribution / drop)
      const servedCustomers: FiberCustomerServingEntry[] = [];
      if (idx === totalTjs - 1 || hasSplitter) {
        const bucketPeers = peerItems.filter((peer, pIdx) => {
          if (peer.onu.id === onu.id) return idx === totalTjs - 1;
          if (totalTjs === 1) return true;
          if (hasSplitter) return pIdx % 2 === 0;
          return idx === totalTjs - 1 && pIdx % 2 === 1;
        });
        if (idx === totalTjs - 1 && !bucketPeers.some((b) => b.onu.id === onu.id)) {
          bucketPeers.unshift(selectedTraceItem);
        }
        bucketPeers.slice(0, 12).forEach((peer, pIdx) => {
          if (peer.onu.id === onu.id) {
            servedCustomers.push(primaryServing);
            return;
          }
          const c = peer.customer;
          const exact =
            c &&
            typeof c.latitude === 'number' &&
            typeof c.longitude === 'number' &&
            Number.isFinite(c.latitude) &&
            Number.isFinite(c.longitude);
          const pos = exact && c
            ? { lat: c.latitude!, lng: c.longitude! }
            : deterministicDropOffset(wpLat, wpLng, pIdx + 1, bucketPeers.length);
          servedCustomers.push({
            onu: peer.onu,
            customer: peer.customer,
            trace: peer.trace,
            isActiveRunning: peer.running.isActive,
            stopReasonBn: peer.running.reasonBn,
            lat: pos.lat,
            lng: pos.lng,
            coordSource: exact ? 'customer-gps' : 'area-geocoded',
          });
        });
      }

      const activeCount = servedCustomers.filter((s) => s.isActiveRunning).length;
      const stoppedCount = servedCustomers.length - activeCount;

      return {
        hop,
        index: idx,
        lat: wpLat,
        lng: wpLng,
        hasSplitter,
        splitterLabel,
        servedCustomers,
        activeCount,
        stoppedCount,
      };
    });

    return { primaryEntry: primaryServing, tjWaypoints: waypoints };
  }, [selectedTraceItem, allTraces, coordsByArea, officeCoords, fiberSplitters]);

  const activeTjWaypoint = useMemo(() => {
    if (tjWaypoints.length === 0) return null;
    if (selectedTjId) {
      const found = tjWaypoints.find((w) => w.hop.id === selectedTjId);
      if (found) return found;
    }
    return tjWaypoints.find((w) => w.hasSplitter) || tjWaypoints[tjWaypoints.length - 1];
  }, [tjWaypoints, selectedTjId]);

  // Digital Graph 1: End-to-end Optical Cascade (OLT Office -> TJ-1 -> TJ-2 [Splitter] -> ONU -> Home Router)
  const cascadeChartData = useMemo(() => {
    if (!primaryEntry) return [];
    const pts = primaryEntry.trace.opticalAnalysis.opticalGraphPoints;
    const base = pts.map((pt, idx) => {
      const pulse =
        liveStreamEnabled && idx > 0
          ? Number((Math.sin(liveTick * 0.75 + idx * 0.9) * 0.08).toFixed(2))
          : 0;
      return {
        label: idx === 0 ? 'Office OLT' : pt.label,
        distanceMeters: pt.distanceMeters,
        livePowerDbm:
          idx === 0 ? pt.powerDbm : Number((pt.powerDbm + pulse).toFixed(2)),
        expectedDbm: pt.expectedDbm,
        hopLossDb: pt.hopLossDb,
        splitterNote: pt.splitterNote || '',
      };
    });
    const lastRx = base[base.length - 1]?.livePowerDbm ?? -22;
    const routerOk =
      primaryEntry.isActiveRunning &&
      (primaryEntry.onu.trafficActive ||
        primaryEntry.onu.lanPorts.some((lp) => lp.link === 'Up'));
    base.push({
      label: 'Home Router',
      distanceMeters: primaryEntry.trace.opticalAnalysis.cableLengthMeters + 3,
      livePowerDbm: routerOk ? lastRx : -34,
      expectedDbm: base[base.length - 1]?.expectedDbm ?? -20,
      hopLossDb: 0.1,
      splitterNote: routerOk
        ? `WAN Up (${primaryEntry.onu.rxMbps.toFixed(1)}↓ / ${primaryEntry.onu.txMbps.toFixed(1)}↑ Mbps)`
        : 'Router LAN/Power Down',
    });
    return base;
  }, [primaryEntry, liveStreamEnabled, liveTick]);

  // Digital Graph 2: Real-Time Live Telemetry Waveform (RX dBm & Download/Upload Mbps)
  const [liveWaveform, setLiveWaveform] = useState<
    Array<{ time: string; rxDbm: number; downMbps: number; upMbps: number }>
  >([]);

  useEffect(() => {
    if (!primaryEntry) {
      setLiveWaveform([]);
      return;
    }
    const baseRx = primaryEntry.onu.rxPowerDbm ?? -35;
    const baseDown = primaryEntry.onu.rxMbps || 0;
    const baseUp = primaryEntry.onu.txMbps || 0;
    const now = Date.now();
    const seed = Array.from({ length: 12 }, (_, idx) => {
      const ts = new Date(now - (11 - idx) * 2000);
      const wave = Math.sin(idx * 0.8);
      return {
        time: ts.toLocaleTimeString([], { minute: '2-digit', second: '2-digit' }),
        rxDbm:
          primaryEntry.onu.rxPowerDbm !== null
            ? Number((baseRx + wave * 0.12).toFixed(2))
            : -35,
        downMbps: Number(Math.max(0, baseDown + wave * (baseDown * 0.08 + 0.4)).toFixed(1)),
        upMbps: Number(Math.max(0, baseUp + Math.cos(idx * 0.9) * (baseUp * 0.08 + 0.2)).toFixed(1)),
      };
    });
    setLiveWaveform(seed);
  }, [primaryEntry?.onu.id]);

  useEffect(() => {
    if (!liveStreamEnabled || !primaryEntry || liveTick === 0) return;
    const baseRx = primaryEntry.onu.rxPowerDbm ?? -35;
    const baseDown = primaryEntry.onu.rxMbps || 0;
    const baseUp = primaryEntry.onu.txMbps || 0;
    const wave = Math.sin(liveTick * 0.9);
    const point = {
      time: new Date().toLocaleTimeString([], { minute: '2-digit', second: '2-digit' }),
      rxDbm:
        primaryEntry.onu.rxPowerDbm !== null
          ? Number((baseRx + wave * 0.14).toFixed(2))
          : -35,
      downMbps: primaryEntry.isActiveRunning
        ? Number(Math.max(0, baseDown + wave * (baseDown * 0.1 + 0.5)).toFixed(1))
        : 0,
      upMbps: primaryEntry.isActiveRunning
        ? Number(Math.max(0, baseUp + Math.cos(liveTick * 0.85) * (baseUp * 0.1 + 0.2)).toFixed(1))
        : 0,
    };
    setLiveWaveform((prev) => [...prev.slice(-15), point]);
  }, [liveTick, liveStreamEnabled, primaryEntry]);

  const handleSaveOfficeCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(officeLatInput);
    const lng = Number(officeLngInput);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return;
    }
    const next = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    setOfficeCoords(next);
    try {
      localStorage.setItem(OFFICE_COORDS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setEditingOffice(false);
    setFitSeq((s) => s + 1);
  };

  if (onus.length === 0) {
    return (
      <div className="rounded-2xl bg-[#0D1426] border border-slate-800/90 p-8 text-center text-sm text-slate-300">
        কোনো ONU বা কাস্টমার ডেটা পাওয়া যায়নি। প্রথমে OLT Sync করুন অথবা ONU যুক্ত করুন।
      </div>
    );
  }

  const analysis = primaryEntry?.trace.opticalAnalysis;
  const splitterTjs = tjWaypoints.filter((w) => w.hasSplitter);
  const routerLanUp = Boolean(
    primaryEntry &&
      (primaryEntry.onu.trafficActive ||
        primaryEntry.onu.lanPorts.some((lp) => lp.link === 'Up'))
  );

  return (
    <div className="space-y-4">
      {/* Top Selection & Office POP Toolbar */}
      <div className="rounded-2xl bg-[#0D1426] border border-slate-800/90 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Cable className="w-5 h-5 text-sky-400 shrink-0" />
              <span>
                কাস্টমার লাইন ট্রেস: অফিস → TJ বক্স → স্প্লিটার → কাস্টমার অনু + রাউটার (Google Map ও Live Graph)
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              যেকোনো একটি কাস্টমারের ফাইবার লাইন বাছাই করলে Google Map-এ অফিস থেকে প্রতিটি টিজি, কোন টিজিতে স্প্লিটার, পাওয়ার, সমস্যা এবং কোন টিজিতে কোন কাস্টমার সচল বা বন্ধ আছে তা লাইভ দেখা যাবে।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
            <button
              type="button"
              onClick={() => setLiveStreamEnabled((v) => !v)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-mono cursor-pointer ${
                liveStreamEnabled
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
                  : 'bg-[#0F172A] border-slate-700 text-slate-300'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${liveStreamEnabled ? 'animate-pulse' : ''}`} />
              <span>{liveStreamEnabled ? 'Live Graph: ON (2s)' : 'Live Graph: Paused'}</span>
            </button>
            <button
              type="button"
              onClick={() => setEditingOffice((v) => !v)}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 border border-slate-700 text-sky-200 cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5 text-sky-400" />
              <span>Office GPS</span>
            </button>
          </div>
        </div>

        {editingOffice && (
          <form
            onSubmit={handleSaveOfficeCoords}
            className="rounded-xl bg-[#0A101F] border border-slate-800 p-3 flex flex-wrap items-end gap-2.5 text-xs"
          >
            <div>
              <label className="block text-slate-400 mb-1">Office Latitude</label>
              <input
                type="number"
                step="0.000001"
                value={officeLatInput}
                onChange={(e) => setOfficeLatInput(e.target.value)}
                className="w-36 min-h-[36px] rounded-lg bg-[#0F172A] border border-slate-700 px-2.5 font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Office Longitude</label>
              <input
                type="number"
                step="0.000001"
                value={officeLngInput}
                onChange={(e) => setOfficeLngInput(e.target.value)}
                className="w-36 min-h-[36px] rounded-lg bg-[#0F172A] border border-slate-700 px-2.5 font-mono text-white"
              />
            </div>
            <button
              type="submit"
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold cursor-pointer"
            >
              Save Office Origin
            </button>
          </form>
        )}

        {/* Line Selector & Search Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 text-xs items-center">
          <div className="lg:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="কাস্টমার নাম, CID, MAC, TJ বা এলাকা খুঁজুন..."
              className="w-full min-h-[40px] rounded-xl bg-[#0A101F] border border-slate-700/80 pl-8 pr-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="lg:col-span-5">
            <select
              aria-label="Select customer fiber line to trace"
              value={primaryEntry?.onu.id || ''}
              onChange={(e) => {
                setSelectedOnuId(e.target.value);
                setSelectedTjId(null);
                setSelectedMapMarker(null);
              }}
              className="w-full min-h-[40px] rounded-xl bg-[#0A101F] border border-slate-700/80 px-3 text-white font-medium focus:outline-none focus:border-sky-400"
            >
              {filteredSelectorItems.map(({ onu, customer, running }) => {
                const label = customer
                  ? `${customer.fullName} (${customer.customerCode})`
                  : onu.name;
                return (
                  <option key={onu.id} value={onu.id} className="bg-[#0D1426]">
                    {running.isActive ? '● সচল' : '✕ বন্ধ'} · {onu.ponPortId}/#{onu.onuIndex} · {label} ({onu.rxPowerDbm !== null ? `${onu.rxPowerDbm.toFixed(1)} dBm` : 'LOS'})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="lg:col-span-3 flex flex-wrap items-center gap-1.5">
            {(['all', 'active', 'stopped'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`min-h-[38px] flex-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  statusFilter === f
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-[#0A101F] border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {f === 'all' ? 'সব' : f === 'active' ? 'সচল' : 'বন্ধ / সমস্যা'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4-Card End-to-End Fiber Path KPI Strip */}
      {primaryEntry && analysis && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Card 1: Total TJs & Distance */}
          <div className="rounded-xl bg-[#0D1426] border border-slate-800/90 p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>মোট টিজি ও ফাইবার রুট</span>
              <span className="font-mono text-sky-300 tabular-nums">
                {analysis.cableLengthMeters}m ({analysis.cableLengthKm} km)
              </span>
            </div>
            <div className="text-lg font-bold font-mono text-white tabular-nums">
              {tjWaypoints.length} টি TJ বক্স
            </div>
            <div className="text-[11px] text-slate-300 truncate">
              {primaryEntry.trace.colorSummaryBn}
            </div>
          </div>

          {/* Card 2: Which TJ holds the Splitter */}
          <div className="rounded-xl bg-[#0D1426] border border-slate-800/90 p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>স্প্লিটার অবস্থান (কোন TJ-তে)</span>
              <GitBranch className="w-3.5 h-3.5 text-violet-400" />
            </div>
            <div className="text-sm font-bold text-violet-200 truncate">
              {splitterTjs.length > 0
                ? splitterTjs.map((w) => `TJ-${w.index + 1} (${w.splitterLabel})`).join(' + ')
                : `Direct (${analysis.effectiveSplitterRatio})`}
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums">
              Splitter In: {analysis.splitterStages[0]?.inPowerDbm ?? '--'} → Out:{' '}
              {analysis.splitterStages[analysis.splitterStages.length - 1]?.outPowerDbm ?? '--'} dBm
            </div>
          </div>

          {/* Card 3: Customer Home ONU + Router */}
          <div className="rounded-xl bg-[#0D1426] border border-slate-800/90 p-3.5 space-y-1">
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>কাস্টমার বাসার অনু + রাউটার</span>
              <RouterIcon className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`text-base font-bold font-mono tabular-nums ${
                  primaryEntry.onu.rxPowerDbm === null || primaryEntry.onu.rxPowerDbm < -25
                    ? 'text-rose-400'
                    : 'text-emerald-300'
                }`}
              >
                {primaryEntry.onu.rxPowerDbm !== null
                  ? `${primaryEntry.onu.rxPowerDbm.toFixed(2)} dBm`
                  : 'LOS'}
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                · Router {routerLanUp ? 'সচল (Up)' : 'বন্ধ (Down)'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 tabular-nums truncate">
              ↓ {primaryEntry.onu.rxMbps.toFixed(1)} Mbps · ↑ {primaryEntry.onu.txMbps.toFixed(1)} Mbps
              {primaryEntry.customer?.routerMac ? ` · ${primaryEntry.customer.routerMac}` : ''}
            </div>
          </div>

          {/* Card 4: Exact Line Problem Status */}
          <div
            className={`rounded-xl border p-3.5 space-y-1 ${
              primaryEntry.trace.faultSeverity === 'Critical'
                ? 'bg-rose-500/10 border-rose-500/45'
                : primaryEntry.trace.faultSeverity === 'Warning'
                ? 'bg-amber-500/10 border-amber-500/45'
                : 'bg-emerald-500/10 border-emerald-500/40'
            }`}
          >
            <div className="text-[11px] text-slate-300 flex items-center justify-between">
              <span>লাইনের বর্তমান অবস্থা ও সমস্যা</span>
              {primaryEntry.trace.faultSeverity === 'Healthy' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : primaryEntry.trace.faultSeverity === 'Warning' ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-rose-400" />
              )}
            </div>
            <div className="text-sm font-bold text-white truncate">
              {primaryEntry.trace.faultLogo} {primaryEntry.trace.faultTagBn}
            </div>
            <div className="text-[11px] text-slate-200 truncate" title={primaryEntry.trace.faultLocationBn}>
              {primaryEntry.trace.faultLocationBn}
            </div>
          </div>
        </div>
      )}

      {/* Main Split: Google Map (Left) + End-to-End TJ Nodes & Customer Status per TJ (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Google Map showing Office -> TJ-1 -> TJ-2 (Splitter) -> Customer */}
        <div className="xl:col-span-7 rounded-2xl bg-[#0D1426] border border-slate-800/90 overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-white">
              <MapPin className="w-4 h-4 text-sky-400" />
              <span>একটি ফাইবার লাইন — Google Map রুট (অফিস → TJ → বাসা)</span>
              {geocoding && <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCoCustomers((v) => !v)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                  showCoCustomers
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                    : 'bg-[#0F172A] border-slate-700 text-slate-400'
                }`}
              >
                {showCoCustomers ? 'TJ কাস্টমার দেখানো: চালু' : 'TJ কাস্টমার দেখানো: বন্ধ'}
              </button>
              <button
                type="button"
                onClick={() => setFitSeq((s) => s + 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F172A] border border-slate-700 text-[11px] text-slate-200 hover:text-white cursor-pointer"
              >
                <Crosshair className="w-3 h-3 text-sky-400" />
                <span>Fit Route</span>
              </button>
            </div>
          </div>

          <div className="relative h-[440px] lg:h-[520px] w-full">
            {loadingConfig ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                <span>Google Maps লোড হচ্ছে...</span>
              </div>
            ) : !mapsApiKey ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-2 text-xs text-slate-300">
                <AlertTriangle className="w-6 h-6 text-amber-400" />
                <div className="font-semibold text-white">Google Maps API Key Required</div>
                <p className="text-slate-400 max-w-md">
                  Google Maps রুট দেখাতে সার্ভার এনভায়রনমেন্টে <code className="font-mono text-sky-300">VITE_GOOGLE_MAPS_API_KEY</code> যুক্ত করুন।
                </p>
              </div>
            ) : (
              <APIProvider
                apiKey={mapsApiKey}
                libraries={['marker', 'places']}
                language="en"
                region="BD"
              >
                <SingleFiberPathCanvas
                  officeCoords={officeCoords}
                  officeLabel={`${systemInfo?.hostname || 'OLT'} Server Room`}
                  primaryEntry={primaryEntry}
                  tjWaypoints={tjWaypoints}
                  showCoCustomers={showCoCustomers}
                  unresolvedAreas={unresolvedAreas}
                  onResolveFallbackCoords={handleResolveFallbackCoords}
                  selectedMapMarker={selectedMapMarker}
                  onSelectMapMarker={setSelectedMapMarker}
                  onSwitchSelectedOnu={(onuId) => {
                    setSelectedOnuId(onuId);
                    setSelectedTjId(null);
                    setSelectedMapMarker(null);
                  }}
                  onInspectLine={onInspectLine}
                  fitSeq={fitSeq}
                />
              </APIProvider>
            )}

            {/* Legend */}
            <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-2 text-[10.5px]">
              <div className="pointer-events-auto flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#0A101F]/92 border border-slate-700/80 text-slate-200 backdrop-blur-sm shadow">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-sky-400" />
                  <span>Office POP</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-violet-400" />
                  <span>Splitter TJ</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>কাস্টমার সচল</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  <span>বন্ধ / ফাইবার সমস্যা</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Step-by-Step TJ Chain + Active vs Stopped Customers on Selected TJ */}
        <div className="xl:col-span-5 flex flex-col gap-4 max-h-[580px]">
          {/* TJ-by-TJ Node Chain */}
          <div className="rounded-2xl bg-[#0D1426] border border-slate-800/90 p-4 flex flex-col min-h-0 flex-1">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80 shrink-0">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                <Network className="w-4 h-4 text-sky-400" />
                <span>অফিস → TJ ({tjWaypoints.length}) → বাসার অনু + রাউটার</span>
              </h3>
              {primaryEntry && onInspectLine && (
                <button
                  type="button"
                  onClick={() => onInspectLine(primaryEntry.onu)}
                  className="text-[11px] font-semibold text-sky-300 hover:underline cursor-pointer"
                >
                  Edit TJ / Splitter
                </button>
              )}
            </div>

            <div className="overflow-y-auto space-y-2 pt-2.5 pr-1 text-xs">
              {tjWaypoints.map((wp) => {
                const isSelected = activeTjWaypoint?.hop.id === wp.hop.id;
                const isFault =
                  wp.hop.status === 'Cut / LOS' || wp.hop.status === 'High Loss';
                return (
                  <button
                    key={wp.hop.id}
                    type="button"
                    onClick={() => {
                      setSelectedTjId(wp.hop.id);
                      setSelectedMapMarker({ kind: 'tj', tjId: wp.hop.id, marker: null });
                    }}
                    className={`w-full text-left rounded-xl border p-2.5 transition-colors cursor-pointer space-y-1 ${
                      isSelected
                        ? 'bg-[#13203B] border-sky-400 text-white'
                        : isFault
                        ? 'bg-rose-500/10 border-rose-500/45 text-rose-100'
                        : 'bg-[#0A101F] border-slate-800 text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-bold text-sky-300 shrink-0">
                          TJ-{wp.index + 1}
                        </span>
                        <span className="font-semibold truncate">{wp.hop.tjBoxName}</span>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold shrink-0 ${
                          wp.hop.status === 'OK'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {wp.hop.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-slate-400 tabular-nums">
                      <span>
                        {wp.hop.distanceMeters}m · In {wp.hop.inPowerDbm} → Out{' '}
                        <strong className="text-white">{wp.hop.outPowerDbm} dBm</strong> (-
                        {wp.hop.spliceLossDb} dB)
                      </span>
                      {wp.hasSplitter && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-violet-200">
                          Splitter: {wp.splitterLabel}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-300 flex items-center justify-between gap-2">
                      <span className="truncate">{wp.hop.noteBn}</span>
                      {wp.servedCustomers.length > 0 && (
                        <span className="font-mono text-[10.5px] shrink-0 text-emerald-300 tabular-nums">
                          {wp.activeCount} সচল / {wp.stoppedCount} বন্ধ
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              {/* Customer Home ONU + Router Termination Node */}
              {primaryEntry && (
                <div className="rounded-xl border border-cyan-500/40 bg-[#0A172B] p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <RouterIcon className="w-3.5 h-3.5 text-cyan-300" />
                      <span>
                        কাস্টমার বাসা: {primaryEntry.customer?.fullName || primaryEntry.onu.name}
                      </span>
                    </span>
                    <span
                      className={`font-mono text-[10.5px] font-bold ${
                        primaryEntry.isActiveRunning ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {primaryEntry.isActiveRunning ? 'সচল (Running)' : 'বন্ধ (Stopped)'}
                    </span>
                  </div>
                  <div className="font-mono text-[10.5px] text-slate-300 tabular-nums">
                    ONU RX:{' '}
                    {primaryEntry.onu.rxPowerDbm !== null
                      ? `${primaryEntry.onu.rxPowerDbm.toFixed(2)} dBm`
                      : 'LOS'}{' '}
                    · LAN: {routerLanUp ? 'Router Up' : 'Router Down'} · Ping:{' '}
                    {analysis?.pingLatencyMs !== null
                      ? `${analysis?.pingLatencyMs} ms`
                      : 'Timeout'}
                  </div>
                  <div className="text-[11px] text-slate-300">{primaryEntry.stopReasonBn}</div>
                </div>
              )}
            </div>
          </div>

          {/* Customers on Selected TJ Box: Active vs Stopped List */}
          <div className="rounded-2xl bg-[#0D1426] border border-slate-800/90 p-4 flex flex-col min-h-0 flex-1">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80 shrink-0">
              <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-emerald-400" />
                <span>
                  {activeTjWaypoint
                    ? `TJ-${activeTjWaypoint.index + 1} কাস্টমার (${activeTjWaypoint.activeCount} সচল · ${activeTjWaypoint.stoppedCount} বন্ধ)`
                    : 'TJ কাস্টমার তালিকা'}
                </span>
              </h3>
              {primaryEntry && onOpenAuditForOnu && (
                <button
                  type="button"
                  onClick={() => onOpenAuditForOnu(primaryEntry.onu.id)}
                  className="text-[11px] font-semibold text-amber-300 hover:underline cursor-pointer"
                >
                  Open Fiber Audit
                </button>
              )}
            </div>

            <div className="overflow-y-auto space-y-1.5 pt-2 pr-1 text-xs">
              {!activeTjWaypoint || activeTjWaypoint.servedCustomers.length === 0 ? (
                <div className="rounded-lg bg-[#0A101F] border border-slate-800 p-4 text-center text-slate-400">
                  এই ফীডার TJ-তে সরাসরি কোনো ড্রপ কাস্টমার নেই — পরবর্তী Splitter/Drop TJ নির্বাচন করুন।
                </div>
              ) : (
                activeTjWaypoint.servedCustomers.map((sc) => {
                  const isCurrent = sc.onu.id === primaryEntry?.onu.id;
                  return (
                    <button
                      key={sc.onu.id}
                      type="button"
                      onClick={() => {
                        setSelectedOnuId(sc.onu.id);
                        setSelectedMapMarker({ kind: 'customer', onuId: sc.onu.id, marker: null });
                      }}
                      className={`w-full text-left rounded-xl border px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isCurrent
                          ? 'bg-[#13203B] border-sky-400 text-white'
                          : 'bg-[#0A101F] border-slate-800 text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate flex items-center gap-1.5">
                          {sc.isActiveRunning ? (
                            <Wifi className="w-3 h-3 text-emerald-400 shrink-0" />
                          ) : (
                            <WifiOff className="w-3 h-3 text-rose-400 shrink-0" />
                          )}
                          <span className="truncate">
                            {sc.customer?.fullName || sc.onu.name}
                          </span>
                          {sc.customer?.customerCode && (
                            <span className="font-mono text-[10px] text-sky-300">
                              ({sc.customer.customerCode})
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-400 tabular-nums truncate">
                          RX:{' '}
                          {sc.onu.rxPowerDbm !== null
                            ? `${sc.onu.rxPowerDbm.toFixed(2)} dBm`
                            : 'LOS'}{' '}
                          · ↓{sc.onu.rxMbps.toFixed(1)}M · {sc.stopReasonBn}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-md font-mono text-[10.5px] font-bold border ${
                          sc.isActiveRunning
                            ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                            : 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                        }`}
                      >
                        {sc.isActiveRunning ? 'সচল' : 'বন্ধ'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Live Digital Graphs: Optical Power Cascade + Real-Time Telemetry Waveform */}
      {primaryEntry && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Graph 1: End-to-End Stage Optical Cascade */}
          <div className="xl:col-span-6 rounded-2xl bg-[#0D1426] border border-slate-800/90 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-semibold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-400" />
                <span>
                  ডিজিটাল অপটিক্যাল পাওয়ার গ্রাফ (Office → TJ-1..{tjWaypoints.length} → ONU → Router)
                </span>
              </div>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                Blue: Live dBm · Green Dash: Expected · Bar: Hop Loss
              </span>
            </div>

            <div className="h-60 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                <ComposedChart
                  data={cascadeChartData}
                  margin={{ top: 10, right: 14, left: -10, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="fiberPathGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#38BDF8" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#38BDF8" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#64748B"
                    tick={{ fill: '#CBD5E1', fontSize: 10.5, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="dbm"
                    domain={[-36, 8]}
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 10.5, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                    unit=" dBm"
                    width={62}
                  />
                  <YAxis
                    yAxisId="loss"
                    orientation="right"
                    domain={[0, 22]}
                    hide
                  />
                  <ReferenceLine
                    yAxisId="dbm"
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
                        <div className="rounded-lg bg-[#0A101F] border border-slate-700 px-3 py-2 text-[11px] font-mono tabular-nums shadow-xl space-y-0.5">
                          <div className="font-semibold text-white">
                            {pt.label} · {pt.distanceMeters}m
                          </div>
                          {pt.splitterNote && (
                            <div className="text-violet-300">{pt.splitterNote}</div>
                          )}
                          <div className="text-sky-300">Live Signal: {pt.livePowerDbm} dBm</div>
                          <div className="text-emerald-300">Expected: {pt.expectedDbm} dBm</div>
                          <div className="text-amber-300">Hop Loss: -{pt.hopLossDb} dB</div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    yAxisId="loss"
                    dataKey="hopLossDb"
                    fill="#F59E0B"
                    fillOpacity={0.35}
                    barSize={18}
                    isAnimationActive={false}
                  />
                  <Area
                    yAxisId="dbm"
                    type="monotone"
                    dataKey="livePowerDbm"
                    stroke="#38BDF8"
                    strokeWidth={2.2}
                    fill="url(#fiberPathGrad)"
                    dot={{ r: 3.5, fill: '#38BDF8', stroke: '#0A101F', strokeWidth: 1.5 }}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="dbm"
                    type="monotone"
                    dataKey="expectedDbm"
                    stroke="#22C55E"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Graph 2: Real-Time Streaming Signal & Router Traffic Waveform */}
          <div className="xl:col-span-6 rounded-2xl bg-[#0D1426] border border-slate-800/90 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-semibold text-white flex items-center gap-2">
                <Radio className={`w-4 h-4 ${liveStreamEnabled ? 'text-emerald-400 animate-pulse' : 'text-slate-400'}`} />
                <span>
                  লাইভ সিগন্যাল ও রাউটার ট্রাফিক ডিজিটাল চার্ট ({primaryEntry.customer?.fullName || primaryEntry.onu.name})
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="text-emerald-300 inline-flex items-center gap-0.5">
                  <ArrowDown className="w-3 h-3" />
                  {primaryEntry.onu.rxMbps.toFixed(1)}M
                </span>
                <span className="text-sky-300 inline-flex items-center gap-0.5">
                  <ArrowUp className="w-3 h-3" />
                  {primaryEntry.onu.txMbps.toFixed(1)}M
                </span>
              </div>
            </div>

            <div className="h-60 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                <ComposedChart
                  data={liveWaveform}
                  margin={{ top: 10, right: 14, left: -10, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="liveTrafficGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#22C55E" stopOpacity={0.32} />
                      <stop offset="100%" stopColor="#22C55E" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="time"
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="mbps"
                    stroke="#22C55E"
                    tick={{ fill: '#86EFAC', fontSize: 10.5, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                    unit="M"
                    width={48}
                  />
                  <YAxis
                    yAxisId="rx"
                    orientation="right"
                    domain={[-36, -6]}
                    stroke="#38BDF8"
                    tick={{ fill: '#7DD3FC', fontSize: 10.5, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                    unit=" dBm"
                    width={58}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0]?.payload as {
                        time: string;
                        rxDbm: number;
                        downMbps: number;
                        upMbps: number;
                      };
                      return (
                        <div className="rounded-lg bg-[#0A101F] border border-slate-700 px-3 py-2 text-[11px] font-mono tabular-nums shadow-xl space-y-0.5">
                          <div className="font-semibold text-white">{pt.time}</div>
                          <div className="text-sky-300">Optical RX: {pt.rxDbm} dBm</div>
                          <div className="text-emerald-300">Download: {pt.downMbps} Mbps</div>
                          <div className="text-violet-300">Upload: {pt.upMbps} Mbps</div>
                        </div>
                      );
                    }}
                  />
                  <Area
                    yAxisId="mbps"
                    type="monotone"
                    dataKey="downMbps"
                    stroke="#22C55E"
                    strokeWidth={2}
                    fill="url(#liveTrafficGrad)"
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="mbps"
                    type="monotone"
                    dataKey="upMbps"
                    stroke="#A855F7"
                    strokeWidth={1.6}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="rx"
                    type="monotone"
                    dataKey="rxDbm"
                    stroke="#38BDF8"
                    strokeWidth={2.2}
                    dot={{ r: 2.8, fill: '#38BDF8' }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
