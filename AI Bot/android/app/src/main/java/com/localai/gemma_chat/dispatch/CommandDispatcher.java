package com.localai.gemma_chat.dispatch;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.hardware.camera2.CameraManager;
import android.location.Location;
import android.location.LocationManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.telephony.SmsManager;
import android.util.Base64;
import android.util.Log;
import android.view.KeyEvent;
import com.localai.gemma_chat.OrionEngineBridge;
import com.localai.gemma_chat.service.OrionAccessibilityService;
import com.localai.gemma_chat.service.OrionNotificationService;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

import java.util.List;

public class CommandDispatcher {
    private static final String TAG = "CommandDispatcher";
    private final Context context;

    public CommandDispatcher(Context context) {
        this.context = context;
    }

    public String processCommandJson(String jsonStr) {
        try {
            JSONObject root = new JSONObject(jsonStr);
            String action = root.optString("action", "unknown");
            String target = root.optString("target", "");
            String phone = root.optString("phone", "");
            String callType = root.optString("call_type", "voice");
            String appName = root.optString("app_name", "");
            String message = root.optString("message", "");
            String cmdId = root.optString("id", "resp_" + System.currentTimeMillis());

            String resultMsg;
            switch (action) {
                case "phone_call":
                    resultMsg = handlePhoneCall(target, phone);
                    break;
                case "whatsapp_call":
                    resultMsg = handleWhatsAppCall(target, phone, callType);
                    break;
                case "search_youtube":
                case "youtube_search": {
                    String ytQ = root.optString("query", message.isEmpty() ? (target.equalsIgnoreCase("youtube") ? "" : target) : message);
                    resultMsg = handleYouTubeSearch(ytQ);
                    break;
                }
                case "close_app":
                    resultMsg = handleCloseApp(appName.isEmpty() ? target : appName);
                    break;
                case "go_home":
                case "home":
                    resultMsg = handleGoHome();
                    break;
                case "take_selfie":
                case "selfie":
                case "take_photo":
                    resultMsg = handleTakeSelfie();
                    break;
                case "open_app":
                    if ((appName.toLowerCase().contains("youtube") || target.toLowerCase().contains("youtube"))
                            && !root.optString("query", "").trim().isEmpty()) {
                        resultMsg = handleYouTubeSearch(root.optString("query"));
                    } else {
                        resultMsg = handleOpenApp(appName.isEmpty() ? target : appName);
                    }
                    break;
                case "send_sms":
                    resultMsg = handleSendSms(target, phone, message);
                    break;
                case "get_status":
                    resultMsg = handleGetStatus();
                    break;
                case "get_ip":
                    resultMsg = handleGetLocalWifiIp();
                    break;
                case "notify": {
                    String title = root.optString("title", "Orion");
                    String body = root.optString("message", target);
                    resultMsg = handleNotify(title, body);
                    break;
                }
                case "set_clipboard": {
                    String txt = root.optString("text", message.isEmpty() ? target : message);
                    boolean openUrl = root.optBoolean("open_url", false);
                    resultMsg = handleSetClipboard(txt, openUrl);
                    break;
                }
                case "get_clipboard":
                    resultMsg = handleGetClipboard();
                    break;
                case "get_latest_photo":
                    resultMsg = handleGetLatestPhoto();
                    break;
                case "get_notifications":
                    resultMsg = handleGetNotifications();
                    break;
                case "media_control": {
                    String mediaCmd = root.optString("command", target);
                    resultMsg = handleMediaControl(mediaCmd);
                    break;
                }
                case "set_volume": {
                    String level = root.optString("level", target);
                    resultMsg = handleSetVolume(level);
                    break;
                }
                case "receive_file": {
                    String fileName = root.optString("file_name", "orion_file");
                    String b64 = root.optString("file_base64", "");
                    resultMsg = handleReceiveFile(fileName, b64);
                    break;
                }
                case "lock_phone":
                    resultMsg = OrionAccessibilityService.lockScreen()
                            ? "Locked mobile screen."
                            : "Could not lock screen (enable Orion Accessibility Service on Android 9+).";
                    break;
                case "unlock_phone":
                    resultMsg = OrionAccessibilityService.unlockScreen(context);
                    break;
                case "get_location":
                    resultMsg = handleGetLocation();
                    break;
                case "get_otp":
                    resultMsg = handleGetOtp();
                    break;
                case "get_battery_alert":
                    resultMsg = handleGetBatteryDetails();
                    break;
                case "web_search":
                case "search_web":
                case "google_search": {
                    String q = root.optString("query", message.isEmpty() ? target : message);
                    resultMsg = handleWebSearch(q);
                    break;
                }
                case "open_settings": {
                    String section = root.optString("setting", target.isEmpty() ? appName : target);
                    resultMsg = handleOpenSettings(section);
                    break;
                }
                case "install_app":
                case "playstore_install": {
                    String pkgOrName = root.optString("app_name", target.isEmpty() ? appName : target);
                    resultMsg = handlePlayStoreInstall(pkgOrName);
                    break;
                }
                case "toggle_setting": {
                    String setting = root.optString("setting", target);
                    String state = root.optString("state", "toggle");
                    resultMsg = handleToggleSetting(setting, state);
                    break;
                }
                case "ask_ai":
                case "llm_query": {
                    String prompt = root.optString("prompt", message.isEmpty() ? target : message);
                    String sysPrompt = root.optString("system_prompt", "");
                    resultMsg = OrionEngineBridge.askAiBlocking(context, prompt, sysPrompt);
                    break;
                }
                case "ring_phone":
                case "find_phone":
                    resultMsg = handleRingPhone();
                    break;
                case "read_screen":
                    resultMsg = OrionAccessibilityService.readScreenSummary();
                    break;
                case "take_rear_photo":
                    OrionAccessibilityService.takeRearPhotoSequence(context);
                    resultMsg = "Opened rear camera and captured photo!";
                    break;
                case "scroll_screen": {
                    String dir = root.optString("direction", message.isEmpty() ? "down" : message);
                    boolean ok = OrionAccessibilityService.scrollScreen(dir);
                    resultMsg = ok ? "Scrolled " + dir + " on mobile." : "Could not scroll (enable Orion Accessibility Service).";
                    break;
                }
                case "toggle_hotspot":
                    resultMsg = handleToggleHotspot();
                    break;
                case "flashlight":
                case "flashlight_theme": {
                    String mode = root.optString("mode", root.optString("theme", message.isEmpty() ? target : message));
                    resultMsg = handleFlashlightTheme(mode);
                    break;
                }
                case "start_orion_call":
                case "orion_call": {
                    String greeting = root.optString("greeting", message);
                    String caller = root.optString("caller", target.isEmpty() ? "Orion AI" : target);
                    resultMsg = handleStartOrionCall(caller, greeting);
                    break;
                }
                default:
                    resultMsg = "Unknown action '" + action + "'";
                    break;
            }

            JSONObject resp = new JSONObject();
            resp.put("id", cmdId);
            resp.put("status", "success");
            resp.put("action", action);
            resp.put("target", target);
            resp.put("message", resultMsg);
            return resp.toString();

        } catch (Exception e) {
            try {
                JSONObject err = new JSONObject();
                err.put("status", "error");
                err.put("message", "Error executing: " + e.getMessage());
                return err.toString();
            } catch (Exception ignored) {
                return "{\"status\":\"error\"}";
            }
        }
    }

