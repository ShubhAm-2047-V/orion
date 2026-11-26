"""
Orion Mobile Agent - Fast Direct Android Build & Launch Pipeline.
Compiles the app using Android SDK Build Tools (aapt2 + javac + d8 + zipalign + apksigner)
and directly installs & launches it on your connected mobile phone via ADB in seconds!
"""
import os
import sys
import shutil
import zipfile
import subprocess

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

# Paths
ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
JAVA_HOME = r"C:\Users\SHUBHAM\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2"
JAVA_BIN = os.path.join(JAVA_HOME, "bin")
JAVAC = os.path.join(JAVA_BIN, "javac.exe")
KEYTOOL = os.path.join(JAVA_BIN, "keytool.exe")
JAVA = os.path.join(JAVA_BIN, "java.exe")

SDK_DIR = r"E:\GreenMind al\android-sdk"
BUILD_TOOLS = os.path.join(SDK_DIR, "build-tools", "34.0.0")
AAPT2 = os.path.join(BUILD_TOOLS, "aapt2.exe")
ZIPALIGN = os.path.join(BUILD_TOOLS, "zipalign.exe")
D8_JAR = os.path.join(BUILD_TOOLS, "lib", "d8.jar")
APKSIGNER_JAR = os.path.join(BUILD_TOOLS, "lib", "apksigner.jar")
def find_adb():
    candidates = [
        r"E:\android-sdk\platform-tools\adb.exe",
        r"E:\GreenMind al\android-sdk\platform-tools\adb.exe",
        r"E:\App Decoder\platform-tools\adb.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe")
    ]
    import shutil
    which = shutil.which("adb")
    if which and os.path.exists(which):
        return which
    for p in candidates:
        if os.path.exists(p):
            return p
    return "adb"

ADB = find_adb()

BUILD_DIR = os.path.join(ROOT_DIR, "build_out")
RES_DIR = os.path.join(ROOT_DIR, "app", "src", "main", "res")
MANIFEST = os.path.join(ROOT_DIR, "app", "src", "main", "AndroidManifest.xml")
JAVA_SRC_DIR = os.path.join(ROOT_DIR, "src", "main", "java")

def run(cmd, desc="", env=None):
    if desc:
        print(f"⚙️  {desc}...")
    res = subprocess.run(cmd, capture_output=True, text=True, env=env)
    if res.returncode != 0:
        err_msg = res.stderr.strip() or res.stdout.strip()
        print(f"❌ Error during: {desc}\n{err_msg}")
        sys.exit(1)
    return res.stdout.strip()

