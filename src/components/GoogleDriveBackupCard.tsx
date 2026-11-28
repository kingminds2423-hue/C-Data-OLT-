import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Cloud,
  CloudUpload,
  Download,
  ExternalLink,
  FileSpreadsheet,
  LogOut,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteDriveBackup,
  downloadDriveBackup,
  DriveBackupFile,
  getDriveAccessToken,
  initDriveAuth,
  listDriveBackups,
  overwriteDriveBackup,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  uploadBackupToDrive,
} from '../services/googleDrive';
import {
  CustomerProfile,
  DbaProfile,
  HardwareHealthSnapshot,
  OltPort,
  OltSystemInfo,
  OnuDevice,
  VlanEntry,
} from '../types/olt';

export interface OltBackupPayload {
  exportedAt: string;
  systemInfo: OltSystemInfo;
  ports: OltPort[];
  onus: OnuDevice[];
  vlans: VlanEntry[];
  dbaProfiles: DbaProfile[];
  hardwareSnapshots?: HardwareHealthSnapshot[];
  customers?: CustomerProfile[];
}

interface GoogleDriveBackupCardProps {
  currentSnapshot: OltBackupPayload;
  onRestoreSnapshot: (payload: OltBackupPayload) => void;
  onNotify: (msg: string) => void;
}

type ConfirmAction =
  | { type: 'restore'; file: DriveBackupFile }
  | { type: 'delete'; file: DriveBackupFile }
  | { type: 'overwrite'; file: DriveBackupFile }
  | null;

