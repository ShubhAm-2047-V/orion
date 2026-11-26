# 📱 Orion Mobile Agent (Android Companion App & Bluetooth Bridge)

This companion app allows **Orion / WhatsApp Chatbot** running on your PC to wirelessly control your Android mobile phone over **Bluetooth Classic (RFCOMM/SPP)** or **Local Wi-Fi/Hotspot socket**.

---

## ⚡ What It Does

1. **Normal Cellular Phone Calls (SIM)**:
   - When you send `"call mummy"` or `"call to mummy"` on WhatsApp or say it to Orion, your phone directly initiates a standard cellular SIM call to Mummy.
   - Resolves `"Mummy"` dynamically from your phone's contact list or PC alias configuration.

2. **WhatsApp Search & Call Automation**:
   - When you send `"open whatsapp and search for mummy and call her"` or `"call mummy on whatsapp"`, the app uses Android's **Accessibility Service** to:
     1. Automatically launch WhatsApp on your phone.
     2. Tap the search icon.
     3. Type `"Mummy"` into the search box.
     4. Tap Mummy from the search results.
     5. Tap the Voice Call (or Video Call) button!

3. **App Launcher & Phone Status**:
   - `"open youtube on mobile"`, `"open camera on phone"`.
   - `"phone status"`, `"mobile battery"` — returns real-time battery % and charging state.

---

## 🛠️ Step-by-Step Setup Guide

### 1. Pair Your Phone and PC via Bluetooth
1. On your Android phone: Open **Settings > Connected devices > Bluetooth** and ensure Bluetooth is turned on.
2. On your Windows PC: Open **Settings > Bluetooth & devices > Add device > Bluetooth**.
3. Select your phone from the list, confirm the pairing PIN on both screens, and complete pairing.
4. Windows will create an outgoing **Bluetooth Serial Port (COMx)** for your phone.

---

### 2. Build & Install the Android App
You can open this project in **Android Studio** or build it via command line:

```bash
cd mobile_agent_app
./gradlew assembleDebug
```
The compiled APK will be at:
`app/build/outputs/apk/debug/app-debug.apk`

Install it on your phone:
```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
*(Or transfer the APK file to your phone and tap to install).*

---

### 3. Grant Required Android Permissions
When you open **Orion Mobile Agent** on your phone:
1. **Phone Calls & Contacts**: Tap the **Grant** button to allow `CALL_PHONE` and `READ_CONTACTS`.
2. **WhatsApp Automation (Accessibility)**:
   - Tap **Enable** next to Accessibility.
   - In Android Accessibility settings, scroll to **Installed apps / Downloaded services**.
   - Tap **Orion Mobile Agent** and toggle it **ON**.
   - Tap **Allow** when prompted.

---

### 4. Test From PC Terminal

You can test the Bluetooth link directly from your PC:

```bash
# 1. Scan paired Bluetooth ports
python engines/mobile/test_mobile_bridge.py --scan

# 2. Test normal phone call
python engines/mobile/test_mobile_bridge.py --call Mummy

# 3. Test WhatsApp search and call
python engines/mobile/test_mobile_bridge.py --whatsapp Mummy

# 4. Check phone battery and status
python engines/mobile/test_mobile_bridge.py --status
```

---

### 5. Send Commands via WhatsApp Bot

Start your WhatsApp bot:
```bash
start_whatsapp_bot.bat
```

Send any of the following messages on WhatsApp from your computer:
- `call mummy` ➔ Normal cellular SIM phone call dials Mummy.
- `open whatsapp and search for mummy and call her` ➔ Opens WhatsApp, searches for Mummy, and places the call.
- `video call to mummy` ➔ Initiates a WhatsApp video call.
- `open youtube on mobile` ➔ Opens YouTube app on your phone.
- `mobile status` ➔ Returns phone battery level and Bluetooth link health.
