package com.localai.gemma_chat.service;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Lightweight notification listener keeping the last 15 notifications in memory
 * so PC Orion / WhatsApp Bot can read unread phone notifications, OTPs, and UPI alerts on demand.
 */
public class OrionNotificationService extends NotificationListenerService {
    public static volatile boolean isListenerActive = false;
    private static final int MAX_ITEMS = 15;
    private static final LinkedList<String> recentNotifications = new LinkedList<>();
    private static volatile String latestOtp = "";
    private static volatile String latestOtpContext = "";
    private static final Pattern OTP_PATTERN = Pattern.compile("\\b(\\d{4,8})\\b");

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        isListenerActive = true;
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        isListenerActive = false;
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || sbn.isOngoing()) return;
        String pkg = sbn.getPackageName();
        if ("com.localai.gemma_chat".equals(pkg) || "android".equals(pkg)) return;

        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        Bundle extras = n.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        String title = titleCs != null ? titleCs.toString().trim() : "";
        String text = textCs != null ? textCs.toString().trim() : "";
        if (title.isEmpty() && text.isEmpty()) return;

        String time = new SimpleDateFormat("hh:mm a", Locale.getDefault()).format(new Date(sbn.getPostTime()));
        String appShort = pkg.contains(".") ? pkg.substring(pkg.lastIndexOf('.') + 1) : pkg;
        String entry = "[" + time + " | " + appShort + "] " + title + (text.isEmpty() ? "" : ": " + text);

        synchronized (recentNotifications) {
            recentNotifications.addFirst(entry);
            while (recentNotifications.size() > MAX_ITEMS) {
                recentNotifications.removeLast();
            }
        }

        // #5 OTP Auto-Detection
        String combinedLower = (title + " " + text).toLowerCase();
        if (combinedLower.contains("otp") || combinedLower.contains("verification") || combinedLower.contains("one time password") || combinedLower.contains("login code")) {
            Matcher m = OTP_PATTERN.matcher(title + " " + text);
            if (m.find()) {
                latestOtp = m.group(1);
                latestOtpContext = entry;
            }
        }
    }

    public static String getLatestOtpInfo() {
        if (latestOtp == null || latestOtp.isEmpty()) {
            return "";
        }
        return latestOtp + "|" + latestOtpContext;
    }

    public static List<String> getRecentNotifications() {
        synchronized (recentNotifications) {
            return new ArrayList<>(recentNotifications);
        }
    }
}