    @SuppressLint("MissingPermission")
    private String handlePhoneCall(String target, String explicitPhone) {
        String cleanPhone = (explicitPhone != null) ? explicitPhone.replaceAll("[^0-9+]", "") : "";
        boolean isValidPhone = cleanPhone.length() >= 7 && cleanPhone.length() <= 13;
        String number = isValidPhone ? cleanPhone : resolvePhoneNumber(target);

        if (number == null || number.trim().isEmpty()) {
            return "Could not find phone number for '" + target + "' in phone contacts.";
        }

        Intent callIntent = new Intent(Intent.ACTION_CALL);
        callIntent.setData(Uri.parse("tel:" + Uri.encode(number)));
        launchIntentSafe(callIntent);
        return "Calling " + target + " (" + number + ") via normal SIM call...";
    }

    private String handleWhatsAppCall(String target, String phone, String callType) {
        String targetName = (target != null && !target.trim().isEmpty()) ? target : "Deepa";
        if ("mummy".equalsIgnoreCase(targetName) || "mom".equalsIgnoreCase(targetName) || "maa".equalsIgnoreCase(targetName) || "aai".equalsIgnoreCase(targetName)) {
            targetName = "Deepa";
        }
        boolean isVideo = "video".equalsIgnoreCase(callType);

        // Queue action for accessibility automation
        OrionAccessibilityService.queueCall(targetName, isVideo);

        Intent launchWhatsApp = context.getPackageManager().getLaunchIntentForPackage("com.whatsapp");
        if (launchWhatsApp != null) {
            launchWhatsApp.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
            launchIntentSafe(launchWhatsApp);
            return "Opened WhatsApp. Accessibility automation searching and calling '" + targetName + "' (" + (isVideo ? "Video" : "Voice") + ")...";
        } else {
            return "WhatsApp is not installed on this mobile phone.";
        }
    }