export const GoogleDriveBackupCard: React.FC<GoogleDriveBackupCardProps> = ({
  currentSnapshot,
  onRestoreSnapshot,
  onNotify,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [files, setFiles] = useState<DriveBackupFile[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [processingConfirm, setProcessingConfirm] = useState(false);

  const loadFiles = useCallback(async () => {
    const token = getDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setLoadingFiles(true);
    setErrorMsg(null);
    try {
      const list = await listDriveBackups(token);
      setFiles(list);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load Drive backups.';
      setErrorMsg(msg);
      if (msg.includes('expired')) {
        setNeedsAuth(true);
      }
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initDriveAuth(
      (authedUser) => {
        setUser(authedUser);
        setNeedsAuth(false);
        loadFiles();
      },
      () => {
        setNeedsAuth(true);
        setFiles([]);
      }
    );
    return () => unsubscribe();
  }, [loadFiles]);

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setErrorMsg(null);
    try {
      const { user: signedUser } = await signInWithGoogleDrive();
      setUser(signedUser);
      setNeedsAuth(false);
      await loadFiles();
      onNotify(`Connected Google Drive (${signedUser.email || 'Account'})`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in cancelled or failed.';
      setErrorMsg(msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleDrive();
    setUser(null);
    setNeedsAuth(true);
    setFiles([]);
    onNotify('Disconnected from Google Drive.');
  };

  const handleUploadJsonBackup = async () => {
    const token = getDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setUploading(true);
    setErrorMsg(null);
    try {
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `${currentSnapshot.systemInfo.model}_Backup_${ts}.json`;
      await uploadBackupToDrive(
        token,
        fileName,
        JSON.stringify(currentSnapshot, null, 2),
        'application/json'
      );
      await loadFiles();
      onNotify(`Saved ${fileName} to Google Drive.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleUploadAuditCsv = async () => {
    const token = getDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setUploading(true);
    setErrorMsg(null);
    try {
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `${currentSnapshot.systemInfo.model}_ONU_Optical_Audit_${ts}.csv`;
      const header =
        'PON_Port,ONU_Index,Name,MAC,Status,Rx_Power_dBm,Tx_Power_dBm,Cable_Length_Meters,Download_Mbps,Upload_Mbps,Traffic_Active,Location\n';
      const rows = currentSnapshot.onus
        .map(
          (o) =>
            `${o.ponPortId},${o.onuIndex},"${o.name}",${o.mac},${o.status},${
              o.rxPowerDbm ?? ''
            },${o.txPowerDbm ?? ''},${Math.round(o.distanceKm * 1000)},${o.rxMbps},${
              o.txMbps
            },${o.trafficActive},"${o.location}"`
        )
        .join('\n');
      await uploadBackupToDrive(token, fileName, header + rows, 'text/csv');
      await loadFiles();
      onNotify(`Exported ${fileName} to Google Drive.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleExecuteConfirmedAction = async () => {
    if (!confirmAction) return;
    const token = getDriveAccessToken();
    if (!token) {
      setNeedsAuth(true);
      setConfirmAction(null);
      return;
    }
    setProcessingConfirm(true);
    setErrorMsg(null);
    try {
      if (confirmAction.type === 'delete') {
        await deleteDriveBackup(token, confirmAction.file.id);
        onNotify(`Deleted ${confirmAction.file.name} from Google Drive.`);
        await loadFiles();
      } else if (confirmAction.type === 'overwrite') {
        await overwriteDriveBackup(
          token,
          confirmAction.file.id,
          JSON.stringify(currentSnapshot, null, 2),
          'application/json'
        );
        onNotify(`Updated ${confirmAction.file.name} in Google Drive.`);
        await loadFiles();
      } else if (confirmAction.type === 'restore') {
        const raw = await downloadDriveBackup(token, confirmAction.file.id);
        const parsed = JSON.parse(raw) as OltBackupPayload;
        if (!parsed.ports || !parsed.onus || !parsed.systemInfo) {
          throw new Error('Selected file is not a valid OLT configuration snapshot.');
        }
        onRestoreSnapshot(parsed);
        onNotify(`Restored OLT configuration from ${confirmAction.file.name}.`);
      }
      setConfirmAction(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Drive action failed.');
    } finally {
      setProcessingConfirm(false);
    }
  };

  return (
    <div className="rounded-xl bg-[#181242] border border-[#2C2366] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Cloud className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="text-sm font-semibold text-white">
              Google Drive Cloud Backup System
            </h2>
            <p className="text-xs text-[#9E97C8]">
              Save, restore, and archive OLT configs & ONU optical audit reports in your Google Drive
              (`OLT-FD1204S-B0-Backups`)
            </p>
          </div>
        </div>

        {!needsAuth && user && (
          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono text-emerald-300">{user.email}</span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-slate-200 border border-[#3E3394] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {needsAuth ? (
        <div className="rounded-xl bg-[#110C2E] border border-[#2A2260] p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="space-y-1 text-center sm:text-left">
            <div className="text-sm font-semibold text-white">
              Connect Google Drive for Automated OLT Backups
            </div>
            <p className="text-xs text-[#9E97C8] max-w-xl">
              Sign in with Google to back up your FD1204S-B0 configuration, ONU MAC registry, and
              optical fiber loss audit reports directly to Google Drive.
            </p>
          </div>

          {/* Official Google Sign-In Button */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isLoggingIn}
            className="inline-flex items-center gap-3 px-4 py-2.5 rounded-md bg-white hover:bg-slate-100 text-[#1F1F1F] font-medium text-sm shadow-sm transition-colors cursor-pointer disabled:opacity-60 shrink-0"
          >
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{isLoggingIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Backup Action Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={handleUploadJsonBackup}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <CloudUpload className="w-4 h-4" />
                <span>{uploading ? 'Uploading...' : 'Backup OLT Config (JSON)'}</span>
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={handleUploadAuditCsv}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Backup ONU Optical Audit (CSV)</span>
              </button>
            </div>

            <button
              type="button"
              onClick={loadFiles}
              disabled={loadingFiles}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#251E5D] hover:bg-[#31287A] text-xs text-slate-200 border border-[#3E3394] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              <span>Refresh List</span>
            </button>
          </div>

          {/* Backups Table */}
          <div className="rounded-lg bg-[#110C2E] border border-[#2A2260] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#2D2468] text-[#B5AFDA]">
                  <th className="py-2.5 px-3">Backup File</th>
                  <th className="py-2.5 px-3">Modified</th>
                  <th className="py-2.5 px-3 text-right">Size</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E1747]">
                {files.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[#9E97C8]">
                      {loadingFiles
                        ? 'Loading backups from Google Drive...'
                        : 'No backups found in OLT-FD1204S-B0-Backups folder yet. Click "Backup OLT Config (JSON)" above.'}
                    </td>
                  </tr>
                ) : (
                  files.map((file) => {
                    const isJson = file.name.endsWith('.json');
                    const sizeKb = file.size
                      ? `${(Number(file.size) / 1024).toFixed(1)} KB`
                      : '--';
                    return (
                      <tr key={file.id} className="hover:bg-white/[0.03]">
                        <td className="py-2.5 px-3 font-medium text-white">
                          <div className="flex items-center gap-2">
                            <span>{file.name}</span>
                            {file.webViewLink && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-cyan-300 hover:text-cyan-200"
                                title="View in Google Drive"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#9E97C8] tabular-nums whitespace-nowrap">
                          {new Date(file.modifiedTime).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#C4BEE8] tabular-nums whitespace-nowrap">
                          {sizeKb}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                          {isJson && (
                            <>
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ type: 'restore', file })}
                                className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 cursor-pointer"
                                title="Restore configuration from this Drive backup"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Restore</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ type: 'overwrite', file })}
                                className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
                                title="Overwrite this Drive file with current OLT config"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Overwrite</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ type: 'delete', file })}
                            className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                            title="Delete from Google Drive"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Mandatory User Confirmation Dialog for Mutating / Destructive Drive Actions */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-xl bg-[#181242] border border-[#332A73] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span>
                  {confirmAction.type === 'delete'
                    ? 'Delete File from Google Drive?'
                    : confirmAction.type === 'overwrite'
                    ? 'Overwrite Google Drive Backup?'
                    : 'Restore OLT Configuration?'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#C4BEE8] leading-relaxed">
              {confirmAction.type === 'delete' && (
                <>
                  Are you sure you want to permanently delete{' '}
                  <strong className="text-white">{confirmAction.file.name}</strong> from your Google
                  Drive? This action cannot be undone.
                </>
              )}
              {confirmAction.type === 'overwrite' && (
                <>
                  Overwrite the contents of{' '}
                  <strong className="text-white">{confirmAction.file.name}</strong> in Google Drive
                  with the current running OLT configuration?
                </>
              )}
              {confirmAction.type === 'restore' && (
                <>
                  Restore running OLT configuration, ports, VLANs, and ONU list from{' '}
                  <strong className="text-white">{confirmAction.file.name}</strong>? Current
                  unsaved in-app state will be replaced.
                </>
              )}
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={processingConfirm}
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-2 rounded-lg text-xs text-slate-300 hover:bg-white/[0.06] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingConfirm}
                onClick={handleExecuteConfirmedAction}
                className={`px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60 ${
                  confirmAction.type === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : confirmAction.type === 'overwrite'
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {processingConfirm
                  ? 'Processing...'
                  : confirmAction.type === 'delete'
                  ? 'Confirm Delete'
                  : confirmAction.type === 'overwrite'
                  ? 'Confirm Overwrite'
                  : 'Confirm Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
