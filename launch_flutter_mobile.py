import os
import sys
import time
import subprocess

if sys.platform.startswith('win'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass

import shutil

def find_adb():
    candidates = [
        r"E:\android-sdk\platform-tools\adb.exe",
        r"E:\GreenMind al\android-sdk\platform-tools\adb.exe",
        r"E:\App Decoder\platform-tools\adb.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"),
        os.path.expandvars(r"%USERPROFILE%\AppData\Local\Android\Sdk\platform-tools\adb.exe")
    ]
    which_adb = shutil.which("adb")
    if which_adb and os.path.exists(which_adb):
        return which_adb
    for candidate in candidates:
        if os.path.exists(candidate):
            return candidate
    return "adb"

ADB = find_adb()
FLUTTER = r"C:\Users\SHUBHAM\flutter\bin\flutter.bat"
APK_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "OrionMobileAgent.apk"))

def log(msg):
    try:
        print(msg, flush=True)
    except Exception:
        print(msg.encode('ascii', errors='replace').decode('ascii'), flush=True)

def main():
    log("=================================================================")
    log("     [*] ORION MOBILE AGENT (FLUTTER) - DIRECT INSTALL & LAUNCH    ")
    log("=================================================================")
    log(f"\nAPK Source: {APK_PATH}")
    if not os.path.exists(APK_PATH):
        log("[!] Error: OrionMobileAgent.apk not found. Please build first.")
        sys.exit(1)

    log("\n[1/3] Detecting connected mobile phone...")
    device_id = None
    for attempt in range(6):
        res = subprocess.run([ADB, "devices"], capture_output=True, text=True)
        lines = [l.strip() for l in res.stdout.splitlines()[1:] if l.strip()]
        
        # Check for device online
        online_devices = [l.split("\t")[0] for l in lines if "\tdevice" in l]
        offline_devices = [l.split("\t")[0] for l in lines if "\toffline" in l]

        if online_devices:
            device_id = online_devices[0]
            log(f"[+] Connected Device: {device_id} (Online)")
            break
        elif offline_devices:
            log("[!] Device detected but currently marked 'OFFLINE'.")
            log("    Please UNLOCK your phone screen right now!")
            log("    If prompted on your phone, tap 'Allow USB debugging'.")
            subprocess.run([ADB, "reconnect"], capture_output=True)
            time.sleep(2)
        else:
            log("[...] Waiting for phone USB connection... (Unlock your phone screen)")
            time.sleep(2)

    if not device_id:
        log("\n[!] Device is still offline or not connected.")
        log("    1. Make sure your phone screen is UNLOCKED.")
        log("    2. Unplug and re-plug your USB cable.")
        log("    3. Run app.bat again!")
        sys.exit(1)

    log(f"\n[2/3] Installing Flutter Companion App on {device_id}...")
    log("    (If your phone screen shows 'Install via USB?', tap INSTALL / ALLOW now!)")
    
    inst = subprocess.run([ADB, "-s", device_id, "install", "-r", "-d", "--user", "0", APK_PATH], capture_output=True, text=True)
    out_msg = (inst.stdout + inst.stderr).strip()
    if "Success" not in out_msg:
        inst = subprocess.run([ADB, "-s", device_id, "install", "-r", "-d", APK_PATH], capture_output=True, text=True)
        out_msg = (inst.stdout + inst.stderr).strip()
    log(f"    Output: {out_msg}")

    if "Success" in out_msg:
        log("\n[2.5/3] Configuring Android 14+ / Samsung permissions...")
        permissions = [
            "android.permission.BLUETOOTH_CONNECT",
            "android.permission.BLUETOOTH_SCAN",
            "android.permission.CALL_PHONE",
            "android.permission.READ_CONTACTS",
            "android.permission.POST_NOTIFICATIONS"
        ]
        for perm in permissions:
            subprocess.run([ADB, "-s", device_id, "shell", "pm", "grant", "--user", "0", "com.orion.orion_mobile", perm], capture_output=True)

        log("\n[3/3] Launching Orion Mobile Agent on your phone screen...")
        launch = subprocess.run([
            ADB, "-s", device_id, "shell", "am", "start", "--user", "0",
            "-n", "com.orion.orion_mobile/.MainActivity"
        ], capture_output=True, text=True)
        log(f"    {launch.stdout.strip()}")
        log("\n[+] SUCCESS: Orion Mobile Agent (Flutter) is now LIVE on your phone screen!")
        sys.exit(0)
    elif "INSTALL_FAILED_USER_RESTRICTED" in out_msg:
        log("\n[!] PHONE SECURITY RESTRICTION DETECTED")
        log("    Your phone's security settings (Xiaomi/Realme) require manual confirmation.")
        log("    Pushing APK directly to phone's Download folder...")
        push_res = subprocess.run([ADB, "-s", device_id, "push", APK_PATH, "/sdcard/Download/OrionMobileAgent.apk"], capture_output=True, text=True)
        if push_res.returncode == 0:
            log("    [+] Copied to: /sdcard/Download/OrionMobileAgent.apk on your phone.")
            log("    Opening package installer on your phone screen...")
            subprocess.run([
                ADB, "-s", device_id, "shell", "am", "start",
                "-a", "android.intent.action.VIEW",
                "-d", "file:///sdcard/Download/OrionMobileAgent.apk",
                "-t", "application/vnd.android.package-archive"
            ], capture_output=True, text=True)
            log("    Simply tap 'Install' on your phone screen to complete!\n")
        sys.exit(2)
    else:
        log(f"\n[!] Notice: {out_msg}")
        log("    Check your phone screen to allow installation.")
        sys.exit(1)

if __name__ == "__main__":
    main()
