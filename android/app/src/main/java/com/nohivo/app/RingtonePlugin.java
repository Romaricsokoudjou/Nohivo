package com.nohivo.app;

import android.app.Activity;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Settings › Sonnerie in the NOHIVO Android applications: opens Android's own list of ringtones
 * (calls and order alerts) or notification sounds (messages), and plays the chosen sound while NOHIVO is open.
 */
@CapacitorPlugin(name = "NohivoRingtone")
public class RingtonePlugin extends Plugin {
    // Two slots, so that a message sound never cuts a ringing call or order alert.
    private Ringtone current;
    private Ringtone once;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable replay;

    @PluginMethod
    public void pick(PluginCall call) {
        boolean notification = "notification".equals(call.getString("type", "ringtone"));
        Intent intent = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, notification ? RingtoneManager.TYPE_NOTIFICATION : RingtoneManager.TYPE_RINGTONE);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, notification ? "Son des messages NOHIVO" : "Sonnerie NOHIVO");
        String existing = call.getString("current");
        if (existing != null) intent.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, Uri.parse(existing));
        startActivityForResult(call, intent, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject out = new JSObject();
        Intent data = result.getData();
        Uri uri = null;
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            if (Build.VERSION.SDK_INT >= 33) {
                uri = data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, Uri.class);
            } else {
                @SuppressWarnings("deprecation")
                Uri legacy = data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
                uri = legacy;
            }
        }
        if (uri == null) {
            out.put("cancelled", true);
            call.resolve(out);
            return;
        }
        String title = "";
        try {
            Ringtone r = RingtoneManager.getRingtone(getContext(), uri);
            if (r != null) title = r.getTitle(getContext());
        } catch (Exception ignored) {
            // The title is only shown in Settings.
        }
        out.put("uri", uri.toString());
        out.put("title", title);
        call.resolve(out);
    }

    @PluginMethod
    public void play(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null) {
            call.reject("uri_missing");
            return;
        }
        boolean loop = Boolean.TRUE.equals(call.getBoolean("loop", false));
        if (loop) stopCurrent(); else stopOnce();
        Ringtone r = RingtoneManager.getRingtone(getContext(), Uri.parse(uri));
        if (r == null) {
            call.reject("sound_unavailable");
            return;
        }
        r.setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(loop ? AudioAttributes.USAGE_NOTIFICATION_RINGTONE : AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build());
        if (loop && Build.VERSION.SDK_INT >= 28) r.setLooping(true);
        if (loop) current = r; else once = r;
        r.play();
        if (loop && Build.VERSION.SDK_INT < 28) {
            // Older Android: start the sound again whenever it ends.
            replay = new Runnable() {
                @Override
                public void run() {
                    if (current == null) return;
                    if (!current.isPlaying()) current.play();
                    handler.postDelayed(this, 1000);
                }
            };
            handler.postDelayed(replay, 1000);
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (Boolean.TRUE.equals(call.getBoolean("loop", true))) stopCurrent(); else stopOnce();
        call.resolve();
    }

    private void stopOnce() {
        if (once != null) {
            try {
                once.stop();
            } catch (Exception ignored) {
                // Already stopped.
            }
        }
        once = null;
    }

    private void stopCurrent() {
        if (replay != null) handler.removeCallbacks(replay);
        replay = null;
        if (current != null) {
            try {
                current.stop();
            } catch (Exception ignored) {
                // Already stopped.
            }
        }
        current = null;
    }

    @Override
    protected void handleOnDestroy() {
        stopCurrent();
        stopOnce();
    }
}
