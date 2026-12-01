/* Copy the web app into Android assets and build a signed release APK. */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ANDROID = path.dirname(fileURLToPath(import.meta.url));
const APP = path.dirname(ANDROID);
const ASSETS = path.join(ANDROID, 'app', 'src', 'main', 'assets', 'www');
const GRADLE = process.env.GRADLE_BIN || 'gradle';

fs.rmSync(ASSETS, { recursive: true, force: true });
fs.mkdirSync(ASSETS, { recursive: true });
for (const entry of ['index.html', 'styles.css', 'js', 'assets', 'icons', 'manifest.webmanifest']) {
  fs.cpSync(path.join(APP, entry), path.join(ASSETS, entry), { recursive: true });
}

const result = spawnSync(GRADLE, ['-p', ANDROID, 'assembleRelease', '--no-daemon'], {
  stdio: 'inherit',
  env: process.env,
  shell: true,
});
if (result.status !== 0) process.exit(result.status ?? 1);

const apk = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const dist = path.join(APP, 'dist');
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(apk, path.join(dist, '卡牌工坊-Android.apk'));
console.log('APK:', path.join(dist, '卡牌工坊-Android.apk'));
