import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  SwitchCamera,
  Timer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  HardwareHealthSnapshot,
  OltPort,
  OltSystemInfo,
  OnuDevice,
} from '../types/olt';

interface HardwareHealthSnapshotToolProps {
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  snapshots: HardwareHealthSnapshot[];
  onAddSnapshot: (snapshot: HardwareHealthSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  preselectedTargetId?: string | null;
  onClearPreselect?: () => void;
  readOnly?: boolean;
}

export const HardwareHealthSnapshotTool: React.FC<HardwareHealthSnapshotToolProps> = ({
  systemInfo,
  ports,
  onus,
  snapshots,
  onAddSnapshot,
  onDeleteSnapshot,
  preselectedTargetId,
  onClearPreselect,
  readOnly = false,
}) => {
  const [targetId, setTargetId] = useState<string>('olt-chassis');
  const [targetType, setTargetType] = useState<'OLT Chassis' | 'TJ Box' | 'ONU / Drop'>(
    'OLT Chassis'
  );
  const [note, setNote] = useState<string>('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [autoTimerEnabled, setAutoTimerEnabled] = useState<boolean>(true);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [inspectedSnapshot, setInspectedSnapshot] = useState<HardwareHealthSnapshot | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOnu = useMemo(
    () => (targetId === 'olt-chassis' ? null : onus.find((o) => o.id === targetId) || null),
    [targetId, onus]
  );

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCountdown(null);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user', withAutoTimer: boolean) => {
      stopCameraStream();
      setCameraError(null);
      setCameraOpen(true);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'Camera API unavailable in this browser context. Use "Upload / Phone Camera" below.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
        if (withAutoTimer) {
          setCountdown(3);
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Camera permission denied or no camera device detected.';
        setCameraError(
          `${msg} — You can still capture/upload using the "Upload / Phone Camera" button.`
        );
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  // Handle preselected ONU / TJ Box trigger from HomeSystemsView table
  useEffect(() => {
    if (!preselectedTargetId) return;
    setTargetId(preselectedTargetId);
    setTargetType(preselectedTargetId === 'olt-chassis' ? 'OLT Chassis' : 'TJ Box');
    startCamera(facingMode, autoTimerEnabled);
    onClearPreselect?.();
  }, [preselectedTargetId, facingMode, autoTimerEnabled, startCamera, onClearPreselect]);

  const buildAuditSnapshot = useCallback(
    (imageDataUrl: string): HardwareHealthSnapshot => {
      const ponPort = selectedOnu
        ? ports.find((p) => p.id === selectedOnu.ponPortId) || null
        : null;

      let healthStatus: HardwareHealthSnapshot['healthStatus'] = 'Optimal';
      if (selectedOnu) {
        if (
          selectedOnu.status === 'LOS' ||
          selectedOnu.status === 'Offline' ||
          (selectedOnu.rxPowerDbm !== null && selectedOnu.rxPowerDbm < -27)
        ) {
          healthStatus = 'Critical';
        } else if (
          selectedOnu.hasAlarm ||
          selectedOnu.crcErrors > 5 ||
          !selectedOnu.trafficActive
        ) {
          healthStatus = 'Warning';
        }
      } else if (systemInfo.temperatureC > 55 || systemInfo.cpuPercent > 80) {
        healthStatus = 'Warning';
      }

      const targetLabel = selectedOnu
        ? `${selectedOnu.ponPortId}/ONU ${selectedOnu.onuIndex} · ${selectedOnu.name}`
        : `${systemInfo.model} OLT Chassis (${systemInfo.hostname})`;

      return {
        id: `snap-${Date.now()}`,
        capturedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
        targetType,
        targetId,
        targetLabel,
        onuMac: selectedOnu?.mac,
        ponPortId: selectedOnu?.ponPortId || ponPort?.id,
        imageDataUrl,
        note:
          note.trim() ||
          (selectedOnu
            ? `Physical ${targetType} inspection for ${selectedOnu.location}`
            : `Routine OLT chassis & optical faceplate inspection`),
        healthStatus,
        auditData: {
          oltModel: systemInfo.model,
          oltSerial: systemInfo.serialNumber,
          cpuPercent: systemInfo.cpuPercent,
          memoryPercent: systemInfo.memoryPercent,
          temperatureC: systemInfo.temperatureC,
          rxPowerDbm: selectedOnu?.rxPowerDbm ?? null,
          txPowerDbm: selectedOnu?.txPowerDbm ?? ponPort?.txPowerDbm ?? null,
          cableLengthMeters: selectedOnu
            ? Math.round(selectedOnu.distanceKm * 1000)
            : undefined,
          splitterRatio: selectedOnu?.splitterRatio,
          tjCount: selectedOnu?.tjCount,
          crcErrors: selectedOnu?.crcErrors,
        },
      };
    },
    [selectedOnu, ports, systemInfo, targetType, targetId, note]
  );

  const stampAndCompressCanvas = useCallback(
    (source: HTMLVideoElement | HTMLImageElement, srcW: number, srcH: number): string => {
      const maxW = 960;
      const scale = srcW > maxW ? maxW / srcW : 1;
      const width = Math.max(320, Math.round(srcW * scale));
      const height = Math.max(200, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';

      ctx.drawImage(source, 0, 0, width, height);

      // Subtle audit stamp footer on saved image
      const barH = 34;
      ctx.fillStyle = 'rgba(13, 10, 42, 0.78)';
      ctx.fillRect(0, height - barH, width, barH);
      ctx.fillStyle = '#67E8F9';
      ctx.font = '12px monospace';
      const stampLeft = selectedOnu
        ? `${systemInfo.model} | ${selectedOnu.ponPortId} ${selectedOnu.mac} | Rx:${
            selectedOnu.rxPowerDbm ?? 'LOS'
          }dBm | ${Math.round(selectedOnu.distanceKm * 1000)}m`
        : `${systemInfo.model} | SN:${systemInfo.serialNumber} | CPU:${systemInfo.cpuPercent}% | Temp:${systemInfo.temperatureC}C`;
      ctx.fillText(stampLeft, 10, height - 13);

      const ts = new Date().toISOString().slice(0, 19).replace('T', ' ');
      ctx.fillStyle = '#E2E8F0';
      const tsWidth = ctx.measureText(ts).width;
      ctx.fillText(ts, Math.max(10, width - tsWidth - 10), height - 13);

      return canvas.toDataURL('image/jpeg', 0.8);
    },
    [selectedOnu, systemInfo]
  );

  const handleCaptureFromVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const dataUrl = stampAndCompressCanvas(video, video.videoWidth, video.videoHeight);
    if (!dataUrl) return;

    const snapshot = buildAuditSnapshot(dataUrl);
    onAddSnapshot(snapshot);
    setNote('');
    stopCameraStream();
    setCameraOpen(false);
  }, [stampAndCompressCanvas, buildAuditSnapshot, onAddSnapshot, stopCameraStream]);

  // Automated 3-second countdown shutter
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      handleCaptureFromVideo();
      return;
    }
    const timer = setTimeout(() => {
      setCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown, handleCaptureFromVideo]);

