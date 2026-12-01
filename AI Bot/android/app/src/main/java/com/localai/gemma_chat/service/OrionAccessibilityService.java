package com.localai.gemma_chat.service;

import android.accessibilityservice.AccessibilityService;
import android.os.Bundle;
import android.util.Log;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.graphics.Path;
import android.graphics.Rect;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.DisplayMetrics;
import android.accessibilityservice.GestureDescription;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

public class OrionAccessibilityService extends AccessibilityService {
    private static final String TAG = "OrionA11yService";
    public static volatile boolean isServiceActive = false;

    private static String pendingTarget = null;
    private static boolean isVideoCall = false;
    private static int currentStep = 0;
    private static long lastActionTime = 0L;

    public static void queueCall(String contactName, boolean video) {
        pendingTarget = contactName;
        isVideoCall = video;
        currentStep = 0;
        lastActionTime = System.currentTimeMillis();
        Log.i(TAG, "Queued WhatsApp call for: " + contactName + " (Video: " + video + ")");
    }

    public static OrionAccessibilityService instance = null;

    private CameraManager cameraManager = null;
    private CameraManager.AvailabilityCallback cameraAvailabilityCallback = null;
    private final Set<String> unavailableCameraIds = ConcurrentHashMap.newKeySet();

    public boolean isAnyCameraActive() {
        return !unavailableCameraIds.isEmpty();
    }

    public boolean isFrontCameraActive() {
        if (cameraManager == null) return false;
        for (String id : unavailableCameraIds) {
            try {
                CameraCharacteristics chars = cameraManager.getCameraCharacteristics(id);
                Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                if (facing != null && facing == CameraCharacteristics.LENS_FACING_FRONT) {
                    return true;
                }
            } catch (Exception ignored) {
            }
        }
        return false;
    }

    public static boolean pressHome() {
        if (instance != null) {
            return instance.performGlobalAction(GLOBAL_ACTION_HOME);
        }
        return false;
    }

    public static boolean pressBack() {
        if (instance != null) {
            return instance.performGlobalAction(GLOBAL_ACTION_BACK);
        }
        return false;
    }

    public static boolean openRecents() {
        if (instance != null) {
            return instance.performGlobalAction(GLOBAL_ACTION_RECENTS);
        }
        return false;
    }

