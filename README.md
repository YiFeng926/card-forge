# 卡牌工坊 · Card Forge

一个手机、平板、电脑都能用的角色卡牌制作 App。功能参考公开的桌游卡牌 DIY 工具，界面、卡面渲染与代码均为独立实现，不包含原站素材。

![卡牌工坊桌面端](./docs/preview-desktop.png)

<p align="center">
  <img src="./docs/preview-mobile.png" width="320" alt="卡牌工坊手机端">
</p>

## 能做什么

- **实时卡面预览**：修改文字、稀有度、立绘时，卡面立即重绘。
- **三套稀有度模板**：SR 神秘紫、SSR 熔金、UR 绯红。
- **完整角色字段**：人物姓名、编号、种类、生命、战斗、最多 2 个技能、1 个绝技。
- **立绘取景**：上传 JPG / PNG / WebP，在卡面上拖动、滚轮缩放、手机双指缩放；自动压缩，只存本机。
- **高清导出**：标准 1024 × 1536 与高清 2048 × 3072 PNG；支持系统分享 / 保存到相册。
- **本机卡库**：自动保存草稿，多卡管理、复制、删除、新建。
- **PWA**：可安装到桌面 / 手机主屏幕，离线可用。
- **单文件离线版**：一个 HTML 文件，双击即可打开，不需要服务器。
- **隐私**：没有后端、没有账号、没有上传；所有内容保存在浏览器 IndexedDB 中。

![导出弹窗](./docs/preview-export.png)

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

把整个 `card-forge` 文件夹（或至少 `index.html`、`styles.css`、`js/`、`icons/`、`manifest.webmanifest`、`sw.js`）上传到任意静态托管：GitHub Pages、Vercel、Cloudflare Pages、Netlify 都可以。

部署后访问首页，PWA 的安装与离线缓存会自动生效。

## 文件结构

```text
card-forge/
├── index.html                 # 应用入口
├── styles.css                 # 响应式界面
├── js/
│   ├── app.js                 # 编辑器、卡库、导出、PWA 交互
│   ├── render.js              # Canvas 卡面渲染（可独立修改模板）
│   ├── db.js                  # IndexedDB 本地存储
│   └── utils.js               # 工具函数
├── icons/                     # PWA 图标
├── manifest.webmanifest       # PWA 清单
├── sw.js                      # 离线 Service Worker
├── server.mjs                 # 零依赖本地静态服务器
├── 启动卡牌工坊.cmd           # Windows 一键启动
├── dist/
│   ├── 卡牌工坊.html          # 单文件离线版（中文名）
│   └── card-forge.html        # 单文件离线版（英文名）
└── tools/
    ├── build-standalone.py    # 生成单文件版
    └── make_icons.py          # 重新生成图标（需要 Pillow）
```

## 自定义模板

卡面的颜色、字体、布局尺寸集中在 `js/render.js`：

- `THEMES`：SR / SSR / UR 三种配色的主色、辅色与深色。
- `W` / `H`：卡面设计尺寸，默认 `1024 × 1536`（2:3）。
- `drawHeader` / `drawStats` / `drawSkills`：标题、属性与技能区的位置和样式。
- `drawBackdrop` / `drawCity`：程序化生成的夜色都市背景。

卡面所有元素都由 Canvas 绘制，不依赖外部图片，所以导出结果与预览一致。修改后别忘了重新生成单文件版：

```powershell
python tools/build-standalone.py
```

发布新版本时，请同时把 `sw.js` 里的 `CACHE_VERSION` 加一，避免老用户被旧缓存卡住（例如 `card-forge-v1` → `card-forge-v2`）。

## 导出规格

| 用途 | 尺寸 | 说明 |
| --- | --- | --- |
| 标准 | 1024 × 1536 | 社交平台、桌游模拟器 |
| 高清 | 2048 × 3072 | 打印、收藏 |

导出为 PNG，sRGB 色彩。卡面在 CSS 展示时使用圆角，但导出的图片是完整矩形，便于裁切和打印。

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

## 功能灵感与声明

功能交互参考了公开的「桌游卡牌 DIY」网页工具，本项目的界面、卡面构成、画布代码和示例内容均为独立重制。请勿使用未经授权的官方插画或受版权保护的素材进行制图。
