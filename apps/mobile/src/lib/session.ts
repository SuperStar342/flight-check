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
const ACCOUNT = 'session.account';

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
      const me = await api<Omit<Session, 'token'>>('/v1/me', { token });
      prefs.set(ACCOUNT, JSON.stringify(me));
      return { token, ...me };
    } catch (error) {
      // 没有网络时用上次确认过的账号，离线也能显示缓存（B6、D7、E5）。
      const known = prefs.get(ACCOUNT);
      if (error instanceof ApiError && error.unanswered && known !== null) return { token, ...(JSON.parse(known) as Omit<Session, 'token'>) };
      // 只有服务端明确说会话已结束才换新账号；其他失败保留令牌，避免误丢监测。
      if (!(error instanceof ApiError) || error.code !== 'session_ended') throw error;
      await secrets.remove(TOKEN);
    }
  }
  const created = await api<Session>('/v1/sessions/anonymous', { method: 'POST', body: device() });
  await secrets.set(TOKEN, created.token);
  prefs.set(ACCOUNT, JSON.stringify({ accountId: created.accountId, kind: created.kind }));
  return created;
}

// U-05：看到隐私告知之前不发任何请求。
export function useSession() {
  const { done } = useOnboarding();
  return useQuery({ queryKey: ['session'], queryFn: loadSession, enabled: done, staleTime: Infinity, retry: 1 });
}
