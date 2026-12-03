import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { getCalendars, getLocales } from 'expo-localization';
import { Platform } from 'react-native';
import { api, ApiError } from './api';
import { useOnboarding } from './onboarding';
import { prefs } from './prefs';
import { secrets } from './secrets';

const TOKEN = 'session.token';
const INSTALLED = 'install.marker';

export interface Session {
  readonly token: string;
  readonly accountId: string;
  readonly kind: 'anonymous' | 'email';
}

// iOS 钥匙串在卸载后仍保留，重装时要清掉，匿名账号才符合 U-01。
async function forgetPreviousInstall(): Promise<void> {
  if (prefs.get(INSTALLED) === '1') return;
  await secrets.remove(TOKEN);
  prefs.set(INSTALLED, '1');
}

function device() {
  return {
    platform: Platform.OS,
    appVersion: Constants.expoConfig?.version ?? '0.0.0',
    timezone: getCalendars()[0]?.timeZone ?? 'UTC',
    locale: getLocales()[0]?.languageTag ?? 'zh-CN',
  };
}

async function loadSession(): Promise<Session> {
  await forgetPreviousInstall();
  const token = await secrets.get(TOKEN);
  if (token !== null) {
    try {
      return { token, ...(await api<Omit<Session, 'token'>>('/v1/me', { token })) };
    } catch (error) {
      // 只有服务端明确说会话已结束才换新账号；其他失败保留令牌，避免误丢监测。
      if (!(error instanceof ApiError) || error.code !== 'session_ended') throw error;
      await secrets.remove(TOKEN);
    }
  }
  const created = await api<Session>('/v1/sessions/anonymous', { method: 'POST', body: device() });
  await secrets.set(TOKEN, created.token);
  return created;
}

// U-05：看到隐私告知之前不发任何请求。
export function useSession() {
  const { done } = useOnboarding();
  return useQuery({ queryKey: ['session'], queryFn: loadSession, enabled: done, staleTime: Infinity, retry: 1 });
}
