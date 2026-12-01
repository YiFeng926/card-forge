# 卡牌工坊 · Card Forge

一个手机、平板、电脑都能用的角色卡牌制作 App。卡面按原站「桌游卡牌制作系统」还原：使用原站 SR / SSR / UR 底图、技能/绝技徽记和字体，文字坐标逐项对齐。

同时修复了原站的一个图层问题：**立绘会盖住白色属性标签和卡框**。本版把图层改为：

```text
城市背景 → 立绘 → 卡框/姓名板 → 属性吊牌 → 技能条/文字 → 数值
```

所以立绘再大，生命值、战斗值、类别和姓名板也始终在立绘上方。

![立绘与卡框图层修复](./docs/preview-layer-fix.png)

应用外壳、编辑器、本地卡库、导出与 PWA 能力是本项目的独立实现。

![卡牌工坊桌面端](./docs/preview-desktop.png)

<p align="center">
  <img src="./docs/preview-mobile.png" width="320" alt="卡牌工坊手机端">
</p>

## 能做什么

- **原站同款模板**：SR 神秘紫、SSR 熔金、UR 绯红，卡面尺寸 886 × 1181。
- **修正后的图层**：立绘不会挡住姓名板、生命值、战斗值、类别等卡框 UI；不上传立绘时则完全保留原站像素。
- **完整角色字段**：人物姓名、编号、种类、生命（0–9）、战斗（0–9）、最多 2 个技能、1 个绝技。
- **透明立绘叠加**：上传 PNG / JPG / WebP，默认按卡面宽度 50% 叠加，可拖动、滚轮缩放、手机双指缩放；自动压缩，只存本机。
- **实时预览**：输入、切等级、换立绘后立即按原版排版重绘。
- **多格式导出**：PNG、JPEG、WebP 和 SVG；原图 886 × 1181、缩略图 443 × 591；支持系统分享、复制图片、手机长按保存。
- **SVG 分层矢量**：卡面文字、数值为矢量可编辑，字体已内嵌；原站底图、徽记和立绘保留为嵌入位图（原站素材本身是位图，无法无损转为纯矢量）。
- **本机卡库**：自动保存草稿，多卡管理、复制、删除、新建。
- **PWA**：可安装到桌面 / 手机主屏幕，离线可用。
- **单文件离线版**：一个 HTML 文件，双击即可打开，不需要服务器。
- **隐私**：没有后端、没有账号、没有上传；所有内容保存在浏览器 IndexedDB 中。

![导出格式选择](./docs/preview-formats.png)

## 导出格式

| 格式 | 适用场景 | 说明 |
| --- | --- | --- |
| PNG | 打印、收藏、继续编辑 | 无损，保留透明通道 |
| JPEG | 聊天分享、社交平台 | 体积小，不支持透明背景 |
| WebP | 移动端、网页 | 体积更小，支持透明背景 |
| SVG | 排版、二次设计 | 文字和数值是矢量，字体内嵌；底图/徽记/立绘为嵌入位图 |

- 原图和缩略图都可以选择 PNG / JPEG / WebP。
- SVG 只有原图尺寸，但矢量可无限缩放；适合用浏览器、Illustrator、Inkscape 等打开。
- 普通浏览器会直接下载；Android 版中 PNG / JPEG / WebP 保存到系统相册，SVG 保存到 `Download/卡牌工坊`。

## 本地可分享的 Windows 软件

免安装便携版位于：

```text
desktop\release\卡牌工坊-Windows-x64\
desktop\release\卡牌工坊-Windows-x64.zip   (约 153 MB)
```

双击 `卡牌工坊.exe` 即可运行，不需要网络、不需要 Node/Python，也不依赖本机浏览器。把 zip 发给别人，解压后即可使用；压缩包内也附带了 `手机端-卡牌工坊.html`。

- 数据位置：`%APPDATA%\CardForge`
- 系统要求：Windows 10 / 11 x64
- 软件未签名，首次运行可能出现 SmartScreen 提示
- 桌面版使用 Electron 45，构建说明见 [`desktop/README.md`](./desktop/README.md)
- 压缩包 SHA-256：`2EAF1BCDC705029D9E4C84934B0B775A2A1E5F0EF9161930A8BD37A48E28B4EE`

## 本地可分享的 Android 软件

签名 APK 位于：

```text
dist\卡牌工坊-Android.apk
```

- 系统要求：Android 10（API 29）及以上
- 完全离线，安装后不需要网络
- 安装时需允许「安装未知应用」
- 立绘可调用系统图片选择器
- PNG / JPEG / WebP 保存到系统相册 `Pictures/卡牌工坊`
- SVG 保存到系统下载目录 `Download/卡牌工坊`
- 构建说明见 [`android/README.md`](./android/README.md)
- SHA-256：`5B8AE795EECD5B1DDCD76BAE2C50E508DFBEF55F797B57052232DE35F78A5D61`

<p align="center">
  <img src="./docs/preview-android.png" width="300" alt="卡牌工坊 Android 版">
</p>

## 最快开始

### 方式一：单文件离线版（推荐给只想马上用的人）

双击打开：

```text
dist\卡牌工坊.html
```

这是完整的应用，不依赖网络和服务器。可以把它发给手机，用浏览器打开。部分手机浏览器对本地 `file://` 页面的存储限制不同，长期使用建议用方式二或部署到 HTTPS。

### 方式二：本地服务 + 安装成 App

双击 `启动卡牌工坊.cmd`，会自动打开 <http://127.0.0.1:4173/>。关闭最小化的 `Card Forge Server` 窗口即可停止服务。

或者手动启动：

