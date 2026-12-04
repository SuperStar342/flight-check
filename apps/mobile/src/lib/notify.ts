// 系统通知：权限（A-09）与本机通知（推送方案甲：App 取到提醒后自己弹出，E9）。
// 网页预览用 notify.web.ts。
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Linking, Platform } from 'react-native';

export type Permission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export interface PermissionState {
  readonly status: Permission;
  /** The system dialog can still be shown; otherwise only the system settings can turn it on. */
  readonly canAsk: boolean;
}

const CHANNEL = 'alerts';
let ready: Promise<void> | null = null;

/** Android 13 shows the permission dialog only after a channel exists. */
function setup(): Promise<void> {
  ready ??= (async () => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, { name: '价格提醒', importance: Notifications.AndroidImportance.HIGH });
    }
  })();
  return ready;
}

export async function permission(): Promise<PermissionState> {
  await setup();
  const p = await Notifications.getPermissionsAsync();
  // Android 13+ reports "denied" before it has ever asked; what matters is whether the dialog can still be shown.
  const canAsk = !p.granted && p.canAskAgain;
  const status: Permission = p.granted ? 'granted' : canAsk ? 'undetermined' : 'denied';
  return { status, canAsk };
}

export async function askPermission(): Promise<Permission> {
  await setup();
  const p = await Notifications.requestPermissionsAsync();
  return p.granted ? 'granted' : 'denied';
}

export function openSystemSettings(): void {
  void Linking.openSettings();
}

export async function present(n: { readonly title: string; readonly body: string; readonly alertId: string | null }): Promise<void> {
  await setup();
  await Notifications.scheduleNotificationAsync({
    content: { title: n.title, body: n.body, data: n.alertId ? { alertId: n.alertId } : {} },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  });
}

/** E9: tapping a notification opens its alert (or the list for a merged one). */
export function useNotificationTaps(open: (alertId: string | null) => void): void {
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const key = response.notification.request.identifier;
    if (handled.current === key) return;
    handled.current = key;
    const id = response.notification.request.content.data?.alertId;
    open(typeof id === 'string' ? id : null);
  }, [response, open]);
}
