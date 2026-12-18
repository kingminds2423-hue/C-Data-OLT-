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
  Car,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Filter,
  Gauge,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Phone,
  Plus,
  Route as RouteIcon,
  Search,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { CustomerProfile, FieldWorkOrder, OnuDevice } from '../types/olt';
import { buildCustomerOnuIndex } from '../utils/customerOnuMatcher';
import { analyzeLineOpticalPath } from '../utils/opticalPath';
import {
  buildDetailedFaultReport,
  copyFaultReportToClipboard,
  getWhatsAppGroupUrl,
} from '../utils/whatsappReport';

export function normalizeOnuLocation(rawLocation: string | undefined): string {
  const cleaned = (rawLocation || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\bfiber\s+drop\s*\d*\b/gi, '')
    .replace(/\s+-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Bhola Sadar';
}

interface GeocodedArea {
  lat: number;
  lng: number;
  placeId: string;
  formattedAddress: string;
}

export interface LocationCluster {
  area: string;
  onus: OnuDevice[];
  customers: CustomerProfile[];
  onlineCount: number;
  losCount: number;
  dyingGaspCount: number;
  offlineCount: number;
  weakRxCount: number;
  dueCustomerCount: number;
  faultCount: number;
  ponPorts: string[];
  avgDistanceKm: number;
  coords?: GeocodedArea;
}

export interface CustomerPinData {
  customer: CustomerProfile;
  linkedOnu?: OnuDevice;
  activeWorkOrder?: FieldWorkOrder;
  area: string;
  lat: number;
  lng: number;
  coordSource: 'saved-gps' | 'field-checkin' | 'area-geocoded';
  isOnline: boolean;
  hasWeakRx: boolean;
  isFaulty: boolean;
  isDue: boolean;
}

interface RouteLegSummary {
  fromArea: string;
  toArea: string;
  distanceKm: number;
  durationMin: number;
}

interface ComputedRouteSummary {
  totalDistanceKm: number;
  totalDurationMin: number;
  orderedAreas: string[];
  legs: RouteLegSummary[];
}

type PinMode = 'customers' | 'areas';
type CustomerMapFilter = 'all' | 'online' | 'faulty' | 'weak' | 'due' | 'gps';

interface OnuGeographicOverlayProps {
  onus: OnuDevice[];
  customers?: CustomerProfile[];
  fieldWorkOrders?: FieldWorkOrder[];
  focusCustomerId?: string | null;
  activeLocationFilter: string | null;
  onSelectLocationFilter: (area: string | null) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenFiberAudit: (onuId: string) => void;
  onRunSpeedTest?: (customer: CustomerProfile, onu?: OnuDevice) => void;
  onUpdateCustomer?: (id: string, patch: Partial<CustomerProfile>) => void;
  onClose: () => void;
}

const BHOLA_CENTER = { lat: 22.6859, lng: 90.6482 };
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
  const dist = haversineKm(lat, lng, BHOLA_CENTER.lat, BHOLA_CENTER.lng);
  return isOuter ? dist <= 75 : dist <= 22;
}

function deterministicAreaFallbackCoords(area: string): GeocodedArea {
  let hash = 2166136261;
  for (let i = 0; i < area.length; i++) {
    hash ^= area.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const uHash = hash >>> 0;
  const angle = ((uHash % 360) * Math.PI) / 180;
  const radiusDeg = 0.003 + ((uHash >>> 9) % 85) * 0.00011;
  return {
    lat: Number((BHOLA_CENTER.lat + radiusDeg * Math.sin(angle)).toFixed(6)),
    lng: Number((BHOLA_CENTER.lng + radiusDeg * Math.cos(angle)).toFixed(6)),
    placeId: '',
    formattedAddress: `${area}, Bhola Sadar, Bangladesh`,
  };
}

function isQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : JSON.stringify(err || '');
  return /429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|quota/i.test(msg);
}

// Deterministic golden-angle offset for pins sharing a coordinate bucket so pins never stack invisibly
function offsetCoordsForIndex(
  baseLat: number,
  baseLng: number,
  indexInBucket: number,
  totalInBucket: number,
  stepDeg = 0.00032
): { lat: number; lng: number } {
  if (totalInBucket <= 1 || indexInBucket === 0) {
    return { lat: baseLat, lng: baseLng };
  }
  const goldenAngle = 2.399963229728653;
  const theta = indexInBucket * goldenAngle;
  const radiusDeg = stepDeg * Math.sqrt(indexInBucket);
  const cosLat = Math.max(0.2, Math.cos((baseLat * Math.PI) / 180));
  return {
    lat: Number((baseLat + radiusDeg * Math.sin(theta)).toFixed(6)),
    lng: Number((baseLng + (radiusDeg * Math.cos(theta)) / cosLat).toFixed(6)),
  };
}

const ClusterMarker: React.FC<{
  cluster: LocationCluster;
  isSelected: boolean;
  isFiltered: boolean;
  routeStopNumber: number | null;
  onSelect: (
    cluster: LocationCluster,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
}> = ({ cluster, isSelected, isFiltered, routeStopNumber, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  if (!cluster.coords) return null;

  const hasLos = cluster.losCount > 0;
  const hasFault = cluster.faultCount > 0;

  const badgeRing =
    isSelected || isFiltered
      ? 'ring-2 ring-cyan-300 shadow-lg shadow-cyan-500/40 scale-105'
      : hasLos
      ? 'border-rose-400 bg-rose-950/95 text-rose-100 shadow-lg shadow-rose-500/35'
      : hasFault
      ? 'border-amber-400 bg-amber-950/95 text-amber-100 shadow-lg shadow-amber-500/25'
      : 'border-emerald-400 bg-[#12263A]/95 text-emerald-100 shadow-md shadow-emerald-500/20';

  const pinColor = hasLos ? 'bg-rose-500' : hasFault ? 'bg-amber-400' : 'bg-emerald-400';

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: cluster.coords.lat, lng: cluster.coords.lng }}
      zIndex={Math.round((90 - cluster.coords.lat) * 1000) + (isSelected ? 500000 : 0)}
      title={`${cluster.area} (${cluster.customers.length} Customers · ${cluster.onus.length} ONUs${
        hasFault ? `, ${cluster.faultCount} issues` : ''
      })`}
      onClick={() => onSelect(cluster, marker)}
    >
      <div className="relative flex flex-col items-center cursor-pointer select-none group">
        {routeStopNumber !== null && (
          <span className="absolute -top-2.5 -right-2 z-10 min-w-5 h-5 px-1 rounded-full bg-cyan-500 border border-white text-[#0D0A2A] font-mono text-[10px] font-extrabold flex items-center justify-center shadow">
            #{routeStopNumber}
          </span>
        )}
        <div
          className={`gmp-marker-pill flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-semibold backdrop-blur-sm transition-transform ${
            isSelected || isFiltered
              ? 'border-cyan-300 bg-[#1B134C] text-white ' + badgeRing
              : badgeRing
          }`}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            {hasLos && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
            )}
            <span className={`relative inline-flex rounded-full h-2 w-2 ${pinColor}`} />
          </span>
          <span className="max-w-[110px] truncate">{cluster.area}</span>
          <span className="font-mono text-[10px] px-1 py-0.2 rounded bg-black/35 text-white tabular-nums">
            {cluster.customers.length > 0 ? `${cluster.customers.length}C` : `${cluster.onus.length}`}
          </span>
          {hasFault && (
            <span className="font-mono text-[10px] text-rose-300 font-bold tabular-nums">
              !{cluster.faultCount}
            </span>
          )}
        </div>
        <div
          className={`w-2 h-2 rotate-45 -mt-1 border-r border-b ${
            hasLos
              ? 'border-rose-400 bg-rose-950'
              : hasFault
              ? 'border-amber-400 bg-amber-950'
              : 'border-emerald-400 bg-[#12263A]'
          }`}
        />
      </div>
    </AdvancedMarker>
  );
};