```powershell
# Node.js 18+
node server.mjs

# 或者任意静态服务器
python -m http.server 4173
```

电脑上用 Chrome / Edge 打开后，点击地址栏的安装图标或右上角「安装」，即可作为独立窗口 App 运行。

手机与电脑在同一个 Wi-Fi 时，使用启动日志里显示的 `Network` 地址（例如 `http://192.168.1.10:4173/`）即可访问。HTTP 局域网地址可以正常使用编辑与导出，但浏览器通常不允许在该地址安装 PWA；需要安装请使用 HTTPS 部署。

### 方式三：部署到 HTTPS 静态托管

把整个 `card-forge` 文件夹（至少包含 `index.html`、`styles.css`、`js/`、`assets/`、`icons/`、`manifest.webmanifest`、`sw.js`）上传到任意静态托管：GitHub Pages、Vercel、Cloudflare Pages、Netlify 都可以。

部署后访问首页，PWA 的安装与离线缓存会自动生效。

## 文件结构

```text
card-forge/
├── index.html                 # 应用入口
├── styles.css                 # 响应式界面
├── js/
│   ├── app.js                 # 编辑器、卡库、导出、PWA 交互
│   ├── render.js              # 原版卡面 Canvas 渲染（886×1181）
│   ├── db.js                  # IndexedDB 本地存储
│   └── utils.js               # 工具函数
├── assets/
│   ├── bg.png / bg_2.png / bg_3.png       # SR / SSR / UR 原版底图
│   ├── skill*.png / unique*.png           # 技能 / 绝技徽记
│   ├── skill_bg.png / unique_bg.png       # 技能 / 绝技黑条
│   ├── header_overlay_*.png               # 透明卡框/姓名板图层
│   ├── stats_overlay_*.png                # 透明属性吊牌图层
│   └── fonts/Font1.ttf, Number.otf        # 原版字体
├── icons/                     # PWA 图标
├── manifest.webmanifest       # PWA 清单
├── sw.js                      # 离线 Service Worker
├── server.mjs                 # 零依赖本地静态服务器
├── 启动卡牌工坊.cmd           # Windows 一键启动
├── desktop/                    # Windows 本地版（Electron 外壳 + 构建脚本）
├── android/                    # Android 版（WebView 外壳 + 构建脚本）
├── dist/
│   ├── 卡牌工坊.html          # 单文件离线版（中文名）
│   ├── card-forge.html        # 单文件离线版（英文名）
│   └── 卡牌工坊-Android.apk   # 已签名 Android 安装包
└── tools/
    ├── build-standalone.py    # 生成单文件版（自动内联素材与字体）
    ├── make_ui_overlays.py    # 从底图提取透明卡框/属性吊牌图层
    └── make_icons.py          # 重新生成应用图标（需要 Pillow）
```

## 模板与导出

卡面直接使用原站底图和字体，渲染逻辑移植自原站画布代码：

- 画布尺寸：`886 × 1181`，与底图原始尺寸一致。
- 稀有度只改变底图、技能徽记和绝技徽记；文字坐标按原站 SR / SSR / UR 的偏移规则绘制。
- 原站把卡框和属性吊牌烤进了底图，立绘一盖上去标签就消失。本版用 `tools/make_ui_overlays.py` 把卡框与属性吊牌从底图中抠成透明图层，在立绘之后重绘。
- 技能黑条高度由描述行数动态计算，超过 3 行会按原站规则自动缩小字号。
- 缩略图由原图高质量缩放为 `443 × 591`，与原站「缩略图」逻辑一致。
- 立绘默认 `portraitScale = 0.5`，叠加在底图之上；推荐使用透明背景 PNG。

原图 / 缩略图规格：

| 用途 | 尺寸 | 说明 |
| --- | --- | --- |
| 原图 | 886 × 1181 | 打印、收藏、完整细节 |
| 缩略图 | 443 × 591 | Tabletop Simulator、社交平台 |

修改渲染逻辑后，重新生成单文件版：

```powershell
python tools/build-standalone.py
```

发布新版本时，请同时把 `sw.js` 里的 `CACHE_VERSION` 加一，避免老用户被旧缓存卡住。

## 数据与隐私

- 卡牌、立绘、缩略图都保存在当前浏览器的 IndexedDB（数据库名 `card-forge`）。
- 项目没有后端接口，不上传任何数据。
- 清理浏览器「网站数据」会删除卡库，请及时导出成品。
- 换浏览器、换设备不会自动同步。
- Service Worker 只缓存应用静态文件，不缓存用户卡牌数据。

## 浏览器支持

- Chrome / Edge 90+（桌面与 Android）
- Safari 15.4+（iPhone / iPad）
- Firefox 90+
- 单文件离线版需要支持 ES2020 的浏览器

## 已知限制

- 局域网 HTTP 地址无法安装 PWA，需 HTTPS；这是浏览器的安全限制。
- 手机浏览器有时会拦截自动下载，可在导出弹窗中长按图片保存。
- 单张立绘会被压缩到最长边 1800px，以控制本地存储占用。
- 纯本地应用没有云同步。
- 原站模板的文字位置是固定坐标；极长的姓名或描述可能超出原版版式，建议控制字数。

## 素材来源与声明

- 卡面模板、底图、技能/绝技徽记与字体来自公开的「桌游卡牌制作系统」。
- 这些素材与原始模板的版权归原权利人所有。
- 本项目仅供个人学习、交流和桌游原型制作使用，**请勿用于商业用途**。
- 请勿使用未经授权的官方插画或受版权保护的素材进行制图。
- 除原站模板素材外，应用外壳、编辑器、卡库、导出和 PWA 代码为本项目实现。
