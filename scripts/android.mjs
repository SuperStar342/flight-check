// Android 本机构建与装机。Android 工具都装在 D 盘，见 docs/安装清单.md 第二批。
//   node scripts/android.mjs build [gradle 参数]  打调试包（只含 arm64-v8a）
//   node scripts/android.mjs install              装到 USB 连接的手机，并转发 8081、3333 端口
//   node scripts/android.mjs stop                 停掉 Gradle 后台进程
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = process.env.FLIGHTCHECK_ANDROID_HOME ?? 'D:\\MySoftware\\Android';
const sdk = path.join(home, 'Sdk');
const project = path.join(root, 'apps', 'mobile', 'android');
const apk = path.join(project, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const adb = path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');

// 只对这次启动的进程生效，不改系统环境变量。
const env = {
  ...process.env,
  ANDROID_HOME: sdk,
  ANDROID_USER_HOME: path.join(home, 'user-home'),
  GRADLE_USER_HOME: path.join(home, 'gradle'),
  EXPO_NO_TELEMETRY: '1',
};

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(file, args, options = {}) {
  const r = spawnSync(file, args, { stdio: 'inherit', ...options });
  if (r.error) fail(r.error.message);
  return r.status ?? 1;
}

// Gradle 发行包的官方校验值，来自 services.gradle.org 上同名的 .sha256 文件。
// Expo 升级 Gradle 后这里没有新版本的值会直接报错，核对后再加。
const GRADLE_SHA256 = {
  'gradle-9.4.1-bin.zip': '2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb',
};

// 生成的工程不入库，重新生成后校验值会丢，每次构建前补上。
function pinGradleChecksum() {
  const file = path.join(project, 'gradle', 'wrapper', 'gradle-wrapper.properties');
  const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  const dist = /\/(gradle-[^/]+\.zip)$/.exec(lines.find((l) => l.startsWith('distributionUrl=')) ?? '')?.[1];
  const sum = dist ? GRADLE_SHA256[dist] : undefined;
  if (!sum) fail(`没有 ${dist ?? 'Gradle 发行包'} 的官方校验值，核对后加到 scripts/android.mjs`);
  const pinned = [...lines.filter((l) => !l.startsWith('distributionSha256Sum=')), `distributionSha256Sum=${sum}`];
  if (pinned.join('\n') !== lines.join('\n')) writeFileSync(file, `${pinned.join('\n')}\n`);
}

function gradle(args) {
  if (!existsSync(project)) fail('没有 apps/mobile/android，先运行：node scripts/expo.mjs prebuild --platform android --no-install');
  pinGradleChecksum();
  // 用完整路径：设了 NoDefaultCurrentDirectoryInExePath 时 cmd 不在当前目录找命令。
  const wrapper = path.join(project, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
  // Windows 上 .bat 只能经 shell 启动；参数里没有空格和引号。
  return run(wrapper, args, { cwd: project, env, shell: process.platform === 'win32' });
}

const [command, ...rest] = process.argv.slice(2);

if (command === 'build') {
  const init = path.join(root, 'scripts', 'android', 'native-build.gradle');
  process.exit(
    gradle([
      'app:assembleDebug',
      '--init-script',
      init,
      '-PreactNativeArchitectures=arm64-v8a',
      '--max-workers=2',
      '--console=plain',
      ...rest,
    ]),
  );
} else if (command === 'install') {
  if (!existsSync(apk)) fail('还没有调试包，先运行：npm run android:build');
  const list = spawnSync(adb, ['devices'], { encoding: 'utf8' });
  if (list.error) fail(list.error.message);
  const lines = list.stdout.split(/\r?\n/).slice(1).filter((l) => l.trim());
  const ready = lines.filter((l) => /\tdevice$/.test(l));
  if (lines.some((l) => /\tunauthorized$/.test(l))) fail('手机还没授权这台电脑：在手机上点「允许 USB 调试」后重试。');
  if (ready.length !== 1) fail(`需要正好一台已连接的手机，现在是 ${ready.length} 台。`);
  for (const args of [
    ['install', '-r', apk],
    ['reverse', 'tcp:8081', 'tcp:8081'],
    ['reverse', 'tcp:3333', 'tcp:3333'],
  ]) {
    if (run(adb, args) !== 0) fail(`adb ${args.join(' ')} 失败`);
  }
  console.log('已安装。电脑上运行 npm run dev:server 和 npm run dev:native，再在手机上打开 FlightCheck。');
} else if (command === 'stop') {
  process.exit(gradle(['--stop']));
} else {
  fail('用法：node scripts/android.mjs build | install | stop');
}
