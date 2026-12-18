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
  Cable,
  CheckCircle2,
  Crosshair,
  GitBranch,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  Route as RouteIcon,
  Search,
  X,
} from 'lucide-react';
import { CustomerProfile, OltPort, OnuDevice } from '../types/olt';
import { buildCustomerOnuIndex } from '../utils/customerOnuMatcher';
import {
  CustomerOpticalCableTrace,
  TIA_FIBER_COLORS,
  buildCustomerOpticalCableTrace,
} from '../utils/fiberCoreMap';

interface DeploymentFiberMapProps {
  ports: OltPort[];
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
  focusRouteKey?: string | null;
}

interface GeocodedAreaCoords {
  lat: number;
  lng: number;
  formattedAddress: string;
}

export interface MappedOnuNode {
  onu: OnuDevice;
  customer: CustomerProfile | null;
  trace: CustomerOpticalCableTrace;
  routeKey: string;
  area: string;
  lat: number;
  lng: number;
  coordSource: 'customer-gps' | 'area-geocoded';
  isFaulty: boolean;
  isWeakRx: boolean;
}

export interface FiberRouteGroup {
  routeKey: string;
  ponPortId: string;
  corridorName: string;
  cableSpec: string;
  colorHex: string;
  colorNameBn: string;
  primaryTjs: string[];
  nodes: MappedOnuNode[];
  onlineCount: number;
  faultCount: number;
  weakRxCount: number;
  gpsCount: number;
}

const DEFAULT_VIEWPORT_CENTER = { lat: 22.6859, lng: 90.6482 };
const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
const OUTER_BHOLA_UPAZILA_RX =
  /\b(manpura|monpura|char\s*fasson|charfasson|lalmohan|tazumuddin|burhanuddin|borhanuddin|daulatkhan)\b/i;
const GENERIC_CENTROID_PLACE_IDS = new Set([
  'ChIJRZx50D0kqzARlTbdU-Ag2Oc',
  'ChIJNdSLqHPVVDcRAQHc-jxpPTw',
]);

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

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
  const isOuter = OUTER_BHOLA_UPAZILA_RX.test(rawArea);
  const dist = haversineKm(lat, lng, DEFAULT_VIEWPORT_CENTER.lat, DEFAULT_VIEWPORT_CENTER.lng);
  return isOuter ? dist <= 75 : dist <= 22;
}

function deterministicAreaFallbackCoords(area: string): GeocodedAreaCoords {
  let hash = 2166136261;
  for (let i = 0; i < area.length; i++) {
    hash ^= area.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const uHash = hash >>> 0;
  const angle = ((uHash % 360) * Math.PI) / 180;
  const radiusDeg = 0.003 + ((uHash >>> 9) % 85) * 0.00011;
  return {
    lat: Number((DEFAULT_VIEWPORT_CENTER.lat + radiusDeg * Math.sin(angle)).toFixed(6)),
    lng: Number((DEFAULT_VIEWPORT_CENTER.lng + radiusDeg * Math.cos(angle)).toFixed(6)),
    formattedAddress: `${area}, Bhola Sadar, Bangladesh`,
  };
}

function normalizeAreaName(raw?: string): string {
  const cleaned = (raw || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\bfiber\s+drop\s*\d*\b/gi, '')
    .replace(/\s+-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Bhola Sadar';
}

function offsetCoordsForArea(
  baseLat: number,
  baseLng: number,
  indexInArea: number,
  totalInArea: number
): { lat: number; lng: number } {
  if (totalInArea <= 1 || indexInArea === 0) {
    return { lat: baseLat, lng: baseLng };
  }
  const goldenAngle = 2.399963229728653;
  const theta = indexInArea * goldenAngle;
  const radiusDeg = 0.00026 * Math.sqrt(indexInArea);
  const cosLat = Math.max(0.2, Math.cos((baseLat * Math.PI) / 180));
  return {
    lat: Number((baseLat + radiusDeg * Math.sin(theta)).toFixed(6)),
    lng: Number((baseLng + (radiusDeg * Math.cos(theta)) / cosLat).toFixed(6)),
  };
}

const OnuCustomMarker: React.FC<{
  node: MappedOnuNode;
  isSelectedMarker: boolean;
  isInSelectedRoute: boolean;
  hasActiveRouteFilter: boolean;
  onSelect: (
    node: MappedOnuNode,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
}> = ({
  node,
  isSelectedMarker,
  isInSelectedRoute,
  hasActiveRouteFilter,
  onSelect,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const { onu, customer, trace, coordSource, isFaulty, isWeakRx } = node;

  const isDimmed = hasActiveRouteFilter && !isInSelectedRoute && !isSelectedMarker;

  const containerStyle = isSelectedMarker
    ? 'border-cyan-300 bg-[#1B1252] text-white ring-2 ring-cyan-300 shadow-lg shadow-cyan-500/50 scale-110'
    : isFaulty
    ? 'border-rose-400 bg-rose-950/95 text-rose-100 shadow-md shadow-rose-500/35'
    : isWeakRx
    ? 'border-amber-400 bg-amber-950/95 text-amber-100 shadow-md shadow-amber-500/30'
    : isInSelectedRoute && hasActiveRouteFilter
    ? 'border-cyan-400 bg-[#0F2442]/95 text-cyan-50 ring-1 ring-cyan-400/70 shadow-md shadow-cyan-500/30'
    : 'border-emerald-400 bg-[#0F2736]/95 text-emerald-100 shadow-md shadow-emerald-500/20';

  const statusDotClass = isFaulty
    ? 'bg-rose-500'
    : isWeakRx
    ? 'bg-amber-400'
    : 'bg-emerald-400';

  const shortTitle = customer?.fullName || onu.name;

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: node.lat, lng: node.lng }}
      zIndex={
        isSelectedMarker
          ? 900000
          : isInSelectedRoute
          ? 700000 + Math.round((90 - node.lat) * 100)
          : Math.round((90 - node.lat) * 100)
      }
      title={`${shortTitle} · ${onu.ponPortId} ONU #${onu.onuIndex} (${onu.status})`}
      onClick={() => onSelect(node, marker)}
    >
      <div
        className={`flex flex-col items-center cursor-pointer select-none transition-all ${
          isDimmed ? 'opacity-35 scale-90' : 'opacity-100'
        }`}
      >
        <div
          className={`gmp-marker-pill flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10.5px] font-semibold backdrop-blur-sm ${containerStyle}`}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            {onu.status === 'LOS' && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
            )}
            <span className={`relative inline-flex rounded-full h-2 w-2 ${statusDotClass}`} />
          </span>
          <span
            className="w-2 h-2 rounded-full border border-white/60 shrink-0"
            style={{ backgroundColor: trace.dropCoreColor.hex }}
            title={`Core #${trace.dropCoreColor.number} ${trace.dropCoreColor.nameBn}`}
          />
          <span className="max-w-[96px] truncate">{shortTitle}</span>
          <span className="font-mono text-[9.5px] px-1 rounded bg-black/40 text-cyan-200 tabular-nums">
            {onu.ponPortId.replace('PON', 'P')}#{onu.onuIndex}
          </span>
          {coordSource === 'customer-gps' && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-cyan-300 shrink-0"
              title="Exact CustomerProfile GPS"
            />
          )}
        </div>
        <div
          className={`w-2 h-2 rotate-45 -mt-1 border-r border-b ${
            isSelectedMarker
              ? 'border-cyan-300 bg-[#1B1252]'
              : isFaulty
              ? 'border-rose-400 bg-rose-950'
              : isWeakRx
              ? 'border-amber-400 bg-amber-950'
              : 'border-emerald-400 bg-[#0F2736]'
          }`}
        />
      </div>
    </AdvancedMarker>
  );
};

