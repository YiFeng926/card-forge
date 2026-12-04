/* Assemble the portable Windows build from the prebuilt Electron runtime. */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DESKTOP = path.dirname(fileURLToPath(import.meta.url));
const APP = path.dirname(DESKTOP);
const CACHE = path.join(DESKTOP, '.cache');
const ELECTRON = path.join(CACHE, 'electron');
const RCEDIT = path.join(CACHE, 'rcedit-x64.exe');
const RELEASE_ROOT = path.join(DESKTOP, 'release');
const RELEASE = path.join(RELEASE_ROOT, '卡牌工坊-Windows-x64');

if (!fs.existsSync(path.join(ELECTRON, 'electron.exe'))) {
  console.error('Electron runtime is missing. See desktop/README.md.');
  process.exit(1);
}

fs.rmSync(RELEASE, { recursive: true, force: true });
fs.mkdirSync(RELEASE, { recursive: true });

// Copy the Electron runtime, but let our app replace the default_app.asar.
fs.cpSync(ELECTRON, RELEASE, {
  recursive: true,
  filter(source) {
    const normalized = source.replaceAll('\\', '/');
    return !normalized.endsWith('/resources/default_app.asar');
  },
});

// Keep only the app/fallback locales to reduce the portable package size.
const localesDir = path.join(RELEASE, 'locales');
if (fs.existsSync(localesDir)) {
  const keep = new Set(['zh-CN.pak', 'en-US.pak']);
  for (const file of fs.readdirSync(localesDir)) {
    if (!keep.has(file)) fs.rmSync(path.join(localesDir, file), { force: true });
  }
}

const electronExe = path.join(RELEASE, 'electron.exe');
const appExe = path.join(RELEASE, '卡牌工坊.exe');
fs.renameSync(electronExe, appExe);

const appDir = path.join(RELEASE, 'resources', 'app');
fs.mkdirSync(appDir, { recursive: true });
fs.copyFileSync(path.join(DESKTOP, 'main.js'), path.join(appDir, 'main.js'));
fs.copyFileSync(path.join(DESKTOP, 'preload.js'), path.join(appDir, 'preload.js'));
fs.copyFileSync(path.join(DESKTOP, 'package.json'), path.join(appDir, 'package.json'));
fs.copyFileSync(path.join(DESKTOP, 'icon.ico'), path.join(appDir, 'icon.ico'));

const webDir = path.join(appDir, 'web');
fs.mkdirSync(webDir, { recursive: true });
for (const entry of ['index.html', 'styles.css', 'js', 'assets', 'icons', 'manifest.webmanifest']) {
  fs.cpSync(path.join(APP, entry), path.join(webDir, entry), { recursive: true });
}

fs.copyFileSync(
  path.join(APP, 'dist', '卡牌工坊.html'),
  path.join(RELEASE, '手机端-卡牌工坊.html'),
);

fs.writeFileSync(path.join(RELEASE, '使用说明.txt'), [
  '卡牌工坊 · Windows 本地版',
  '',
  '1. 双击「卡牌工坊.exe」即可运行，不需要安装，也不需要联网。',
  '2. 卡牌和立绘保存在本机用户数据目录（%APPDATA%\\CardForge），删除软件不会自动清理。',
  '3. 「手机端-卡牌工坊.html」可以发给手机，用浏览器打开。',
  '4. 第一次运行可能被 Windows SmartScreen 提示，这是未签名软件的正常提示。',
  '5. 卡面模板素材和字体来自原工具，版权归原权利人，仅供个人学习交流，请勿商用。',
  '',
  `版本：1.0.0`,
].join('\r\n'), 'utf8');

if (fs.existsSync(RCEDIT)) {
  const result = spawnSync(RCEDIT, [
    appExe,
    '--set-icon', path.join(DESKTOP, 'icon.ico'),
    '--set-file-version', '1.0.0',
    '--set-product-version', '1.0.0',
    '--set-version-string', 'ProductName', '卡牌工坊',
    '--set-version-string', 'FileDescription', '卡牌工坊 · 本地卡牌制作工具',
    '--set-version-string', 'CompanyName', 'Card Forge',
    '--set-version-string', 'LegalCopyright', 'Template assets belong to their original rights holders.',
  ], { windowsHide: true, encoding: 'utf8' });
  if (result.status !== 0) {
    console.warn('rcedit failed:', result.stderr || result.stdout);
  } else {
    console.log('icon and version info applied');
  }
} else {
  console.warn('rcedit-x64.exe not found; build will use the default Electron icon.');
}

console.log('release folder:', RELEASE);
console.log('exe:', appExe);
