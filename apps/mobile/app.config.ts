// 在 app.json 之上补推送乙要的两样东西，都来自你的账号，不进仓库（.local 已被忽略）：
// - EAS 项目编号：环境变量 EAS_PROJECT_ID，或 .local/expo/project.json 里的 {"projectId": "..."}。
//   没有它 App 拿不到 Expo 推送令牌，自动退回本机通知（甲）。
// - Firebase 的 google-services.json：放在 .local/firebase/。没有它 Android 原生构建不注册 FCM。
// 改了这两样都要重新生成原生工程并重新构建（npx expo prebuild --clean，再装到手机）。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

const LOCAL = join(__dirname, '..', '..', '.local');
const GOOGLE_SERVICES = join(LOCAL, 'firebase', 'google-services.json');
const EXPO_PROJECT = join(LOCAL, 'expo', 'project.json');

function projectId(): string | undefined {
  if (process.env.EAS_PROJECT_ID) return process.env.EAS_PROJECT_ID;
  if (!existsSync(EXPO_PROJECT)) return undefined;
  const v = (JSON.parse(readFileSync(EXPO_PROJECT, 'utf8')) as { projectId?: unknown }).projectId;
  return typeof v === 'string' && v ? v : undefined;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const id = projectId();
  return {
    ...config,
    name: config.name ?? 'FlightCheck',
    slug: config.slug ?? 'flightcheck',
    android: { ...config.android, ...(existsSync(GOOGLE_SERVICES) ? { googleServicesFile: GOOGLE_SERVICES } : {}) },
    extra: { ...config.extra, ...(id ? { eas: { projectId: id } } : {}) },
  };
};