def main():
    print("=================================================================")
    print("      🚀 ORION MOBILE AGENT - DIRECT BUILD & LAUNCH ENGINE       ")
    print("=================================================================\n")

    # Clean & make build directory
    if os.path.exists(BUILD_DIR):
        shutil.rmtree(BUILD_DIR)
    os.makedirs(BUILD_DIR, exist_ok=True)
    gen_dir = os.path.join(BUILD_DIR, "gen")
    classes_dir = os.path.join(BUILD_DIR, "classes")
    dex_dir = os.path.join(BUILD_DIR, "dex")
    os.makedirs(gen_dir, exist_ok=True)
    os.makedirs(classes_dir, exist_ok=True)
    os.makedirs(dex_dir, exist_ok=True)

    compiled_res = os.path.join(BUILD_DIR, "compiled_res.zip")
    unaligned_apk = os.path.join(BUILD_DIR, "unaligned.apk")
    aligned_apk = os.path.join(BUILD_DIR, "aligned.apk")
    final_apk = os.path.join(ROOT_DIR, "OrionMobileAgent.apk")

    custom_env = os.environ.copy()
    custom_env["JAVA_HOME"] = JAVA_HOME
    custom_env["PATH"] = JAVA_BIN + ";" + custom_env.get("PATH", "")

    # 1. Compile Resources with AAPT2
    run([AAPT2, "compile", "--dir", RES_DIR, "-o", compiled_res], "Step 1/7: Compiling Android Resources (AAPT2)")

    # 2. Link Resources & Generate R.java
    run([
        AAPT2, "link",
        "-I", PLATFORM_JAR,
        "--manifest", MANIFEST,
        "-o", unaligned_apk,
        "--java", gen_dir,
        "--auto-add-overlay",
        compiled_res
    ], "Step 2/7: Linking Resources & Manifest (AAPT2 Link)")

    # 3. Collect Java Source Files
    java_files = []
    for r, _, files in os.walk(JAVA_SRC_DIR):
        for f in files:
            if f.endswith(".java"):
                java_files.append(os.path.join(r, f))
    for r, _, files in os.walk(gen_dir):
        for f in files:
            if f.endswith(".java"):
                java_files.append(os.path.join(r, f))

    # 4. Compile Java sources with OpenJDK 17
    run([
        JAVAC,
        "-source", "17",
        "-target", "17",
        "-cp", PLATFORM_JAR,
        "-d", classes_dir
    ] + java_files, f"Step 3/7: Compiling {len(java_files)} Java Source Files (javac)", env=custom_env)

    # 5. Convert bytecode to Dalvik Executable (D8)
    class_files = []
    for r, _, files in os.walk(classes_dir):
        for f in files:
            if f.endswith(".class"):
                class_files.append(os.path.join(r, f))

    run([
        JAVA,
        "-cp", D8_JAR,
        "com.android.tools.r8.D8",
        "--lib", PLATFORM_JAR,
        "--output", dex_dir
    ] + class_files, f"Step 4/7: Converting Bytecode to Dalvik DEX (D8)", env=custom_env)

    # 6. Add classes.dex into unaligned.apk
    dex_file = os.path.join(dex_dir, "classes.dex")
    print("⚙️  Step 5/7: Packaging classes.dex into APK...")
    with zipfile.ZipFile(unaligned_apk, "a") as zip_apk:
        zip_apk.write(dex_file, "classes.dex")

    # 7. ZipAlign APK
    if os.path.exists(aligned_apk):
        os.remove(aligned_apk)
    run([ZIPALIGN, "-f", "-p", "4", unaligned_apk, aligned_apk], "Step 6/7: Aligning APK (zipalign)")

    # 8. Create debug keystore & Sign APK
    keystore = os.path.join(ROOT_DIR, "debug.keystore")
    if not os.path.exists(keystore):
        print("🔑 Generating debug signing certificate...")
        run([
            KEYTOOL, "-genkeypair", "-v",
            "-keystore", keystore,
            "-storepass", "android",
            "-alias", "androiddebugkey",
            "-keypass", "android",
            "-keyalg", "RSA",
            "-keysize", "2048",
            "-validity", "10000",
            "-dname", "CN=Android Debug,O=Android,C=US"
        ], "", env=custom_env)

    shutil.copy2(aligned_apk, final_apk)
    run([
        JAVA, "-jar", APKSIGNER_JAR, "sign",
        "--ks", keystore,
        "--ks-pass", "pass:android",
        "--key-pass", "pass:android",
        final_apk
    ], "Step 7/7: Cryptographically Signing APK (apksigner)", env=custom_env)

    apk_size_mb = os.path.getsize(final_apk) / (1024 * 1024)
    print(f"\n🎉 BUILD SUCCESSFUL! APK generated: {final_apk} ({apk_size_mb:.2f} MB)\n")

    # 9. ADB Direct Install & Launch
    print("=================================================================")
    print("         📲 INSTALLING & LAUNCHING ON CONNECTED PHONE            ")
    print("=================================================================\n")

    try:
        devices_out = subprocess.run([ADB, "devices"], capture_output=True, text=True).stdout
        lines = [l.strip() for l in devices_out.splitlines()[1:] if "\tdevice" in l]

        if not lines:
            print("⚠️  No phone detected via ADB USB/Wireless Debugging.")
            print("👉 Connect your phone via USB cable and enable 'USB Debugging' in Developer Options.")
            print(f"👉 Or manually install: {final_apk}")
            return

        device_id = lines[0].split("\t")[0]
        print(f"📱 Connected Device Found: {device_id}")
        print("📥 Installing OrionMobileAgent.apk to device...")

        inst_res = subprocess.run([ADB, "-s", device_id, "install", "-r", "-d", final_apk], capture_output=True, text=True)
        out_msg = inst_res.stdout + inst_res.stderr
        print(out_msg.strip())

        if "Success" in out_msg:
            print("🚀 Launching Orion Mobile Agent on your phone screen...")
            launch_res = subprocess.run([
                ADB, "-s", device_id, "shell", "am", "start",
                "-n", "com.orion.mobileagent/.MainActivity"
            ], capture_output=True, text=True)
            print(launch_res.stdout.strip())
            print("\n✨ ALL DONE! App is now running live on your mobile phone screen! 📱🎉")
            sys.exit(0)
        elif "INSTALL_FAILED_USER_RESTRICTED" in out_msg:
            print("\n⚠️  [PHONE SECURITY RESTRICTION DETECTED]")
            print("   Your phone's security settings blocked installation via USB.")
            print("   👉 Fix (Recommended): In Phone Settings -> Developer Options -> Turn ON 'Install via USB'.")
            print("   👉 Alternative: Pushing APK directly to phone's Download folder...")
            push_res = subprocess.run([ADB, "-s", device_id, "push", final_apk, "/sdcard/Download/OrionMobileAgent.apk"], capture_output=True, text=True)
            if push_res.returncode == 0:
                print("   ✅ Copied to: /sdcard/Download/OrionMobileAgent.apk on your phone.")
                print("   📲 Opening installer on your phone screen...")
                subprocess.run([
                    ADB, "-s", device_id, "shell", "am", "start",
                    "-a", "android.intent.action.VIEW",
                    "-d", "file:///sdcard/Download/OrionMobileAgent.apk",
                    "-t", "application/vnd.android.package-archive"
                ], capture_output=True, text=True)
                print("   👉 Simply tap 'Install' on your phone screen to finish! 🎉\n")
            sys.exit(2)
        else:
            print("⚠️ Check phone screen to confirm installation.")
            sys.exit(1)

    except Exception as e:
        print(f"ADB execution note: {e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
