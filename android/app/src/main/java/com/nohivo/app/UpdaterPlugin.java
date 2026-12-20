package com.nohivo.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Updates the NOHIVO Android application by itself: downloads the new APK from the NOHIVO release on GitHub,
 * checks that it is this same application in a newer version, then opens Android's installer, where the
 * person taps "Update" once (Android asks for that tap for every application installed outside the Play Store).
 * Android itself refuses an APK that is not signed with the same key as the installed application.
 */
@CapacitorPlugin(name = "NohivoUpdater")
public class UpdaterPlugin extends Plugin {
    private static final String PREFIX = "https://github.com/Romaricsokoudjou/Nohivo/releases/download/android/";
    private static final long MAX_BYTES = 200L * 1024 * 1024;
    private volatile boolean busy;

    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url");
        if (!allowed(url)) {
            call.reject("bad_url");
            return;
        }
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            // First update only: Android asks once to allow this application to install its updates.
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            startActivityForResult(call, intent, "permissionDone");
            return;
        }
        download(call, url);
    }

    @ActivityCallback
    private void permissionDone(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            call.reject("install_not_allowed");
            return;
        }
        download(call, call.getString("url"));
    }

    private static boolean allowed(String url) {
        if (url == null || !url.startsWith(PREFIX)) return false;
        String name = url.substring(PREFIX.length());
        return name.matches("nohivo(-[a-z]+)?\\.apk");
    }

    private void download(PluginCall call, String url) {
        if (busy) {
            call.reject("busy");
            return;
        }
        busy = true;
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("no_space");
                File out = new File(dir, "nohivo-update.apk");
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                if (conn.getResponseCode() != 200) throw new Exception("download_failed");
                if (!"https".equals(conn.getURL().getProtocol())) throw new Exception("download_failed");
                long total = conn.getContentLengthLong();
                long done = 0;
                int lastPercent = -1;
                try (InputStream in = conn.getInputStream(); OutputStream os = new FileOutputStream(out)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        done += n;
                        if (done > MAX_BYTES) throw new Exception("download_failed");
                        if (total > 0) {
                            int percent = (int) (done * 100 / total);
                            if (percent != lastPercent) {
                                lastPercent = percent;
                                JSObject p = new JSObject();
                                p.put("percent", percent);
                                notifyListeners("progress", p);
                            }
                        }
                    }
                }
                checkArchive(out);
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve();
            } catch (Exception e) {
                String code = e.getMessage();
                call.reject(code != null && code.matches("[a-z_]+") ? code : "download_failed");
            } finally {
                if (conn != null) conn.disconnect();
                busy = false;
            }
        }).start();
    }

    /** The file must be this same application, in a newer version than the one installed. */
    private void checkArchive(File apk) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), 0);
        if (archive == null || !getContext().getPackageName().equals(archive.packageName)) throw new Exception("wrong_file");
        PackageInfo installed = pm.getPackageInfo(getContext().getPackageName(), 0);
        long newVersion = Build.VERSION.SDK_INT >= 28 ? archive.getLongVersionCode() : versionCode(archive);
        long oldVersion = Build.VERSION.SDK_INT >= 28 ? installed.getLongVersionCode() : versionCode(installed);
        if (newVersion <= oldVersion) throw new Exception("already_up_to_date");
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo info) {
        return info.versionCode;
    }
}
