package io.github.steper158x.kanso;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.function.Consumer;

/**
 * Kanso's media session (from Rust, `ext/kanso-native/src/media/android.rs`):
 * what plays, on the lock screen and in a media notification, kept by
 * {@link MediaService} so the music goes on in the background; the user's
 * commands there and from headset buttons go to the listener as strings.
 */
public final class KansoMedia {
    static final String CHANNEL = "kanso-playback";
    static final int NOTIFICATION = 1;
    static final String EXTRA_COMMAND = "kanso.command";

    private static Context context;
    private static Consumer<String> listener;
    private static MediaSession session;
    private static Notification current;
    private static boolean playing;
    private static String coverUrl;
    private static Bitmap cover;
    private static final Handler main = new Handler(Looper.getMainLooper());

    private KansoMedia() {}

    /** Sets the session up; true once it is. Any thread. */
    public static boolean start(Context ctx, Consumer<String> onCommand) {
        context = ctx.getApplicationContext() != null ? ctx.getApplicationContext() : ctx;
        listener = onCommand;
        main.post(KansoMedia::setUp);
        return true;
    }

    private static void setUp() {
        if (session != null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Playback", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        session = new MediaSession(context, "Kanso");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { send("play"); }
            @Override public void onPause() { send("pause"); }
            @Override public void onSkipToNext() { send("next"); }
            @Override public void onSkipToPrevious() { send("previous"); }
            @Override public void onStop() { send("stop"); }
            @Override public void onSeekTo(long pos) { send("seek:" + pos); }
            @Override public void onFastForward() { send("seekBy:10000"); }
            @Override public void onRewind() { send("seekBy:-10000"); }
        }, main);
    }

    static void send(String command) {
        Consumer<String> to = listener;
        if (to != null) to.accept(command);
    }

    /** Shows what plays. Any thread. */
    public static void show(String title, String artist, String album, String coverSrc,
                            long durationMs, long positionMs, boolean isPlaying) {
        main.post(() -> {
            setUp();
            MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, album);
            if (durationMs > 0) meta.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            boolean sameCover = coverSrc != null && coverSrc.equals(coverUrl);
            if (sameCover && cover != null) meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover);
            session.setMetadata(meta.build());
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                | PlaybackState.ACTION_STOP | PlaybackState.ACTION_SEEK_TO;
            session.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                    Math.max(0, positionMs), isPlaying ? 1f : 0f)
                .build());
            session.setActive(true);
            playing = isPlaying;
            current = notification(title, artist, isPlaying);
            post();
            if (!sameCover) {
                coverUrl = coverSrc;
                cover = null;
                if (coverSrc != null) loadCover(coverSrc, title, artist, album, durationMs);
            }
        });
    }

    private static void loadCover(String src, String title, String artist, String album, long durationMs) {
        new Thread(() -> {
            Bitmap bitmap = null;
            try {
                InputStream in;
                if (src.startsWith("file:")) {
                    in = new java.io.FileInputStream(new java.io.File(java.net.URI.create(src)));
                } else {
                    HttpURLConnection connection = (HttpURLConnection) new URL(src).openConnection();
                    connection.setConnectTimeout(10000);
                    connection.setReadTimeout(15000);
                    in = connection.getInputStream();
                }
                try (InputStream stream = in) {
                    bitmap = BitmapFactory.decodeStream(stream);
                }
            } catch (Exception ignored) {
            }
            Bitmap loaded = bitmap;
            main.post(() -> {
                if (loaded == null || session == null || !src.equals(coverUrl)) return;
                cover = loaded;
                MediaMetadata.Builder meta = new MediaMetadata.Builder(session.getController().getMetadata());
                meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, loaded);
                session.setMetadata(meta.build());
                current = notification(title, artist, playing);
                post();
            });
        }, "kanso-cover").start();
    }

    private static PendingIntent action(String command, int code) {
        Intent intent = new Intent(context, MediaService.class).putExtra(EXTRA_COMMAND, command);
        return PendingIntent.getService(context, code, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @SuppressWarnings("deprecation")
    private static Notification notification(String title, String artist, boolean isPlaying) {
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(context, CHANNEL)
            : new Notification.Builder(context);
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch != null) {
            builder.setContentIntent(PendingIntent.getActivity(context, 0, launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        builder
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(artist)
            .setLargeIcon(cover)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(isPlaying)
            .setShowWhen(false)
            .setDeleteIntent(action("stop", 5))
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "Previous", action("previous", 1)).build())
            .addAction(isPlaying
                ? new Notification.Action.Builder(android.R.drawable.ic_media_pause, "Pause", action("pause", 2)).build()
                : new Notification.Action.Builder(android.R.drawable.ic_media_play, "Play", action("play", 3)).build())
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "Next", action("next", 4)).build())
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));
        return builder.build();
    }

    /** Shows the notification: through the foreground service while playing. */
    private static void post() {
        if (current == null) return;
        if (playing) {
            Intent intent = new Intent(context, MediaService.class);
            try {
                if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent);
                else context.startService(intent);
            } catch (Exception e) {
                // Not allowed from the background (Android 12+): a plain notification.
                context.getSystemService(NotificationManager.class).notify(NOTIFICATION, current);
            }
        } else {
            MediaService.background();
            context.getSystemService(NotificationManager.class).notify(NOTIFICATION, current);
        }
    }

    static Notification currentNotification() {
        return current;
    }

    /** Takes it all away: nothing plays. Any thread. */
    public static void clear() {
        main.post(() -> {
            playing = false;
            current = null;
            MediaService.end();
            if (context != null) context.getSystemService(NotificationManager.class).cancel(NOTIFICATION);
            if (session != null) {
                session.setActive(false);
                session.setPlaybackState(new PlaybackState.Builder()
                    .setState(PlaybackState.STATE_STOPPED, 0, 0f).build());
            }
        });
    }
}
