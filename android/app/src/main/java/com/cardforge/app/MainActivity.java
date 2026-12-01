package com.cardforge.app;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final String APP_ORIGIN = "appassets.androidplatform.net";

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setStatusBarColor(Color.parseColor("#070A10"));
        getWindow().setNavigationBarColor(Color.parseColor("#070A10"));
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.PathHandler() {
                    @Override
                    public WebResourceResponse handle(String path) {
                        String clean = path == null ? "" : path;
                        while (clean.startsWith("/")) clean = clean.substring(1);
                        if (clean.contains("..") || clean.isEmpty()) return null;
                        try {
                            InputStream stream = getAssets().open("www/" + clean);
                            String extension = MimeTypeMap.getFileExtensionFromUrl(clean).toLowerCase(Locale.ROOT);
                            return new WebResourceResponse(
                                    mimeType(extension),
                                    isText(extension) ? "UTF-8" : null,
                                    stream
                            );
                        } catch (IOException error) {
                            return new WebResourceResponse(
                                    "text/plain",
                                    "UTF-8",
                                    new ByteArrayInputStream("Not found".getBytes())
                            );
                        }
                    }
                })
                .build();

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#070A10"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidCardForge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !APP_ORIGIN.equals(request.getUrl().getHost());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(
                            Intent.createChooser(intent, "选择立绘"),
                            FILE_CHOOSER_REQUEST
                    );
                    return true;
                } catch (Exception error) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "无法打开图片选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        setContentView(webView);
        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }

    private static boolean isText(String extension) {
        return extension.equals("html") || extension.equals("css") || extension.equals("js")
                || extension.equals("mjs") || extension.equals("json")
                || extension.equals("webmanifest") || extension.equals("svg");
    }

    private static String mimeType(String extension) {
        switch (extension) {
            case "html": return "text/html";
            case "css": return "text/css";
            case "js":
            case "mjs": return "text/javascript";
            case "json": return "application/json";
            case "webmanifest": return "application/manifest+json";
            case "png": return "image/png";
            case "jpg":
            case "jpeg": return "image/jpeg";
            case "webp": return "image/webp";
            case "svg": return "image/svg+xml";
            case "ico": return "image/x-icon";
            case "ttf": return "font/ttf";
            case "otf": return "font/otf";
            case "woff2": return "font/woff2";
            default: return "application/octet-stream";
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (filePathCallback != null) {
                Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                filePathCallback.onReceiveValue(result);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidCardForge");
            webView.loadUrl("about:blank");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private class AndroidBridge {
        @JavascriptInterface
        public String savePng(String dataUrl, String filename) {
            return saveImage(dataUrl, "image/png", filename);
        }

        @JavascriptInterface
        public String saveImage(String dataUrl, String mimeType, String filename) {
            Uri uri = null;
            try {
                if (dataUrl == null) return "error:no-data";
                int comma = dataUrl.indexOf(',');
                if (comma < 0) return "error:bad-data-url";
                byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);

                String mime = mimeType == null || mimeType.trim().isEmpty()
                        ? "image/png"
                        : mimeType.trim();
                String safeName = safeFilename(filename, "card.png");
                safeName = ensureExtension(safeName, mime);

                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
                values.put(MediaStore.Images.Media.MIME_TYPE, mime);
                values.put(
                        MediaStore.Images.Media.RELATIVE_PATH,
                        Environment.DIRECTORY_PICTURES + "/卡牌工坊"
                );
                values.put(MediaStore.Images.Media.IS_PENDING, 1);

                uri = getContentResolver().insert(
                        MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
                        values
                );
                if (uri == null) return "error:no-uri";

                try (OutputStream stream = getContentResolver().openOutputStream(uri)) {
                    if (stream == null) return "error:no-stream";
                    stream.write(bytes);
                    stream.flush();
                }

                values.clear();
                values.put(MediaStore.Images.Media.IS_PENDING, 0);
                getContentResolver().update(uri, values, null, null);

                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "已保存到相册 · Pictures/卡牌工坊",
                        Toast.LENGTH_SHORT
                ).show());
                return "ok";
            } catch (Exception error) {
                deleteQuietly(uri);
                return "error:" + error.getClass().getSimpleName();
            }
        }

        @JavascriptInterface
        public String saveTextFile(String content, String mimeType, String filename) {
            Uri uri = null;
            try {
                if (content == null) return "error:no-data";
                String mime = mimeType == null || mimeType.trim().isEmpty()
                        ? "text/plain"
                        : mimeType.trim();
                String safeName = ensureExtension(safeFilename(filename, "card.svg"), mime);
                byte[] bytes = content.getBytes("UTF-8");

                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(
                        MediaStore.Downloads.RELATIVE_PATH,
                        Environment.DIRECTORY_DOWNLOADS + "/卡牌工坊"
                );
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) return "error:no-uri";

                try (OutputStream stream = getContentResolver().openOutputStream(uri)) {
                    if (stream == null) return "error:no-stream";
                    stream.write(bytes);
                    stream.flush();
                }

                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                getContentResolver().update(uri, values, null, null);

                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "SVG 已保存到 Downloads/卡牌工坊",
                        Toast.LENGTH_SHORT
                ).show());
                return "ok";
            } catch (Exception error) {
                deleteQuietly(uri);
                return "error:" + error.getClass().getSimpleName();
            }
        }

        private String safeFilename(String filename, String fallback) {
            String safeName = filename == null || filename.trim().isEmpty()
                    ? fallback
                    : filename.trim();
            return safeName.replaceAll("[\\\\/:*?\"<>|\\r\\n]+", "_");
        }

        private String ensureExtension(String filename, String mime) {
            String lower = filename.toLowerCase(Locale.ROOT);
            if (lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg")
                    || lower.endsWith(".webp") || lower.endsWith(".svg")) {
                return filename;
            }
            if ("image/jpeg".equals(mime)) return filename + ".jpg";
            if ("image/webp".equals(mime)) return filename + ".webp";
            if ("image/svg+xml".equals(mime)) return filename + ".svg";
            return filename + ".png";
        }

        private void deleteQuietly(Uri uri) {
            if (uri == null) return;
            try {
                getContentResolver().delete(uri, null, null);
            } catch (Exception ignored) {
            }
        }
    }
}