const CustomerPinMarker: React.FC<{
  pin: CustomerPinData;
  isSelected: boolean;
  onSelect: (
    pin: CustomerPinData,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
}> = ({ pin, isSelected, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  const isExactGps = pin.coordSource === 'saved-gps' || pin.coordSource === 'field-checkin';
  const badgeStyle = isSelected
    ? 'border-cyan-300 bg-[#1D1259] text-white ring-2 ring-cyan-300 shadow-lg shadow-cyan-500/45 scale-110'
    : pin.isFaulty
    ? 'border-rose-400 bg-rose-950/95 text-rose-100 shadow-md shadow-rose-500/35'
    : pin.hasWeakRx || pin.isDue
    ? 'border-amber-400 bg-amber-950/95 text-amber-100 shadow-md shadow-amber-500/25'
    : 'border-emerald-400 bg-[#112A36]/95 text-emerald-100 shadow-md shadow-emerald-500/20';

  const dotCls = pin.isFaulty
    ? 'bg-rose-500'
    : pin.hasWeakRx || pin.isDue
    ? 'bg-amber-400'
    : 'bg-emerald-400';

  return (
    <AdvancedMarker
      ref={markerRef}
      position={{ lat: pin.lat, lng: pin.lng }}
      zIndex={
        Math.round((90 - pin.lat) * 1000) +
        (isSelected ? 600000 : pin.isFaulty ? 10000 : isExactGps ? 5000 : 0)
      }
      title={`${pin.customer.fullName} (${pin.customer.customerCode}) · ${pin.customer.phone} · ${pin.area}`}
      onClick={() => onSelect(pin, marker)}
    >
      <div className="relative flex flex-col items-center cursor-pointer select-none">
        {isExactGps && (
          <span
            className="absolute -top-2 -right-1.5 z-10 px-1 rounded-full bg-cyan-400 text-[#0D0A2A] font-mono text-[8px] font-extrabold leading-tight shadow"
            title="Verified GPS Coordinates"
          >
            GPS
          </span>
        )}
        <div
          className={`gmp-marker-pill flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold backdrop-blur-sm transition-transform ${badgeStyle}`}
        >
          <span className="relative flex h-1.5 w-1.5 shrink-0">
            {pin.isFaulty && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-80" />
            )}
            <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${dotCls}`} />
          </span>
          <span className="max-w-[82px] truncate">{pin.customer.fullName}</span>
        </div>
        <div
          className={`w-1.5 h-1.5 rotate-45 -mt-0.5 border-r border-b ${
            isSelected
              ? 'border-cyan-300 bg-[#1D1259]'
              : pin.isFaulty
              ? 'border-rose-400 bg-rose-950'
              : pin.hasWeakRx || pin.isDue
              ? 'border-amber-400 bg-amber-950'
              : 'border-emerald-400 bg-[#112A36]'
          }`}
        />
      </div>
    </AdvancedMarker>
  );
};

const OnuMapCanvas: React.FC<{
  pinMode: PinMode;
  clusters: LocationCluster[];
  customerPins: CustomerPinData[];
  unresolvedAreas: string[];
  onResolveFallbackCoords: (updates: Record<string, GeocodedArea>) => void;
  apiDeniedFromServer: boolean;
  selectedArea: string | null;
  selectedCustomerId: string | null;
  onSelectCluster: (
    cluster: LocationCluster | null,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
  onSelectCustomerPin: (
    pin: CustomerPinData | null,
    marker: google.maps.marker.AdvancedMarkerElement | null
  ) => void;
  selectedMarker: google.maps.marker.AdvancedMarkerElement | null;
  activeLocationFilter: string | null;
  onSelectLocationFilter: (area: string | null) => void;
  routeStopAreas: string[];
  onToggleRouteStop: (area: string) => void;
  travelMode: 'DRIVING' | 'TWO_WHEELER';
  optimizeOrder: boolean;
  routeTriggerSeq: number;
  clearRouteSeq: number;
  onRouteComputed: (summary: ComputedRouteSummary | null, errorMsg?: string | null) => void;
  onComputingChange: (computing: boolean) => void;
  onInspectLine?: (onu: OnuDevice) => void;
  onOpenFiberAudit: (onuId: string) => void;
  onRunSpeedTest?: (customer: CustomerProfile, onu?: OnuDevice) => void;
  onSaveCustomerCurrentGps?: (customer: CustomerProfile) => void;
  savingGpsCustomerId?: string | null;
  getOnuForCustomer: (customer: CustomerProfile) => OnuDevice | undefined;
  fitBoundsSeq: number;
}> = ({
  pinMode,
  clusters,
  customerPins,
  unresolvedAreas,
  onResolveFallbackCoords,
  apiDeniedFromServer,
  selectedArea,
  selectedCustomerId,
  onSelectCluster,
  onSelectCustomerPin,
  selectedMarker,
  activeLocationFilter,
  onSelectLocationFilter,
  routeStopAreas,
  onToggleRouteStop,
  travelMode,
  optimizeOrder,
  routeTriggerSeq,
  clearRouteSeq,
  onRouteComputed,
  onComputingChange,
  onInspectLine,
  onOpenFiberAudit,
  onRunSpeedTest,
  onSaveCustomerCurrentGps,
  savingGpsCustomerId,
  getOnuForCustomer,
  fitBoundsSeq,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const placesLib = useMapsLibrary('places');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const attemptedPlacesRef = useRef<Set<string>>(new Set());
  const lastFitStateRef = useRef<{ pinMode: PinMode; count: number; seq: number }>({
    pinMode,
    count: 0,
    seq: -1,
  });
  const [clusterPopupQuery, setClusterPopupQuery] = useState('');

  const selectedCluster = useMemo(
    () =>
      !selectedCustomerId && selectedArea
        ? clusters.find((c) => c.area === selectedArea) || null
        : null,
    [clusters, selectedArea, selectedCustomerId]
  );

  const selectedCustomerPin = useMemo(
    () =>
      selectedCustomerId
        ? customerPins.find((p) => p.customer.id === selectedCustomerId) || null
        : null,
    [customerPins, selectedCustomerId]
  );

  useEffect(() => {
    setClusterPopupQuery('');
  }, [selectedArea]);

  // Client Places API (New) fallback only for areas still unresolved after /api/maps/geocode
  useEffect(() => {
    if (!placesLib || unresolvedAreas.length === 0 || apiDeniedFromServer) return;
    const pending = unresolvedAreas.filter((a) => !attemptedPlacesRef.current.has(a));
    if (pending.length === 0) return;

    let cancelled = false;
    const runPlacesFallback = async () => {
      const updates: Record<string, GeocodedArea> = {};
      for (const area of pending.slice(0, 15)) {
        attemptedPlacesRef.current.add(area);
        try {
          const isOuter = OUTER_BHOLA_UPAZILA_RX.test(area);
          const queryText = /bhola|bangladesh/i.test(area)
            ? area
            : `${area}, Bhola, Bangladesh`;
          const { places } = await placesLib.Place.searchByText({
            textQuery: queryText,
            fields: ['location', 'formattedAddress', 'displayName', 'id'],
            locationBias: { center: BHOLA_CENTER, radius: isOuter ? 55000 : 18000 },
            maxResultCount: 4,
            region: 'bd',
            language: 'en',
            internalUsageAttributionIds: ATTRIBUTION_IDS,
          });
          if (cancelled) return;
          for (const candidate of places || []) {
            if (!candidate?.location) continue;
            const lat = candidate.location.lat();
            const lng = candidate.location.lng();
            if (isAcceptableBholaPlace(area, lat, lng, candidate.formattedAddress, candidate.id)) {
              updates[area] = {
                lat,
                lng,
                placeId: candidate.id || '',
                formattedAddress: candidate.formattedAddress || queryText,
              };
              break;
            }
          }
        } catch (err) {
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            break;
          }
        }
      }
      if (!cancelled && Object.keys(updates).length > 0) {
        onResolveFallbackCoords(updates);
      }
    };

    runPlacesFallback();
    return () => {
      cancelled = true;
    };
  }, [placesLib, unresolvedAreas, apiDeniedFromServer, onResolveFallbackCoords]);

  // Fit bounds on initial geocoded load, layer switch, or manual Fit Map trigger (avoids premature latch before geocoding resolves)
  useEffect(() => {
    if (!map) return;
    const bounds = new google.maps.LatLngBounds();
    let count = 0;
    if (pinMode === 'customers') {
      for (const p of customerPins) {
        bounds.extend({ lat: p.lat, lng: p.lng });
        count++;
      }
    } else {
      for (const c of clusters) {
        if (c.coords) {
          bounds.extend({ lat: c.coords.lat, lng: c.coords.lng });
          count++;
        }
      }
    }
    if (count === 0 || bounds.isEmpty()) return;

    const prev = lastFitStateRef.current;
    const manualFitRequested = fitBoundsSeq !== prev.seq && fitBoundsSeq > 0;
    const shouldAutoFit =
      !selectedCustomerId &&
      !selectedArea &&
      (prev.seq === -1 || prev.pinMode !== pinMode || count > prev.count);

    if (!manualFitRequested && !shouldAutoFit) return;

    if (count === 1) {
      const center = bounds.getCenter();
      map.panTo(center);
      map.setZoom(14);
    } else {
      map.fitBounds(bounds, 48);
    }
    lastFitStateRef.current = { pinMode, count, seq: fitBoundsSeq };
  }, [map, pinMode, clusters, customerPins, selectedCustomerId, selectedArea, fitBoundsSeq]);

  useEffect(() => {
    if (!map) return;
    if (selectedCustomerPin) {
      map.panTo({ lat: selectedCustomerPin.lat, lng: selectedCustomerPin.lng });
      if ((map.getZoom() || 12) < 15) {
        map.setZoom(15);
      }
      return;
    }
    if (selectedCluster?.coords) {
      map.panTo({ lat: selectedCluster.coords.lat, lng: selectedCluster.coords.lng });
    }
  }, [map, selectedCluster, selectedCustomerPin]);

  const clearPolylines = useCallback(() => {
    for (const pl of polylinesRef.current) {
      pl.setMap(null);
    }
    polylinesRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearPolylines();
  }, [clearPolylines]);

  useEffect(() => {
    if (clearRouteSeq > 0) {
      clearPolylines();
      onRouteComputed(null, null);
    }
  }, [clearRouteSeq, clearPolylines, onRouteComputed]);

  // Compute Maintenance Route via Routes JS SDK Route.computeRoutes()
  useEffect(() => {
    if (routeTriggerSeq === 0) return;
    if (!map || !routesLib) return;

    const validStops = routeStopAreas
      .map((area) => clusters.find((c) => c.area === area))
      .filter((c): c is LocationCluster & { coords: GeocodedArea } => Boolean(c?.coords));

    if (validStops.length < 2) {
      onRouteComputed(null, 'Select at least 2 geocoded area stops to compute a route.');
      return;
    }

    let cancelled = false;
    const compute = async () => {
      onComputingChange(true);
      onRouteComputed(null, null);
      clearPolylines();

      try {
        const originStop = validStops[0];
        const destStop = validStops[validStops.length - 1];
        const middleStops = validStops.slice(1, -1);
        const shouldOptimize = optimizeOrder && middleStops.length > 0;

        const fields = [
          'path',
          'distanceMeters',
          'durationMillis',
          'viewport',
          'legs',
          ...(shouldOptimize ? ['optimizedIntermediateWaypointIndices'] : []),
        ];

        const request: google.maps.routes.ComputeRoutesRequest = {
          origin: {
            location: { lat: originStop.coords.lat, lng: originStop.coords.lng },
            vehicleStopover: true,
          },
          destination: {
            location: { lat: destStop.coords.lat, lng: destStop.coords.lng },
            vehicleStopover: true,
          },
          ...(middleStops.length > 0
            ? {
                intermediates: middleStops.map((s) => ({
                  location: { lat: s.coords.lat, lng: s.coords.lng },
                  vehicleStopover: true,
                })),
                optimizeWaypointOrder: shouldOptimize,
              }
            : {}),
          travelMode:
            travelMode === 'TWO_WHEELER'
              ? google.maps.TravelMode.TWO_WHEELER
              : google.maps.TravelMode.DRIVING,
          routingPreference: 'TRAFFIC_AWARE',
          internalUsageAttributionIds: ATTRIBUTION_IDS,
          fields,
        };

        const { routes } = await routesLib.Route.computeRoutes(request);
        if (cancelled) return;

        const primaryRoute = routes?.[0];
        if (!primaryRoute) {
          onRouteComputed(null, 'No drivable maintenance route found between selected areas.');
          return;
        }

        const newLines = primaryRoute.createPolylines({
          polylineOptions: {
            strokeColor: '#22D3EE',
            strokeWeight: 5,
            strokeOpacity: 0.92,
          },
        });
        for (const pl of newLines) {
          pl.setMap(map);
        }
        polylinesRef.current = newLines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, 44);
        }

        const optimizedOrder = primaryRoute.optimizedIntermediateWaypointIndices;
        const reorderedMiddle =
          shouldOptimize &&
          Array.isArray(optimizedOrder) &&
          optimizedOrder.length === middleStops.length
            ? optimizedOrder.map((idx) => middleStops[idx])
            : middleStops;

        const finalSequence = [originStop, ...reorderedMiddle, destStop];
        const rawLegs = primaryRoute.legs || [];
        const legs: RouteLegSummary[] = rawLegs.map(
          (leg: google.maps.routes.RouteLeg, i: number) => ({
            fromArea: finalSequence[i]?.area || `Stop ${i + 1}`,
            toArea: finalSequence[i + 1]?.area || `Stop ${i + 2}`,
            distanceKm: Number((((leg.distanceMeters || 0) as number) / 1000).toFixed(2)),
            durationMin: Math.max(1, Math.round(((leg.durationMillis || 0) as number) / 60000)),
          })
        );

        const totalDistanceKm = Number(
          (((primaryRoute.distanceMeters || 0) as number) / 1000).toFixed(2)
        );
        const totalDurationMin = Math.max(
          1,
          Math.round(((primaryRoute.durationMillis || 0) as number) / 60000)
        );

        onRouteComputed(
          {
            totalDistanceKm,
            totalDurationMin,
            orderedAreas: finalSequence.map((s) => s.area),
            legs,
          },
          null
        );
      } catch (err) {
        if (cancelled) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          onRouteComputed(
            null,
            'Google Maps route quota temporarily exceeded. Please verify API billing/quota.'
          );
        } else {
          onRouteComputed(
            null,
            err instanceof Error ? err.message : 'Unable to compute route.'
          );
        }
      } finally {
        if (!cancelled) onComputingChange(false);
      }
    };

    compute();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeTriggerSeq]);

  const sortedClusters = useMemo(
    () =>
      [...clusters]
        .filter((c) => Boolean(c.coords))
        .sort((a, b) => (b.coords?.lat || 0) - (a.coords?.lat || 0)),
    [clusters]
  );

  const sortedCustomerPins = useMemo(
    () => [...customerPins].sort((a, b) => b.lat - a.lat),
    [customerPins]
  );

  const filteredClusterCustomers = useMemo(() => {
    if (!selectedCluster) return [];
    const q = clusterPopupQuery.trim().toLowerCase();
    if (!q) return selectedCluster.customers;
    return selectedCluster.customers.filter((c) => {
      const linked = getOnuForCustomer(c);
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.customerCode.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        (linked?.mac.toLowerCase().includes(q) ?? false)
      );
    });
  }, [selectedCluster, clusterPopupQuery, getOnuForCustomer]);

  return (
    <GoogleMap
      mapId="DEMO_MAP_ID"
      defaultCenter={BHOLA_CENTER}
      defaultZoom={12}
      gestureHandling="greedy"
      internalUsageAttributionIds={ATTRIBUTION_IDS}
      mapTypeControl={true}
      streetViewControl={false}
      fullscreenControl={true}
      style={{ width: '100%', height: '100%' }}
      onClick={() => {
        onSelectCustomerPin(null, null);
        onSelectCluster(null, null);
      }}
    >
      {pinMode === 'customers'
        ? sortedCustomerPins.map((pin) => (
            <CustomerPinMarker
              key={pin.customer.id}
              pin={pin}
              isSelected={selectedCustomerId === pin.customer.id}
              onSelect={(p, m) => onSelectCustomerPin(p, m)}
            />
          ))
        : sortedClusters.map((cluster) => {
            const stopIdx = routeStopAreas.indexOf(cluster.area);
            return (
              <ClusterMarker
                key={cluster.area}
                cluster={cluster}
                isSelected={selectedArea === cluster.area}
                isFiltered={activeLocationFilter === cluster.area}
                routeStopNumber={stopIdx >= 0 ? stopIdx + 1 : null}
                onSelect={(c, m) => onSelectCluster(c, m)}
              />
            );
          })}

      {/* Individual Customer Information Window */}
      {selectedCustomerPin && (
        <InfoWindow
          anchor={selectedMarker || undefined}
          position={
            !selectedMarker
              ? { lat: selectedCustomerPin.lat, lng: selectedCustomerPin.lng }
              : undefined
          }
          onCloseClick={() => onSelectCustomerPin(null, null)}
        >
          {(() => {
            const cust = selectedCustomerPin.customer;
            const linked = selectedCustomerPin.linkedOnu;
            const activeJob = selectedCustomerPin.activeWorkOrder;
            const gpsBadge =
              selectedCustomerPin.coordSource === 'saved-gps'
                ? 'Saved Exact GPS'
                : selectedCustomerPin.coordSource === 'field-checkin'
                ? 'Field Check-in GPS'
                : 'Area Geocoded Pin';
            return (
              <div className="min-w-[270px] max-w-[340px] text-slate-900 p-0.5 space-y-2">
                {/* Identity Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          selectedCustomerPin.isOnline ? 'bg-emerald-500' : 'bg-rose-500'
                        }`}
                      />
                      <h4 className="font-bold text-sm text-slate-900 truncate">
                        {cust.fullName}
                      </h4>
                    </div>
                    <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                      CID: <strong>{cust.customerCode}</strong> ·{' '}
                      <span
                        className={
                          selectedCustomerPin.isOnline
                            ? 'text-emerald-700 font-semibold'
                            : 'text-rose-700 font-semibold'
                        }
                      >
                        {selectedCustomerPin.isOnline ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                      cust.billingStatus === 'Active'
                        ? 'bg-emerald-100 text-emerald-800'
                        : cust.billingStatus === 'Due'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {cust.portalStatusLabel || cust.billingStatus}
                  </span>
                </div>

                {/* Contact, Address & GPS Source */}
                <div className="rounded bg-slate-50 border border-slate-200 p-2 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <a
                      href={`tel:${cust.phone}`}
                      className="inline-flex items-center gap-1 font-mono font-semibold text-blue-700 hover:underline"
                    >
                      <Phone className="w-3 h-3" />
                      <span>{cust.phone || 'No Phone'}</span>
                    </a>
                    <span
                      className={`px-1.5 py-0.2 rounded font-mono text-[9.5px] font-semibold ${
                        selectedCustomerPin.coordSource === 'area-geocoded'
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-cyan-100 text-cyan-800'
                      }`}
                    >
                      {gpsBadge}
                    </span>
                  </div>
                  <div className="text-slate-700 leading-snug">
                    <strong>Area:</strong> {selectedCustomerPin.area} · {cust.address}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500">
                    GPS: {selectedCustomerPin.lat.toFixed(6)}, {selectedCustomerPin.lng.toFixed(6)}
                  </div>
                </div>

                {/* Billing & PPPoE Session */}
                <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono">
                  <div className="rounded bg-indigo-50 border border-indigo-200 p-1.5">
                    <div className="text-indigo-700 font-semibold truncate">{cust.packageName}</div>
                    <div className="text-slate-700">
                      ৳{cust.monthlyFeeBdt}
                      {cust.balanceBdt !== undefined ? ` · Bal: ৳${cust.balanceBdt}` : ''}
                    </div>
                    {cust.expiryDate && (
                      <div className="text-[9.5px] text-slate-500">Exp: {cust.expiryDate}</div>
                    )}
                  </div>
                  <div className="rounded bg-slate-50 border border-slate-200 p-1.5">
                    <div className="text-slate-800 font-semibold truncate">
                      {linked ? `${linked.ponPortId} / ONU ${linked.onuIndex}` : cust.onuPortHint || 'No ONU'}
                    </div>
                    <div className="text-slate-600 truncate">
                      {linked
                        ? `${linked.rxPowerDbm !== null ? `${linked.rxPowerDbm} dBm` : linked.status} · ${Math.round(
                            linked.distanceKm * 1000
                          )}m`
                        : cust.routerMac || 'Unlinked'}
                    </div>
                    {cust.sessionIp && (
                      <div className="text-[9.5px] text-slate-500 truncate">IP: {cust.sessionIp}</div>
                    )}
                  </div>
                </div>

                {/* Linked OLT Live Speed & Fault Info */}
                {linked && (
                  <div className="rounded bg-slate-100 border border-slate-300 text-slate-900 px-2 py-1.5 font-mono text-[10px] flex flex-wrap items-center justify-between gap-1">
                    <span>
                      MAC: <strong className="text-cyan-800">{linked.mac}</strong>
                    </span>
                    <span className="font-semibold text-slate-800">
                      ↓{linked.rxMbps.toFixed(1)}M / ↑{linked.txMbps.toFixed(1)}M
                    </span>
                    {linked.offlineReason && (
                      <span className="w-full text-rose-700 font-semibold">
                        Cause: {linked.offlineReason}
                      </span>
                    )}
                  </div>
                )}

                {activeJob && (
                  <div className="rounded bg-amber-50 border border-amber-300 px-2 py-1 text-[10.5px] text-amber-900">
                    <strong>Active Field Job:</strong> {activeJob.status} ·{' '}
                    {activeJob.assignedStaffName || 'Open Queue'}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200 text-[10.5px]">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                      `${selectedCustomerPin.lat},${selectedCustomerPin.lng}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                  >
                    <Navigation className="w-3 h-3" />
                    <span>Navigate</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>

                  {onSaveCustomerCurrentGps ? (
                    <button
                      type="button"
                      disabled={savingGpsCustomerId === cust.id}
                      onClick={() => onSaveCustomerCurrentGps(cust)}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold cursor-pointer"
                      title="Capture your current phone GPS and save exact location for this customer"
                    >
                      {savingGpsCustomerId === cust.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Crosshair className="w-3 h-3" />
                      )}
                      <span>{savingGpsCustomerId === cust.id ? 'Saving...' : 'Save My GPS'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onToggleRouteStop(selectedCustomerPin.area)}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-cyan-600 hover:bg-cyan-700 text-white font-semibold cursor-pointer"
                    >
                      <RouteIcon className="w-3 h-3" />
                      <span>
                        {routeStopAreas.includes(selectedCustomerPin.area) ? 'Remove Stop' : 'Add Stop'}
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <a
                    href={getWhatsAppGroupUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      const opt = linked ? analyzeLineOpticalPath(linked) : null;
                      const msg = buildDetailedFaultReport({
                        customer: cust,
                        onu: linked || null,
                        optical: opt,
                        downMbps: linked?.rxMbps,
                        upMbps: linked?.txMbps,
                        pingMs: opt?.pingLatencyMs,
                      });
                      void copyFaultReportToClipboard(msg);
                    }}
                    className="px-2 py-1 rounded bg-emerald-100 text-emerald-800 hover:bg-emerald-200 font-semibold"
                  >
                    WA Report
                  </a>
                  {onRunSpeedTest && (
                    <button
                      type="button"
                      onClick={() => onRunSpeedTest(cust, linked)}
                      className="px-2 py-1 rounded bg-cyan-100 text-cyan-800 hover:bg-cyan-200 font-semibold cursor-pointer"
                    >
                      Speed Test
                    </button>
                  )}
                  {linked && onInspectLine && (
                    <button
                      type="button"
                      onClick={() => onInspectLine(linked)}
                      className="px-2 py-1 rounded bg-indigo-100 text-indigo-800 hover:bg-indigo-200 font-semibold cursor-pointer"
                    >
                      Line / TJ
                    </button>
                  )}
                  {linked && (
                    <button
                      type="button"
                      onClick={() => onOpenFiberAudit(linked.id)}
                      className="px-2 py-1 rounded bg-violet-100 text-violet-800 hover:bg-violet-200 font-semibold cursor-pointer"
                    >
                      Audit
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </InfoWindow>
      )}

      {/* Area Cluster InfoWindow (displays ALL customers in that cluster with quick search) */}
      {selectedCluster && selectedCluster.coords && (
        <InfoWindow
          anchor={selectedMarker || undefined}
          position={
            !selectedMarker
              ? { lat: selectedCluster.coords.lat, lng: selectedCluster.coords.lng }
              : undefined
          }
          onCloseClick={() => onSelectCluster(null, null)}
        >
          <div className="min-w-[270px] max-w-[340px] text-slate-900 p-0.5 space-y-2">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-sm text-slate-900 leading-tight">
                  {selectedCluster.area}
                </h4>
                <span className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10.5px] font-semibold text-slate-700">
                  {selectedCluster.customers.length} Cust · {selectedCluster.onus.length} ONUs
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                {selectedCluster.coords.formattedAddress}
              </p>
            </div>

            <div className="grid grid-cols-4 gap-1 text-center font-mono text-[10px]">
              <div className="rounded bg-emerald-50 border border-emerald-200 py-1">
                <div className="text-emerald-700 font-bold">{selectedCluster.onlineCount}</div>
                <div className="text-emerald-600">Online</div>
              </div>
              <div className="rounded bg-rose-50 border border-rose-200 py-1">
                <div className="text-rose-700 font-bold">{selectedCluster.losCount}</div>
                <div className="text-rose-600">LOS</div>
              </div>
              <div className="rounded bg-amber-50 border border-amber-200 py-1">
                <div className="text-amber-700 font-bold">
                  {selectedCluster.dueCustomerCount > 0
                    ? selectedCluster.dueCustomerCount
                    : selectedCluster.dyingGaspCount + selectedCluster.offlineCount}
                </div>
                <div className="text-amber-600">
                  {selectedCluster.dueCustomerCount > 0 ? 'Due' : 'Off/DG'}
                </div>
              </div>
              <div className="rounded bg-slate-50 border border-slate-200 py-1">
                <div className="text-slate-700 font-bold">{selectedCluster.weakRxCount}</div>
                <div className="text-slate-500">WeakRx</div>
              </div>
            </div>

            {selectedCluster.customers.length > 0 && (
              <div className="space-y-1.5 border-t border-slate-200 pt-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                    All Customers ({filteredClusterCustomers.length}/{selectedCluster.customers.length})
                  </div>
                  {selectedCluster.customers.length > 4 && (
                    <input
                      type="text"
                      value={clusterPopupQuery}
                      onChange={(e) => setClusterPopupQuery(e.target.value)}
                      placeholder="Filter area..."
                      className="w-28 rounded border border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-900"
                    />
                  )}
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                  {filteredClusterCustomers.map((cust) => {
                    const linked = getOnuForCustomer(cust);
                    return (
                      <div
                        key={cust.id}
                        className="rounded bg-slate-50 border border-slate-200 p-1.5 text-[11px] space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-slate-900 truncate">
                            {cust.fullName}
                          </span>
                          <span
                            className={`font-mono text-[10px] px-1 rounded font-semibold ${
                              cust.billingStatus === 'Active'
                                ? 'bg-emerald-100 text-emerald-700'
                                : cust.billingStatus === 'Due'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {cust.billingStatus}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-600 font-mono">
                          <span>CID: {cust.customerCode}</span>
                          <a href={`tel:${cust.phone}`} className="text-blue-700 underline">
                            {cust.phone || 'N/A'}
                          </a>
                        </div>
                        <div className="text-[10px] text-slate-600 truncate">
                          {cust.packageName} · ৳{cust.monthlyFeeBdt} · {cust.address}
                        </div>
                        <div className="flex items-center justify-between gap-1 pt-0.5 font-mono text-[10px]">
                          <span className="text-slate-600 truncate">
                            {linked
                              ? `${linked.ponPortId} · ${
                                  linked.rxPowerDbm !== null ? `${linked.rxPowerDbm}dBm` : linked.status
                                } · ${Math.round(linked.distanceKm * 1000)}m`
                              : cust.routerMac || 'No ONU'}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <a
                              href={getWhatsAppGroupUrl()}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                const opt = linked ? analyzeLineOpticalPath(linked) : null;
                                const msg = buildDetailedFaultReport({
                                  customer: cust,
                                  onu: linked || null,
                                  optical: opt,
                                  downMbps: linked?.rxMbps,
                                  upMbps: linked?.txMbps,
                                  pingMs: opt?.pingLatencyMs,
                                });
                                void copyFaultReportToClipboard(msg);
                              }}
                              title="বিস্তারিত সমস্যা কপি করে WhatsApp Group-এ পাঠান"
                              className="px-1.5 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-500 font-semibold"
                            >
                              WA
                            </a>
                            {onRunSpeedTest && (
                              <button
                                type="button"
                                onClick={() => onRunSpeedTest(cust, linked)}
                                className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 hover:bg-emerald-200 font-semibold cursor-pointer"
                              >
                                Speed
                              </button>
                            )}
                            {linked && onInspectLine && (
                              <button
                                type="button"
                                onClick={() => onInspectLine(linked)}
                                className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 hover:bg-indigo-200 font-semibold cursor-pointer"
                              >
                                Line
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {selectedCluster.onus.length > 0 && (
              <div className="space-y-1 max-h-24 overflow-y-auto border-t border-slate-200 pt-1.5">
                {selectedCluster.onus.map((onu) => (
                  <div
                    key={onu.id}
                    className="flex items-center justify-between gap-1.5 text-[11px] py-0.5"
                  >
                    <div className="min-w-0">
                      <span
                        className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 ${
                          onu.status === 'Online'
                            ? 'bg-emerald-500'
                            : onu.status === 'LOS'
                            ? 'bg-rose-500'
                            : 'bg-amber-500'
                        }`}
                      />
                      <span className="font-medium text-slate-800 truncate">{onu.name}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 font-mono text-[10px]">
                      <span className="text-slate-500">
                        {onu.rxPowerDbm !== null ? `${onu.rxPowerDbm}dBm` : onu.status}
                      </span>
                      {onInspectLine && (
                        <button
                          type="button"
                          onClick={() => onInspectLine(onu)}
                          className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold cursor-pointer"
                        >
                          Line
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenFiberAudit(onu.id)}
                        className="px-1.5 py-0.5 rounded bg-cyan-50 text-cyan-700 hover:bg-cyan-100 font-semibold cursor-pointer"
                      >
                        Audit
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200">
              <button
                type="button"
                onClick={() =>
                  onSelectLocationFilter(
                    activeLocationFilter === selectedCluster.area ? null : selectedCluster.area
                  )
                }
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Filter className="w-3 h-3" />
                <span>
                  {activeLocationFilter === selectedCluster.area ? 'Show All Areas' : 'Filter Table'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onToggleRouteStop(selectedCluster.area)}
                className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[11px] font-semibold cursor-pointer ${
                  routeStopAreas.includes(selectedCluster.area)
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-cyan-600 hover:bg-cyan-700 text-white'
                }`}
              >
                <RouteIcon className="w-3 h-3" />
                <span>
                  {routeStopAreas.includes(selectedCluster.area) ? 'Remove Stop' : 'Add Stop'}
                </span>
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
};

export const OnuGeographicOverlay: React.FC<OnuGeographicOverlayProps> = React.memo(
  ({
    onus,
    customers = [],
    fieldWorkOrders = [],
    focusCustomerId = null,
    activeLocationFilter,
    onSelectLocationFilter,
    onInspectLine,
    onOpenFiberAudit,
    onRunSpeedTest,
    onUpdateCustomer,
    onClose,
  }) => {
    const [mapsApiKey, setMapsApiKey] = useState<string>(
      () => import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
    );
    const [loadingConfig, setLoadingConfig] = useState(!import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
    const [coordsByArea, setCoordsByArea] = useState<Record<string, GeocodedArea>>({});
    const [geocoding, setGeocoding] = useState(false);
    const [serverGeocodeDone, setServerGeocodeDone] = useState(false);
    const [fitBoundsSeq, setFitBoundsSeq] = useState(0);
    const [apiDeniedFromServer, setApiDeniedFromServer] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [pinMode, setPinMode] = useState<PinMode>(customers.length > 0 ? 'customers' : 'areas');
    const [customerFilter, setCustomerFilter] = useState<CustomerMapFilter>('all');
    const [sidebarTab, setSidebarTab] = useState<'areas' | 'customers'>(
      customers.length > 0 ? 'customers' : 'areas'
    );
    const [customerMapSearch, setCustomerMapSearch] = useState('');
    const [customerListLimit, setCustomerListLimit] = useState(100);
    const [showAllPinsOverCap, setShowAllPinsOverCap] = useState(false);
    const [savingGpsCustomerId, setSavingGpsCustomerId] = useState<string | null>(null);
    const [gpsStatusMsg, setGpsStatusMsg] = useState<string | null>(null);

    const [selectedArea, setSelectedArea] = useState<string | null>(null);
    const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
    const [selectedMarker, setSelectedMarker] =
      useState<google.maps.marker.AdvancedMarkerElement | null>(null);

    // Maintenance route planning state
    const [routeStopAreas, setRouteStopAreas] = useState<string[]>([]);
    const [travelMode, setTravelMode] = useState<'DRIVING' | 'TWO_WHEELER'>('DRIVING');
    const [optimizeOrder, setOptimizeOrder] = useState(true);
    const [routeTriggerSeq, setRouteTriggerSeq] = useState(0);
    const [clearRouteSeq, setClearRouteSeq] = useState(0);
    const [computingRoute, setComputingRoute] = useState(false);
    const [routeSummary, setRouteSummary] = useState<ComputedRouteSummary | null>(null);
    const [routeError, setRouteError] = useState<string | null>(null);

    const onuById = useMemo(() => {
      const rec: Record<string, OnuDevice> = {};
      for (const o of onus) rec[o.id] = o;
      return rec;
    }, [onus]);

    const customerIndex = useMemo(
      () => buildCustomerOnuIndex(onus, customers),
      [onus, customers]
    );

    const getOnuForCustomer = useCallback(
      (cust: CustomerProfile): OnuDevice | undefined =>
        customerIndex.getOnuForCustomer(cust) ||
        (cust.linkedOnuId ? onuById[cust.linkedOnuId] : undefined),
      [customerIndex, onuById]
    );

    // Map latest FieldWorkOrder GPS check-in & active status by customer/ONU
    const fieldOrderByCustomerKey = useMemo(() => {
      const rec: Record<string, FieldWorkOrder> = {};
      for (const wo of fieldWorkOrders) {
        if (wo.customerId) {
          const existing = rec[`id:${wo.customerId}`];
          if (!existing || (!existing.checkIn && wo.checkIn)) {
            rec[`id:${wo.customerId}`] = wo;
          }
        }
        if (wo.customerCode) {
          const k = `code:${wo.customerCode.toLowerCase()}`;
          if (!rec[k] || (!rec[k].checkIn && wo.checkIn)) rec[k] = wo;
        }
        if (wo.onuId) {
          const k = `onu:${wo.onuId}`;
          if (!rec[k] || (!rec[k].checkIn && wo.checkIn)) rec[k] = wo;
        }
        if (wo.onuMac) {
          const hex = wo.onuMac.toUpperCase().replace(/[^A-F0-9]/g, '');
          if (hex) {
            const k = `mac:${hex}`;
            if (!rec[k] || (!rec[k].checkIn && wo.checkIn)) rec[k] = wo;
          }
        }
      }
      return rec;
    }, [fieldWorkOrders]);

    // Resolve Maps API key from server if not baked into VITE_ env
    useEffect(() => {
      if (mapsApiKey) {
        setLoadingConfig(false);
        return;
      }
      let cancelled = false;
      fetch('/api/maps/config')
        .then((r) => r.json())
        .then((data: { configured?: boolean; apiKey?: string }) => {
          if (!cancelled && data.apiKey) {
            setMapsApiKey(data.apiKey);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) setLoadingConfig(false);
        });
      return () => {
        cancelled = true;
      };
    }, [mapsApiKey]);

    // Effective coordinate lookup: real geocoded area > deterministic Sadar fallback once server geocoding finishes
    const effectiveCoordsByArea = useMemo(() => {
      const rec: Record<string, GeocodedArea> = { ...coordsByArea };
      if (!serverGeocodeDone || geocoding) return rec;
      const areas = new Set<string>();
      for (const onu of onus) areas.add(normalizeOnuLocation(onu.location));
      for (const cust of customers) {
        const linked = getOnuForCustomer(cust);
        areas.add(normalizeOnuLocation(cust.areaZone || cust.address || linked?.location));
      }
      areas.forEach((area) => {
        if (!rec[area]) {
          rec[area] = deterministicAreaFallbackCoords(area);
        }
      });
      return rec;
    }, [coordsByArea, serverGeocodeDone, geocoding, onus, customers, getOnuForCustomer]);

    // Group ONUs and Customers by normalized location using plain Record (and de-duplicate identical area coordinates)
    const rawClusters = useMemo(() => {
      const groupedOnus: Record<string, OnuDevice[]> = {};
      const groupedCustomers: Record<string, CustomerProfile[]> = {};

      for (const onu of onus) {
        const area = normalizeOnuLocation(onu.location);
        if (!groupedOnus[area]) groupedOnus[area] = [];
        groupedOnus[area].push(onu);
      }

      for (const cust of customers) {
        const linked = getOnuForCustomer(cust);
        const area = normalizeOnuLocation(
          cust.areaZone || cust.address || linked?.location
        );
        if (!groupedCustomers[area]) groupedCustomers[area] = [];
        groupedCustomers[area].push(cust);
      }

      const allAreas = Array.from(
        new Set<string>([...Object.keys(groupedOnus), ...Object.keys(groupedCustomers)])
      );

      const bucketTotals: Record<string, number> = {};
      const bucketIdx: Record<string, number> = {};
      for (const area of allAreas) {
        const c = effectiveCoordsByArea[area];
        if (!c) continue;
        const bk = `${c.lat.toFixed(4)},${c.lng.toFixed(4)}`;
        bucketTotals[bk] = (bucketTotals[bk] || 0) + 1;
      }

      const list: LocationCluster[] = [];
      for (const area of allAreas) {
        const items = groupedOnus[area] || [];
        const custItems = groupedCustomers[area] || [];
        const onlineCount = items.filter((o) => o.status === 'Online').length;
        const losCount = items.filter((o) => o.status === 'LOS').length;
        const dyingGaspCount = items.filter((o) => o.status === 'Dying Gasp').length;
        const offlineCount = items.filter((o) => o.status === 'Offline').length;
        const weakRxCount = items.filter(
          (o) => o.rxPowerDbm !== null && o.rxPowerDbm < -25
        ).length;
        const dueCustomerCount = custItems.filter(
          (c) => c.billingStatus === 'Due' || c.billingStatus === 'Suspended'
        ).length;
        const faultCount = items.filter(
          (o) =>
            o.status === 'LOS' ||
            o.status === 'Dying Gasp' ||
            o.status === 'Offline' ||
            (o.rxPowerDbm !== null && o.rxPowerDbm < -25)
        ).length;
        const ponPorts = Array.from(new Set(items.map((o) => o.ponPortId))).sort();
        const avgDistanceKm =
          items.length > 0
            ? Number(
                (items.reduce((s, o) => s + (o.distanceKm || 0), 0) / items.length).toFixed(2)
              )
            : 0;

        let resolvedCoords = effectiveCoordsByArea[area];
        if (resolvedCoords) {
          const bk = `${resolvedCoords.lat.toFixed(4)},${resolvedCoords.lng.toFixed(4)}`;
          const totalInBk = bucketTotals[bk] || 1;
          const idx = bucketIdx[bk] || 0;
          bucketIdx[bk] = idx + 1;
          if (totalInBk > 1 && idx > 0) {
            const shifted = offsetCoordsForIndex(
              resolvedCoords.lat,
              resolvedCoords.lng,
              idx,
              totalInBk,
              0.0009
            );
            resolvedCoords = { ...resolvedCoords, lat: shifted.lat, lng: shifted.lng };
          }
        }

        list.push({
          area,
          onus: items,
          customers: custItems,
          onlineCount,
          losCount,
          dyingGaspCount,
          offlineCount,
          weakRxCount,
          dueCustomerCount,
          faultCount,
          ponPorts,
          avgDistanceKm,
          coords: resolvedCoords,
        });
      }

      return list.sort((a, b) => {
        if (b.faultCount !== a.faultCount) return b.faultCount - a.faultCount;
        if (b.customers.length !== a.customers.length) return b.customers.length - a.customers.length;
        return b.onus.length - a.onus.length;
      });
    }, [onus, customers, getOnuForCustomer, effectiveCoordsByArea]);

    const uniqueAreasKey = useMemo(
      () => rawClusters.map((c) => c.area).sort().join('|'),
      [rawClusters]
    );

    // Server-side Geocoding API v4 + Places API (New) call in batches of 25
    useEffect(() => {
      const missing = rawClusters
        .map((c) => c.area)
        .filter((area) => !coordsByArea[area]);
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
              apiDenied?: boolean;
              quotaExceeded?: boolean;
              results?: Record<string, GeocodedArea | null>;
            } | null;
            if (cancelled || !data) continue;
            if (data.quotaExceeded) {
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
              break;
            }
            if (data.apiDenied) {
              setApiDeniedFromServer(true);
              break;
            }
            if (data.results) {
              const found: Record<string, GeocodedArea> = {};
              for (const [k, val] of Object.entries(data.results)) {
                if (val && typeof val.lat === 'number' && typeof val.lng === 'number') {
                  found[k] = val;
                }
              }
              if (Object.keys(found).length > 0) {
                setCoordsByArea((prev) => ({ ...prev, ...found }));
              }
            }
          }
        } catch {
          // ignore network errors and allow deterministic fallback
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
    }, [uniqueAreasKey]);

    // Build CustomerPinData for ALL customers (exact saved GPS > field check-in GPS > coordinate-bucket offset)
    const allCustomerPins = useMemo(() => {
      const bucketCountTotals: Record<string, number> = {};
      const bucketAssignedIndex: Record<string, number> = {};

      for (const cust of customers) {
        const hasSavedGps =
          typeof cust.latitude === 'number' &&
          typeof cust.longitude === 'number' &&
          Number.isFinite(cust.latitude) &&
          Number.isFinite(cust.longitude);
        if (hasSavedGps) continue;
        const linked = getOnuForCustomer(cust);
        const area = normalizeOnuLocation(cust.areaZone || cust.address || linked?.location);
        const areaCoords = effectiveCoordsByArea[area];
        if (!areaCoords) continue;
        const bk = `${areaCoords.lat.toFixed(4)},${areaCoords.lng.toFixed(4)}`;
        bucketCountTotals[bk] = (bucketCountTotals[bk] || 0) + 1;
      }

      const pins: CustomerPinData[] = [];
      for (const cust of customers) {
        const linked = getOnuForCustomer(cust);
        const area = normalizeOnuLocation(cust.areaZone || cust.address || linked?.location);
        const routerMacHex = (cust.routerMac || '').toUpperCase().replace(/[^A-F0-9]/g, '');
        const linkedMacHex = (linked?.mac || '').toUpperCase().replace(/[^A-F0-9]/g, '');
        const activeWorkOrder =
          fieldOrderByCustomerKey[`id:${cust.id}`] ||
          fieldOrderByCustomerKey[`code:${cust.customerCode.toLowerCase()}`] ||
          (linked ? fieldOrderByCustomerKey[`onu:${linked.id}`] : undefined) ||
          (linkedMacHex ? fieldOrderByCustomerKey[`mac:${linkedMacHex}`] : undefined) ||
          (routerMacHex ? fieldOrderByCustomerKey[`mac:${routerMacHex}`] : undefined);

        let lat: number | null = null;
        let lng: number | null = null;
        let coordSource: CustomerPinData['coordSource'] = 'area-geocoded';

        if (
          typeof cust.latitude === 'number' &&
          typeof cust.longitude === 'number' &&
          Number.isFinite(cust.latitude) &&
          Number.isFinite(cust.longitude)
        ) {
          lat = cust.latitude;
          lng = cust.longitude;
          coordSource = 'saved-gps';
        } else if (
          activeWorkOrder?.checkIn &&
          Number.isFinite(activeWorkOrder.checkIn.latitude) &&
          Number.isFinite(activeWorkOrder.checkIn.longitude)
        ) {
          lat = activeWorkOrder.checkIn.latitude;
          lng = activeWorkOrder.checkIn.longitude;
          coordSource = 'field-checkin';
        } else {
          const areaCoords = effectiveCoordsByArea[area];
          if (areaCoords) {
            const bk = `${areaCoords.lat.toFixed(4)},${areaCoords.lng.toFixed(4)}`;
            const idx = bucketAssignedIndex[bk] || 0;
            bucketAssignedIndex[bk] = idx + 1;
            const offset = offsetCoordsForIndex(
              areaCoords.lat,
              areaCoords.lng,
              idx,
              bucketCountTotals[bk] || 1
            );
            lat = offset.lat;
            lng = offset.lng;
            coordSource = 'area-geocoded';
          }
        }

        if (lat === null || lng === null) continue;

        const isOnline = linked
          ? linked.status === 'Online' && linked.active
          : cust.connectionStatus === 'Online';
        const hasWeakRx = Boolean(linked && linked.rxPowerDbm !== null && linked.rxPowerDbm < -25);
        const isFaulty = linked
          ? linked.status === 'LOS' || linked.status === 'Offline' || linked.status === 'Dying Gasp'
          : cust.connectionStatus === 'Offline';
        const isDue = cust.billingStatus === 'Due' || cust.billingStatus === 'Suspended';

        pins.push({
          customer: cust,
          linkedOnu: linked,
          activeWorkOrder,
          area,
          lat,
          lng,
          coordSource,
          isOnline,
          hasWeakRx,
          isFaulty,
          isDue,
        });
      }
      return pins;
    }, [customers, getOnuForCustomer, fieldOrderByCustomerKey, effectiveCoordsByArea]);

    const pinByCustomerId = useMemo(() => {
      const rec: Record<string, CustomerPinData> = {};
      for (const p of allCustomerPins) rec[p.customer.id] = p;
      return rec;
    }, [allCustomerPins]);

    const filteredCustomersList = useMemo(() => {
      const q = customerMapSearch.trim().toLowerCase();
      return customers.filter((c) => {
        const linked = getOnuForCustomer(c);
        const area = normalizeOnuLocation(c.areaZone || c.address || linked?.location);
        if (activeLocationFilter && area !== activeLocationFilter) return false;
        const pin = pinByCustomerId[c.id];
        const isOnline = pin
          ? pin.isOnline
          : linked
          ? linked.status === 'Online' && linked.active
          : c.connectionStatus === 'Online';
        const hasWeak = pin
          ? pin.hasWeakRx
          : Boolean(linked && linked.rxPowerDbm !== null && linked.rxPowerDbm < -25);
        const isFaulty = pin
          ? pin.isFaulty
          : linked
          ? linked.status === 'LOS' || linked.status === 'Offline' || linked.status === 'Dying Gasp'
          : c.connectionStatus === 'Offline';
        const isDue = c.billingStatus === 'Due' || c.billingStatus === 'Suspended';
        const hasExactGps = Boolean(
          (typeof c.latitude === 'number' && typeof c.longitude === 'number') ||
            pin?.coordSource === 'field-checkin'
        );

        if (customerFilter === 'online' && !isOnline) return false;
        if (customerFilter === 'faulty' && !isFaulty) return false;
        if (customerFilter === 'weak' && !hasWeak) return false;
        if (customerFilter === 'due' && !isDue) return false;
        if (customerFilter === 'gps' && !hasExactGps) return false;

        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.customerCode.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q) ||
          c.areaZone.toLowerCase().includes(q) ||
          c.packageName.toLowerCase().includes(q) ||
          (c.sessionIp || '').toLowerCase().includes(q) ||
          (c.routerMac || '').toLowerCase().includes(q) ||
          (linked?.mac.toLowerCase().includes(q) ?? false) ||
          (linked?.ponPortId.toLowerCase().includes(q) ?? false)
        );
      });
    }, [customers, getOnuForCustomer, activeLocationFilter, pinByCustomerId, customerFilter, customerMapSearch]);

    const visibleCustomerPins = useMemo(() => {
      const matchedPins = filteredCustomersList
        .map((c) => pinByCustomerId[c.id])
        .filter((p): p is CustomerPinData => Boolean(p));
      if (showAllPinsOverCap || matchedPins.length <= 260) {
        return matchedPins;
      }
      // Prioritize focused customer, faulty/weak/exact-GPS pins first when above 260
      const sorted = [...matchedPins].sort((a, b) => {
        if (a.customer.id === selectedCustomerId) return -1;
        if (b.customer.id === selectedCustomerId) return 1;
        const scoreA =
          (a.isFaulty ? 4 : 0) +
          (a.coordSource !== 'area-geocoded' ? 2 : 0) +
          (a.hasWeakRx || a.isDue ? 1 : 0);
        const scoreB =
          (b.isFaulty ? 4 : 0) +
          (b.coordSource !== 'area-geocoded' ? 2 : 0) +
          (b.hasWeakRx || b.isDue ? 1 : 0);
        return scoreB - scoreA;
      });
      return sorted.slice(0, 260);
    }, [filteredCustomersList, pinByCustomerId, showAllPinsOverCap, selectedCustomerId]);

    const pinCounts = useMemo(() => {
      let online = 0;
      let faulty = 0;
      let weak = 0;
      let due = 0;
      let exactGps = 0;
      for (const p of allCustomerPins) {
        if (p.isOnline) online++;
        if (p.isFaulty) faulty++;
        if (p.hasWeakRx) weak++;
        if (p.isDue) due++;
        if (p.coordSource !== 'area-geocoded') exactGps++;
      }
      return {
        all: customers.length,
        online,
        faulty,
        weak,
        due,
        exactGps,
      };
    }, [allCustomerPins, customers.length]);

    useEffect(() => {
      if (!focusCustomerId) return;
      const target = customers.find((c) => c.id === focusCustomerId);
      if (!target) return;
      const linked = getOnuForCustomer(target);
      const area = normalizeOnuLocation(
        target.areaZone || target.address || linked?.location
      );
      setCustomerFilter('all');
      setCustomerMapSearch('');
      if (activeLocationFilter && activeLocationFilter !== area) {
        onSelectLocationFilter(null);
      }
      setPinMode('customers');
      setSelectedCustomerId(target.id);
      setSelectedArea(area);
      setSelectedMarker(null);
      setSidebarTab('customers');
    }, [focusCustomerId, customers, getOnuForCustomer, activeLocationFilter, onSelectLocationFilter]);

    const unresolvedAreas = useMemo(
      () =>
        rawClusters
          .filter((c) => !coordsByArea[c.area])
          .map((c) => c.area),
      [rawClusters, coordsByArea]
    );

    const handleResolveFallbackCoords = useCallback((updates: Record<string, GeocodedArea>) => {
      setCoordsByArea((prev) => ({ ...prev, ...updates }));
    }, []);

    const handleSelectCluster = useCallback(
      (
        cluster: LocationCluster | null,
        marker: google.maps.marker.AdvancedMarkerElement | null
      ) => {
        setSelectedCustomerId(null);
        setSelectedArea(cluster?.area || null);
        setSelectedMarker(marker);
      },
      []
    );

    const handleSelectCustomerPin = useCallback(
      (
        pin: CustomerPinData | null,
        marker: google.maps.marker.AdvancedMarkerElement | null
      ) => {
        setSelectedCustomerId(pin?.customer.id || null);
        setSelectedArea(pin?.area || null);
        setSelectedMarker(marker);
      },
      []
    );

    const handleSaveCustomerCurrentGps = useCallback(
      (customer: CustomerProfile) => {
        if (!onUpdateCustomer) return;
        if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
          setGpsStatusMsg('এই ব্রাউজারে Geolocation API সমর্থিত নয়।');
          return;
        }
        setSavingGpsCustomerId(customer.id);
        setGpsStatusMsg(null);
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const lat = Number(pos.coords.latitude.toFixed(6));
            const lng = Number(pos.coords.longitude.toFixed(6));
            onUpdateCustomer(customer.id, {
              latitude: lat,
              longitude: lng,
              gpsUpdatedAt: new Date().toISOString(),
            });
            setSavingGpsCustomerId(null);
            setSelectedCustomerId(customer.id);
            setSelectedMarker(null);
            setGpsStatusMsg(
              `${customer.fullName}-এর আসল GPS লোকেশন সেভ হয়েছে (${lat.toFixed(5)}, ${lng.toFixed(5)})`
            );
          },
          (err) => {
            setSavingGpsCustomerId(null);
            setGpsStatusMsg(
              err.code === 1
                ? 'GPS লোকেশন পারমিশন Allow করুন।'
                : 'GPS লোকেশন পাওয়া যায়নি, আবার চেষ্টা করুন।'
            );
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        );
      },
      [onUpdateCustomer]
    );

    const handleToggleRouteStop = useCallback((area: string) => {
      setRouteStopAreas((prev) =>
        prev.includes(area) ? prev.filter((a) => a !== area) : [...prev, area]
      );
      setRouteError(null);
    }, []);

    const handleAutoSelectFaultyStops = () => {
      const faulty = rawClusters
        .filter((c) => c.coords && c.faultCount > 0)
        .slice(0, 8)
        .map((c) => c.area);
      if (faulty.length < 2) {
        const allGeocoded = rawClusters
          .filter((c) => c.coords)
          .slice(0, 6)
          .map((c) => c.area);
        setRouteStopAreas(allGeocoded);
      } else {
        setRouteStopAreas(faulty);
      }
      setRouteError(null);
    };

    const moveStop = (index: number, delta: -1 | 1) => {
      setRouteStopAreas((prev) => {
        const target = index + delta;
        if (target < 0 || target >= prev.length) return prev;
        const copy = [...prev];
        [copy[index], copy[target]] = [copy[target], copy[index]];
        return copy;
      });
    };

    const handleRouteComputed = useCallback(
      (summary: ComputedRouteSummary | null, errorMsg?: string | null) => {
        setRouteSummary(summary);
        setRouteError(errorMsg || null);
      },
      []
    );

    const resolvedCount = rawClusters.filter((c) => Boolean(c.coords)).length;
    const totalFaultClusters = rawClusters.filter((c) => c.faultCount > 0).length;

    return (
      <div
        id="customers-google-map-panel"
        className="rounded-xl bg-[#181242] border border-cyan-500/45 shadow-2xl overflow-hidden"
      >
        {/* Overlay Header */}
        <div className="px-4 py-3 bg-[#130D3A] border-b border-[#2A2066] space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-white">
                    All Customers &amp; ONU Google Map View
                  </h3>
                  <span className="px-2 py-0.5 rounded bg-[#110C2E] border border-[#342B75] font-mono text-[10.5px] text-cyan-300 tabular-nums">
                    {allCustomerPins.length}/{customers.length} Customers Pinned · {resolvedCount}/
                    {rawClusters.length} Areas · {onus.length} ONUs
                  </span>
                  {totalFaultClusters > 0 && (
                    <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/40 font-mono text-[10.5px] text-rose-200 tabular-nums">
                      {totalFaultClusters} Fault Zones
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#9E97C8]">
                  গুগল ম্যাপে প্রতিটি কাস্টমারের নাম, CID, মোবাইল, ঠিকানা, প্যাকেজ, বকেয়া ও লাইভ ONU সিগন্যাল দেখে সরাসরি কাজ ও নেভিগেশন করুন
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Pin Layer Switcher */}
              <div className="inline-flex items-center rounded-lg bg-[#110C2E] border border-[#342B75] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setPinMode('customers');
                    setSelectedArea(null);
                  }}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    pinMode === 'customers'
                      ? 'bg-cyan-600 text-white'
                      : 'text-[#9E97C8] hover:text-white'
                  }`}
                >
                  Customer Pins ({visibleCustomerPins.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinMode('areas');
                    setSelectedCustomerId(null);
                  }}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    pinMode === 'areas'
                      ? 'bg-cyan-600 text-white'
                      : 'text-[#9E97C8] hover:text-white'
                  }`}
                >
                  Area Clusters ({resolvedCount})
                </button>
              </div>

              {activeLocationFilter && (
                <button
                  type="button"
                  onClick={() => onSelectLocationFilter(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600/85 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
                >
                  <Filter className="w-3 h-3" />
                  <span>Area: {activeLocationFilter}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedCustomerId(null);
                  setSelectedArea(null);
                  setSelectedMarker(null);
                  setFitBoundsSeq((s) => s + 1);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-cyan-200 border border-[#3E3394] cursor-pointer"
                title="Fit all map pins into view"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>Fit Map</span>
              </button>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
              >
                {expanded ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span>Compact</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Expand</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>

          {/* Customer Status Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#241C58]">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(
                [
                  { id: 'all', label: `All (${pinCounts.all})` },
                  { id: 'online', label: `Online (${pinCounts.online})` },
                  { id: 'faulty', label: `Offline / LOS (${pinCounts.faulty})` },
                  { id: 'weak', label: `Weak Rx (${pinCounts.weak})` },
                  { id: 'due', label: `Due / Susp (${pinCounts.due})` },
                  { id: 'gps', label: `Exact GPS (${pinCounts.exactGps})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    setCustomerFilter(chip.id);
                    setCustomerListLimit(100);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium border cursor-pointer transition-colors ${
                    customerFilter === chip.id
                      ? 'bg-violet-600 border-violet-400 text-white'
                      : 'bg-[#110C2E] border-[#2C2468] text-[#B5AFDA] hover:text-white'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {filteredCustomersList.length > 260 && pinMode === 'customers' && (
              <button
                type="button"
                onClick={() => setShowAllPinsOverCap((v) => !v)}
                className="px-2.5 py-1 rounded-md bg-amber-500/20 border border-amber-400/45 text-amber-200 text-[10.5px] font-semibold cursor-pointer"
              >
                {showAllPinsOverCap
                  ? `Showing All ${filteredCustomersList.length} Pins`
                  : `Showing 260/${filteredCustomersList.length} Pins · Show All`}
              </button>
            )}
          </div>

          {gpsStatusMsg && (
            <div className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 px-3 py-1.5 text-[11px] text-emerald-200 flex items-center justify-between">
              <span>{gpsStatusMsg}</span>
              <button
                type="button"
                onClick={() => setGpsStatusMsg(null)}
                className="text-emerald-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        {/* Main Split Overlay: Map + Customers/Route Sidebar */}
        <div className="grid grid-cols-1 xl:grid-cols-12">
          {/* Left: Google Map Overlay */}
          <div
            className={`xl:col-span-8 relative bg-[#0E0A2B] ${
              expanded ? 'h-[560px]' : 'h-[400px]'
            } transition-all duration-200`}
          >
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
                  Set <code className="font-mono text-cyan-300">VITE_GOOGLE_MAPS_API_KEY</code> or
                  server environment key to render the live Geographic View.
                </p>
              </div>
            ) : (
              <APIProvider
                apiKey={mapsApiKey}
                libraries={['marker', 'routes', 'places']}
                language="en"
                region="BD"
              >
                <OnuMapCanvas
                  pinMode={pinMode}
                  clusters={rawClusters}
                  customerPins={visibleCustomerPins}
                  unresolvedAreas={unresolvedAreas}
                  onResolveFallbackCoords={handleResolveFallbackCoords}
                  apiDeniedFromServer={apiDeniedFromServer}
                  selectedArea={selectedArea}
                  selectedCustomerId={selectedCustomerId}
                  onSelectCluster={handleSelectCluster}
                  onSelectCustomerPin={handleSelectCustomerPin}
                  selectedMarker={selectedMarker}
                  activeLocationFilter={activeLocationFilter}
                  onSelectLocationFilter={onSelectLocationFilter}
                  routeStopAreas={routeStopAreas}
                  onToggleRouteStop={handleToggleRouteStop}
                  travelMode={travelMode}
                  optimizeOrder={optimizeOrder}
                  routeTriggerSeq={routeTriggerSeq}
                  clearRouteSeq={clearRouteSeq}
                  onRouteComputed={handleRouteComputed}
                  onComputingChange={setComputingRoute}
                  onInspectLine={onInspectLine}
                  onOpenFiberAudit={onOpenFiberAudit}
                  onRunSpeedTest={onRunSpeedTest}
                  onSaveCustomerCurrentGps={onUpdateCustomer ? handleSaveCustomerCurrentGps : undefined}
                  savingGpsCustomerId={savingGpsCustomerId}
                  getOnuForCustomer={getOnuForCustomer}
                  fitBoundsSeq={fitBoundsSeq}
                />
              </APIProvider>
            )}

            {/* Floating Map Legend & Geocoding Status */}
            <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-1.5 text-[10.5px]">
              <div className="pointer-events-auto flex items-center gap-2.5 px-2.5 py-1 rounded-lg bg-[#130D3A]/90 border border-[#342B75] text-slate-200 backdrop-blur-sm shadow">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  <span>LOS / Offline</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  <span>Weak Rx / Due</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>Healthy</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="px-1 rounded bg-cyan-400 text-[#0D0A2A] font-mono text-[8.5px] font-bold">
                    GPS
                  </span>
                  <span>Verified Pin</span>
                </span>
              </div>
              {geocoding && (
                <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[#130D3A]/90 border border-cyan-400/40 text-cyan-200">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Geocoding customer locations...</span>
                </div>
              )}
            </div>
          </div>

          {/* Right: Customers Directory, Area Clusters & Maintenance Route Planner */}
          <div
            className={`xl:col-span-4 border-t xl:border-t-0 xl:border-l border-[#2A2066] bg-[#120D35] flex flex-col ${
              expanded ? 'h-[560px]' : 'h-[400px]'
            }`}
          >
            {/* Route Planner Controls */}
            <div className="p-3 border-b border-[#251E58] space-y-2 text-xs shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-cyan-200">
                  <Wrench className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Route Planner ({routeStopAreas.length} stops)</span>
                </span>
                <button
                  type="button"
                  onClick={handleAutoSelectFaultyStops}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 text-[10.5px] font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Auto-Select Faulty</span>
                </button>
              </div>

              {routeStopAreas.length > 0 && (
                <div className="space-y-1 max-h-20 overflow-y-auto pr-1">
                  {routeStopAreas.map((area, idx) => (
                    <div
                      key={area}
                      className="flex items-center justify-between gap-1.5 rounded bg-[#181242] border border-[#2E2569] px-2 py-1 text-[11px]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 font-mono font-bold text-[10px]">
                          #{idx + 1}
                        </span>
                        <span className="text-white truncate">{area}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveStop(idx, -1)}
                          className="p-0.5 text-[#9E97C8] hover:text-white disabled:opacity-30 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === routeStopAreas.length - 1}
                          onClick={() => moveStop(idx, 1)}
                          className="p-0.5 text-[#9E97C8] hover:text-white disabled:opacity-30 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleRouteStop(area)}
                          className="p-0.5 text-rose-300 hover:text-rose-200 cursor-pointer"
                          title="Remove stop"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="inline-flex items-center rounded-lg bg-[#181242] border border-[#342B75] p-0.5">
                  <button
                    type="button"
                    onClick={() => setTravelMode('DRIVING')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-medium cursor-pointer ${
                      travelMode === 'DRIVING'
                        ? 'bg-cyan-600 text-white'
                        : 'text-[#9E97C8] hover:text-white'
                    }`}
                  >
                    <Car className="w-3 h-3" />
                    <span>Driving</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTravelMode('TWO_WHEELER')}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-medium cursor-pointer ${
                      travelMode === 'TWO_WHEELER'
                        ? 'bg-cyan-600 text-white'
                        : 'text-[#9E97C8] hover:text-white'
                    }`}
                  >
                    <Navigation className="w-3 h-3" />
                    <span>Motorbike</span>
                  </button>
                </div>

                <label className="inline-flex items-center gap-1 text-[11px] text-[#C4BEE8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={optimizeOrder}
                    onChange={(e) => setOptimizeOrder(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  <span>Optimize Order</span>
                </label>
              </div>

              {travelMode === 'TWO_WHEELER' && (
                <div className="text-[10px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1">
                  Two-wheeler routes are in beta and road conditions or paths may vary.
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={computingRoute || routeStopAreas.length < 2}
                  onClick={() => setRouteTriggerSeq((s) => s + 1)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 text-white font-semibold cursor-pointer"
                >
                  {computingRoute ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RouteIcon className="w-3.5 h-3.5" />
                  )}
                  <span>{computingRoute ? 'Computing Route...' : 'Compute Route'}</span>
                </button>
                {(routeStopAreas.length > 0 || routeSummary) && (
                  <button
                    type="button"
                    onClick={() => {
                      setRouteStopAreas([]);
                      setClearRouteSeq((s) => s + 1);
                      setRouteSummary(null);
                      setRouteError(null);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-300 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {routeError && (
                <div className="rounded bg-rose-500/15 border border-rose-400/40 px-2.5 py-1.5 text-[11px] text-rose-200">
                  {routeError}
                </div>
              )}

              {routeSummary && (
                <div className="rounded-lg bg-cyan-500/10 border border-cyan-400/40 p-2 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between font-mono font-bold text-cyan-200">
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      Route Ready
                    </span>
                    <span className="tabular-nums">
                      {routeSummary.totalDistanceKm} km · {routeSummary.totalDurationMin} min
                    </span>
                  </div>
                  <div className="space-y-0.5 text-[10.5px] text-[#C4BEE8]">
                    {routeSummary.legs.map((leg, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 font-mono">
                        <span className="truncate">
                          {i + 1}. {leg.fromArea} → {leg.toArea}
                        </span>
                        <span className="shrink-0 text-cyan-300 tabular-nums">
                          {leg.distanceKm}km · {leg.durationMin}m
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Sidebar Tabs: All Customers Info vs Area Clusters */}
            <div className="px-3 pt-2 pb-1.5 border-b border-[#251E58] flex items-center gap-1.5 shrink-0 text-[11px]">
              <button
                type="button"
                onClick={() => setSidebarTab('customers')}
                className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  sidebarTab === 'customers'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-[#181242] text-[#9E97C8] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>All Customers ({filteredCustomersList.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('areas')}
                className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  sidebarTab === 'areas'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-[#181242] text-[#9E97C8] hover:text-white'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Areas ({rawClusters.length})</span>
              </button>
            </div>

            {sidebarTab === 'customers' ? (
              <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#8A82BA] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerMapSearch}
                    onChange={(e) => {
                      setCustomerMapSearch(e.target.value);
                      setCustomerListLimit(100);
                    }}
                    placeholder="নাম, CID, মোবাইল, এলাকা, IP, MAC খুঁজুন..."
                    className="w-full rounded-lg bg-[#181242] border border-[#342B75] pl-8 pr-3 py-1.5 text-[11px] text-white placeholder:text-[#7870A6]"
                  />
                </div>
                {filteredCustomersList.slice(0, customerListLimit).map((cust) => {
                  const linked = getOnuForCustomer(cust);
                  const pin = pinByCustomerId[cust.id];
                  const area =
                    pin?.area || normalizeOnuLocation(cust.areaZone || cust.address || linked?.location);
                  const hasCoords = Boolean(pin || effectiveCoordsByArea[area]);
                  const isExactGps = Boolean(
                    pin && (pin.coordSource === 'saved-gps' || pin.coordSource === 'field-checkin')
                  );
                  const isSelectedCust = selectedCustomerId === cust.id;
                  return (
                    <div
                      key={cust.id}
                      className={`rounded-lg border p-2.5 space-y-1 transition-colors ${
                        isSelectedCust
                          ? 'bg-cyan-500/20 border-cyan-300'
                          : selectedArea === area
                          ? 'bg-indigo-500/15 border-indigo-400/60'
                          : 'bg-[#181242] border-[#2C2468] hover:border-violet-400/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPinMode('customers');
                            setSelectedCustomerId(cust.id);
                            setSelectedArea(area);
                            setSelectedMarker(null);
                          }}
                          className="text-left font-semibold text-white hover:text-cyan-300 truncate cursor-pointer flex items-center gap-1.5"
                          title="Focus Customer on Google Map"
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              pin?.isOnline ? 'bg-emerald-400' : 'bg-rose-400'
                            }`}
                          />
                          <span className="truncate">{cust.fullName}</span>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          {isExactGps && (
                            <span className="px-1 rounded bg-cyan-500/25 text-cyan-200 font-mono text-[9.5px] font-bold">
                              GPS
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.2 rounded font-mono text-[10px] font-semibold ${
                              cust.billingStatus === 'Active'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : cust.billingStatus === 'Due'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {cust.billingStatus}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] font-mono text-[#9E97C8]">
                        <span>CID: {cust.customerCode}</span>
                        <a
                          href={`tel:${cust.phone}`}
                          className="text-emerald-300 hover:underline inline-flex items-center gap-1"
                        >
                          <Phone className="w-2.5 h-2.5" />
                          {cust.phone || 'N/A'}
                        </a>
                      </div>
                      <div className="text-[10.5px] text-[#C4BEE8] truncate" title={cust.address}>
                        {area} · {cust.address}
                      </div>
                      <div className="text-[10px] font-mono text-[#9E97C8] truncate">
                        {cust.packageName} (৳{cust.monthlyFeeBdt})
                        {cust.balanceBdt !== undefined ? ` · Bal: ৳${cust.balanceBdt}` : ''}
                        {cust.sessionIp ? ` · IP: ${cust.sessionIp}` : ''}
                      </div>
                      <div className="flex items-center justify-between gap-1.5 pt-1 text-[10px] font-mono">
                        <span className="text-cyan-300 truncate">
                          {linked
                            ? `${linked.ponPortId} · ${
                                linked.rxPowerDbm !== null ? `${linked.rxPowerDbm} dBm` : linked.status
                              } · ${Math.round(linked.distanceKm * 1000)}m`
                            : cust.routerMac || 'No ONU linked'}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={!hasCoords}
                            onClick={() => {
                              setPinMode('customers');
                              setSelectedCustomerId(cust.id);
                              setSelectedArea(area);
                              setSelectedMarker(null);
                            }}
                            className="px-1.5 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 hover:bg-indigo-500/40 disabled:opacity-40 cursor-pointer"
                          >
                            Pin
                          </button>
                          {pin && (
                            <a
                              href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                                `${pin.lat},${pin.lng}`
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-500/25 border border-blue-400/40 text-blue-200 hover:bg-blue-500/40"
                            >
                              <Navigation className="w-2.5 h-2.5" />
                              <span>Go</span>
                            </a>
                          )}
                          {onRunSpeedTest && (
                            <button
                              type="button"
                              onClick={() => onRunSpeedTest(cust, linked)}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/35 cursor-pointer"
                            >
                              <Gauge className="w-2.5 h-2.5" />
                              <span>Speed</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {filteredCustomersList.length > customerListLimit && (
                  <button
                    type="button"
                    onClick={() => setCustomerListLimit((n) => n + 150)}
                    className="w-full py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] border border-[#3E3394] text-cyan-200 font-semibold text-xs cursor-pointer"
                  >
                    Load More Customers ({filteredCustomersList.length - customerListLimit} remaining)
                  </button>
                )}
                {filteredCustomersList.length === 0 && (
                  <div className="text-center py-6 text-[#9E97C8]">
                    কোনো কাস্টমার ডেটা পাওয়া যায়নি। Billing Sync করুন অথবা ফিল্টার পরিবর্তন করুন।
                  </div>
                )}
              </div>
            ) : (
              /* Area Clusters List */
              <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
                <div className="text-[11px] font-semibold text-[#9E97C8] uppercase tracking-wider">
                  Customer &amp; ONU Clusters ({rawClusters.length})
                </div>
                {rawClusters.map((cluster) => {
                  const isStop = routeStopAreas.includes(cluster.area);
                  const isFiltered = activeLocationFilter === cluster.area;
                  return (
                    <div
                      key={cluster.area}
                      className={`rounded-lg border p-2.5 space-y-1.5 transition-colors ${
                        isFiltered
                          ? 'bg-indigo-500/20 border-cyan-400'
                          : 'bg-[#181242] border-[#2C2468] hover:border-violet-400/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPinMode('areas');
                            setSelectedCustomerId(null);
                            setSelectedArea(cluster.area);
                            setSelectedMarker(null);
                            onSelectLocationFilter(isFiltered ? null : cluster.area);
                          }}
                          className="text-left font-semibold text-white hover:text-cyan-300 truncate cursor-pointer"
                          title="Click to focus map & filter table to this area"
                        >
                          {cluster.area}
                        </button>
                        <div className="flex items-center gap-1 shrink-0 font-mono text-[10.5px] tabular-nums">
                          {cluster.customers.length > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-violet-500/25 text-violet-200">
                              {cluster.customers.length} Cust
                            </span>
                          )}
                          <span className="px-1.5 py-0.2 rounded bg-[#110C2E] text-cyan-300">
                            {cluster.onus.length} ONU
                          </span>
                          {cluster.losCount > 0 && (
                            <span className="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 font-bold">
                              {cluster.losCount} LOS
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10.5px] text-[#9E97C8] font-mono tabular-nums">
                        <span>
                          Online: <strong className="text-emerald-300">{cluster.onlineCount}</strong> ·
                          Issues: <strong className="text-amber-300">{cluster.faultCount}</strong> ·{' '}
                          {cluster.ponPorts.join(',')}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectLocationFilter(isFiltered ? null : cluster.area)
                            }
                            className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                              isFiltered
                                ? 'bg-indigo-600 border-indigo-400 text-white'
                                : 'bg-[#110C2E] border-[#342B75] text-indigo-200 hover:text-white'
                            }`}
                          >
                            {isFiltered ? 'Filtered' : 'Filter'}
                          </button>
                          <button
                            type="button"
                            disabled={!cluster.coords}
                            onClick={() => handleToggleRouteStop(cluster.area)}
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border cursor-pointer disabled:opacity-40 ${
                              isStop
                                ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                                : 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200 hover:bg-cyan-500/30'
                            }`}
                            title={
                              cluster.coords
                                ? isStop
                                  ? 'Remove from route'
                                  : 'Add to route'
                                : 'Waiting for coordinates'
                            }
                          >
                            {isStop ? (
                              <>
                                <X className="w-2.5 h-2.5" />
                                <span>Stop #{routeStopAreas.indexOf(cluster.area) + 1}</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-2.5 h-2.5" />
                                <span>Route</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {rawClusters.some((c) => c.onus.some((o) => o.id)) && onus[0] && (
                  <div className="pt-1 text-[10px] text-[#7D75A8] flex items-center gap-1">
                    <Activity className="w-3 h-3 text-cyan-400 shrink-0" />
                    <span>Click any map pin to inspect Customers, ONUs &amp; audit fiber path.</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
);
