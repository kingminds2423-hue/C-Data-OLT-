import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, DatabaseBackup, Loader2, X } from 'lucide-react';
import type { LocalHealthCheckReport } from '../utils/localStateHealthCheck';

interface LocalDataHealthBannerProps {
  report: LocalHealthCheckReport;
  recovering: boolean;
  onRecover: () => void;
  onDismiss: () => void;
}

export const LocalDataHealthBanner: React.FC<LocalDataHealthBannerProps> = ({
  report,
  recovering,
  onRecover,
  onDismiss,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (!report.hasDiscrepancies) return null;

  const chunkCount = report.quarantinedSourceCount + report.chunkSourceCount;

  return (
    <div
      role="alert"
      className="sticky top-0 z-50 bg-amber-950/95 backdrop-blur-md border-b border-amber-400/45 text-amber-50 px-4 py-3 shadow-xl"
    >
      <div className="max-w-[1440px] mx-auto flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-amber-100">
                Local Storage Health Check detected state discrepancies
              </div>
              <div className="text-[11px] sm:text-xs text-amber-200/85 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                {report.onuIssueCount > 0 && (
                  <span>ONU schema issues: {report.onuIssueCount}</span>
                )}
                {report.customerIssueCount > 0 && (
                  <span>Customer schema issues: {report.customerIssueCount}</span>
                )}
                {chunkCount > 0 && (
                  <span>Corrupted/split chunks found: {chunkCount}</span>
                )}
                {report.onuIssueCount === 0 && report.customerIssueCount === 0 && chunkCount === 0 && (
                  <span>{report.summary}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/[0.08] hover:bg-white/[0.14] text-amber-100 border border-amber-300/20 cursor-pointer transition-colors"
            >
              <span>{expanded ? 'Hide details' : 'Details'}</span>
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              disabled={recovering}
              onClick={onRecover}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 shadow-sm cursor-pointer transition-colors"
            >
              {recovering ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <DatabaseBackup className="w-3.5 h-3.5" />
              )}
              <span>{recovering ? 'Recovering...' : 'Recover Local Data'}</span>
            </button>

            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss local storage health check prompt"
              className="p-1.5 rounded-lg text-amber-200/80 hover:text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {expanded && report.issues.length > 0 && (
          <ul className="mt-1 rounded-lg bg-black/30 border border-amber-300/20 px-3 py-2 space-y-1 text-[11px] text-amber-100/90">
            {report.issues.map((issue, idx) => (
              <li key={`${issue.storageKey}-${issue.kind}-${idx}`} className="flex items-start justify-between gap-3">
                <span>
                  <span className="font-mono text-amber-300">[{issue.storageKey}]</span>{' '}
                  {issue.message}
                </span>
                <span className="font-mono text-[10px] text-amber-300/80 shrink-0 uppercase">
                  {issue.kind}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