    private void launchIntentSafe(Intent intent) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        OrionAccessibilityService a11y = OrionAccessibilityService.instance;
        if (a11y != null && OrionAccessibilityService.isServiceActive) {
            try {
                a11y.startActivity(intent);
                return;
            } catch (Exception ignored) {}
        }
        context.startActivity(intent);
    }

    private String handleGoHome() {
        boolean pressed = false;
        try {
            pressed = OrionAccessibilityService.pressHome();
        } catch (Exception ignored) {}
        if (!pressed) {
            try {
                Intent homeIntent = new Intent(Intent.ACTION_MAIN);
                homeIntent.addCategory(Intent.CATEGORY_HOME);
                launchIntentSafe(homeIntent);
                return "Returned to mobile home screen.";
            } catch (Exception e) {
                return "Could not go to home screen: " + e.getMessage();
            }
        }
        return "Returned to mobile home screen.";
    }

    private String handleOpenApp(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "No app specified.";
        }
        String clean = name.toLowerCase().trim();
        String cleanCompact = clean.replaceAll("[^a-z0-9]", "");
        if (cleanCompact.equals("home") || cleanCompact.equals("homescreen") || cleanCompact.equals("gotohomescreen") || cleanCompact.equals("gotohome") || cleanCompact.equals("gohome")) {
            return handleGoHome();
        }

        PackageManager pm = context.getPackageManager();
        if (cleanCompact.contains("playstore") || cleanCompact.contains("playstorage") || cleanCompact.equals("vending")) {
            Intent playIntent = pm.getLaunchIntentForPackage("com.android.vending");
            if (playIntent != null) {
                launchIntentSafe(playIntent);
                return "Opened Google Play Store (com.android.vending)";
            }
        }

        List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);

        for (ApplicationInfo app : apps) {
            CharSequence label = pm.getApplicationLabel(app);
            if (label != null) {
                String labelLower = label.toString().toLowerCase();
                String labelCompact = labelLower.replaceAll("[^a-z0-9]", "");
                if (labelLower.contains(clean) || (!cleanCompact.isEmpty() && labelCompact.contains(cleanCompact))) {
                    Intent intent = pm.getLaunchIntentForPackage(app.packageName);
                    if (intent != null) {
                        launchIntentSafe(intent);
                        return "Opened " + label + " (" + app.packageName + ")";
                    }
                }
            }
        }
        return "App '" + name + "' not found on device.";
    }

    private String handleYouTubeSearch(String query) {
        if (query == null || query.trim().isEmpty()) {
            return handleOpenApp("youtube");
        }
        String cleanQuery = query.trim();
        try {
            Uri uri = Uri.parse("https://www.youtube.com/results?search_query=" + Uri.encode(cleanQuery));
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.setPackage("com.google.android.youtube");
            launchIntentSafe(intent);
            return "Opened YouTube and searched for '" + cleanQuery + "' on mobile.";
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=" + Uri.encode(cleanQuery)));
                launchIntentSafe(fallback);
                return "Opened YouTube search for '" + cleanQuery + "' on mobile.";
            } catch (Exception ex) {
                return "Could not open YouTube search on mobile: " + ex.getMessage();
            }
        }
    }

    private String handleCloseApp(String appName) {
        boolean pressedHome = false;
        try {
            pressedHome = OrionAccessibilityService.pressHome();
        } catch (Exception ignored) {}

        try {
            Intent homeIntent = new Intent(Intent.ACTION_MAIN);
            homeIntent.addCategory(Intent.CATEGORY_HOME);
            homeIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(homeIntent);
            pressedHome = true;
        } catch (Exception ignored) {}

        if (appName != null && !appName.trim().isEmpty()) {
            try {
                android.app.ActivityManager am = (android.app.ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
                if (am != null) {
                    PackageManager pm = context.getPackageManager();
                    List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
                    String clean = appName.toLowerCase().trim();
                    for (ApplicationInfo app : apps) {
                        CharSequence label = pm.getApplicationLabel(app);
                        if ((label != null && label.toString().toLowerCase().contains(clean)) || app.packageName.toLowerCase().contains(clean)) {
                            am.killBackgroundProcesses(app.packageName);
                        }
                    }
                }
            } catch (Exception ignored) {}
        }

        if (pressedHome) {
            return "Closed " + (appName == null || appName.isEmpty() ? "app" : appName) + " and returned to mobile home screen.";
        } else {
            return "Could not close " + (appName == null || appName.isEmpty() ? "app" : appName) + " on mobile.";
        }
    }

    private String handleTakeSelfie() {
        OrionAccessibilityService.takeSelfieSequence(context);
        return "Opened front camera, switched to selfie mode, and captured selfie! 📸🤳";
    }

    private static volatile boolean flashlightThemeRunning = false;

    private String findBackFlashCameraId(android.hardware.camera2.CameraManager cm) {
        if (cm == null) return null;
        try {
            for (String id : cm.getCameraIdList()) {
                android.hardware.camera2.CameraCharacteristics chars = cm.getCameraCharacteristics(id);
                Integer facing = chars.get(android.hardware.camera2.CameraCharacteristics.LENS_FACING);
                Boolean hasFlash = chars.get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (facing != null && facing == android.hardware.camera2.CameraCharacteristics.LENS_FACING_BACK
                        && Boolean.TRUE.equals(hasFlash)) {
                    return id;
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    private String handleFlashlightTheme(String rawMode) {
        String mode = rawMode != null ? rawMode.trim().toLowerCase() : "on";
        flashlightThemeRunning = false;
        android.hardware.camera2.CameraManager cm = (android.hardware.camera2.CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
        String camId = findBackFlashCameraId(cm);
        if (cm == null || camId == null) {
            return "No rear camera flashlight available on this phone.";
        }

        if (mode.contains("off") || mode.contains("stop") || mode.contains("disable")) {
            try { cm.setTorchMode(camId, false); } catch (Exception ignored) {}
            return "Flashlight turned OFF.";
        }

        if (mode.equals("on") || mode.equals("enable") || mode.equals("torch")) {
            try { cm.setTorchMode(camId, true); } catch (Exception e) { return "Flashlight error: " + e.getMessage(); }
            return "Flashlight turned ON.";
        }

        final int[] pattern;
        final String themeName;
        if (mode.contains("sos")) {
            themeName = "SOS";
            pattern = new int[]{180, 150, 180, 150, 180, 350, 500, 150, 500, 150, 500, 350, 180, 150, 180, 150, 180, 800};
        } else if (mode.contains("police")) {
            themeName = "Police";
            pattern = new int[]{90, 90, 90, 380, 90, 90, 90, 380};
        } else if (mode.contains("heart") || mode.contains("pulse")) {
            themeName = "Heartbeat";
            pattern = new int[]{120, 120, 160, 700};
        } else {
            themeName = "Strobe / Disco";
            pattern = new int[]{100, 100};
        }

        flashlightThemeRunning = true;
        new Thread(() -> {
            long endTime = System.currentTimeMillis() + 18000L;
            try {
                while (flashlightThemeRunning && System.currentTimeMillis() < endTime) {
                    for (int i = 0; i < pattern.length && flashlightThemeRunning; i++) {
                        boolean on = (i % 2 == 0);
                        try { cm.setTorchMode(camId, on); } catch (Exception ignored) {}
                        Thread.sleep(pattern[i]);
                    }
                }
            } catch (Exception ignored) {
            } finally {
                flashlightThemeRunning = false;
                try { cm.setTorchMode(camId, false); } catch (Exception ignored) {}
            }
        }).start();
        return "Started '" + themeName + "' flashlight theme on phone (say 'flashlight off' to stop).";
    }

    private String handleStartOrionCall(String caller, String greeting) {
        try {
            Intent callIntent = new Intent();
            callIntent.setClassName(context.getPackageName(), "com.localai.gemma_chat.OrionCallActivity");
            callIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            if (caller != null && !caller.isEmpty()) callIntent.putExtra("caller", caller);
            if (greeting != null && !greeting.isEmpty()) callIntent.putExtra("greeting", greeting);
            launchIntentSafe(callIntent);
            return "Ringing " + (caller == null || caller.isEmpty() ? "Orion" : caller) + " incoming call on mobile!";
        } catch (Exception e) {
            return "Could not start Orion call screen: " + e.getMessage();
        }
    }

    private String handleRingPhone() {
        new Thread(() -> {
            android.media.MediaPlayer mp = null;
            android.media.ToneGenerator tg = null;
            android.hardware.camera2.CameraManager cm = null;
            String backCamId = null;
            AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            int prevAlarmVol = -1;
            int prevMusicVol = -1;
            try {
                if (am != null) {
                    prevAlarmVol = am.getStreamVolume(AudioManager.STREAM_ALARM);
                    prevMusicVol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                    am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC), 0);
                }
                android.net.Uri uri = android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_RINGTONE);
                if (uri == null) {
                    uri = android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_ALARM);
                }
                if (uri != null) {
                    mp = new android.media.MediaPlayer();
                    mp.setAudioAttributes(new android.media.AudioAttributes.Builder()
                            .setUsage(android.media.AudioAttributes.USAGE_ALARM)
                            .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build());
                    mp.setDataSource(context, uri);
                    mp.setVolume(1.0f, 1.0f);
                    mp.setLooping(true);
                    mp.prepare();
                    mp.start();
                }
                try {
                    tg = new android.media.ToneGenerator(AudioManager.STREAM_ALARM, 100);
                } catch (Exception ignored) {}

                cm = (android.hardware.camera2.CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
                backCamId = findBackFlashCameraId(cm);

                int[] policePattern = new int[]{90, 90, 90, 380, 90, 90, 90, 380};
                long endTime = System.currentTimeMillis() + 10000L;
                int step = 0;
                while (System.currentTimeMillis() < endTime) {
                    boolean flashOn = (step % 2 == 0);
                    if (cm != null && backCamId != null) {
                        try { cm.setTorchMode(backCamId, flashOn); } catch (Exception ignored) {}
                    }
                    if (tg != null && step % 4 == 0) {
                        try { tg.startTone(android.media.ToneGenerator.TONE_CDMA_EMERGENCY_RINGBACK, 200); } catch (Exception ignored) {}
                    }
                    Thread.sleep(policePattern[step % policePattern.length]);
                    step++;
                }
            } catch (Exception ignored) {
            } finally {
                if (cm != null && backCamId != null) {
                    try { cm.setTorchMode(backCamId, false); } catch (Exception ignored) {}
                }
                if (tg != null) {
                    try { tg.stopTone(); tg.release(); } catch (Exception ignored) {}
                }
                if (mp != null) {
                    try { mp.stop(); mp.release(); } catch (Exception ignored) {}
                }
                if (am != null) {
                    if (prevAlarmVol >= 0) {
                        try { am.setStreamVolume(AudioManager.STREAM_ALARM, prevAlarmVol, 0); } catch (Exception ignored) {}
                    }
                    if (prevMusicVol >= 0) {
                        try { am.setStreamVolume(AudioManager.STREAM_MUSIC, prevMusicVol, 0); } catch (Exception ignored) {}
                    }
                }
            }
        }).start();
        return "Ringing phone at max alarm volume + fast-blinking torch! " + handleGetLocation();
    }

    private String handleToggleHotspot() {
        try {
            Intent intent = new Intent();
            intent.setClassName("com.android.settings", "com.android.settings.TetherSettings");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return "Opened Mobile Hotspot & Tethering settings on phone.";
        } catch (Exception e) {
            return handleOpenSettings("wifi");
        }
    }

    @SuppressLint("MissingPermission")
    private String handleSendSms(String target, String explicitPhone, String message) {
        String number = (explicitPhone != null && !explicitPhone.trim().isEmpty() && explicitPhone.matches(".*\\d.*"))
                ? explicitPhone : resolvePhoneNumber(target);

        if (number == null || number.trim().isEmpty()) {
            return "Could not find phone number for SMS recipient '" + target + "'";
        }
        try {
            SmsManager sms = SmsManager.getDefault();
            sms.sendTextMessage(number, null, message, null, null);
            return "SMS sent to " + target + " (" + number + ")";
        } catch (Exception e) {
            return "Failed to send SMS: " + e.getMessage();
        }
    }

    private String handleGetStatus() {
        BatteryManager bm = (BatteryManager) context.getSystemService(Context.BATTERY_SERVICE);
        int batteryLevel = bm != null ? bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) : -1;
        boolean a11yActive = OrionAccessibilityService.isServiceActive;

        return "Orion Mobile Agent online | Battery: " + batteryLevel + "% | Accessibility: " +
                (a11yActive ? "Active" : "Disabled (Enable in Settings)");
    }

    private String handleGetLocalWifiIp() {
        try {
            java.util.Enumeration<java.net.NetworkInterface> ifaces = java.net.NetworkInterface.getNetworkInterfaces();
            while (ifaces.hasMoreElements()) {
                java.net.NetworkInterface iface = ifaces.nextElement();
                java.util.Enumeration<java.net.InetAddress> addrs = iface.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    java.net.InetAddress addr = addrs.nextElement();
                    if (!addr.isLoopbackAddress() && addr instanceof java.net.Inet4Address) {
                        String ip = addr.getHostAddress();
                        if (ip != null && !ip.startsWith("100.") && !ip.startsWith("169.254.")) {
                            return ip;
                        }
                    }
                }
            }
        } catch (Exception ignored) {}
        return "";
    }

    private String handleNotify(String title, String body) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return "NotificationManager unavailable.";
            String chId = "orion_replies_channel";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(chId, "Orion Replies", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("Displays Orion replies directly on your phone");
                nm.createNotificationChannel(ch);
            }
            Notification.Builder b = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                    ? new Notification.Builder(context, chId)
                    : new Notification.Builder(context);
            b.setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new Notification.BigTextStyle().bigText(body))
                    .setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setAutoCancel(true);
            nm.notify((int) (System.currentTimeMillis() % 100000), b.build());
            return "Notification shown on mobile.";
        } catch (Exception e) {
            return "Notify failed: " + e.getMessage();
        }
    }

    private String handleSetClipboard(final String text, final boolean openUrl) {
        if (text == null || text.isEmpty()) return "No text provided for clipboard.";
        try {
            new Handler(Looper.getMainLooper()).post(() -> {
                ClipboardManager cm = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("Orion", text));
                }
            });
            if (openUrl && (text.startsWith("http://") || text.startsWith("https://"))) {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(text));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(i);
                return "Copied link to mobile clipboard and opened it.";
            }
            return "Copied to mobile clipboard: " + (text.length() > 80 ? text.substring(0, 77) + "..." : text);
        } catch (Exception e) {
            return "Clipboard error: " + e.getMessage();
        }
    }

    private String handleGetClipboard() {
        try {
            final String[] clipHolder = new String[]{""};
            final Object lock = new Object();
            new Handler(Looper.getMainLooper()).post(() -> {
                synchronized (lock) {
                    try {
                        ClipboardManager cm = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemCount() > 0) {
                            CharSequence cs = cm.getPrimaryClip().getItemAt(0).coerceToText(context);
                            clipHolder[0] = cs != null ? cs.toString() : "";
                        }
                    } catch (Exception ignored) {}
                    lock.notifyAll();
                }
            });
            synchronized (lock) {
                lock.wait(1500);
            }
            return clipHolder[0].isEmpty() ? "(Mobile clipboard is empty or restricted in background)" : clipHolder[0];
        } catch (Exception e) {
            return "Could not read mobile clipboard: " + e.getMessage();
        }
    }

    private String handleGetLatestPhoto() {
        try {
            Uri uri = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
            String[] proj = new String[]{MediaStore.Images.Media._ID, MediaStore.Images.Media.DISPLAY_NAME};
            Cursor c = context.getContentResolver().query(uri, proj, null, null, MediaStore.Images.Media.DATE_ADDED + " DESC");
            if (c != null) {
                try {
                    if (c.moveToFirst()) {
                        long id = c.getLong(0);
                        Uri imgUri = Uri.withAppendedPath(uri, String.valueOf(id));
                        Bitmap bmp = BitmapFactory.decodeStream(context.getContentResolver().openInputStream(imgUri));
                        if (bmp != null) {
                            int maxDim = 1024;
                            int w = bmp.getWidth();
                            int h = bmp.getHeight();
                            if (w > maxDim || h > maxDim) {
                                float scale = Math.min((float) maxDim / w, (float) maxDim / h);
                                bmp = Bitmap.createScaledBitmap(bmp, Math.round(w * scale), Math.round(h * scale), true);
                            }
                            ByteArrayOutputStream baos = new ByteArrayOutputStream();
                            bmp.compress(Bitmap.CompressFormat.JPEG, 78, baos);
                            return "__IMAGE_B64__" + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                        }
                    }
                } finally {
                    c.close();
                }
            }
            return "No recent photo found on mobile.";
        } catch (Exception e) {
            return "Could not fetch latest photo: " + e.getMessage();
        }
    }

    private String handleGetNotifications() {
        if (!OrionNotificationService.isListenerActive) {
            Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
            return "Notification access is not enabled yet. Opened Notification Access settings — enable 'Orion Notifications'.";
        }
        List<String> items = OrionNotificationService.getRecentNotifications();
        if (items.isEmpty()) {
            return "No recent notifications captured yet.";
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < items.size(); i++) {
            sb.append(i + 1).append(". ").append(items.get(i)).append("\n");
        }
        return sb.toString().trim();
    }

    private String handleMediaControl(String cmd) {
        String c = (cmd != null) ? cmd.toLowerCase().trim() : "play_pause";
        int keyCode = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
        String label = "Play/Pause";
        if (c.contains("next") || c.contains("skip")) {
            keyCode = KeyEvent.KEYCODE_MEDIA_NEXT;
            label = "Next track";
        } else if (c.contains("prev") || c.contains("back")) {
            keyCode = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
            label = "Previous track";
        } else if (c.contains("stop")) {
            keyCode = KeyEvent.KEYCODE_MEDIA_STOP;
            label = "Stop";
        } else if (c.contains("pause")) {
            keyCode = KeyEvent.KEYCODE_MEDIA_PAUSE;
            label = "Pause";
        } else if (c.contains("play")) {
            keyCode = KeyEvent.KEYCODE_MEDIA_PLAY;
            label = "Play";
        }

        AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return "AudioManager unavailable.";
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, keyCode));
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, keyCode));
        return "Triggered media " + label + " on mobile.";
    }

    private String handleSetVolume(String levelStr) {
        AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return "AudioManager unavailable.";
        String s = (levelStr != null) ? levelStr.toLowerCase().trim() : "";
        if (s.contains("up") || s.contains("increase")) {
            am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
            return "Increased mobile media volume.";
        } else if (s.contains("down") || s.contains("decrease")) {
            am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
            return "Decreased mobile media volume.";
        }
        try {
            int pct = Integer.parseInt(s.replaceAll("[^0-9]", ""));
            pct = Math.max(0, Math.min(100, pct));
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            int targetVol = Math.round((pct / 100.0f) * max);
            am.setStreamVolume(AudioManager.STREAM_MUSIC, targetVol, AudioManager.FLAG_SHOW_UI);
            return "Set mobile media volume to " + pct + "%.";
        } catch (Exception e) {
            return "Could not parse volume level '" + levelStr + "'.";
        }
    }

    private String handleReceiveFile(String fileName, String base64Data) {
        if (base64Data == null || base64Data.isEmpty()) return "No file data received.";
        try {
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Orion");
                Uri uri = context.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri != null) {
                    try (OutputStream os = context.getContentResolver().openOutputStream(uri)) {
                        if (os != null) os.write(bytes);
                    }
                    return "Saved '" + fileName + "' (" + (bytes.length / 1024) + " KB) to Downloads/Orion on mobile.";
                }
            }
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Orion");
            if (!dir.exists()) dir.mkdirs();
            File outFile = new File(dir, fileName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
            }
            return "Saved '" + fileName + "' to " + outFile.getAbsolutePath();
        } catch (Exception e) {
            return "Failed to save file on mobile: " + e.getMessage();
        }
    }

    @SuppressLint("MissingPermission")
    private String handleGetLocation() {
        try {
            LocationManager lm = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return "LocationManager unavailable.";
            Location best = null;
            for (String provider : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER}) {
                try {
                    Location loc = lm.getLastKnownLocation(provider);
                    if (loc != null && (best == null || loc.getTime() > best.getTime())) {
                        best = loc;
                    }
                } catch (SecurityException se) {
                    return "Location permission not granted on phone. Grant Location permission to Orion AI.";
                } catch (Exception ignored) {}
            }
            if (best == null) {
                return "No cached GPS location available yet (ensure Location is ON on phone).";
            }
            double lat = best.getLatitude();
            double lon = best.getLongitude();
            return String.format(java.util.Locale.US, "Location: %.6f, %.6f\nhttps://maps.google.com/?q=%.6f,%.6f", lat, lon, lat, lon);
        } catch (Exception e) {
            return "Location error: " + e.getMessage();
        }
    }

    private String handleGetOtp() {
        if (!OrionNotificationService.isListenerActive) {
            Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
            return "Notification access is not enabled yet. Opened Notification Access settings — enable 'Orion Notifications'.";
        }
        String info = OrionNotificationService.getLatestOtpInfo();
        if (info.isEmpty()) {
            return "No recent OTP detected in notifications.";
        }
        int sep = info.indexOf('|');
        String code = sep > 0 ? info.substring(0, sep) : info;
        String ctx = sep > 0 ? info.substring(sep + 1) : "";
        // Also copy OTP to phone clipboard
        handleSetClipboard(code, false);
        return "Latest OTP: " + code + "\nSource: " + ctx;
    }

    private String handleGetBatteryDetails() {
        BatteryManager bm = (BatteryManager) context.getSystemService(Context.BATTERY_SERVICE);
        if (bm == null) return "BatteryManager unavailable.";
        int pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        boolean charging = bm.isCharging();
        return "Battery: " + pct + "% | Charging: " + (charging ? "Yes ⚡" : "No");
    }

    private String handleWebSearch(String query) {
        String cleanQuery = (query != null && !query.trim().isEmpty()) ? query.trim() : "Google";
        try {
            Uri uri = Uri.parse("https://www.google.com/search?q=" + Uri.encode(cleanQuery));
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return "Searched for '" + cleanQuery + "' on mobile browser.";
        } catch (Exception e) {
            return "Could not search on mobile: " + e.getMessage();
        }
    }

    private String handlePlayStoreInstall(String appQuery) {
        String cleanQuery = (appQuery != null && !appQuery.trim().isEmpty()) ? appQuery.trim() : "Facebook";
        String key = cleanQuery.toLowerCase();
        String directPkg = null;
        if (key.equals("telegram")) directPkg = "org.telegram.messenger";
        else if (key.equals("facebook")) directPkg = "com.facebook.katana";
        else if (key.equals("instagram")) directPkg = "com.instagram.android";
        else if (key.equals("whatsapp")) directPkg = "com.whatsapp";
        else if (key.equals("snapchat")) directPkg = "com.snapchat.android";
        else if (key.equals("spotify")) directPkg = "com.spotify.music";
        else if (key.equals("netflix")) directPkg = "com.netflix.mediaclient";
        else if (key.equals("chatgpt")) directPkg = "com.openai.chatgpt";
        else if (key.equals("discord")) directPkg = "com.discord";
        else if (key.equals("tailscale")) directPkg = "com.tailscale.ipn";

        try {
            Uri uri = (directPkg != null)
                    ? Uri.parse("market://details?id=" + directPkg)
                    : Uri.parse("market://search?q=" + Uri.encode(cleanQuery) + "&c=apps");
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.setPackage("com.android.vending");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (Exception e) {
            try {
                Uri webUri = Uri.parse("https://play.google.com/store/search?q=" + Uri.encode(cleanQuery) + "&c=apps");
                Intent fallback = new Intent(Intent.ACTION_VIEW, webUri);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
            } catch (Exception ex) {
                return "Could not open Play Store for '" + cleanQuery + "': " + ex.getMessage();
            }
        }

        OrionAccessibilityService a11y = OrionAccessibilityService.instance;
        if (a11y != null && OrionAccessibilityService.isServiceActive) {
            try {
                Thread.sleep(1600);
                return a11y.clickPlayStoreAppAndInstall(cleanQuery);
            } catch (InterruptedException ignored) {}
        }
        return "Opened Play Store search for '" + cleanQuery + "' on mobile.";
    }

    private String handleOpenSettings(String section) {
        String s = (section != null) ? section.toLowerCase().trim() : "";
        Intent intent;
        if (s.contains("wifi") || s.contains("wi-fi")) {
            intent = new Intent(Settings.ACTION_WIFI_SETTINGS);
        } else if (s.contains("bluetooth") || s.contains("bluethooth") || s.contains("blutooth") || s.contains("bt")) {
            intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
        } else if (s.contains("hotspot") || s.contains("tether")) {
            intent = new Intent();
            intent.setClassName("com.android.settings", "com.android.settings.TetherSettings");
        } else if (s.contains("data") || s.contains("network") || s.contains("sim")) {
            intent = new Intent(Settings.ACTION_WIRELESS_SETTINGS);
        } else if (s.contains("display") || s.contains("brightness")) {
            intent = new Intent(Settings.ACTION_DISPLAY_SETTINGS);
        } else if (s.contains("sound") || s.contains("volume")) {
            intent = new Intent(Settings.ACTION_SOUND_SETTINGS);
        } else if (s.contains("battery")) {
            intent = new Intent(Settings.ACTION_BATTERY_SAVER_SETTINGS);
        } else if (s.contains("location") || s.contains("gps")) {
            intent = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
        } else if (s.contains("airplane") || s.contains("flight")) {
            intent = new Intent(Settings.ACTION_AIRPLANE_MODE_SETTINGS);
        } else if (s.contains("accessibility")) {
            intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        } else if (s.contains("app")) {
            intent = new Intent(Settings.ACTION_APPLICATION_SETTINGS);
        } else {
            intent = new Intent(Settings.ACTION_SETTINGS);
        }

        try {
            launchIntentSafe(intent);
            return "Opened " + (s.isEmpty() ? "Settings" : s + " settings") + " on mobile.";
        } catch (Exception e) {
            Intent fallback = new Intent(Settings.ACTION_SETTINGS);
            launchIntentSafe(fallback);
            return "Opened Settings on mobile.";
        }
    }

    private String handleToggleSetting(String setting, String state) {
        String s = (setting != null) ? setting.toLowerCase().trim() : "";
        String st = (state != null) ? state.toLowerCase().trim() : "toggle";
        Boolean desired = null;
        if ("on".equals(st) || "enable".equals(st) || "true".equals(st)) desired = Boolean.TRUE;
        else if ("off".equals(st) || "disable".equals(st) || "false".equals(st)) desired = Boolean.FALSE;

        // Instant Flashlight toggle
        if (s.contains("flash") || s.contains("torch") || s.contains("light")) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    CameraManager cm = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
                    if (cm != null && cm.getCameraIdList().length > 0) {
                        boolean turnOn = (desired != null) ? desired : true;
                        cm.setTorchMode(cm.getCameraIdList()[0], turnOn);
                        return "Turned " + (turnOn ? "ON" : "OFF") + " mobile flashlight.";
                    }
                }
            } catch (Exception e) {
                return "Flashlight toggle failed: " + e.getMessage();
            }
        }

        // Instant Volume / Mute toggle
        if (s.contains("mute") || s.contains("silent") || s.contains("sound") || s.contains("volume")) {
            try {
                AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    if (s.contains("mute") || Boolean.FALSE.equals(desired)) {
                        am.adjustStreamVolume(AudioManager.STREAM_RING, AudioManager.ADJUST_MUTE, 0);
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0);
                        return "Muted mobile audio.";
                    } else {
                        am.adjustStreamVolume(AudioManager.STREAM_RING, AudioManager.ADJUST_UNMUTE, 0);
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0);
                        return "Unmuted mobile audio.";
                    }
                }
            } catch (Exception e) {
                return "Audio toggle failed: " + e.getMessage();
            }
        }

        // Wi-Fi, Bluetooth, Hotspot, Location, Airplane: open exact settings page & auto-toggle via Accessibility
        handleOpenSettings(s);
        String[] keywords;
        if (s.contains("wifi") || s.contains("wi-fi")) {
            keywords = new String[]{"wi-fi", "wifi"};
        } else if (s.contains("bluetooth") || s.contains("bluethooth") || s.contains("blutooth") || s.contains("bt")) {
            keywords = new String[]{"bluetooth"};
        } else if (s.contains("hotspot") || s.contains("tether")) {
            keywords = new String[]{"hotspot", "mobile hotspot", "tethering"};
        } else if (s.contains("location") || s.contains("gps")) {
            keywords = new String[]{"location", "use location"};
        } else if (s.contains("airplane") || s.contains("flight")) {
            keywords = new String[]{"airplane", "flight"};
        } else {
            keywords = new String[]{s};
        }

        OrionAccessibilityService a11y = OrionAccessibilityService.instance;
        if (a11y != null && OrionAccessibilityService.isServiceActive) {
            boolean toggled = false;
            int[] delaysMs = new int[]{750, 500, 500, 500};
            for (int d : delaysMs) {
                try { Thread.sleep(d); } catch (InterruptedException ignored) {}
                toggled = a11y.toggleSettingSwitch(keywords, desired);
                if (toggled) break;
            }
            String stateLabel = (desired == null) ? "toggled" : (desired ? "ON" : "OFF");
            if (toggled) {
                return "Turned " + s + " " + stateLabel + " on mobile.";
            }
            return "Opened " + s + " settings on mobile (tap to confirm).";
        }
        return "Opened " + s + " settings on mobile (enable Orion Accessibility Service for auto-toggle).";
    }

    private String normalizeContactName(String raw) {
        if (raw == null) return "";
        return raw.replaceAll("[^\\p{L}\\p{N}\\s]", " ")
                .replaceAll("\\s+", " ")
                .trim()
                .toLowerCase();
    }

    private String resolvePhoneNumber(String contactName) {
        if (contactName == null || contactName.trim().isEmpty()) return null;
        String query = normalizeContactName(contactName);
        if (query.isEmpty()) query = contactName.trim().toLowerCase();

        try {
            Uri uri = ContactsContract.CommonDataKinds.Phone.CONTENT_URI;
            String[] projection = new String[]{
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
            };

            Cursor cursor = context.getContentResolver().query(
                    uri, projection, null, null,
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
            );

            if (cursor != null) {
                try {
                    String startsWithNumber = null;
                    int bestStartsWithLen = Integer.MAX_VALUE;
                    String partialMatchNumber = null;
                    int bestPartialLen = Integer.MAX_VALUE;
                    String wordMatchNumber = null;
                    String[] queryWords = query.split("\\s+");
                    while (cursor.moveToNext()) {
                        String name = cursor.getString(0);
                        String number = cursor.getString(1);
                        if (name != null) {
                            String cleanName = normalizeContactName(name);
                            if (cleanName.isEmpty()) continue;
                            if (cleanName.equals(query)) {
                                return number;
                            }
                            if (cleanName.startsWith(query) && cleanName.length() < bestStartsWithLen) {
                                startsWithNumber = number;
                                bestStartsWithLen = cleanName.length();
                            } else if ((cleanName.contains(query) || (cleanName.length() >= 3 && query.contains(cleanName)))
                                    && cleanName.length() < bestPartialLen) {
                                partialMatchNumber = number;
                                bestPartialLen = cleanName.length();
                            }
                            if (wordMatchNumber == null && queryWords.length > 1) {
                                String firstWord = queryWords[0];
                                if (firstWord.length() >= 3 && cleanName.startsWith(firstWord)) {
                                    wordMatchNumber = number;
                                }
                            }
                        }
                    }
                    if (startsWithNumber != null) {
                        return startsWithNumber;
                    }
                    if (partialMatchNumber != null) {
                        return partialMatchNumber;
                    }
                    if (wordMatchNumber != null) {
                        return wordMatchNumber;
                    }
                } finally {
                    cursor.close();
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Contacts query error: " + e.getMessage());
        }

        return null;
    }
}