const DeploymentMapCanvas: React.FC<{
  routes: FiberRouteGroup[];
  visibleNodes: MappedOnuNode[];
  unresolvedAreas: string[];
  onResolveFallbackCoords: (updates: Record<string, GeocodedAreaCoords>) => void;
  selectedRouteKey: string | null;
  onSelectRoute: (routeKey: string) => void;
  selectedNodeId: string | null;
  selectedMarker: google.maps.marker.AdvancedMarkerElement | null;
  onSelectNode: (
    node: MappedOnuNode | null,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenAuditForOnu?: (onuId: string) => void;
  fitBoundsSeq: number;
}> = ({
  routes,
  visibleNodes,
  unresolvedAreas,
  onResolveFallbackCoords,
  selectedRouteKey,
  onSelectRoute,
  selectedNodeId,
  selectedMarker,
  onSelectNode,
  onInspectLine,
  onOpenAuditForOnu,
  fitBoundsSeq,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const attemptedPlacesRef = useRef<Record<string, boolean>>({});
  const lastFitRef = useRef<{ count: number; routeKey: string | null; seq: number }>({
    count: 0,
    routeKey: null,
    seq: -1,
  });

  const selectedNode = useMemo(
    () => (selectedNodeId ? visibleNodes.find((n) => n.onu.id === selectedNodeId) || null : null),
    [visibleNodes, selectedNodeId]
  );

  // Client-side Places API (New) fallback if server Geocoding left areas unresolved
  useEffect(() => {
    if (!placesLib || unresolvedAreas.length === 0) return;
    const pending = unresolvedAreas.filter((a) => !attemptedPlacesRef.current[a]);
    if (pending.length === 0) return;

    let cancelled = false;
    const runPlacesLookup = async () => {
      const updates: Record<string, GeocodedAreaCoords> = {};
      for (const area of pending.slice(0, 12)) {
        attemptedPlacesRef.current[area] = true;
        try {
          const isOuter = OUTER_BHOLA_UPAZILA_RX.test(area);
          const queryText = /bhola|bangladesh/i.test(area)
            ? area
            : `${area}, Bhola, Bangladesh`;
          const { places } = await placesLib.Place.searchByText({
            textQuery: queryText,
            fields: ['location', 'formattedAddress', 'id'],
            locationBias: { center: DEFAULT_VIEWPORT_CENTER, radius: isOuter ? 55000 : 18000 },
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

    void runPlacesLookup();
    return () => {
      cancelled = true;
    };
  }, [placesLib, unresolvedAreas, onResolveFallbackCoords]);

  // Fit bounds when nodes load, grow via geocoding, route changes, or manual Fit button is clicked
  useEffect(() => {
    if (!map || visibleNodes.length === 0) return;

    const targetNodes = selectedRouteKey
      ? visibleNodes.filter((n) => n.routeKey === selectedRouteKey)
      : visibleNodes;
    const list = targetNodes.length > 0 ? targetNodes : visibleNodes;
    if (list.length === 0) return;

    const prev = lastFitRef.current;
    const manualOrRouteTrigger =
      fitBoundsSeq !== prev.seq || selectedRouteKey !== prev.routeKey;
    const grewBeforeClick = !selectedNodeId && list.length > prev.count;

    if (!manualOrRouteTrigger && !grewBeforeClick && prev.seq !== -1) return;

    if (list.length === 1) {
      map.panTo({ lat: list[0].lat, lng: list[0].lng });
      map.setZoom(15);
    } else {
      const bounds = new google.maps.LatLngBounds();
      for (const n of list) {
        bounds.extend({ lat: n.lat, lng: n.lng });
      }
      map.fitBounds(bounds, 56);
    }
    lastFitRef.current = {
      count: list.length,
      routeKey: selectedRouteKey,
      seq: fitBoundsSeq,
    };
  }, [map, visibleNodes, selectedRouteKey, fitBoundsSeq, selectedNodeId]);

  // Pan smoothly to selected node when clicked from the route ONU list
  useEffect(() => {
    if (!map || !selectedNode) return;
    map.panTo({ lat: selectedNode.lat, lng: selectedNode.lng });
  }, [map, selectedNode]);

  // Draw clickable Fiber Route Polylines connecting ONUs served by each route
  useEffect(() => {
    for (const pl of polylinesRef.current) {
      pl.setMap(null);
    }
    polylinesRef.current = [];
    if (!map || typeof google === 'undefined' || !google.maps?.Polyline) return;

    const created: google.maps.Polyline[] = [];
    for (const route of routes) {
      if (route.nodes.length < 2) continue;
      const orderedPath = [...route.nodes]
        .sort((a, b) => a.onu.distanceKm - b.onu.distanceKm)
        .map((n) => ({ lat: n.lat, lng: n.lng }));

      const isSelected = selectedRouteKey === route.routeKey;
      const hasFilter = Boolean(selectedRouteKey);

      const poly = new google.maps.Polyline({
        path: orderedPath,
        geodesic: true,
        strokeColor: route.colorHex,
        strokeOpacity: isSelected ? 0.95 : hasFilter ? 0.25 : 0.72,
        strokeWeight: isSelected ? 5 : 3,
        zIndex: isSelected ? 500 : 100,
        clickable: true,
        map,
      });

      poly.addListener('click', () => {
        onSelectRoute(route.routeKey);
      });

      created.push(poly);
    }

    polylinesRef.current = created;
    return () => {
      for (const pl of created) pl.setMap(null);
    };
  }, [map, routes, selectedRouteKey, onSelectRoute]);

  return (
    <GoogleMap
      mapId="DEMO_MAP_ID"
      defaultCenter={DEFAULT_VIEWPORT_CENTER}
      defaultZoom={12}
      gestureHandling="greedy"
      internalUsageAttributionIds={ATTRIBUTION_IDS}
      mapTypeControl={true}
      streetViewControl={false}
      fullscreenControl={true}
      style={{ width: '100%', height: '100%' }}
      onClick={() => onSelectNode(null, null)}
    >
      {visibleNodes.map((node) => (
        <OnuCustomMarker
          key={node.onu.id}
          node={node}
          isSelectedMarker={selectedNodeId === node.onu.id}
          isInSelectedRoute={!selectedRouteKey || node.routeKey === selectedRouteKey}
          hasActiveRouteFilter={Boolean(selectedRouteKey)}
          onSelect={onSelectNode}
        />
      ))}

      {selectedNode && (
        <InfoWindow
          anchor={selectedMarker || undefined}
          position={!selectedMarker ? { lat: selectedNode.lat, lng: selectedNode.lng } : undefined}
          onCloseClick={() => onSelectNode(null, null)}
        >
          <div className="min-w-[260px] max-w-[320px] text-slate-900 p-0.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-bold text-sm text-slate-900 truncate">
                  {selectedNode.customer?.fullName || selectedNode.onu.name}
                </h4>
                <div className="text-[11px] font-mono text-slate-600">
                  {selectedNode.onu.ponPortId} · ONU #{selectedNode.onu.onuIndex} ·{' '}
                  {selectedNode.customer?.customerCode || selectedNode.onu.name}
                </div>
              </div>
              <span
                className={`shrink-0 px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                  selectedNode.onu.status === 'Online'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                {selectedNode.onu.status}
              </span>
            </div>

            <div className="rounded bg-slate-50 border border-slate-200 p-2 space-y-1 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-700">
                  RX: {selectedNode.onu.rxPowerDbm !== null ? `${selectedNode.onu.rxPowerDbm.toFixed(2)} dBm` : 'LOS'}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-semibold ${
                    selectedNode.coordSource === 'customer-gps'
                      ? 'bg-cyan-100 text-cyan-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {selectedNode.coordSource === 'customer-gps'
                    ? 'CustomerProfile GPS'
                    : 'Area Geocoded'}
                </span>
              </div>
              <div className="text-slate-700 leading-snug">
                <strong>TJ:</strong> {selectedNode.trace.feederTjName}
              </div>
              <div className="text-slate-700 leading-snug">
                <strong>কোর:</strong> {selectedNode.trace.colorSummaryBn}
              </div>
              <div className="font-mono text-[10px] text-slate-500">
                GPS: {selectedNode.lat.toFixed(6)}, {selectedNode.lng.toFixed(6)}
              </div>
            </div>

            {selectedNode.trace.faultSeverity !== 'Healthy' && (
              <div className="rounded bg-rose-50 border border-rose-200 px-2 py-1.5 text-[11px] text-rose-800">
                {selectedNode.trace.faultLogo} <strong>{selectedNode.trace.faultTagBn}:</strong>{' '}
                {selectedNode.trace.faultLocationBn}
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onSelectRoute(selectedNode.routeKey)}
                className="px-2 py-1 rounded bg-cyan-100 text-cyan-900 hover:bg-cyan-200 font-semibold cursor-pointer"
              >
                Select Fiber Route
              </button>
              {onInspectLine && (
                <button
                  type="button"
                  onClick={() => onInspectLine(selectedNode.onu)}
                  className="px-2 py-1 rounded bg-indigo-100 text-indigo-800 hover:bg-indigo-200 font-semibold cursor-pointer"
                >
                  Line / TJ
                </button>
              )}
              {onOpenAuditForOnu && (
                <button
                  type="button"
                  onClick={() => onOpenAuditForOnu(selectedNode.onu.id)}
                  className="px-2 py-1 rounded bg-violet-100 text-violet-800 hover:bg-violet-200 font-semibold cursor-pointer"
                >
                  Audit
                </button>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
};

export const DeploymentFiberMap: React.FC<DeploymentFiberMapProps> = ({
  ports,
  onus,
  customers = [],
  onInspectLine,
  onOpenAuditForOnu,
  focusRouteKey = null,
}) => {
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    () => import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
  );
  const [loadingConfig, setLoadingConfig] = useState(!import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  const [coordsByArea, setCoordsByArea] = useState<Record<string, GeocodedAreaCoords>>({});
  const [geocoding, setGeocoding] = useState(false);
  const [serverGeocodeDone, setServerGeocodeDone] = useState(false);

  const [ponFilter, setPonFilter] = useState<string>('All');
  const [gpsOnlyFilter, setGpsOnlyFilter] = useState(false);
  const [faultsOnlyFilter, setFaultsOnlyFilter] = useState(false);
  const [routeSearch, setRouteSearch] = useState('');
  const [selectedRouteKey, setSelectedRouteKey] = useState<string | null>(focusRouteKey);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedMarker, setSelectedMarker] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [fitBoundsSeq, setFitBoundsSeq] = useState(0);

  useEffect(() => {
    if (focusRouteKey) {
      setSelectedRouteKey(focusRouteKey);
      setFitBoundsSeq((s) => s + 1);
    }
  }, [focusRouteKey]);

  // Load Google Maps API key from server config if not already injected in client env
  useEffect(() => {
    if (mapsApiKey) {
      setLoadingConfig(false);
      return;
    }
    let cancelled = false;
    fetch('/api/maps/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { configured?: boolean; apiKey?: string } | null) => {
        if (cancelled) return;
        if (data?.apiKey) setMapsApiKey(data.apiKey);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingConfig(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mapsApiKey]);

  // Build plain Record lookup tables (never shadow global Map constructor)
  const portById = useMemo(() => {
    const rec: Record<string, OltPort> = {};
    for (const p of ports) rec[p.id] = p;
    return rec;
  }, [ports]);

  const customerIndex = useMemo(
    () => buildCustomerOnuIndex(onus, customers),
    [onus, customers]
  );

  // Determine unique areas requiring geocoding (when CustomerProfile lacks saved lat/lng)
  const areaList = useMemo(() => {
    const seen: Record<string, boolean> = {};
    const areas: string[] = [];
    for (const onu of onus) {
      const cust = customerIndex.getCustomerForOnu(onu);
      const hasExactGps =
        cust &&
        typeof cust.latitude === 'number' &&
        typeof cust.longitude === 'number' &&
        Number.isFinite(cust.latitude) &&
        Number.isFinite(cust.longitude);
      if (hasExactGps) continue;
      const area = normalizeAreaName(cust?.areaZone || onu.location);
      if (!seen[area]) {
        seen[area] = true;
        areas.push(area);
      }
    }
    return areas.sort();
  }, [onus, customerIndex]);

  const areasKey = useMemo(() => areaList.join('|'), [areaList]);

  useEffect(() => {
    const missing = areaList.filter((a) => !coordsByArea[a]);
    if (missing.length === 0) {
      setServerGeocodeDone(true);
      return;
    }

    let cancelled = false;
    setGeocoding(true);

    const runBatchedGeocode = async () => {
      try {
        for (let i = 0; i < missing.length; i += 25) {
          if (cancelled) return;
          const batch = missing.slice(i, i + 25);
          const resp = await fetch('/api/maps/geocode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ queries: batch }),
          });
          if (resp.status === 429) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            break;
          }
          const data = (await resp.json().catch(() => null)) as {
            quotaExceeded?: boolean;
            results?: Record<string, GeocodedAreaCoords | null>;
          } | null;
          if (cancelled || !data) continue;
          if (data.quotaExceeded) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            break;
          }
          if (data.results) {
            const updates: Record<string, GeocodedAreaCoords> = {};
            for (const [k, v] of Object.entries(data.results)) {
              if (v && typeof v.lat === 'number' && typeof v.lng === 'number') {
                updates[k] = v;
              }
            }
            if (Object.keys(updates).length > 0) {
              setCoordsByArea((prev) => ({ ...prev, ...updates }));
            }
          }
        }
      } catch {
        // allow fallback coords
      } finally {
        if (!cancelled) {
          setGeocoding(false);
          setServerGeocodeDone(true);
        }
      }
    };

    void runBatchedGeocode();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areasKey]);

  const handleResolveFallbackCoords = useCallback(
    (updates: Record<string, GeocodedAreaCoords>) => {
      setCoordsByArea((prev) => ({ ...prev, ...updates }));
    },
    []
  );

  const unresolvedAreas = useMemo(
    () => areaList.filter((a) => !coordsByArea[a]),
    [areaList, coordsByArea]
  );

  const effectiveCoordsByArea = useMemo(() => {
    const rec: Record<string, GeocodedAreaCoords> = { ...coordsByArea };
    if (!serverGeocodeDone || geocoding) return rec;
    for (const area of areaList) {
      if (!rec[area]) {
        rec[area] = deterministicAreaFallbackCoords(area);
      }
    }
    return rec;
  }, [coordsByArea, serverGeocodeDone, geocoding, areaList]);

  // Resolve all ONUs into MappedOnuNodes utilizing CustomerProfile.latitude / longitude first
  const { allMappedNodes, exactGpsCustomerCount } = useMemo(() => {
    const bucketCountTotals: Record<string, number> = {};
    const bucketAssignedIdx: Record<string, number> = {};
    let gpsTotal = 0;

    for (const onu of onus) {
      const cust = customerIndex.getCustomerForOnu(onu);
      const hasExactGps =
        cust &&
        typeof cust.latitude === 'number' &&
        typeof cust.longitude === 'number' &&
        Number.isFinite(cust.latitude) &&
        Number.isFinite(cust.longitude);
      if (hasExactGps) {
        gpsTotal += 1;
      } else {
        const area = normalizeAreaName(cust?.areaZone || onu.location);
        const coords = effectiveCoordsByArea[area];
        if (!coords) continue;
        const bk = `${coords.lat.toFixed(4)},${coords.lng.toFixed(4)}`;
        bucketCountTotals[bk] = (bucketCountTotals[bk] || 0) + 1;
      }
    }

    const mapped: MappedOnuNode[] = [];
    for (const onu of onus) {
      const cust = customerIndex.getCustomerForOnu(onu);

      const area = normalizeAreaName(cust?.areaZone || onu.location);
      let lat: number | null = null;
      let lng: number | null = null;
      let coordSource: MappedOnuNode['coordSource'] = 'area-geocoded';

      if (
        cust &&
        typeof cust.latitude === 'number' &&
        typeof cust.longitude === 'number' &&
        Number.isFinite(cust.latitude) &&
        Number.isFinite(cust.longitude)
      ) {
        lat = cust.latitude;
        lng = cust.longitude;
        coordSource = 'customer-gps';
      } else if (effectiveCoordsByArea[area]) {
        const base = effectiveCoordsByArea[area];
        const bk = `${base.lat.toFixed(4)},${base.lng.toFixed(4)}`;
        const idx = bucketAssignedIdx[bk] || 0;
        bucketAssignedIdx[bk] = idx + 1;
        const offset = offsetCoordsForArea(
          base.lat,
          base.lng,
          idx,
          bucketCountTotals[bk] || 1
        );
        lat = offset.lat;
        lng = offset.lng;
        coordSource = 'area-geocoded';
      }

      if (lat === null || lng === null) continue;

      const trace = buildCustomerOpticalCableTrace(onu, portById[onu.ponPortId] || null, cust);
      const routeKey = `${onu.ponPortId}::${trace.feederArea}`;
      const isFaulty =
        onu.status === 'LOS' || onu.status === 'Offline' || onu.status === 'Dying Gasp';
      const isWeakRx = onu.rxPowerDbm !== null && onu.rxPowerDbm < -25;

      mapped.push({
        onu,
        customer: cust,
        trace,
        routeKey,
        area,
        lat,
        lng,
        coordSource,
        isFaulty,
        isWeakRx,
      });
    }

    return { allMappedNodes: mapped, exactGpsCustomerCount: gpsTotal };
  }, [onus, customerIndex, effectiveCoordsByArea, portById]);

  const visibleNodes = useMemo(() => {
    return allMappedNodes.filter((n) => {
      if (ponFilter !== 'All' && n.onu.ponPortId !== ponFilter) return false;
      if (gpsOnlyFilter && n.coordSource !== 'customer-gps') return false;
      if (faultsOnlyFilter && !n.isFaulty && !n.isWeakRx) return false;
      return true;
    });
  }, [allMappedNodes, ponFilter, gpsOnlyFilter, faultsOnlyFilter]);

  // Group visible ONUs by Fiber Route corridor
  const fiberRoutes = useMemo(() => {
    const groupsByKey: Record<string, FiberRouteGroup> = {};
    const orderedKeys: string[] = [];

    for (const node of visibleNodes) {
      if (!groupsByKey[node.routeKey]) {
        const idx = orderedKeys.length;
        const colorSpec = TIA_FIBER_COLORS[idx % TIA_FIBER_COLORS.length];
        orderedKeys.push(node.routeKey);
        groupsByKey[node.routeKey] = {
          routeKey: node.routeKey,
          ponPortId: node.onu.ponPortId,
          corridorName: node.trace.feederArea,
          cableSpec: node.trace.cableType,
          colorHex: colorSpec.hex,
          colorNameBn: colorSpec.nameBn,
          primaryTjs: [],
          nodes: [],
          onlineCount: 0,
          faultCount: 0,
          weakRxCount: 0,
          gpsCount: 0,
        };
      }
      const grp = groupsByKey[node.routeKey];
      grp.nodes.push(node);
      if (node.onu.status === 'Online') grp.onlineCount += 1;
      if (node.isFaulty) grp.faultCount += 1;
      if (node.isWeakRx) grp.weakRxCount += 1;
      if (node.coordSource === 'customer-gps') grp.gpsCount += 1;
      if (!grp.primaryTjs.includes(node.trace.feederTjName)) {
        grp.primaryTjs.push(node.trace.feederTjName);
      }
    }

    const q = routeSearch.trim().toLowerCase();
    return orderedKeys
      .map((k) => groupsByKey[k])
      .filter((r) => {
        if (!q) return true;
        return (
          r.corridorName.toLowerCase().includes(q) ||
          r.ponPortId.toLowerCase().includes(q) ||
          r.primaryTjs.some((t) => t.toLowerCase().includes(q)) ||
          r.nodes.some(
            (n) =>
              n.onu.name.toLowerCase().includes(q) ||
              (n.customer?.fullName.toLowerCase().includes(q) ?? false) ||
              (n.customer?.customerCode.toLowerCase().includes(q) ?? false)
          )
        );
      })
      .sort((a, b) => b.faultCount - a.faultCount || b.nodes.length - a.nodes.length);
  }, [visibleNodes, routeSearch]);

  const activeRoute = useMemo(
    () =>
      selectedRouteKey
        ? fiberRoutes.find((r) => r.routeKey === selectedRouteKey) || null
        : null,
    [fiberRoutes, selectedRouteKey]
  );

  const handleSelectRoute = useCallback((routeKey: string) => {
    setSelectedRouteKey((prev) => (prev === routeKey ? null : routeKey));
    setSelectedNodeId(null);
    setSelectedMarker(null);
    setFitBoundsSeq((s) => s + 1);
  }, []);

  const handleSelectNode = useCallback(
    (node: MappedOnuNode | null, marker: google.maps.marker.AdvancedMarkerElement | null) => {
      setSelectedNodeId(node ? node.onu.id : null);
      setSelectedMarker(marker);
    },
    []
  );

  const ponPorts = useMemo(() => ports.filter((p) => p.group === 'PON'), [ports]);

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <MapPin className="w-5 h-5 text-cyan-400" />
              <span>Google Maps — Fiber Routes & ONU Deployment Map</span>
            </h2>
            <p className="text-xs text-[#A59ED2] mt-0.5">
              কোনো ফাইবার রুটে (বা ম্যাপের লাইনে) ক্লিক করলে ওই পথে থাকা সব ONU ও গ্রাহকের GPS অবস্থান দেখা যাবে।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-[#110C2E] border border-[#2F266D] font-mono text-cyan-300 tabular-nums">
              {visibleNodes.length} Mapped ONUs · {exactGpsCustomerCount} Exact GPS
            </span>
            {geocoding && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-200">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Resolving areas...</span>
              </span>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#8E86BE] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={routeSearch}
              onChange={(e) => setRouteSearch(e.target.value)}
              placeholder="Search route corridor, TJ box, ONU or customer name..."
              className="w-full rounded-lg bg-[#110C2E] border border-[#322975] pl-8 pr-3 py-1.5 text-white placeholder-[#7D75AE] focus:outline-none focus:border-cyan-400"
            />
          </div>

          <select
            value={ponFilter}
            onChange={(e) => setPonFilter(e.target.value)}
            aria-label="Filter PON Port"
            className="rounded-lg bg-[#110C2E] border border-[#322975] px-2.5 py-1.5 text-white"
          >
            <option value="All">All PON Ports ({onus.length})</option>
            {ponPorts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setGpsOnlyFilter((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-colors ${
              gpsOnlyFilter
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                : 'bg-[#110C2E] border-[#322975] text-[#B8B1DF] hover:text-white'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Exact Customer GPS Only</span>
          </button>

          <button
            type="button"
            onClick={() => setFaultsOnlyFilter((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-colors ${
              faultsOnlyFilter
                ? 'bg-rose-500/20 border-rose-400 text-rose-100'
                : 'bg-[#110C2E] border-[#322975] text-[#B8B1DF] hover:text-white'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Faults / Weak Rx Only</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedNodeId(null);
              setSelectedMarker(null);
              setFitBoundsSeq((s) => s + 1);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#110C2E] border border-[#322975] text-cyan-200 hover:text-white font-medium cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Fit Map</span>
          </button>

          {selectedRouteKey && (
            <button
              type="button"
              onClick={() => {
                setSelectedRouteKey(null);
                setFitBoundsSeq((s) => s + 1);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear Route Focus</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Google Map (Left) + Fiber Routes & Served ONUs (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Map Canvas */}
        <div className="xl:col-span-7 rounded-xl bg-[#181242] border border-[#2C2366] overflow-hidden relative h-[460px] lg:h-[600px]">
          {loadingConfig ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-xs text-[#9E97C8]">
              <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
              <span>Loading Google Maps configuration...</span>
            </div>
          ) : !mapsApiKey ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-2">
              <AlertTriangle className="w-6 h-6 text-amber-400" />
              <div className="text-sm font-semibold text-white">
                Google Maps API Key Not Configured
              </div>
              <p className="text-xs text-[#9E97C8] max-w-md">
                Configure <code className="font-mono text-cyan-300">VITE_GOOGLE_MAPS_API_KEY</code> in
                environment secrets to render the live Fiber Route &amp; ONU Map.
              </p>
            </div>
          ) : (
            <APIProvider
              apiKey={mapsApiKey}
              libraries={['marker', 'places']}
              language="en"
              region="BD"
            >
              <DeploymentMapCanvas
                routes={fiberRoutes}
                visibleNodes={visibleNodes}
                unresolvedAreas={unresolvedAreas}
                onResolveFallbackCoords={handleResolveFallbackCoords}
                selectedRouteKey={selectedRouteKey}
                onSelectRoute={handleSelectRoute}
                selectedNodeId={selectedNodeId}
                selectedMarker={selectedMarker}
                onSelectNode={handleSelectNode}
                onInspectLine={onInspectLine}
                onOpenAuditForOnu={onOpenAuditForOnu}
                fitBoundsSeq={fitBoundsSeq}
              />
            </APIProvider>
          )}

          {/* Legend */}
          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2 text-[10.5px]">
            <div className="pointer-events-auto flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#110C2E]/92 border border-[#342B75] text-slate-200 backdrop-blur-sm shadow">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>Online</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                <span>Weak Rx</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                <span>LOS / Offline</span>
              </span>
              <span className="inline-flex items-center gap-1 text-cyan-300">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-300" />
                <span>Saved GPS</span>
              </span>
            </div>
          </div>
        </div>

        {/* Right Panel: Fiber Routes List + Selected Route Served ONUs */}
        <div className="xl:col-span-5 flex flex-col gap-4 max-h-[600px]">
          {/* Fiber Routes Selector */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex flex-col min-h-0 flex-1">
            <div className="flex items-center justify-between mb-2.5 shrink-0">
              <h3 className="text-xs font-bold text-white flex items-center gap-1.5 uppercase tracking-wider">
                <RouteIcon className="w-4 h-4 text-cyan-400" />
                <span>Fiber Routes ({fiberRoutes.length})</span>
              </h3>
              <span className="text-[11px] text-[#9E97C8]">
                Click a route to view its ONUs
              </span>
            </div>

            <div className="overflow-y-auto space-y-2 pr-1">
              {fiberRoutes.length === 0 ? (
                <div className="rounded-lg bg-[#110C2E] border border-[#28205C] p-4 text-center text-xs text-[#9E97C8]">
                  {allMappedNodes.length === 0 && gpsOnlyFilter
                    ? 'No CustomerProfile objects currently have saved GPS latitude/longitude coordinates.'
                    : 'No fiber routes match your active filter.'}
                </div>
              ) : (
                fiberRoutes.map((route) => {
                  const isActive = selectedRouteKey === route.routeKey;
                  return (
                    <button
                      key={route.routeKey}
                      type="button"
                      onClick={() => handleSelectRoute(route.routeKey)}
                      className={`w-full text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#221A5E] border-cyan-400 text-white'
                          : 'bg-[#110C2E] border-[#2A2262] text-[#C8C2EC] hover:border-[#4A3DA3]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 border border-white/60"
                            style={{ backgroundColor: route.colorHex }}
                          />
                          <span className="text-xs font-bold text-white truncate">
                            {route.ponPortId} · {route.corridorName}
                          </span>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded bg-[#181242] border border-[#342B75] font-mono text-[10.5px] font-semibold text-cyan-300 tabular-nums">
                          {route.nodes.length} ONUs
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-[#9E97C8] font-mono">
                        <span>{route.cableSpec}</span>
                        <span>· {route.onlineCount} Online</span>
                        {route.faultCount > 0 && (
                          <span className="text-rose-300 font-semibold">
                            · {route.faultCount} Fault
                          </span>
                        )}
                        {route.gpsCount > 0 && (
                          <span className="text-cyan-300">· {route.gpsCount} Exact GPS</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Selected Route Served ONUs Panel */}
          <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 flex flex-col min-h-0 flex-1">
            {!activeRoute ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-4 space-y-2 text-xs text-[#9E97C8]">
                <Cable className="w-6 h-6 text-cyan-400/80" />
                <div className="font-semibold text-white">কোনো রুট সিলেক্ট করা হয়নি</div>
                <p className="max-w-xs">
                  উপরের তালিকা থেকে অথবা Google Maps-এর রঙিন লাইন (Polyline)-এ ক্লিক করলে সেই রুটে থাকা সব ONU-এর তালিকা এখানে দেখা যাবে।
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#2B2263] shrink-0">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: activeRoute.colorHex }}
                      />
                      <span className="truncate">
                        {activeRoute.ponPortId}: {activeRoute.corridorName}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9E97C8] mt-0.5">
                      Serving {activeRoute.nodes.length} ONUs · TJ: {activeRoute.primaryTjs.slice(0, 2).join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedRouteKey(null);
                      setFitBoundsSeq((s) => s + 1);
                    }}
                    className="p-1 rounded text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-pointer"
                    title="Clear Selection"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="overflow-y-auto space-y-2 pr-1">
                  {activeRoute.nodes.map((node) => {
                    const isFocused = selectedNodeId === node.onu.id;
                    return (
                      <div
                        key={node.onu.id}
                        className={`rounded-lg border p-2.5 text-xs transition-colors ${
                          isFocused
                            ? 'bg-[#251D66] border-cyan-400'
                            : 'bg-[#110C2E] border-[#2A2262] hover:border-[#463B99]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedNodeId(node.onu.id);
                              setSelectedMarker(null);
                            }}
                            className="text-left min-w-0 flex-1 cursor-pointer"
                          >
                            <div className="font-semibold text-white flex items-center gap-1.5 truncate">
                              <Radio
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  node.onu.status === 'Online'
                                    ? 'text-emerald-400'
                                    : 'text-rose-400'
                                }`}
                              />
                              <span className="truncate">
                                {node.customer?.fullName || node.onu.name}
                              </span>
                            </div>
                            <div className="text-[10.5px] font-mono text-[#A59ED2] mt-0.5">
                              ONU #{node.onu.onuIndex} ({node.onu.name}) ·{' '}
                              {node.onu.rxPowerDbm !== null
                                ? `${node.onu.rxPowerDbm.toFixed(2)} dBm`
                                : node.onu.status}
                            </div>
                          </button>

                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                              node.onu.status === 'Online'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {node.onu.status}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
                          <span className="inline-flex items-center gap-1 text-[#9E97C8] font-mono">
                            <Navigation className="w-3 h-3 text-cyan-400" />
                            <span>
                              {node.lat.toFixed(5)}, {node.lng.toFixed(5)}
                            </span>
                            <span
                              className={`px-1 rounded text-[9.5px] ${
                                node.coordSource === 'customer-gps'
                                  ? 'bg-cyan-500/20 text-cyan-200'
                                  : 'bg-slate-700/70 text-slate-300'
                              }`}
                            >
                              {node.coordSource === 'customer-gps' ? 'GPS' : 'Area'}
                            </span>
                          </span>

                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 text-slate-200">
                              <span
                                className="w-2 h-2 rounded-full border border-white/50"
                                style={{ backgroundColor: node.trace.dropCoreColor.hex }}
                              />
                              <span>#{node.trace.dropCoreColor.number}</span>
                            </span>
                            {onInspectLine && (
                              <button
                                type="button"
                                onClick={() => onInspectLine(node.onu)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B144D] hover:bg-[#271D6B] border border-[#3B308C] text-cyan-200 cursor-pointer"
                              >
                                <Activity className="w-3 h-3" />
                                <span>Line</span>
                              </button>
                            )}
                            {onOpenAuditForOnu && (
                              <button
                                type="button"
                                onClick={() => onOpenAuditForOnu(node.onu.id)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B144D] hover:bg-[#271D6B] border border-[#3B308C] text-violet-200 cursor-pointer"
                              >
                                <GitBranch className="w-3 h-3" />
                                <span>Audit</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {node.trace.faultSeverity !== 'Healthy' && (
                          <div className="mt-1.5 rounded bg-rose-500/15 border border-rose-500/35 px-2 py-1 text-[10.5px] text-rose-200 flex items-center gap-1">
                            <span>{node.trace.faultLogo}</span>
                            <span className="truncate">{node.trace.faultLocationBn}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
