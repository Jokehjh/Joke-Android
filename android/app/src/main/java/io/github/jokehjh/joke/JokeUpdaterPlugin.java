package io.github.jokehjh.joke;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

/**
 * 应用内更新用的原生下载与安装。
 *
 * 为什么不用 cordova-plugin-apkupdater 的 install()：它在 Android 7+ 上走的是
 * {@code Intent.ACTION_INSTALL_PACKAGE}，这个 action 从 Android 10 起就被标记为废弃，
 * 在 Android 15 / 16 上系统不再处理，startActivity 既不报错也不弹安装器——表现就是
 * 进度到 100% 之后什么都不发生。这里改走 {@code ACTION_VIEW + FileProvider}，
 * 并在交给系统之前自己校验包名、versionCode 与文件完整性，出错时把原因回给前端。
 */
@CapacitorPlugin(name = "JokeUpdater")
public class JokeUpdaterPlugin extends Plugin {

    private static final String DIR_NAME = "updates";
    private static final int CONNECT_TIMEOUT_MS = 20_000;
    private static final int READ_TIMEOUT_MS = 60_000;

    private volatile boolean cancelled = false;
    private volatile HttpURLConnection activeConnection = null;

    private File updateDir() {
        File dir = new File(getContext().getCacheDir(), DIR_NAME);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private String safeName(String name) {
        String value = name == null ? "" : name.trim();
        if (value.isEmpty()) value = "joke-update.apk";
        value = value.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!value.toLowerCase(Locale.ROOT).endsWith(".apk")) value = value + ".apk";
        return value;
    }

