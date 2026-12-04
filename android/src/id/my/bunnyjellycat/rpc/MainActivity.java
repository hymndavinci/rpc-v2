package id.my.bunnyjellycat.rpc;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.TextUtils;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final String DASHBOARD_HOST = "rpc.bunnyjellycat.my.id";
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;
    private static final int COLOR_DARK_BG = Color.parseColor("#09090B");
    private static final int COLOR_LIGHT_BG = Color.parseColor("#FFFFFF");
    private static final int COLOR_DARK_TEXT = Color.parseColor("#FAFAFA");
    private static final int COLOR_MUTED_TEXT = Color.parseColor("#A1A1AA");

    private FrameLayout rootContainer;
    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout offlineOverlay;
    private TextView offlineDetailText;

    private ValueCallback<Uri[]> filePathCallback;
    private OnBackInvokedCallback backInvokedCallback;
    private long lastBackPressMs = 0L;
    private String dashboardUrl;
    private boolean isCurrentThemeDark = true;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        dashboardUrl = getString(R.string.dashboard_url);

        buildLayout();
        configureWindowInsets();
        applySystemBarTheme(true);
        configureWebView();
        registerBackHandler();

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(dashboardUrl);
        }
    }

    private void buildLayout() {
        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(COLOR_DARK_BG);
        rootContainer.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        webView = new WebView(this);
        webView.setBackgroundColor(COLOR_DARK_BG);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        rootContainer.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(0);
        progressBar.setVisibility(View.GONE);
        progressBar.setProgressTintList(ColorStateList.valueOf(COLOR_DARK_TEXT));
        progressBar.setProgressBackgroundTintList(ColorStateList.valueOf(Color.TRANSPARENT));
        FrameLayout.LayoutParams progressLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(2)
        );
        progressLp.gravity = Gravity.TOP;
        rootContainer.addView(progressBar, progressLp);

        offlineOverlay = buildOfflineOverlay();
        offlineOverlay.setVisibility(View.GONE);
        rootContainer.addView(offlineOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        setContentView(rootContainer);
    }

    private LinearLayout buildOfflineOverlay() {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setGravity(Gravity.CENTER);
        container.setBackgroundColor(COLOR_DARK_BG);
        int pad = dp(32);
        container.setPadding(pad, pad, pad, pad);

        TextView brand = new TextView(this);
        brand.setText(R.string.app_name);
        brand.setTextColor(COLOR_MUTED_TEXT);
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        brand.setTypeface(Typeface.MONOSPACE);
        brand.setAllCaps(false);
        container.addView(brand);

        TextView title = new TextView(this);
        title.setText("Tidak dapat terhubung");
        title.setTextColor(COLOR_DARK_TEXT);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = dp(8);
        container.addView(title, titleLp);

        offlineDetailText = new TextView(this);
        offlineDetailText.setText("Periksa koneksi internet kamu lalu coba lagi.");
        offlineDetailText.setTextColor(COLOR_MUTED_TEXT);
        offlineDetailText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        offlineDetailText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams detailLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        detailLp.topMargin = dp(8);
        container.addView(offlineDetailText, detailLp);

        Button retryButton = new Button(this);
        retryButton.setText("Coba Lagi");
        retryButton.setAllCaps(false);
        retryButton.setTextColor(COLOR_DARK_BG);
        retryButton.setBackgroundColor(COLOR_DARK_TEXT);
        retryButton.setPadding(dp(24), dp(10), dp(24), dp(10));
        retryButton.setOnClickListener(v -> {
            offlineOverlay.setVisibility(View.GONE);
            String currentUrl = webView.getUrl();
            if (TextUtils.isEmpty(currentUrl) || "about:blank".equals(currentUrl)) {
                webView.loadUrl(dashboardUrl);
            } else {
                webView.reload();
            }
        });
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        btnLp.topMargin = dp(20);
        container.addView(retryButton, btnLp);

        return container;
    }

    private void configureWindowInsets() {
        rootContainer.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars()
                                | WindowInsets.Type.displayCutout()
                                | WindowInsets.Type.ime()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                @SuppressWarnings("deprecation")
                int left = insets.getSystemWindowInsetLeft();
                @SuppressWarnings("deprecation")
                int top = insets.getSystemWindowInsetTop();
                @SuppressWarnings("deprecation")
                int right = insets.getSystemWindowInsetRight();
                @SuppressWarnings("deprecation")
                int bottom = insets.getSystemWindowInsetBottom();
                view.setPadding(left, top, right, bottom);
            }
            return insets;
        });
    }

    private void applySystemBarTheme(boolean isDark) {
        isCurrentThemeDark = isDark;
        int bgColor = isDark ? COLOR_DARK_BG : COLOR_LIGHT_BG;
        int progressColor = isDark ? COLOR_DARK_TEXT : Color.parseColor("#111315");

        rootContainer.setBackgroundColor(bgColor);
        webView.setBackgroundColor(bgColor);
        progressBar.setProgressTintList(ColorStateList.valueOf(progressColor));

        Window window = getWindow();
        if (window == null) return;

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            @SuppressWarnings("deprecation")
            int ignored = 0;
            window.setStatusBarColor(bgColor);
            window.setNavigationBarColor(bgColor);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int lightFlags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(isDark ? 0 : lightFlags, lightFlags);
            }
        } else {
            @SuppressWarnings("deprecation")
            View decor = window.getDecorView();
            @SuppressWarnings("deprecation")
            int flags = decor.getSystemUiVisibility();
            if (isDark) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            } else {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            @SuppressWarnings("deprecation")
            int finalFlags = flags;
            decor.setSystemUiVisibility(finalFlags);
        }
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new BunnyBridge(), "BunnyApp");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme();
                String host = uri.getHost();
                if (("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme))
                        && DASHBOARD_HOST.equalsIgnoreCase(host)) {
                    return false;
                }
                openExternalUri(uri);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                progressBar.setVisibility(View.VISIBLE);
                progressBar.setProgress(15);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progressBar.setVisibility(View.GONE);
                CookieManager.getInstance().flush();
                injectThemeSyncScript();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    progressBar.setVisibility(View.GONE);
                    String desc = error != null && error.getDescription() != null
                            ? error.getDescription().toString()
                            : "Koneksi gagal";
                    offlineDetailText.setText("Server tidak dapat dijangkau (" + desc + ").");
                    offlineOverlay.setVisibility(View.VISIBLE);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress >= 100) {
                    progressBar.setVisibility(View.GONE);
                } else {
                    if (progressBar.getVisibility() != View.VISIBLE) {
                        progressBar.setVisibility(View.VISIBLE);
                    }
                    progressBar.setProgress(Math.max(10, newProgress));
                }
            }

            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (MainActivity.this.filePathCallback != null) {
                    MainActivity.this.filePathCallback.onReceiveValue(null);
                }
                MainActivity.this.filePathCallback = filePathCallback;

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");

                if (fileChooserParams != null) {
                    String[] acceptTypes = fileChooserParams.getAcceptTypes();
                    if (acceptTypes != null && acceptTypes.length > 0) {
                        List<String> validTypes = new ArrayList<>();
                        for (String type : acceptTypes) {
                            if (type != null && !type.trim().isEmpty()) {
                                validTypes.add(type.trim());
                            }
                        }
                        if (validTypes.size() == 1 && validTypes.get(0).contains("/")) {
                            intent.setType(validTypes.get(0));
                        } else if (validTypes.size() > 1) {
                            intent.putExtra(Intent.EXTRA_MIME_TYPES, validTypes.toArray(new String[0]));
                        }
                    }
                    if (fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                }

                try {
                    startActivityForResult(Intent.createChooser(intent, "Pilih file"), FILE_CHOOSER_REQUEST_CODE);
                    return true;
                } catch (ActivityNotFoundException e) {
                    MainActivity.this.filePathCallback = null;
                    Toast.makeText(MainActivity.this, "Tidak ada aplikasi pemilih file", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null) return;
            String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
            if (url.startsWith("blob:") || url.startsWith("data:")) {
                triggerBlobDownload(url, filename, mimeType);
                return;
            }
            enqueueHttpDownload(url, userAgent, filename, mimeType);
        });
    }

    private void injectThemeSyncScript() {
        String js = "(function(){"
                + "if(window.__bunnyThemeBound){return;}"
                + "window.__bunnyThemeBound=true;"
                + "var report=function(){"
                + "  try{"
                + "    var isDark=document.documentElement.classList.contains('dark');"
                + "    if(window.BunnyApp&&window.BunnyApp.onThemeChanged){window.BunnyApp.onThemeChanged(isDark);}"
                + "  }catch(e){}"
                + "};"
                + "report();"
                + "new MutationObserver(report).observe(document.documentElement,{attributes:true,attributeFilter:['class']});"
                + "})();";
        webView.evaluateJavascript(js, null);
    }

    private void enqueueHttpDownload(String url, String userAgent, String filename, String mimeType) {
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            if (!TextUtils.isEmpty(mimeType)) {
                request.setMimeType(mimeType);
            }
            String cookies = CookieManager.getInstance().getCookie(url);
            if (!TextUtils.isEmpty(cookies)) {
                request.addRequestHeader("Cookie", cookies);
            }
            if (!TextUtils.isEmpty(userAgent)) {
                request.addRequestHeader("User-Agent", userAgent);
            }
            request.setTitle(filename);
            request.setDescription("bunnyjellycat");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, sanitizeFilename(filename));

            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            if (dm != null) {
                dm.enqueue(request);
                Toast.makeText(this, "Mengunduh " + filename, Toast.LENGTH_SHORT).show();
            }
        } catch (Exception e) {
            openExternalUri(Uri.parse(url));
        }
    }

    private void triggerBlobDownload(String blobUrl, String filename, String mimeType) {
        String safeUrl = blobUrl.replace("\\", "\\\\").replace("'", "\\'");
        String safeName = sanitizeFilename(filename).replace("\\", "\\\\").replace("'", "\\'");
        String safeMime = (mimeType == null ? "application/octet-stream" : mimeType).replace("'", "");

        String js = "(function(){"
                + "fetch('" + safeUrl + "')"
                + ".then(function(r){return r.blob();})"
                + ".then(function(b){"
                + "  var reader=new FileReader();"
                + "  reader.onloadend=function(){"
                + "    var res=String(reader.result||'');"
                + "    var idx=res.indexOf(',');"
                + "    var b64=idx>=0?res.slice(idx+1):res;"
                + "    if(window.BunnyApp&&window.BunnyApp.saveBase64File){"
                + "      window.BunnyApp.saveBase64File('" + safeName + "','" + safeMime + "',b64);"
                + "    }"
                + "  };"
                + "  reader.readAsDataURL(b);"
                + "}).catch(function(){});"
                + "})();";
        webView.evaluateJavascript(js, null);
    }

    private String sanitizeFilename(String raw) {
        String name = TextUtils.isEmpty(raw) ? "bunnyjellycat-download.bin" : raw.trim();
        name = name.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (name.startsWith(".")) {
            name = "file" + name;
        }
        if (name.length() > 120) {
            name = name.substring(0, 120);
        }
        return name;
    }

    private void openExternalUri(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, "Tidak ada aplikasi untuk membuka tautan ini", Toast.LENGTH_SHORT).show();
        }
    }

    private void registerBackHandler() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback = this::handleBackNavigation;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    backInvokedCallback
            );
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBackNavigation();
    }

    private void handleBackNavigation() {
        if (offlineOverlay.getVisibility() == View.VISIBLE) {
            finish();
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBackPressMs < 2000L) {
            finish();
        } else {
            lastBackPressMs = now;
            Toast.makeText(this, "Tekan sekali lagi untuk keluar", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST_CODE || filePathCallback == null) {
            return;
        }

        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clipData = data.getClipData();
            if (clipData != null && clipData.getItemCount() > 0) {
                results = new Uri[clipData.getItemCount()];
                for (int i = 0; i < clipData.getItemCount(); i++) {
                    results[i] = clipData.getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }

        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
        applySystemBarTheme(isCurrentThemeDark);
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backInvokedCallback);
        }
        if (webView != null) {
            webView.removeJavascriptInterface("BunnyApp");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
    }

    private final class BunnyBridge {
        @JavascriptInterface
        public void onThemeChanged(final boolean isDark) {
            runOnUiThread(() -> applySystemBarTheme(isDark));
        }

        @JavascriptInterface
        public void saveBase64File(final String rawFilename, final String rawMime, final String base64Data) {
            if (TextUtils.isEmpty(base64Data)) return;
            final String filename = sanitizeFilename(rawFilename);
            final String mime = TextUtils.isEmpty(rawMime) ? "application/octet-stream" : rawMime;

            new Thread(() -> {
                try {
                    byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                        values.put(MediaStore.Downloads.MIME_TYPE, mime);
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (uri != null) {
                            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                                if (out != null) {
                                    out.write(bytes);
                                    out.flush();
                                }
                            }
                        }
                    } else {
                        File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                        if (!downloads.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            downloads.mkdirs();
                        }
                        File outFile = new File(downloads, filename);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            fos.write(bytes);
                            fos.flush();
                        }
                    }
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            String.format(Locale.US, "Tersimpan di Downloads: %s", filename),
                            Toast.LENGTH_SHORT
                    ).show());
                } catch (Exception e) {
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "Gagal menyimpan file",
                            Toast.LENGTH_SHORT
                    ).show());
                }
            }).start();
        }
    }
}
