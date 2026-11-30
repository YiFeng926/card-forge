# 卡牌工坊 · Windows 本地版

这是把 Web 应用封装成免安装 Windows 桌面软件的 Electron 外壳。发布产物在 `release/` 下，不提交到 Git。

## 运行

双击：

```text
release\卡牌工坊-Windows-x64\卡牌工坊.exe
```

不需要安装、不需要联网。卡牌数据保存在 `%APPDATA%\CardForge`，删除软件目录不会自动清除数据。

## 构建步骤

前置：

- Windows x64
- Electron **45.5.0 win32-x64** 运行时，解压到 `desktop/.cache/electron`
- `rcedit-x64.exe` 放在 `desktop/.cache/rcedit-x64.exe`（可选，用于替换图标和版本信息）

Electron 运行时下载地址：

```text
https://registry.npmmirror.com/-/binary/electron/45.5.0/electron-v45.5.0-win32-x64.zip
```

目录结构应为：

```text
desktop/.cache/
├── electron/
│   ├── electron.exe
│   ├── locales/
│   ├── resources/
│   └── ...
└── rcedit-x64.exe
```

执行：

```powershell
node desktop/build-win.mjs
```

脚本会：

1. 复制 Electron 运行时；
2. 删除不需要的 locales，仅保留 `zh-CN.pak` / `en-US.pak`；
3. 把 `main.js`、应用图标和当前 Web 应用复制进 `resources/app`；
4. 将 `electron.exe` 重命名为 `卡牌工坊.exe`；
5. 写入 `使用说明.txt` 和 `手机端-卡牌工坊.html`；
6. 使用 rcedit 写入图标和版本信息。

## 技术说明

- 桌面版不使用 `file://`，而是注册 `cardforge://app/` 本地协议，避免 ES Module 和存储限制。
- 渲染进程关闭 `nodeIntegration`，启用 `contextIsolation` / `sandbox`。
- 下载卡牌 PNG 时会弹出 Windows 保存对话框。
- 单实例运行；再次启动会聚焦已有窗口。
- 软件未做代码签名，Windows SmartScreen 可能提示；这是未签名本地软件的正常现象。