    private HttpURLConnection open(String url) throws Exception {
        String current = url;
        for (int hop = 0; hop < 6; hop++) {
            HttpURLConnection connection = (HttpURLConnection) new URL(current).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestProperty("Accept", "application/octet-stream");
            connection.setRequestProperty("User-Agent", "Joke-Android-Updater");
            connection.connect();
            int code = connection.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null) throw new IllegalStateException("redirect without location");
                current = location.startsWith("http") ? location : new URL(new URL(current), location).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                connection.disconnect();
                throw new IllegalStateException("http " + code);
            }
            return connection;
        }
        throw new IllegalStateException("too many redirects");
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String fileName = safeName(call.getString("fileName"));
        if (url == null || url.isEmpty()) {
            call.reject("missing url");
            return;
        }
        cancelled = false;
        new Thread(() -> {
            File target = new File(updateDir(), fileName);
            File temp = new File(target.getPath() + ".part");
            try {
                HttpURLConnection connection = open(url);
                activeConnection = connection;
                long total = -1;
                String length = connection.getHeaderField("Content-Length");
                if (length != null) {
                    try {
                        total = Long.parseLong(length.trim());
                    } catch (NumberFormatException ignored) {
                        total = -1;
                    }
                }

                long written = 0;
                long lastEmitAt = 0L;
                try (InputStream in = connection.getInputStream();
                     FileOutputStream out = new FileOutputStream(temp, false)) {
                    byte[] buffer = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (cancelled) throw new IllegalStateException("cancelled");
                        out.write(buffer, 0, read);
                        written += read;
                        long now = System.currentTimeMillis();
                        if (now - lastEmitAt > 80) {
                            lastEmitAt = now;
                            double progress = total > 0 ? Math.min(0.999, (double) written / total) : 0.0;
                            emitProgress(progress, written, total);
                        }
                    }
                    out.flush();
                } finally {
                    connection.disconnect();
                    activeConnection = null;
                }

                if (cancelled) throw new IllegalStateException("cancelled");
                if (total > 0 && written != total) {
                    throw new IllegalStateException("incomplete download " + written + "/" + total);
                }
                if (written < 1024 * 1024) {
                    throw new IllegalStateException("file too small " + written);
                }

                // 换名之前先确认这确实是本应用的安装包，避免把错误页/半截包交给安装器。
                PackageInfo info = archiveInfo(temp);
                if (info == null) throw new IllegalStateException("not an apk");
                if (!info.packageName.equals(getContext().getPackageName())) {
                    throw new IllegalStateException("package mismatch " + info.packageName);
                }

                //noinspection ResultOfMethodCallIgnored
                if (target.exists()) //noinspection ResultOfMethodCallIgnored
                    target.delete();
                if (!temp.renameTo(target)) throw new IllegalStateException("rename failed");

                emitProgress(1.0, written, written);
                JSObject result = new JSObject();
                result.put("path", target.getAbsolutePath());
                result.put("size", written);
                result.put("versionCode", info.getLongVersionCode());
                result.put("versionName", info.versionName == null ? "" : info.versionName);
                call.resolve(result);
            } catch (Exception error) {
                //noinspection ResultOfMethodCallIgnored
                if (temp.exists()) //noinspection ResultOfMethodCallIgnored
                    temp.delete();
                call.reject(error.getMessage() == null ? error.toString() : error.getMessage());
            }
        }, "joke-updater-download").start();
    }

    private PackageInfo archiveInfo(File file) {
        try {
            PackageManager manager = getContext().getPackageManager();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                return manager.getPackageArchiveInfo(file.getAbsolutePath(), PackageManager.PackageInfoFlags.of(0));
            }
            //noinspection deprecation
            return manager.getPackageArchiveInfo(file.getAbsolutePath(), 0);
        } catch (Exception ignored) {
            return null;
        }
    }

    private void emitProgress(double progress, long written, long total) {
        JSObject payload = new JSObject();
        payload.put("progress", progress);
        payload.put("written", written);
        payload.put("total", total);
        notifyListeners("downloadProgress", payload);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        cancelled = true;
        HttpURLConnection connection = activeConnection;
        if (connection != null) {
            try {
                connection.disconnect();
            } catch (Exception ignored) {
                // 断开失败无所谓，下载线程会自己收尾。
            }
        }
        call.resolve();
    }

    /** 缓存里已经下好的安装包：前端重启后可以接着装，不必重下。 */
    @PluginMethod
    public void downloaded(PluginCall call) {
        JSObject result = new JSObject();
        File dir = updateDir();
        File[] files = dir.listFiles();
        if (files != null) {
            for (File file : files) {
                if (!file.getName().toLowerCase(Locale.ROOT).endsWith(".apk")) continue;
                PackageInfo info = archiveInfo(file);
                if (info == null || !info.packageName.equals(getContext().getPackageName())) continue;
                result.put("path", file.getAbsolutePath());
                result.put("size", file.length());
                result.put("versionCode", info.getLongVersionCode());
                result.put("versionName", info.versionName == null ? "" : info.versionName);
                call.resolve(result);
                return;
            }
        }
        JSObject empty = new JSObject();
        empty.put("path", "");
        call.resolve(empty);
    }

    /** Android 8 起安装未知应用是独立开关，先问系统，别等安装器静默失败。 */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject result = new JSObject();
        boolean granted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            granted = getContext().getPackageManager().canRequestPackageInstalls();
        }
        result.put("granted", granted);
        call.resolve(result);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? error.toString() : error.getMessage());
        }
    }

    /** 交给系统安装器：ACTION_VIEW + FileProvider，Android 10–16 都走这条。 */
    @PluginMethod
    public void install(PluginCall call) {
        try {
            String path = call.getString("path");
            if (path == null || path.isEmpty()) {
                // 没给路径就从缓存里找上一次下好的包。
                File dir = updateDir();
                File[] files = dir.listFiles();
                if (files != null) {
                    for (File file : files) {
                        if (file.getName().toLowerCase(Locale.ROOT).endsWith(".apk")) {
                            path = file.getAbsolutePath();
                            break;
                        }
                    }
                }
            }
            if (path == null || path.isEmpty()) {
                call.reject("no downloaded apk");
                return;
            }
            File apk = new File(path);
            if (!apk.exists() || apk.length() < 1024 * 1024) {
                call.reject("apk missing");
                return;
            }
            PackageInfo info = archiveInfo(apk);
            if (info == null || !info.packageName.equals(getContext().getPackageName())) {
                call.reject("apk invalid");
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !getContext().getPackageManager().canRequestPackageInstalls()) {
                call.reject("permission");
                return;
            }

            Context context = getContext();
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? error.toString() : error.getMessage());
        }
    }
}