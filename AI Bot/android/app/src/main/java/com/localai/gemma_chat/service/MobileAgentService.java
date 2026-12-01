package com.localai.gemma_chat.service;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;

import com.localai.gemma_chat.MainActivity;
import com.localai.gemma_chat.dispatch.CommandDispatcher;
import com.localai.gemma_chat.network.BluetoothRfcommServer;
import com.localai.gemma_chat.network.WifiSocketServer;

public class MobileAgentService extends Service {
    public static final String CHANNEL_ID = "orion_mobile_agent_channel";
    public static final int NOTIFICATION_ID = 2047;
    public static volatile boolean isServiceRunning = false;
    private static volatile MobileAgentService instance = null;

    public interface LogListener {
        void onLog(String msg);
    }
    public static LogListener logListener = null;

    public static void log(String msg) {
        if (logListener != null) logListener.onLog(msg);
    }

    private CommandDispatcher dispatcher;
    private BluetoothRfcommServer btServer;
    private WifiSocketServer wifiServer;

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        dispatcher = new CommandDispatcher(this);

        createNotificationChannel();
        Notification notification = buildForegroundNotification();
        try {
            startForeground(NOTIFICATION_ID, notification);
        } catch (SecurityException se) {
            log("[Service] Foreground mode deferred until permissions granted: " + se.getMessage());
        }

        // Start Bluetooth server
        btServer = new BluetoothRfcommServer(dispatcher, MobileAgentService::log);
        btServer.start();

        // Start Wi-Fi server
        wifiServer = new WifiSocketServer(8888, dispatcher, MobileAgentService::log);
        wifiServer.start();

        isServiceRunning = true;
        log("[Service] Orion Mobile Agent background service initialized.");
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Orion Mobile Agent",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Keeps Orion Mobile Agent connected to PC over Bluetooth");
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    private Notification buildForegroundNotification() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(
                this, 0, launchIntent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
        }

        builder.setContentTitle("Orion Mobile Agent")
                .setContentText("Listening for PC Bluetooth & Wi-Fi commands")
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentIntent(pi)
                .setOngoing(true);

        return builder.build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        try {
            Intent restartIntent = new Intent(getApplicationContext(), MobileAgentService.class);
            PendingIntent pi = PendingIntent.getService(
                    getApplicationContext(),
                    1047,
                    restartIntent,
                    PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE
            );
            android.app.AlarmManager am = (android.app.AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                am.set(android.app.AlarmManager.ELAPSED_REALTIME_WAKEUP,
                        android.os.SystemClock.elapsedRealtime() + 600L, pi);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (btServer != null) btServer.stop();
        if (wifiServer != null) wifiServer.stop();
        if (instance == this) instance = null;
        isServiceRunning = false;
        log("[Service] Orion Mobile Agent background service stopped.");
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    public static void restartBluetoothIfNeeded() {
        MobileAgentService svc = instance;
        if (svc == null) return;
        try {
            if (svc.btServer != null) {
                svc.btServer.stop();
            }
            svc.btServer = new BluetoothRfcommServer(svc.dispatcher, MobileAgentService::log);
            svc.btServer.start();
            log("[Bluetooth] Server restarted after permission update.");
        } catch (Exception e) {
            log("[Bluetooth] Restart failed: " + e.getMessage());
        }
    }
}