    public static boolean openNotifications() {
        if (instance != null) {
            return instance.performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS);
        }
        return false;
    }

    public static boolean lockScreen() {
        if (instance != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return instance.performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN);
        }
        return false;
    }

    @SuppressWarnings("deprecation")
    public static String unlockScreen(Context ctx) {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                android.os.PowerManager.WakeLock wl = pm.newWakeLock(
                        android.os.PowerManager.FULL_WAKE_LOCK
                                | android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP
                                | android.os.PowerManager.ON_AFTER_RELEASE,
                        "Orion:UnlockWake"
                );
                wl.acquire(3000);
            }

            android.app.KeyguardManager km = (android.app.KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && !km.isKeyguardLocked()) {
                return "Mobile screen woken up (already unlocked).";
            }

            if (instance != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                Thread.sleep(800);
                DisplayMetrics dm = Resources.getSystem().getDisplayMetrics();
                float x = dm.widthPixels / 2.0f;
                Path path = new Path();
                path.moveTo(x, dm.heightPixels * 0.72f);
                path.lineTo(x, dm.heightPixels * 0.20f);
                GestureDescription.Builder builder = new GestureDescription.Builder();
                builder.addStroke(new GestureDescription.StrokeDescription(path, 0, 400));
                instance.dispatchGesture(builder.build(), null, null);
                Thread.sleep(700);
                if (km != null && km.isKeyguardLocked()) {
                    Path path2 = new Path();
                    path2.moveTo(x, dm.heightPixels * 0.75f);
                    path2.lineTo(x, dm.heightPixels * 0.18f);
                    GestureDescription.Builder builder2 = new GestureDescription.Builder();
                    builder2.addStroke(new GestureDescription.StrokeDescription(path2, 0, 420));
                    instance.dispatchGesture(builder2.build(), null, null);
                    Thread.sleep(600);
                }
                if (km != null && !km.isKeyguardLocked()) {
                    instance.performGlobalAction(GLOBAL_ACTION_HOME);
                }
            }

            if (km != null && !km.isKeyguardLocked()) {
                return "Unlocked mobile screen.";
            }
            if (km != null && km.isKeyguardSecure()) {
                return "Woke screen and swiped up. Phone is protected by PIN/biometric (enable Extend Unlock / Trusted Devices with your laptop Bluetooth for hands-free unlock).";
            }
            return "Woke mobile screen and swiped up.";
        } catch (Exception e) {
            return "Unlock attempt failed: " + e.getMessage();
        }
    }

    // ==================== ARTEMIS ON-DEVICE UI PRIMITIVES ====================

    private final List<AccessibilityNodeInfo> lastDumpedNodes = new ArrayList<>();
    private final List<Rect> lastDumpedBounds = new ArrayList<>();

    public static class ScreenDump {
        public final String packageName;
        public final String summaryText;
        public final int elementCount;

        public ScreenDump(String packageName, String summaryText, int elementCount) {
            this.packageName = packageName;
            this.summaryText = summaryText;
            this.elementCount = elementCount;
        }
    }

    public synchronized ScreenDump dumpScreenForArtemis() {
        lastDumpedNodes.clear();
        lastDumpedBounds.clear();

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) {
            return new ScreenDump("unknown", "Screen is empty or unavailable.", 0);
        }

        String pkg = root.getPackageName() != null ? root.getPackageName().toString() : "unknown";
        StringBuilder sb = new StringBuilder();
        sb.append("ActiveApp: ").append(pkg).append("\nElements:\n");
        collectNodesForArtemis(root, sb, 50);
        if (lastDumpedNodes.isEmpty()) {
            sb.append("(no interactive or labeled elements found)\n");
        }
        return new ScreenDump(pkg, sb.toString(), lastDumpedNodes.size());
    }

    private void collectNodesForArtemis(AccessibilityNodeInfo node, StringBuilder sb, int maxItems) {
        if (node == null || lastDumpedNodes.size() >= maxItems) return;
        if (!node.isVisibleToUser()) return;

        String text = node.getText() != null ? node.getText().toString().trim() : "";
        String desc = node.getContentDescription() != null ? node.getContentDescription().toString().trim() : "";
        boolean clickable = node.isClickable();
        boolean editable = node.isEditable();
        boolean scrollable = node.isScrollable();

        if (!text.isEmpty() || !desc.isEmpty() || clickable || editable) {
            Rect rect = new Rect();
            node.getBoundsInScreen(rect);
            if (rect.width() > 4 && rect.height() > 4) {
                int idx = lastDumpedNodes.size();
                lastDumpedNodes.add(node);
                lastDumpedBounds.add(rect);

                String cls = node.getClassName() != null ? node.getClassName().toString() : "View";
                int dot = cls.lastIndexOf('.');
                if (dot >= 0 && dot + 1 < cls.length()) {
                    cls = cls.substring(dot + 1);
                }

                String label = !text.isEmpty() ? text : desc;
                if (label.length() > 60) label = label.substring(0, 57) + "...";
                label = label.replace("\n", " ");

                sb.append("[").append(idx).append("] <").append(cls).append(">");
                if (!label.isEmpty()) {
                    sb.append(" \"").append(label).append("\"");
                }
                List<String> flags = new ArrayList<>();
                if (editable) flags.add("editable");
                if (clickable) flags.add("clickable");
                if (scrollable) flags.add("scrollable");
                if (!flags.isEmpty()) {
                    sb.append(" (").append(String.join(",", flags)).append(")");
                }
                sb.append("\n");
            }
        }

        for (int i = 0; i < node.getChildCount(); i++) {
            if (lastDumpedNodes.size() >= maxItems) break;
            collectNodesForArtemis(node.getChild(i), sb, maxItems);
        }
    }

    public synchronized String dumpScreenJson() {
        ScreenDump dump = dumpScreenForArtemis();
        try {
            JSONObject obj = new JSONObject();
            obj.put("package", dump.packageName);
            obj.put("count", dump.elementCount);
            JSONArray arr = new JSONArray();
            for (int i = 0; i < lastDumpedNodes.size(); i++) {
                AccessibilityNodeInfo n = lastDumpedNodes.get(i);
                Rect r = lastDumpedBounds.get(i);
                JSONObject item = new JSONObject();
                item.put("index", i);
                item.put("text", n.getText() != null ? n.getText().toString() : "");
                item.put("desc", n.getContentDescription() != null ? n.getContentDescription().toString() : "");
                item.put("clickable", n.isClickable());
                item.put("editable", n.isEditable());
                item.put("bounds", "[" + r.left + "," + r.top + "," + r.right + "," + r.bottom + "]");
                arr.put(item);
            }
            obj.put("elements", arr);
            return obj.toString();
        } catch (Exception e) {
            return "{\"error\":\"" + e.getMessage() + "\"}";
        }
    }

    public synchronized boolean clickElementByIndex(int index) {
        if (index < 0 || index >= lastDumpedNodes.size()) return false;
        AccessibilityNodeInfo node = lastDumpedNodes.get(index);
        Rect rect = lastDumpedBounds.get(index);

        boolean ok = false;
        try {
            ok = node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            if (!ok && node.getParent() != null) {
                ok = node.getParent().performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
        } catch (Exception ignored) {}

        if (!ok && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            ok = tapAt(rect.exactCenterX(), rect.exactCenterY());
        }
        return ok;
    }

    public synchronized boolean typeIntoElementByIndex(int index, String text) {
        AccessibilityNodeInfo target = null;
        Rect targetRect = null;

        if (index >= 0 && index < lastDumpedNodes.size()) {
            target = lastDumpedNodes.get(index);
            targetRect = lastDumpedBounds.get(index);
        } else {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root != null) {
                target = findNodeRecursive(root, n -> n.isEditable() || "android.widget.EditText".equals(n.getClassName()));
            }
        }
        if (target == null) return false;

        if (targetRect != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            tapAt(targetRect.exactCenterX(), targetRect.exactCenterY());
            try { Thread.sleep(250); } catch (InterruptedException ignored) {}
        }

        target.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    public boolean clickByText(String query) {
        if (query == null || query.trim().isEmpty()) return false;
        String clean = query.trim().toLowerCase();
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;

        AccessibilityNodeInfo found = findNodeRecursive(root, node -> {
            if (!node.isVisibleToUser()) return false;
            CharSequence t = node.getText();
            CharSequence d = node.getContentDescription();
            String ts = t != null ? t.toString().toLowerCase() : "";
            String ds = d != null ? d.toString().toLowerCase() : "";
            return ts.contains(clean) || ds.contains(clean);
        });
        if (found == null) return false;

        boolean ok = found.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        if (!ok && found.getParent() != null) {
            ok = found.getParent().performAction(AccessibilityNodeInfo.ACTION_CLICK);
        }
        if (!ok && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            Rect r = new Rect();
            found.getBoundsInScreen(r);
            ok = tapAt(r.exactCenterX(), r.exactCenterY());
        }
        return ok;
    }

    public boolean tapAt(float x, float y) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        GestureDescription.Builder builder = new GestureDescription.Builder();
        Path path = new Path();
        path.moveTo(x, y);
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, 80));
        return dispatchGesture(builder.build(), null, null);
    }

    public boolean swipe(float x1, float y1, float x2, float y2, long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        GestureDescription.Builder builder = new GestureDescription.Builder();
        Path path = new Path();
        path.moveTo(x1, y1);
        path.lineTo(x2, y2);
        builder.addStroke(new GestureDescription.StrokeDescription(path, 0, durationMs));
        return dispatchGesture(builder.build(), null, null);
    }

    public boolean scrollDown() {
        DisplayMetrics dm = Resources.getSystem().getDisplayMetrics();
        float x = dm.widthPixels * 0.5f;
        return swipe(x, dm.heightPixels * 0.72f, x, dm.heightPixels * 0.28f, 350);
    }

    public boolean scrollUp() {
        DisplayMetrics dm = Resources.getSystem().getDisplayMetrics();
        float x = dm.widthPixels * 0.5f;
        return swipe(x, dm.heightPixels * 0.28f, x, dm.heightPixels * 0.72f, 350);
    }

    /**
     * Finds a Switch/CheckBox in the active Settings screen (or associated row)
     * and toggles it to match desiredState (or flips it if desiredState == null).
     */
    public boolean toggleSettingSwitch(final String[] keywords, final Boolean desiredState) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;

        // First look for a checkable widget (Switch / CheckBox / ToggleButton) directly or inside a matching row
        AccessibilityNodeInfo switchNode = findNodeRecursive(root, node -> {
            if (node == null || !node.isVisibleToUser() || !node.isCheckable()) return false;
            String desc = node.getContentDescription() != null ? node.getContentDescription().toString().toLowerCase() : "";
            String txt = node.getText() != null ? node.getText().toString().toLowerCase() : "";
            for (String kw : keywords) {
                if (desc.contains(kw) || txt.contains(kw)) return true;
            }
            AccessibilityNodeInfo parent = node.getParent();
            if (parent != null) {
                String pText = collectRowText(parent).toLowerCase();
                for (String kw : keywords) {
                    if (pText.contains(kw)) return true;
                }
            }
            return false;
        });

        // Fallback: find the first visible checkable Switch/Toggle on the dedicated setting sub-page
        if (switchNode == null) {
            switchNode = findNodeRecursive(root, node -> {
                if (node == null || !node.isVisibleToUser() || !node.isCheckable()) return false;
                String cls = node.getClassName() != null ? node.getClassName().toString().toLowerCase() : "";
                return cls.contains("switch") || cls.contains("toggle") || cls.contains("checkbox") || cls.contains("compoundbutton");
            });
        }

        if (switchNode == null) return false;
        boolean currentlyChecked = switchNode.isChecked();
        if (desiredState != null && currentlyChecked == desiredState) {
            return true; // Already in desired state
        }
        boolean clicked = switchNode.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        if (!clicked && switchNode.getParent() != null) {
            clicked = switchNode.getParent().performAction(AccessibilityNodeInfo.ACTION_CLICK);
        }
        if (!clicked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            Rect r = new Rect();
            switchNode.getBoundsInScreen(r);
            clicked = tapAt(r.exactCenterX(), r.exactCenterY());
        }
        return clicked;
    }

    /**
     * Opens the matching Play Store app result (skipping the top search bar and Sponsored ads)
     * and clicks its main Install button.
     */
    public String clickPlayStoreAppAndInstall(final String appName) {
        String clean = (appName != null) ? appName.trim().toLowerCase() : "";
        if (clean.isEmpty()) return "No app name specified.";

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return "Play Store screen unavailable.";

        // If we're on a search results page (has "Sponsored" or search bar), open the exact matching app first
        boolean isSearchPage = findNodeRecursive(root, n ->
                n != null && n.isVisibleToUser() && n.getText() != null &&
                "sponsored".equalsIgnoreCase(n.getText().toString().trim())) != null;

        if (isSearchPage || findNodeRecursive(root, n ->
                n != null && n.isVisibleToUser() && n.getText() != null &&
                "about this app".equalsIgnoreCase(n.getText().toString().trim())) == null) {

            // Prefer exact title match first, then startsWith
            AccessibilityNodeInfo appNode = findNodeRecursive(root, node -> {
                if (node == null || !node.isVisibleToUser()) return false;
                String cls = node.getClassName() != null ? node.getClassName().toString() : "";
                if (cls.contains("EditText")) return false;
                CharSequence t = node.getText();
                if (t == null) return false;
                String ts = t.toString().trim().toLowerCase();
                if (!ts.equals(clean)) return false;
                Rect r = new Rect();
                node.getBoundsInScreen(r);
                return r.top > 250;
            });

            if (appNode == null) {
                appNode = findNodeRecursive(root, node -> {
                    if (node == null || !node.isVisibleToUser()) return false;
                    String cls = node.getClassName() != null ? node.getClassName().toString() : "";
                    if (cls.contains("EditText")) return false;
                    CharSequence t = node.getText();
                    if (t == null) return false;
                    String ts = t.toString().trim().toLowerCase();
                    if (!(ts.startsWith(clean + " ") || ts.contains(clean))) return false;
                    Rect r = new Rect();
                    node.getBoundsInScreen(r);
                    return r.top > 250;
                });
            }

            if (appNode != null) {
                Rect r = new Rect();
                appNode.getBoundsInScreen(r);
                // Use real tapAt gesture so Compose/RecyclerView app cards always open
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    tapAt(r.exactCenterX(), r.exactCenterY());
                } else {
                    appNode.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                }
                try { Thread.sleep(1800); } catch (InterruptedException ignored) {}
            }
        }

        // Only click Install if we are genuinely on the app's detail page (no "Sponsored" banner!)
        AccessibilityNodeInfo detailRoot = getRootInActiveWindow();
        if (detailRoot != null) {
            boolean stillHasSponsored = findNodeRecursive(detailRoot, n ->
                    n != null && n.isVisibleToUser() && n.getText() != null &&
                    "sponsored".equalsIgnoreCase(n.getText().toString().trim())) != null;

            if (stillHasSponsored) {
                return "Opened Play Store search for '" + appName + "' (tap the app to confirm).";
            }

            AccessibilityNodeInfo installBtn = findNodeRecursive(detailRoot, node -> {
                if (node == null || !node.isVisibleToUser()) return false;
                CharSequence t = node.getText();
                CharSequence d = node.getContentDescription();
                String ts = t != null ? t.toString().trim().toLowerCase() : "";
                String ds = d != null ? d.toString().trim().toLowerCase() : "";
                if (!("install".equals(ts) || "install".equals(ds))) return false;
                Rect r = new Rect();
                node.getBoundsInScreen(r);
                return r.top < 1100;
            });
            if (installBtn != null) {
                boolean ok = installBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                if (!ok && installBtn.getParent() != null) {
                    ok = installBtn.getParent().performAction(AccessibilityNodeInfo.ACTION_CLICK);
                }
                if (!ok && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    Rect r = new Rect();
                    installBtn.getBoundsInScreen(r);
                    ok = tapAt(r.exactCenterX(), r.exactCenterY());
                }
                if (ok) return "Opened '" + appName + "' in Play Store and tapped Install.";
            }

            AccessibilityNodeInfo openBtn = findNodeRecursive(detailRoot, node -> {
                if (node == null || !node.isVisibleToUser()) return false;
                CharSequence t = node.getText();
                return t != null && "open".equalsIgnoreCase(t.toString().trim());
            });
            if (openBtn != null) {
                return "'" + appName + "' is already installed on your phone.";
            }
        }
        return "Opened Play Store page for '" + appName + "'.";
    }

    public static String readScreenSummary() {
        if (instance == null) {
            return "Orion Accessibility Service is not active.";
        }
        ScreenDump dump = instance.dumpScreenForArtemis();
        return dump.summaryText;
    }

    public static boolean scrollScreen(String direction) {
        if (instance == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        DisplayMetrics dm = Resources.getSystem().getDisplayMetrics();
        float cx = dm.widthPixels / 2.0f;
        float cy = dm.heightPixels / 2.0f;
        Path path = new Path();
        String dir = direction != null ? direction.toLowerCase() : "down";
        if ("up".equals(dir)) {
            path.moveTo(cx, dm.heightPixels * 0.30f);
            path.lineTo(cx, dm.heightPixels * 0.75f);
        } else if ("left".equals(dir)) {
            path.moveTo(dm.widthPixels * 0.80f, cy);
            path.lineTo(dm.widthPixels * 0.20f, cy);
        } else if ("right".equals(dir)) {
            path.moveTo(dm.widthPixels * 0.20f, cy);
            path.lineTo(dm.widthPixels * 0.80f, cy);
        } else {
            // Default: scroll down (swipe finger up)
            path.moveTo(cx, dm.heightPixels * 0.75f);
            path.lineTo(cx, dm.heightPixels * 0.30f);
        }
        GestureDescription.Builder b = new GestureDescription.Builder();
        b.addStroke(new GestureDescription.StrokeDescription(path, 0, 320));
        return instance.dispatchGesture(b.build(), null, null);
    }

    public static void takeRearPhotoSequence(final Context ctx) {
        try {
            Intent intent = new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (Exception e) {
            Log.e(TAG, "Failed to launch rear camera: " + e.getMessage());
        }
        new Thread(() -> {
            try {
                Thread.sleep(1300);
                if (instance != null) {
                    instance.ensureRearCamera();
                    Thread.sleep(1500);
                    instance.clickShutter();
                }
            } catch (Exception e) {
                Log.e(TAG, "Rear photo automation error: " + e.getMessage());
            }
        }).start();
    }

    public void ensureRearCamera() {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) return;
            AccessibilityNodeInfo alreadyRear = findNodeRecursive(root, node -> {
                if (node == null) return false;
                CharSequence desc = node.getContentDescription();
                CharSequence text = node.getText();
                String all = ((desc != null ? desc : "") + " " + (text != null ? text : "")).toLowerCase();
                return all.contains("switch to front");
            });
            if (alreadyRear != null) {
                Log.i(TAG, "Rear camera is ALREADY active. Skipping switch.");
                return;
            }
            AccessibilityNodeInfo switchBtn = findNodeRecursive(root, node -> {
                if (node == null || !node.isClickable()) return false;
                CharSequence desc = node.getContentDescription();
                String viewId = node.getViewIdResourceName();
                String all = ((desc != null ? desc : "") + " " + (viewId != null ? viewId : "")).toLowerCase();
                return all.contains("switch to rear") || all.contains("switch to back") || all.contains("switch_camera_button");
            });
            if (switchBtn != null) {
                switchBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
        } catch (Exception e) {
            Log.w(TAG, "ensureRearCamera note: " + e.getMessage());
        }
    }

    public static void takeSelfieSequence(final Context ctx) {
        // 1. Launch Front / Selfie Camera Intent
        try {
            Intent intent = new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            intent.putExtra("android.intent.extras.CAMERA_FACING", 1);
            intent.putExtra("android.intent.extras.LENS_FACING_FRONT", 1);
            intent.putExtra("android.intent.extra.USE_FRONT_CAMERA", true);
            intent.putExtra("camerafacing", "front");
            intent.putExtra("previous_mode", "front");
            intent.putExtra("Facing", "front");
            intent.putExtra("ShowCamera", 1);
            ctx.startActivity(intent);
            Log.i(TAG, "Started front camera intent for selfie.");
        } catch (Exception e) {
            try {
                Intent fallback = new Intent("android.media.action.IMAGE_CAPTURE");
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                fallback.putExtra("android.intent.extras.CAMERA_FACING", 1);
                ctx.startActivity(fallback);
            } catch (Exception ex) {
                Log.e(TAG, "Failed to launch camera: " + ex.getMessage());
            }
        }

        // 2. Automation thread: Check front camera switch + click shutter
        new Thread(() -> {
            try {
                // Wait 1.3 seconds for camera app window to open
                Thread.sleep(1300);

                if (instance != null) {
                    // Check and switch camera if on rear
                    instance.ensureFrontCamera();

                    // Wait 1.5 seconds for face focus and exposure
                    Thread.sleep(1500);

                    // Click camera shutter
                    instance.clickShutter();
                }
            } catch (Exception e) {
                Log.e(TAG, "Selfie automation error: " + e.getMessage());
            }
        }).start();
    }

    public void ensureFrontCamera() {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) return;

            // First: if any node explicitly says "switch to rear/back", we are ALREADY on front camera.
            AccessibilityNodeInfo alreadyFront = findNodeRecursive(root, node -> {
                if (node == null) return false;
                CharSequence desc = node.getContentDescription();
                CharSequence text = node.getText();
                String all = ((desc != null ? desc : "") + " " + (text != null ? text : "")).toLowerCase();
                return all.contains("switch to rear") || all.contains("switch to back");
            });
            if (alreadyFront != null) {
                Log.i(TAG, "Front/selfie camera is ALREADY active (UI says switch to rear/back). Skipping switch.");
                return;
            }

            AccessibilityNodeInfo switchBtn = findNodeRecursive(root, node -> {
                if (node == null || !node.isClickable()) return false;
                CharSequence desc = node.getContentDescription();
                CharSequence text = node.getText();
                CharSequence stateDesc = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ? node.getStateDescription() : null;
                String viewId = node.getViewIdResourceName();

                String all = ((desc != null ? desc : "") + " " +
                        (text != null ? text : "") + " " +
                        (stateDesc != null ? stateDesc : "") + " " +
                        (viewId != null ? viewId : "")).toLowerCase();

                if (all.contains("switch to rear") || all.contains("switch to back") ||
                        all.contains("rear camera") || all.contains("back camera")) {
                    return false;
                }

                return (all.contains("switch to front") || all.contains("switch_camera_button") ||
                        all.contains("camera_picker") || all.contains("front_back_switcher") ||
                        all.contains("v9_camera_picker") || all.contains("switch camera") ||
                        all.contains("flip camera"));
            });

            if (switchBtn != null) {
                boolean clicked = switchBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                if (!clicked && switchBtn.getParent() != null) {
                    clicked = switchBtn.getParent().performAction(AccessibilityNodeInfo.ACTION_CLICK);
                }
                Log.i(TAG, "Switched camera to front/selfie mode: " + clicked);
            }
        } catch (Exception e) {
            Log.w(TAG, "ensureFrontCamera note: " + e.getMessage());
        }
    }

    public void clickShutter() {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            boolean clicked = false;

            if (root != null) {
                AccessibilityNodeInfo shutterBtn = findNodeRecursive(root, node -> {
                    if (node == null || !node.isClickable()) return false;
                    CharSequence desc = node.getContentDescription();
                    CharSequence text = node.getText();
                    String viewId = node.getViewIdResourceName();

                    String idLower = viewId != null ? viewId.toLowerCase() : "";
                    if (idLower.contains("shutter_area") || idLower.contains("floating_shutter_container")) {
                        return false;
                    }

                    String all = ((desc != null ? desc : "") + " " + (text != null ? text : "") + " " + idLower).toLowerCase();
                    return (all.contains("center_button_container") || all.contains("take picture") ||
                            all.contains("take photo") || all.contains("shutter_button") ||
                            all.contains("v9_shutter_button") || all.contains("btn_shutter") ||
                            all.contains("shutter") || all.contains("capture"));
                });

                if (shutterBtn != null) {
                    clicked = shutterBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                    Log.i(TAG, "Clicked shutter button (" + shutterBtn.getViewIdResourceName() + "): " + clicked);
                    if (!clicked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        Rect r = new Rect();
                        shutterBtn.getBoundsInScreen(r);
                        if (!r.isEmpty()) {
                            GestureDescription.Builder b = new GestureDescription.Builder();
                            Path p = new Path();
                            p.moveTo(r.exactCenterX(), r.exactCenterY());
                            b.addStroke(new GestureDescription.StrokeDescription(p, 0, 80));
                            dispatchGesture(b.build(), null, null);
                            clicked = true;
                            Log.i(TAG, "Dispatched gesture on shutter bounds (" + r.exactCenterX() + ", " + r.exactCenterY() + ")");
                        }
                    }
                }
            }

            // Fallback gesture tap at shutter position (bottom center)
            if (!clicked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                DisplayMetrics dm = Resources.getSystem().getDisplayMetrics();
                float x = dm.widthPixels / 2.0f;
                float y = dm.heightPixels * 0.83f;

                GestureDescription.Builder builder = new GestureDescription.Builder();
                Path path = new Path();
                path.moveTo(x, y);
                builder.addStroke(new GestureDescription.StrokeDescription(path, 0, 100));
                dispatchGesture(builder.build(), null, null);
                Log.i(TAG, "Dispatched shutter tap gesture at (" + x + ", " + y + ")");
            }
        } catch (Exception e) {
            Log.e(TAG, "clickShutter error: " + e.getMessage());
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        isServiceActive = true;
        if (!MobileAgentService.isServiceRunning) {
            try {
                Intent svcIntent = new Intent(getApplicationContext(), MobileAgentService.class);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    getApplicationContext().startForegroundService(svcIntent);
                } else {
                    getApplicationContext().startService(svcIntent);
                }
            } catch (Exception ignored) {}
        }
        try {
            cameraManager = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
            if (cameraManager != null) {
                cameraAvailabilityCallback = new CameraManager.AvailabilityCallback() {
                    @Override
                    public void onCameraAvailable(String cameraId) {
                        unavailableCameraIds.remove(cameraId);
                    }

                    @Override
                    public void onCameraUnavailable(String cameraId) {
                        unavailableCameraIds.add(cameraId);
                    }
                };
                cameraManager.registerAvailabilityCallback(cameraAvailabilityCallback, new Handler(Looper.getMainLooper()));
            }
        } catch (Exception e) {
            Log.w(TAG, "CameraManager availability listener failed: " + e.getMessage());
        }
        Log.i(TAG, "Accessibility Service Connected!");
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        try {
            if (cameraManager != null && cameraAvailabilityCallback != null) {
                cameraManager.unregisterAvailabilityCallback(cameraAvailabilityCallback);
            }
        } catch (Exception ignored) {
        }
        if (instance == this) {
            instance = null;
        }
        isServiceActive = false;
    }

    private final Set<String> lockedPackagesCache = ConcurrentHashMap.newKeySet();
    private long lockedFileLastModified = -1L;
    private String lastForegroundPkg = "";
    private long lastLockLaunchMs = 0L;

    private void reloadLockedAppsIfNeeded() {
        try {
            java.io.File f = new java.io.File(getFilesDir(), "orion_locked_apps.json");
            if (!f.exists()) {
                lockedPackagesCache.clear();
                lockedFileLastModified = 0L;
                return;
            }
            long mod = f.lastModified();
            if (mod == lockedFileLastModified) return;
            lockedFileLastModified = mod;
            byte[] bytes = new byte[(int) f.length()];
            try (java.io.FileInputStream fis = new java.io.FileInputStream(f)) {
                int read = fis.read(bytes);
                String raw = read > 0 ? new String(bytes, 0, read, java.nio.charset.StandardCharsets.UTF_8) : "[]";
                JSONArray arr = new JSONArray(raw);
                lockedPackagesCache.clear();
                for (int i = 0; i < arr.length(); i++) {
                    String p = arr.optString(i, "").trim();
                    if (!p.isEmpty()) lockedPackagesCache.add(p);
                }
            }
        } catch (Exception ignored) {}
    }

    private boolean isPackageTemporarilyUnlocked(String pkg) {
        try {
            java.io.File f = new java.io.File(getFilesDir(), "orion_unlocked_app.txt");
            if (!f.exists()) return false;
            byte[] bytes = new byte[(int) Math.min(f.length(), 512)];
            try (java.io.FileInputStream fis = new java.io.FileInputStream(f)) {
                int read = fis.read(bytes);
                if (read <= 0) return false;
                String raw = new String(bytes, 0, read, java.nio.charset.StandardCharsets.UTF_8).trim();
                String[] parts = raw.split("\\|");
                if (parts.length == 2 && pkg.equals(parts[0])) {
                    return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    private long getTemporaryUnlockAgeMs() {
        try {
            java.io.File f = new java.io.File(getFilesDir(), "orion_unlocked_app.txt");
            if (!f.exists()) return Long.MAX_VALUE;
            byte[] bytes = new byte[(int) Math.min(f.length(), 512)];
            try (java.io.FileInputStream fis = new java.io.FileInputStream(f)) {
                int read = fis.read(bytes);
                if (read <= 0) return Long.MAX_VALUE;
                String raw = new String(bytes, 0, read, java.nio.charset.StandardCharsets.UTF_8).trim();
                String[] parts = raw.split("\\|");
                if (parts.length == 2) {
                    long unlockedAt = Long.parseLong(parts[1]);
                    return android.os.SystemClock.elapsedRealtime() - unlockedAt;
                }
            }
        } catch (Exception ignored) {}
        return Long.MAX_VALUE;
    }

    private void clearTemporaryUnlock() {
        try {
            java.io.File f = new java.io.File(getFilesDir(), "orion_unlocked_app.txt");
            if (f.exists()) f.delete();
        } catch (Exception ignored) {}
    }

    private void checkAndEnforceAppLock(AccessibilityEvent event) {
        if (event == null || event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return;
        CharSequence pkgCs = event.getPackageName();
        if (pkgCs == null) return;
        String pkg = pkgCs.toString();

        // Ignore Orion itself, SystemUI, biometric dialogs, keyboards, edge panels, and permission dialogs
        if (pkg.equals(getPackageName()) || pkg.equals("com.android.systemui") ||
                pkg.contains("biometric") || pkg.contains("inputmethod") || pkg.contains("gboard") ||
                pkg.contains("honeyboard") || pkg.contains("permissioncontroller") ||
                pkg.contains("cocktailbarservice") || pkg.contains("packageinstaller")) {
            return;
        }

        reloadLockedAppsIfNeeded();
        if (!pkg.equals(lastForegroundPkg)) {
            if (!lastForegroundPkg.isEmpty() && !isPackageTemporarilyUnlocked(pkg) && getTemporaryUnlockAgeMs() > 1500L) {
                clearTemporaryUnlock();
            }
            lastForegroundPkg = pkg;
        }

        if (lockedPackagesCache.isEmpty() || !lockedPackagesCache.contains(pkg)) return;
        if (isPackageTemporarilyUnlocked(pkg)) return;

        long now = android.os.SystemClock.elapsedRealtime();
        if (now - lastLockLaunchMs < 1500L) return;
        lastLockLaunchMs = now;

        String appLabel = pkg;
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            android.content.pm.ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            CharSequence lbl = pm.getApplicationLabel(ai);
            if (lbl != null) appLabel = lbl.toString();
        } catch (Exception ignored) {}

        try {
            Intent lockIntent = new Intent();
            lockIntent.setClassName(getPackageName(), "com.localai.gemma_chat.AppLockActivity");
            lockIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS | Intent.FLAG_ACTIVITY_NO_HISTORY);
            lockIntent.putExtra("locked_package", pkg);
            lockIntent.putExtra("locked_app_name", appLabel);
            startActivity(lockIntent);
        } catch (Exception e) {
            Log.w(TAG, "Failed to launch AppLockActivity: " + e.getMessage());
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        checkAndEnforceAppLock(event);

        String target = pendingTarget;
        if (target == null) return;
        if (event == null || !"com.whatsapp".equals(event.getPackageName())) return;

        long now = System.currentTimeMillis();
        if (now - lastActionTime < 350) return;

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;

        try {
            switch (currentStep) {
                case 0: {
                    AccessibilityNodeInfo searchBtn = findSearchButton(root);
                    if (searchBtn != null) {
                        searchBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                        currentStep = 1;
                        lastActionTime = System.currentTimeMillis();
                        Log.i(TAG, "Step 0: Clicked WhatsApp Search button.");
                    }
                    break;
                }
                case 1: {
                    AccessibilityNodeInfo searchField = findSearchField(root);
                    if (searchField != null) {
                        Bundle args = new Bundle();
                        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, target);
                        searchField.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
                        currentStep = 2;
                        lastActionTime = System.currentTimeMillis();
                        Log.i(TAG, "Step 1: Entered contact '" + target + "' into search field.");
                    }
                    break;
                }
                case 2: {
                    AccessibilityNodeInfo contactItem = findContactResult(root, target);
                    if (contactItem != null) {
                        contactItem.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                        currentStep = 3;
                        lastActionTime = System.currentTimeMillis();
                        Log.i(TAG, "Step 2: Selected contact item for '" + target + "'.");
                    }
                    break;
                }
                case 3: {
                    AccessibilityNodeInfo callBtn = findCallButton(root, isVideoCall);
                    if (callBtn != null) {
                        callBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                        currentStep = 4;
                        lastActionTime = System.currentTimeMillis();
                        Log.i(TAG, "Step 3: Clicked call button!");
                    }
                    break;
                }
                case 4: {
                    AccessibilityNodeInfo confirmBtn = findConfirmationButton(root);
                    if (confirmBtn != null) {
                        confirmBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                        Log.i(TAG, "Step 4: Confirmed call dialog!");
                    }
                    pendingTarget = null;
                    currentStep = 0;
                    break;
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Error in step " + currentStep + ": " + e.getMessage());
        }
    }

    private AccessibilityNodeInfo findSearchButton(AccessibilityNodeInfo root) {
        List<AccessibilityNodeInfo> byId = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/menuitem_search");
        if (!byId.isEmpty()) return byId.get(0);

        List<AccessibilityNodeInfo> byHolder = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/search_holder");
        if (!byHolder.isEmpty()) return byHolder.get(0);

        return findNodeRecursive(root, node -> {
            CharSequence desc = node.getContentDescription();
            CharSequence txt = node.getText();
            String s = (desc != null ? desc.toString() : "") + " " + (txt != null ? txt.toString() : "");
            return s.toLowerCase().contains("search") && node.isClickable();
        });
    }

    private AccessibilityNodeInfo findSearchField(AccessibilityNodeInfo root) {
        List<AccessibilityNodeInfo> byId = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/search_src_text");
        if (!byId.isEmpty()) return byId.get(0);

        return findNodeRecursive(root, node -> "android.widget.EditText".equals(node.getClassName()));
    }

    private AccessibilityNodeInfo findContactResult(AccessibilityNodeInfo root, String targetName) {
        String clean = targetName.toLowerCase();
        AccessibilityNodeInfo found = findNodeRecursive(root, node -> {
            CharSequence txt = node.getText();
            return txt != null && txt.toString().toLowerCase().contains(clean) &&
                    (node.isClickable() || (node.getParent() != null && node.getParent().isClickable()));
        });
        if (found != null && !found.isClickable() && found.getParent() != null && found.getParent().isClickable()) {
            return found.getParent();
        }
        return found;
    }

    private AccessibilityNodeInfo findCallButton(AccessibilityNodeInfo root, boolean video) {
        String callTypeKeyword = video ? "video" : "call";
        String idKeyword = video ? "video_call" : "voice_call";

        List<AccessibilityNodeInfo> byId = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/" + idKeyword);
        if (!byId.isEmpty()) return byId.get(0);

        return findNodeRecursive(root, node -> {
            CharSequence desc = node.getContentDescription();
            if (desc != null) {
                String d = desc.toString().toLowerCase();
                if (video) {
                    return d.contains("video call") && node.isClickable();
                } else {
                    return (d.contains("voice call") || (d.contains("call") && !d.contains("video"))) && node.isClickable();
                }
            }
            return false;
        });
    }

    private AccessibilityNodeInfo findConfirmationButton(AccessibilityNodeInfo root) {
        return findNodeRecursive(root, node -> {
            CharSequence txt = node.getText();
            if (txt != null) {
                String t = txt.toString().toLowerCase();
                return (t.equals("call") || t.equals("start") || t.equals("ok")) && node.isClickable();
            }
            return false;
        });
    }

    private interface NodeMatcher {
        boolean matches(AccessibilityNodeInfo node);
    }

    private AccessibilityNodeInfo findNodeRecursive(AccessibilityNodeInfo node, NodeMatcher matcher) {
        if (node == null) return null;
        if (matcher.matches(node)) return node;

        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo res = findNodeRecursive(child, matcher);
                if (res != null) return res;
            }
        }
        return null;
    }

    private String collectRowText(AccessibilityNodeInfo node) {
        if (node == null) return "";
        StringBuilder sb = new StringBuilder();
        if (node.getText() != null) sb.append(node.getText()).append(' ');
        if (node.getContentDescription() != null) sb.append(node.getContentDescription()).append(' ');
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                if (child.getText() != null) sb.append(child.getText()).append(' ');
                if (child.getContentDescription() != null) sb.append(child.getContentDescription()).append(' ');
            }
        }
        return sb.toString();
    }

    @Override
    public void onInterrupt() {
        Log.w(TAG, "Accessibility Service Interrupted");
        isServiceActive = false;
    }
}
