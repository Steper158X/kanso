package io.github.steper158x.kanso;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * Keeps Kanso running while music plays in the background: a foreground
 * service of the media playback type, showing {@link KansoMedia}'s
 * notification. Its notification's buttons come back here as commands.
 */
public final class MediaService extends Service {
    private static MediaService running;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String command = intent != null ? intent.getStringExtra(KansoMedia.EXTRA_COMMAND) : null;
        if (command != null) {
            KansoMedia.send(command);
            if (running == null) stopSelf(startId);
            return START_NOT_STICKY;
        }
        Notification notification = KansoMedia.currentNotification();
        if (notification == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(KansoMedia.NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(KansoMedia.NOTIFICATION, notification);
        }
        running = this;
        return START_NOT_STICKY;
    }

    /** Paused: no longer in the foreground, the notification stays (and can be swiped away). */
    @SuppressWarnings("deprecation")
    static void background() {
        MediaService service = running;
        if (service == null) return;
        if (Build.VERSION.SDK_INT >= 24) service.stopForeground(STOP_FOREGROUND_DETACH);
        else service.stopForeground(false);
    }

    static void end() {
        MediaService service = running;
        running = null;
        if (service != null) service.stopSelf();
    }

    @Override
    public void onDestroy() {
        if (running == this) running = null;
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // The app was swiped away: the music stops with it.
        end();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
