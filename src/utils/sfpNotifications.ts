export interface SfpPushNotificationConfig {
  enabled: boolean;
  highTempEnabled: boolean;
  highTempThresholdC: number;
  lowPowerEnabled: boolean;
  cooldownSec: number;
}

const STORAGE_KEY = 'olt_sfp_push_notify_cfg_v1';

export const DEFAULT_SFP_PUSH_CONFIG: SfpPushNotificationConfig = {
  enabled: false,
  highTempEnabled: true,
  highTempThresholdC: 60,
  lowPowerEnabled: true,
  cooldownSec: 120,
};

export function loadSfpPushConfig(): SfpPushNotificationConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_SFP_PUSH_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SFP_PUSH_CONFIG };
    const parsed = JSON.parse(raw) as Partial<SfpPushNotificationConfig>;
    return {
      enabled: Boolean(parsed.enabled ?? DEFAULT_SFP_PUSH_CONFIG.enabled),
      highTempEnabled: Boolean(
        parsed.highTempEnabled ?? DEFAULT_SFP_PUSH_CONFIG.highTempEnabled
      ),
      highTempThresholdC:
        typeof parsed.highTempThresholdC === 'number' &&
        Number.isFinite(parsed.highTempThresholdC)
          ? Math.min(90, Math.max(40, parsed.highTempThresholdC))
          : DEFAULT_SFP_PUSH_CONFIG.highTempThresholdC,
      lowPowerEnabled: Boolean(
        parsed.lowPowerEnabled ?? DEFAULT_SFP_PUSH_CONFIG.lowPowerEnabled
      ),
      cooldownSec:
        typeof parsed.cooldownSec === 'number' && Number.isFinite(parsed.cooldownSec)
          ? Math.max(15, Math.min(3600, parsed.cooldownSec))
          : DEFAULT_SFP_PUSH_CONFIG.cooldownSec,
    };
  } catch {
    return { ...DEFAULT_SFP_PUSH_CONFIG };
  }
}

export function saveSfpPushConfig(cfg: SfpPushNotificationConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission || 'denied';
  }
}

export function sendBrowserPushNotification(
  title: string,
  body: string,
  tag: string
): boolean {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }
  try {
    new Notification(title, { body, tag });
    return true;
  } catch {
    return false;
  }
}
