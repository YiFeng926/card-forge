# 卡牌工坊 · Android

一个离线 WebView 外壳，把本项目的 Web 版打包成 Android APK。

## 直接使用

签名 APK：

```text
dist/卡牌工坊-Android.apk
```

- 最低系统：Android 10（API 29）
- 首次安装需要在系统里允许「安装未知应用」
- 完全不联网，Web 资源通过 `WebViewAssetLoader` 从 APK 内部的 `assets/www` 加载
- 数据保存在该应用的 WebView 存储中，卸载会一并删除

## 原生能力

- 立绘上传：`WebChromeClient.onShowFileChooser` 调起系统图片选择器
- PNG / JPEG / WebP：JS Bridge `AndroidCardForge.saveImage(dataUrl, mime, filename)` 写入系统相册 `Pictures/卡牌工坊`
- SVG：JS Bridge `AndroidCardForge.saveTextFile(svg, mime, filename)` 写入系统下载目录 `Download/卡牌工坊`
- 主界面使用 `https://appassets.androidplatform.net` 安全源，支持 ES Module、字体和 IndexedDB
- 系统返回键优先交给 WebView

## 重新打包

环境：

- JDK 17
- Android SDK Platform 34 + Build-Tools 34.0.0
- Gradle 8.2.1
- 签名 keystore 放在 `android/keystore/cardforge.jks`，密码和别名写在 `android/keystore.properties`

执行：

```powershell
$env:JAVA_HOME='C:\path\to\jdk17'
$env:ANDROID_HOME='C:\path\to\android-sdk'
$env:GRADLE_BIN='C:\path\to\gradle-8.2.1\bin\gradle.bat'
node android/build-apk.mjs
```

脚本会把当前 Web 应用复制到 `app/src/main/assets/www`，然后运行 `assembleRelease`，最后输出：

```text
android/app/build/outputs/apk/release/app-release.apk
```

并同步复制到 `dist/卡牌工坊-Android.apk`。

## 说明

- 卡面模板素材和字体来自原工具，版权归原权利人，仅供个人学习交流，请勿商用。
- APK 使用本地自签名证书，未上架应用商店。
