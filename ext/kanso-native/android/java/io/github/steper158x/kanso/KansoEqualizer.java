package io.github.steper158x.kanso;

import android.content.Context;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.audiofx.Equalizer;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.util.SparseArray;
import android.view.View;
import android.view.ViewParent;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;

/**
 * The device's equalizer on the audio session of each player (from Rust,
 * {@code ext/kanso-native/src/equalizer/android.rs}). Every method runs on the UI thread, as nsh's players do.
 *
 * <p>nsh keeps its {@link MediaPlayer}s to itself, so they are read from its {@code Audio} class (NshView.mounter,
 * Mounter.audio, Audio.players, Player.mp). If an nsh release moves them, {@link #info} answers null and the app
 * shows no equalizer. While the equalizer is off nothing is attached.
 */
public final class KansoEqualizer {
    private static final String TAG = "kanso";
    private static final String NSH = "com.longbridge.nsh.";
    /** A player that starts makes its MediaPlayer a moment later: look every 10 ms for a second. */
    private static final long RETRY_MS = 10;
    private static final int RETRIES = 100;

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static final Map<MediaPlayer, Equalizer> attached = new IdentityHashMap<>();
    private static Object mounter;
    private static Field audioField;
    private static Field playersField;
    private static Field playerField;
    private static boolean enabled;
    private static short[] levels = new short[0];
    private static int retries;

    private KansoEqualizer() {}

    /** The equalizer's lowest and highest gain in dB, then its bands' centers in Hz; null without one. */
    public static float[] info(View view) {
        try {
            if (!find(view)) return null;
            AudioManager audio = (AudioManager) view.getContext().getSystemService(Context.AUDIO_SERVICE);
            Equalizer equalizer = new Equalizer(0, audio.generateAudioSessionId());
            try {
                short[] range = equalizer.getBandLevelRange();
                int bands = equalizer.getNumberOfBands();
                if (bands <= 0 || range[0] >= 0 || range[1] <= 0) return null;
                float[] info = new float[2 + bands];
                info[0] = range[0] / 100f;
                info[1] = range[1] / 100f;
                for (short i = 0; i < bands; i++) info[2 + i] = equalizer.getCenterFreq(i) / 1000f;
                return info;
            } finally {
                equalizer.release();
            }
        } catch (ReflectiveOperationException | RuntimeException e) {
            Log.w(TAG, "equalizer unavailable: " + e);
            return null;
        }
    }

    /** Sets each band's gain in dB; {@code on} false takes the equalizer away. */
    public static void set(View view, boolean on, float[] gains) {
        enabled = on;
        levels = new short[gains.length];
        for (int i = 0; i < gains.length; i++) levels[i] = (short) Math.round(gains[i] * 100);
        if (on) {
            for (Equalizer equalizer : attached.values()) apply(equalizer);
            attach(view);
            return;
        }
        for (Equalizer equalizer : attached.values()) release(equalizer);
        attached.clear();
    }

    /** A player starts: its equalizer is attached before it is heard. */
    public static void attach(View view) {
        if (!enabled) return;
        try {
            if (view != null) find(view);
        } catch (ReflectiveOperationException e) {
            Log.w(TAG, "equalizer unavailable: " + e);
        }
        main.removeCallbacks(scan);
        retries = RETRIES;
        scan.run();
    }

    private static final Runnable scan = new Runnable() {
        @Override
        public void run() {
            if (enabled && !scanPlayers() && retries-- > 0) main.postDelayed(this, RETRY_MS);
        }
    };

    /** Finds nsh's mounter from one of its views; false when nsh keeps its players elsewhere. */
    private static boolean find(View view) throws ReflectiveOperationException {
        for (Object at = view; at != null; at = at instanceof View ? ((View) at).getParent() : ((ViewParent) at).getParent()) {
            if (!at.getClass().getName().equals(NSH + "NshView")) continue;
            Field field = field(at.getClass(), "mounter");
            Object found = field.get(at);
            if (found == null) return false;
            if (playerField == null) {
                ClassLoader loader = at.getClass().getClassLoader();
                audioField = field(found.getClass(), "audio");
                playersField = field(Class.forName(NSH + "Audio", false, loader), "players");
                playerField = field(Class.forName(NSH + "Audio$Player", false, loader), "mp");
            }
            mounter = found;
            return true;
        }
        return false;
    }

    private static Field field(Class<?> owner, String name) throws NoSuchFieldException {
        Field field = owner.getDeclaredField(name);
        field.setAccessible(true);
        return field;
    }

    /** Attaches to the players there are and lets go of those that went; true when none is still to come. */
    private static boolean scanPlayers() {
        Set<MediaPlayer> live = new HashSet<>();
        boolean complete;
        try {
            Object audio = mounter == null ? null : audioField.get(mounter);
            SparseArray<?> players = audio == null ? null : (SparseArray<?>) playersField.get(audio);
            complete = players != null && players.size() > 0;
            for (int i = 0; players != null && i < players.size(); i++) {
                MediaPlayer player = (MediaPlayer) playerField.get(players.valueAt(i));
                if (player == null) complete = false;
                else live.add(player);
            }
        } catch (ReflectiveOperationException | RuntimeException e) {
            Log.w(TAG, "equalizer lost the player: " + e);
            return true;
        }
        for (Iterator<Map.Entry<MediaPlayer, Equalizer>> it = attached.entrySet().iterator(); it.hasNext(); ) {
            Map.Entry<MediaPlayer, Equalizer> entry = it.next();
            if (live.contains(entry.getKey())) continue;
            release(entry.getValue());
            it.remove();
        }
        for (MediaPlayer player : new ArrayList<>(live)) {
            if (attached.containsKey(player)) continue;
            try {
                Equalizer equalizer = new Equalizer(0, player.getAudioSessionId());
                attached.put(player, equalizer);
                apply(equalizer);
                equalizer.setEnabled(true);
            } catch (RuntimeException e) {
                Log.w(TAG, "a song plays without the equalizer: " + e);
            }
        }
        return complete;
    }

    private static void apply(Equalizer equalizer) {
        try {
            short bands = equalizer.getNumberOfBands();
            for (short i = 0; i < bands && i < levels.length; i++) {
                if (equalizer.getBandLevel(i) != levels[i]) equalizer.setBandLevel(i, levels[i]);
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "the equalizer did not take its levels: " + e);
        }
    }

    private static void release(Equalizer equalizer) {
        try {
            equalizer.setEnabled(false);
        } catch (RuntimeException e) {
            // Its player is gone already.
        }
        equalizer.release();
    }
}
