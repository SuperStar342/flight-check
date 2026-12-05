// 网页预览没有系统通知。界面测试用 localStorage 模拟各种权限状态：
// dev.notifications = granted | denied | undetermined；dev.notifications.answer = 授权框的回答。
// 弹出的通知记在 window.__notifications，供测试检查。
import type { Permission, PermissionState } from './notify';

const STATUS = 'dev.notifications';
const ANSWER = 'dev.notifications.answer';

function read(): Permission {
  const v = window.localStorage.getItem(STATUS);
  return v === 'granted' || v === 'denied' || v === 'undetermined' ? v : 'unsupported';
}

export async function permission(): Promise<PermissionState> {
  const status = read();
  return { status, canAsk: status === 'undetermined' };
}

export async function askPermission(): Promise<Permission> {
  const answer = window.localStorage.getItem(ANSWER) === 'granted' ? 'granted' : 'denied';
  window.localStorage.setItem(STATUS, answer);
  return answer;
}

export function openSystemSettings(): void {
  (window as unknown as { __openedSettings?: number }).__openedSettings = ((window as unknown as { __openedSettings?: number }).__openedSettings ?? 0) + 1;
}

export async function present(n: { readonly title: string; readonly body: string; readonly alertId: string | null }): Promise<void> {
  const w = window as unknown as { __notifications?: unknown[] };
  (w.__notifications ??= []).push(n);
}

export function useNotificationTaps(_open: (alertId: string | null) => void): void {}

/** UI tests stand in a token with dev.pushToken; without it the preview is a local receiver (甲). */
export async function expoPushToken(): Promise<string | null> {
  return window.localStorage.getItem('dev.pushToken');
}

export function useForegroundPushes(_refresh: () => void): void {}
