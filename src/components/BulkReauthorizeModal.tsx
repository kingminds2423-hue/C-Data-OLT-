import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import { OnuDevice } from '../types/olt';
import {
  buildOnuProvisioningQueue,
  ProvisioningCommandStep,
} from '../utils/onuProvisioning';

interface CommandExecResult {
  step: number;
  key: string;
  label: string;
  command: string;
  status: 'ok' | 'failed' | 'skipped';
  response: string;
}

type JobStatus = 'queued' | 'running' | 'success' | 'failed';

interface OnuReauthJob {
  onu: OnuDevice;
  commands: ProvisioningCommandStep[];
  status: JobStatus;
  transport?: string;
  durationMs?: number;
  message?: string;
  commandResults?: CommandExecResult[];
}

interface BulkReauthorizeModalProps {
  onus: OnuDevice[];
  oltPortalUrl?: string;
  onRecordResult?: (
    onu: OnuDevice,
    ok: boolean,
    message: string,
    commandsCount: number,
    transport?: string
  ) => void;
  onBatchComplete?: (summary: { succeeded: number; failed: number; total: number }) => void;
  onClose: () => void;
}

export const BulkReauthorizeModal: React.FC<BulkReauthorizeModalProps> = ({
  onus,
  oltPortalUrl,
  onRecordResult,
  onBatchComplete,
  onClose,
}) => {
  const [jobs, setJobs] = useState<OnuReauthJob[]>(() =>
    onus.map((onu) => {
      const { commands } = buildOnuProvisioningQueue(onu);
      return {
        onu,
        commands,
        status: 'queued',
      };
    })
  );
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() =>
    onus.length > 0 ? new Set([onus[0].id]) : new Set()
  );
  const [transportMode, setTransportMode] = useState<'auto' | 'telnet' | 'cgi'>('auto');
  const [oltUser, setOltUser] = useState('');
  const [oltPass, setOltPass] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  const abortFlagRef = useRef(false);
  const activeFetchControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortFlagRef.current = true;
      activeFetchControllerRef.current?.abort();
    };
  }, []);

  const stats = useMemo(() => {
    let queued = 0;
    let running = 0;
    let succeeded = 0;
    let failed = 0;
    for (const j of jobs) {
      if (j.status === 'queued') queued++;
      else if (j.status === 'running') running++;
      else if (j.status === 'success') succeeded++;
      else if (j.status === 'failed') failed++;
    }
    const completed = succeeded + failed;
    const total = jobs.length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { queued, running, succeeded, failed, completed, total, pct };
  }, [jobs]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyScript = async () => {
    const lines: string[] = [
      `# C-Data OLT Bulk ONU Re-Authorization Command Queue (${jobs.length} ONUs)`,
      `# Generated: ${new Date().toISOString()}`,
      'enable',
      'config',
      '',
    ];
    for (const job of jobs) {
      lines.push(
        `! --- ${job.onu.name} | ${job.onu.ponPortId}/${job.onu.onuIndex} | MAC ${job.onu.mac} | SN ${job.onu.sn} ---`
      );
      for (const cmd of job.commands) {
        lines.push(cmd.command);
      }
      lines.push('');
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      // Clipboard fallback ignored if blocked in iframe
    }
  };

  const runQueue = async (targetStatuses: JobStatus[]) => {
    if (isRunning || jobs.length === 0) return;
    abortFlagRef.current = false;
    setIsRunning(true);

    // Snapshot target jobs in order
    const jobById = new Map(jobs.map((j) => [j.onu.id, j]));
    const targetIds = jobs
      .filter((j) => targetStatuses.includes(j.status))
      .map((j) => j.onu.id);

    if (targetIds.length === 0) {
      setIsRunning(false);
      return;
    }

    // Reset target jobs back to queued before starting
    const targetSet = new Set(targetIds);
    setJobs((prev) =>
      prev.map((j) =>
        targetSet.has(j.onu.id)
          ? {
              ...j,
              status: 'queued',
              message: undefined,
              commandResults: undefined,
              durationMs: undefined,
              transport: undefined,
            }
          : j
      )
    );

    let batchSucceeded = 0;
    let batchFailed = 0;

    for (const onuId of targetIds) {
      if (abortFlagRef.current) break;

      const currentJob = jobById.get(onuId);
      if (!currentJob) continue;
      const { onu, commands } = currentJob;

      setJobs((prev) =>
        prev.map((j) =>
          j.onu.id === onuId
            ? {
                ...j,
                status: 'running',
                message: `Dispatching ${commands.length} provisioning commands to OLT...`,
              }
            : j
        )
      );

      const controller = new AbortController();
      activeFetchControllerRef.current = controller;

      try {
        const resp = await fetch('/api/olt/onu/reauthorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            onu: {
              id: onu.id,
              ponPortId: onu.ponPortId,
              onuIndex: onu.onuIndex,
              name: onu.name,
              model: onu.model,
              mac: onu.mac,
              sn: onu.sn,
              ponTechnology: onu.ponTechnology,
              vlanId: onu.vlanId,
              lineProfile: onu.lineProfile,
              downLimitMbps: onu.downLimitMbps,
              upLimitMbps: onu.upLimitMbps,
              oltHost: onu.oltHost,
            },
            oltUrl: onu.oltHost || oltPortalUrl,
            transportMode,
            ...(oltUser.trim() ? { username: oltUser.trim() } : {}),
            ...(oltPass ? { password: oltPass } : {}),
          }),
        });

        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          transport?: string;
          durationMs?: number;
          message?: string;
          commandResults?: CommandExecResult[];
        };

        const ok = Boolean(resp.ok && data.ok);
        const msg =
          data.message ||
          (ok
            ? `Re-authorized ${onu.name} successfully.`
            : `OLT rejected or timed out (${resp.status}).`);

        if (ok) batchSucceeded++;
        else batchFailed++;

        setJobs((prev) =>
          prev.map((j) =>
            j.onu.id === onuId
              ? {
                  ...j,
                  status: ok ? 'success' : 'failed',
                  transport: data.transport,
                  durationMs: data.durationMs,
                  message: msg,
                  commandResults: Array.isArray(data.commandResults)
                    ? data.commandResults
                    : undefined,
                }
              : j
          )
        );

        if (!ok) {
          setExpandedIds((prev) => new Set(prev).add(onuId));
        }

        onRecordResult?.(onu, ok, msg, commands.length, data.transport);
      } catch (err) {
        if (abortFlagRef.current) break;
        const msg =
          err instanceof Error && err.name === 'AbortError'
            ? 'Dispatch aborted by operator.'
            : err instanceof Error
            ? `Request error: ${err.message}`
            : 'Failed to reach provisioning API.';
        batchFailed++;
        setJobs((prev) =>
          prev.map((j) =>
            j.onu.id === onuId
              ? {
                  ...j,
                  status: 'failed',
                  message: msg,
                }
              : j
          )
        );
        setExpandedIds((prev) => new Set(prev).add(onuId));
        onRecordResult?.(onu, false, msg, commands.length);
      } finally {
        activeFetchControllerRef.current = null;
      }
    }

    setIsRunning(false);
    if (!abortFlagRef.current) {
      onBatchComplete?.({
        succeeded: batchSucceeded,
        failed: batchFailed,
        total: targetIds.length,
      });
    }
  };

  const handleStop = () => {
    abortFlagRef.current = true;
    activeFetchControllerRef.current?.abort();
    setIsRunning(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-4xl max-h-[92vh] rounded-xl bg-[#181242] border border-[#3B3085] shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#2C2366] bg-[#140E38]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-white truncate">
                Bulk ONU Re-Authorization & Provisioning Queue ({jobs.length} ONUs)
              </h3>
              <p className="text-xs text-[#9E97C8] truncate">
                Resends each ONU&apos;s specific PON/VLAN/Profile/Rate-limit command queue to the OLT with live per-ONU feedback
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (isRunning) handleStop();
              onClose();
            }}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Transport & Credentials Controls */}
        <div className="px-5 py-3 border-b border-[#251E58] bg-[#110C2E] flex flex-wrap items-end justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                OLT Dispatch Transport
              </label>
              <select
                value={transportMode}
                disabled={isRunning}
                onChange={(e) =>
                  setTransportMode(e.target.value as 'auto' | 'telnet' | 'cgi')
                }
                className="rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white focus:outline-none disabled:opacity-60"
              >
                <option value="auto">Auto (OLT CGI + Telnet Fallback)</option>
                <option value="telnet">Telnet CLI Only</option>
                <option value="cgi">OLT Web CGI Only</option>
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                OLT User (Optional Override)
              </label>
              <input
                type="text"
                value={oltUser}
                disabled={isRunning}
                onChange={(e) => setOltUser(e.target.value)}
                placeholder="Use Vault / Default"
                className="w-36 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#6E679D] disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-[10.5px] text-[#9E97C8] mb-1">
                OLT Password (Optional)
              </label>
              <input
                type="password"
                value={oltPass}
                disabled={isRunning}
                onChange={(e) => setOltPass(e.target.value)}
                placeholder="••••••"
                className="w-32 rounded-lg bg-[#181242] border border-[#342B75] px-2.5 py-1.5 text-white placeholder:text-[#6E679D] disabled:opacity-60"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#231C5A] hover:bg-[#30277A] text-slate-200 border border-[#3C328D] font-medium cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-cyan-300" />
              <span>{copiedScript ? 'CLI Script Copied' : 'Copy CLI Script'}</span>
            </button>

            {!isRunning && stats.failed > 0 && (
              <button
                type="button"
                onClick={() => void runQueue(['failed'])}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/50 font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retry Failed ({stats.failed})</span>
              </button>
            )}

            {isRunning ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Queue</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  void runQueue(
                    stats.queued > 0 ? ['queued'] : ['queued', 'success', 'failed']
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer shadow-lg shadow-cyan-500/20"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {stats.completed === stats.total && stats.total > 0
                    ? `Re-send All (${stats.total})`
                    : `Send Provisioning Queue (${stats.queued || stats.total})`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Real-Time Progress & Summary Strip */}
        <div className="px-5 py-3 border-b border-[#251E58] bg-[#15103B] space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span className="px-2 py-0.5 rounded bg-[#231C5A] text-slate-200 border border-[#342B75]">
                Total: {stats.total}
              </span>
              <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-200 border border-indigo-400/35">
                Pending/Running: {stats.queued + stats.running}
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                Succeeded: {stats.succeeded}
              </span>
              <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-400/40">
                Failed: {stats.failed}
              </span>
            </div>
            <div className="font-mono text-[#B5AFDA] tabular-nums">
              {stats.completed} / {stats.total} Processed ({stats.pct}%)
            </div>
          </div>

          <div className="h-2 w-full rounded-full bg-[#0C0822] overflow-hidden flex">
            {stats.total > 0 && (
              <>
                <div
                  className="h-full bg-emerald-400 transition-all duration-300"
                  style={{ width: `${(stats.succeeded / stats.total) * 100}%` }}
                />
                <div
                  className="h-full bg-rose-500 transition-all duration-300"
                  style={{ width: `${(stats.failed / stats.total) * 100}%` }}
                />
                {stats.running > 0 && (
                  <div
                    className="h-full bg-cyan-400 animate-pulse transition-all duration-300"
                    style={{ width: `${(stats.running / stats.total) * 100}%` }}
                  />
                )}
              </>
            )}
          </div>
        </div>

        {/* Per-ONU Live Queue & Command Details List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {jobs.map((job) => {
            const { onu, commands, status, message, durationMs, transport, commandResults } =
              job;
            const isExpanded = expandedIds.has(onu.id);
            const tech = (onu.ponTechnology || 'EPON').toUpperCase();

            return (
              <div
                key={onu.id}
                className={`rounded-xl border transition-colors ${
                  status === 'success'
                    ? 'bg-emerald-500/5 border-emerald-500/40'
                    : status === 'failed'
                    ? 'bg-rose-500/8 border-rose-500/45'
                    : status === 'running'
                    ? 'bg-cyan-500/10 border-cyan-400/60'
                    : 'bg-[#110C2E] border-[#2C2468]'
                }`}
              >
                {/* Row Header */}
                <button
                  type="button"
                  onClick={() => toggleExpand(onu.id)}
                  className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-[#9E97C8] shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#9E97C8] shrink-0" />
                    )}

                    <span className="font-mono text-xs font-bold text-cyan-300 whitespace-nowrap tabular-nums">
                      {onu.ponPortId}/{onu.onuIndex}
                    </span>

                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                        tech === 'XPON'
                          ? 'bg-violet-500/20 text-violet-200 border-violet-400/40'
                          : tech === 'GPON'
                          ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                          : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                      }`}
                    >
                      {tech}
                    </span>

                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {onu.name}
                      </div>
                      <div className="text-[10.5px] font-mono text-[#9E97C8] truncate tabular-nums">
                        MAC {onu.mac} · SN {onu.sn} · VLAN {onu.vlanId} · {onu.downLimitMbps}M/
                        {onu.upLimitMbps}M · Profile {onu.lineProfile || 'DEFAULT'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 text-xs">
                    {typeof durationMs === 'number' && (
                      <span className="font-mono text-[10.5px] text-[#9E97C8] tabular-nums">
                        {durationMs} ms{transport ? ` · ${transport.toUpperCase()}` : ''}
                      </span>
                    )}

                    {status === 'queued' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#231C5A] text-[#C4BEE8] border border-[#342B75] font-mono text-[11px]">
                        <Clock className="w-3 h-3" />
                        <span>Queued ({commands.length} cmds)</span>
                      </span>
                    )}
                    {status === 'running' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 font-mono text-[11px]">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Sending...</span>
                      </span>
                    )}
                    {status === 'success' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 font-mono text-[11px] font-semibold">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Success</span>
                      </span>
                    )}
                    {status === 'failed' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-400/50 font-mono text-[11px] font-semibold">
                        <AlertCircle className="w-3 h-3" />
                        <span>Failed</span>
                      </span>
                    )}
                  </div>
                </button>

                {/* Concise Result Banner when present */}
                {message && (
                  <div
                    className={`mx-3.5 mb-2.5 px-3 py-1.5 rounded-lg text-[11px] font-mono ${
                      status === 'success'
                        ? 'bg-emerald-500/10 text-emerald-200 border border-emerald-500/30'
                        : status === 'failed'
                        ? 'bg-rose-500/12 text-rose-200 border border-rose-500/35'
                        : 'bg-cyan-500/10 text-cyan-200 border border-cyan-500/30'
                    }`}
                  >
                    {message}
                  </div>
                )}

                {/* Expanded Specific Command Queue & Per-Command Status */}
                {isExpanded && (
                  <div className="mx-3.5 mb-3 rounded-lg bg-[#0B0820] border border-[#251E58] p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[10.5px] text-[#9E97C8] pb-1 border-b border-[#1D1746]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-violet-200">
                        <Terminal className="w-3 h-3 text-cyan-300" />
                        <span>Specific Provisioning Command Queue</span>
                      </span>
                      <span className="font-mono">
                        Target OLT: {onu.oltHost || oltPortalUrl || 'Default OLT'}
                      </span>
                    </div>

                    {commands.map((cmd) => {
                      const execItem = commandResults?.find((r) => r.step === cmd.step);
                      return (
                        <div
                          key={cmd.step}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#130E36] text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="text-[10px] text-[#8D85BA]">
                              Step {cmd.step} · {cmd.label}
                            </div>
                            <code className="font-mono text-cyan-200 break-all">
                              {cmd.command}
                            </code>
                          </div>

                          <div className="shrink-0 text-right font-mono text-[10px]">
                            {execItem ? (
                              <span
                                title={execItem.response}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                                  execItem.status === 'ok'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                    : execItem.status === 'failed'
                                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                                    : 'bg-slate-500/15 text-slate-300 border-slate-500/35'
                                }`}
                              >
                                {execItem.status.toUpperCase()}
                              </span>
                            ) : (
                              <span className="text-[#7870A6]">
                                {status === 'running' ? 'DISPATCHING' : 'READY'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#2C2366] bg-[#140E38] flex items-center justify-between text-xs text-[#9E97C8]">
          <span>
            Each ONU dispatches sequentially to protect OLT CLI/CGI session stability.
          </span>
          <button
            type="button"
            onClick={() => {
              if (isRunning) handleStop();
              onClose();
            }}
            className="px-4 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-white font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
