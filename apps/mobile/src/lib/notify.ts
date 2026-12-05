// 系统通知：权限（A-09）、Expo 推送令牌（推送乙）与本机通知（甲：没有推送令牌时，App 取到提醒后自己弹出，E9）。
// 网页预览用 notify.web.ts。
import Constants from 'expo-constants';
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

/** A push from the server (乙), as opposed to a notification the app scheduled itself (甲). */
const isRemote = (n: Notifications.Notification) => {
  const trigger = n.request.trigger as { readonly type?: string } | null;
  return trigger?.type === 'push';
};
let ready: Promise<void> | null = null;

/** Android 13 shows the permission dialog only after a channel exists. */
function setup(): Promise<void> {
  ready ??= (async () => {
    Notifications.setNotificationHandler({
      // A-10: a push arriving while the app is open shows no banner; the list refreshes instead (useForegroundPushes).
      // Local notifications (甲) are what the app itself decided to show, so they keep the banner.
      handleNotification: async (n) => {
        const remote = isRemote(n);
        return { shouldShowBanner: !remote, shouldShowList: true, shouldPlaySound: !remote, shouldSetBadge: false };
      },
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

/**
 * 乙: this install's Expo push token, or null when there is none: no EAS project id in the build,
 * no Google services on the phone, or offline. The app then falls back to local notifications (甲).
 */
export async function expoPushToken(): Promise<string | null> {
  const projectId = Constants.easConfig?.projectId ?? (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId;
  if (!projectId) return null;
  try {
    await setup(); // Android 13: the channel must exist before a token is issued
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    return null;
  }
}

/** A-10: a push that arrives while the app is open only refreshes what is on screen. */
export function useForegroundPushes(refresh: () => void): void {
  useEffect(() => {
    const sub = Notifications.addNotificationReceivedListener((n) => {
      if (isRemote(n)) refresh();
    });
    return () => sub.remove();
  }, [refresh]);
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