  const handleFileFallbackCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const dataUrl = stampAndCompressCanvas(img, img.naturalWidth, img.naturalHeight);
        if (!dataUrl) return;
        const snapshot = buildAuditSnapshot(dataUrl);
        onAddSnapshot(snapshot);
        setNote('');
        stopCameraStream();
        setCameraOpen(false);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDownloadSnapshotPhoto = (snap: HardwareHealthSnapshot) => {
    const a = document.createElement('a');
    a.href = snap.imageDataUrl;
    a.download = `${snap.targetType.replace(/[^a-zA-Z0-9]/g, '_')}_${snap.id}.jpg`;
    a.click();
  };

  const handleDownloadAuditJson = (snap: HardwareHealthSnapshot) => {
    const payload = { ...snap, imageDataUrl: '[embedded-jpeg]' };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Hardware_Audit_${snap.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-4 sm:p-5 space-y-4">
      {/* Tool Header & Capture Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-cyan-400" />
            <h2 className="text-sm sm:text-base font-semibold text-white">
              Hardware Health Snapshot Tool (TJ Box & OLT Chassis Camera)
            </h2>
          </div>
          <p className="text-xs text-[#9E97C8] mt-0.5">
            ডিভাইসের ক্যামেরা দিয়ে ফিজিক্যাল TJ বক্স বা OLT চ্যাসিসের ছবি তুলুন — স্বয়ংক্রিয়ভাবে ডিভাইস অডিট ডেটাসহ (Rx, Tx, Length, Temp) সংরক্ষিত হবে
          </p>
        </div>

        {readOnly ? (
          <span className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-xs font-semibold text-amber-200">
            Read-Only Inspection
          </span>
        ) : (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={targetId}
            onChange={(e) => {
              const val = e.target.value;
              setTargetId(val);
              setTargetType(val === 'olt-chassis' ? 'OLT Chassis' : 'TJ Box');
            }}
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white max-w-xs"
          >
            <option value="olt-chassis">
              OLT Chassis ({systemInfo.model} · SN: {systemInfo.serialNumber})
            </option>
            {onus.map((o) => (
              <option key={o.id} value={o.id}>
                {o.ponPortId}/ONU {o.onuIndex} · {o.name} ({o.mac})
              </option>
            ))}
          </select>

          <select
            value={targetType}
            onChange={(e) =>
              setTargetType(e.target.value as 'OLT Chassis' | 'TJ Box' | 'ONU / Drop')
            }
            className="rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-cyan-300"
          >
            <option value="OLT Chassis">OLT Chassis</option>
            <option value="TJ Box">TJ Box</option>
            <option value="ONU / Drop">ONU / Drop</option>
          </select>

          <button
            type="button"
            onClick={() => startCamera(facingMode, autoTimerEnabled)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            <span>Capture Health Snapshot</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Phone / File</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileFallbackCapture}
            className="hidden"
          />
        </div>
        )}
      </div>

      {/* Technician Note + Auto-Shutter Toggle */}
      {!readOnly && (
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 text-xs">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Maintenance note (e.g. TJ-2 waterproof seal verified / OLT fan clean)..."
          className="flex-1 rounded-lg bg-[#110C2E] border border-[#342B75] px-3 py-2 text-white placeholder:text-[#7870A6]"
        />
        <button
          type="button"
          onClick={() => setAutoTimerEnabled((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border cursor-pointer shrink-0 ${
            autoTimerEnabled
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
              : 'bg-[#110C2E] border-[#342B75] text-[#9E97C8]'
          }`}
        >
          <Timer className="w-3.5 h-3.5" />
          <span>Auto-Capture (3s): {autoTimerEnabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>
      )}

      {/* Live Camera Viewfinder Panel */}
      {!readOnly && cameraOpen && (
        <div className="rounded-xl bg-[#0D0926] border border-cyan-500/45 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-white">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              <span>
                Live Camera — Capturing {targetType}:{' '}
                {selectedOnu ? `${selectedOnu.name} (${selectedOnu.mac})` : systemInfo.model}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = facingMode === 'environment' ? 'user' : 'environment';
                  setFacingMode(next);
                  startCamera(next, false);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 cursor-pointer"
              >
                <SwitchCamera className="w-3.5 h-3.5" />
                <span>Flip Camera</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setCameraOpen(false);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          </div>

          {cameraError ? (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/40 p-4 text-xs text-amber-200 space-y-3">
              <div>{cameraError}</div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Open Phone Camera / Select Photo</span>
              </button>
            </div>
          ) : (
            <div className="relative rounded-lg overflow-hidden bg-black border border-[#2C2366] max-h-[380px] flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedData={() => setCameraReady(true)}
                className="w-full max-h-[380px] object-contain"
              />

              {/* Live Audit HUD Overlay */}
              <div className="absolute top-3 left-3 rounded-lg bg-black/70 border border-cyan-400/40 px-3 py-1.5 text-[11px] font-mono text-cyan-200 pointer-events-none">
                {selectedOnu
                  ? `${selectedOnu.ponPortId} · ${selectedOnu.mac} · Rx: ${
                      selectedOnu.rxPowerDbm ?? 'LOS'
                    } dBm · ${Math.round(selectedOnu.distanceKm * 1000)}m`
                  : `${systemInfo.model} · CPU: ${systemInfo.cpuPercent}% · Temp: ${systemInfo.temperatureC}°C`}
              </div>

              {countdown !== null && countdown > 0 && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/35 pointer-events-none">
                  <div className="w-20 h-20 rounded-full bg-cyan-500/90 flex items-center justify-center text-3xl font-mono font-bold text-white shadow-2xl">
                    {countdown}
                  </div>
                </div>
              )}
            </div>
          )}

          {!cameraError && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[#9E97C8]">
                {countdown !== null
                  ? `Auto-capturing in ${countdown}s... Hold steady over the ${targetType}.`
                  : cameraReady
                  ? 'Camera ready. Click Capture Now to save snapshot + audit telemetry.'
                  : 'Initializing camera feed...'}
              </span>
              <div className="flex items-center gap-2">
                {countdown !== null && (
                  <button
                    type="button"
                    onClick={() => setCountdown(null)}
                    className="px-3 py-1.5 rounded-lg bg-[#251E5D] text-xs text-slate-200 cursor-pointer"
                  >
                    Pause Timer
                  </button>
                )}
                {countdown === null && cameraReady && (
                  <button
                    type="button"
                    onClick={() => setCountdown(3)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#251E5D] text-xs text-cyan-300 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>3s Auto</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={handleCaptureFromVideo}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-4 h-4" />
                  <span>Capture Now</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Maintenance Snapshot Records Gallery */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-indigo-200">
            Stored Maintenance Records ({snapshots.length})
          </span>
          <span className="text-[#9E97C8]">
            Photos are saved alongside device optical & hardware audit telemetry
          </span>
        </div>

        {snapshots.length === 0 ? (
          <div className="rounded-lg bg-[#110C2E] border border-dashed border-[#342B75] p-6 text-center text-xs text-[#9E97C8]">
            No hardware health snapshots recorded yet. Click{' '}
            <strong className="text-cyan-300">Capture Health Snapshot</strong> above to photograph a TJ Box or the FD1204S-B0 OLT chassis.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="rounded-xl bg-[#110C2E] border border-[#2B2261] overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setInspectedSnapshot(snap)}
                  className="relative h-40 w-full bg-black overflow-hidden cursor-pointer group"
                >
                  <img
                    src={snap.imageDataUrl}
                    alt={snap.targetLabel}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <span
                    className={`absolute top-2 right-2 px-2 py-0.5 rounded text-[10.5px] font-semibold ${
                      snap.healthStatus === 'Critical'
                        ? 'bg-rose-600 text-white'
                        : snap.healthStatus === 'Warning'
                        ? 'bg-amber-500 text-black'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {snap.healthStatus}
                  </span>
                </button>

                <div className="p-3.5 space-y-2 text-xs flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-cyan-300 font-semibold">
                        {snap.targetType}
                      </span>
                      <span className="font-mono text-[10.5px] text-[#8D85BA] tabular-nums">
                        {snap.capturedAt}
                      </span>
                    </div>
                    <div className="font-semibold text-white truncate">{snap.targetLabel}</div>
                    <p className="text-[11px] text-[#B5AFDA] line-clamp-2">{snap.note}</p>
                  </div>

                  {/* Paired Audit Telemetry Summary */}
                  <div className="rounded-lg bg-[#17113D] border border-[#28205C] px-2.5 py-2 font-mono text-[10.5px] text-slate-200 tabular-nums space-y-0.5">
                    {snap.auditData.rxPowerDbm !== null &&
                    snap.auditData.rxPowerDbm !== undefined ? (
                      <div className="flex justify-between">
                        <span>Rx: {snap.auditData.rxPowerDbm} dBm</span>
                        <span>Len: {snap.auditData.cableLengthMeters ?? '--'} m</span>
                      </div>
                    ) : (
                      <div className="flex justify-between">
                        <span>CPU: {snap.auditData.cpuPercent}%</span>
                        <span>Temp: {snap.auditData.temperatureC}°C</span>
                      </div>
                    )}
                    <div className="flex justify-between text-[#9E97C8]">
                      <span>{snap.auditData.oltModel}</span>
                      <span>
                        {snap.auditData.splitterRatio
                          ? `${snap.auditData.splitterRatio} · ${snap.auditData.tjCount ?? 0} TJ`
                          : `Mem: ${snap.auditData.memoryPercent}%`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-[#241C55]">
                    <button
                      type="button"
                      onClick={() => setInspectedSnapshot(snap)}
                      className="text-cyan-300 hover:underline font-medium cursor-pointer"
                    >
                      View Record
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadSnapshotPhoto(snap)}
                        title="Download Photo"
                        className="text-slate-300 hover:text-white cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => onDeleteSnapshot(snap.id)}
                          title="Delete Snapshot"
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Snapshot & Paired Audit Data Lightbox Modal */}
      {inspectedSnapshot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-3xl rounded-xl bg-[#181242] border border-[#362C7A] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2C2366]">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {inspectedSnapshot.targetType} · {inspectedSnapshot.targetLabel}
                </h3>
                <p className="text-xs font-mono text-[#9E97C8]">
                  Captured: {inspectedSnapshot.capturedAt} · Status: {inspectedSnapshot.healthStatus}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedSnapshot(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              <img
                src={inspectedSnapshot.imageDataUrl}
                alt={inspectedSnapshot.targetLabel}
                className="w-full max-h-[380px] object-contain rounded-lg bg-black border border-[#2A2260]"
              />

              <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-indigo-200">
                  {inspectedSnapshot.healthStatus === 'Optimal' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-amber-400" />
                  )}
                  <span>Attached Device Audit Telemetry</span>
                </div>
                <p className="text-slate-200">{inspectedSnapshot.note}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px] tabular-nums">
                  <div className="bg-[#17113D] rounded p-2">
                    <div className="text-[#8D85BA]">OLT / SN</div>
                    <div className="text-white">
                      {inspectedSnapshot.auditData.oltModel} · {inspectedSnapshot.auditData.oltSerial}
                    </div>
                  </div>
                  <div className="bg-[#17113D] rounded p-2">
                    <div className="text-[#8D85BA]">CPU / Mem / Temp</div>
                    <div className="text-white">
                      {inspectedSnapshot.auditData.cpuPercent}% / {inspectedSnapshot.auditData.memoryPercent}% /{' '}
                      {inspectedSnapshot.auditData.temperatureC}°C
                    </div>
                  </div>
                  <div className="bg-[#17113D] rounded p-2">
                    <div className="text-[#8D85BA]">Rx / Tx Power</div>
                    <div className="text-emerald-300">
                      {inspectedSnapshot.auditData.rxPowerDbm ?? '--'} /{' '}
                      {inspectedSnapshot.auditData.txPowerDbm ?? '--'} dBm
                    </div>
                  </div>
                  <div className="bg-[#17113D] rounded p-2">
                    <div className="text-[#8D85BA]">Length / Split / TJ</div>
                    <div className="text-cyan-300">
                      {inspectedSnapshot.auditData.cableLengthMeters ?? '--'}m ·{' '}
                      {inspectedSnapshot.auditData.splitterRatio ?? '--'} ·{' '}
                      {inspectedSnapshot.auditData.tjCount ?? 0} TJ
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-[#2C2366] bg-[#130E36]">
              <button
                type="button"
                onClick={() => handleDownloadAuditJson(inspectedSnapshot)}
                className="px-3.5 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-xs text-slate-200 cursor-pointer"
              >
                Download Audit JSON
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSnapshotPhoto(inspectedSnapshot)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Photo</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
