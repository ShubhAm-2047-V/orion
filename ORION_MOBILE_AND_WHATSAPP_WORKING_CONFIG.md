# Orion Mobile Agent, Orion AI & WhatsApp Bot — Working Configuration Note

**DO NOT BREAK OR REVERT THESE WORKING RULES.**
If any behavior regresses in future edits, check and restore these exact rules:

---

## 1. WhatsApp Bot Self-Chat & Outgoing Message Decryption (`Baileys 6.7.24`)
Files:
- `E:\orion\Whatsapp Chatbot\Whatsapp Chatbot\index.js`
- `E:\orion\Whatsapp Chatbot\Whatsapp Chatbot\utils\ownerReplyCommand.js`

Rules:
1. **Never wrap `authState.keys` in `makeCacheableSignalKeyStore`** — pass `keys: authState.keys` directly in `makeWASocket` so Signal ratchets are never served from a stale RAM cache.
2. **Keep `syncFullHistory: false`** and a complete `msgRetryCounterCache` (`get`, `set`, `del`, `take`, `flushAll`).
3. **Self-chat target JID:** Always route self-chat replies to `OWNER_JID` (`919028833275@s.whatsapp.net`), **not** `OWNER_LID` (`235505992077463@lid`).
4. **Session healing split (CRITICAL):**
   - `dispatchBotMessage` MUST call `healSessionFile(OWNER_JID)` before sending (forces a fresh `PreKeySignalMessage` for the `deviceSentMessage` copy sent to your phone).
   - **NEVER** call `healSessionFile(OWNER_LID)` in `dispatchBotMessage` — `OWNER_LID` handles incoming messages from your phone, and deleting it causes `SessionError: No session record`.
5. **Direct replies (`Tell <name> ...` / `Reply to <name> ...`):**
   - `handleOwnerReplyCommand` MUST dispatch via `dispatchBotMessage` (passed as 4th argument `dispatchFn`) so `healSessionFile(OWNER_JID)` and `saveRawMessage` are applied.
   - `parseReplyInstruction` strips leading `^(?:that|to|saying)\s+` so `"Tell shriharsh to call me"` sends `"Call me"`.
6. **Phone Notification Mirror:**
   - `dispatchBotMessage` mirrors owner replies to `notifyMobileOwner("Orion", ...)` (`notify` action on `Orion AI`).

---

## 2. Contact Resolution Rules
Files:
- `E:\orion\engines\mobile\contacts.json`
- `E:\orion\Whatsapp Chatbot\Whatsapp Chatbot\index.js`
- `E:\AI Bot\android\app\src\main\java\com\localai\gemma_chat\dispatch\CommandDispatcher.java`

Rules:
1. **Dad / Papa number:** `papa` (`dad`, `father`, `daddy`, `baba`) is pinned to **`9404709070`** in both `contacts.json` and `index.js`.
2. **Exact/Prefix Contact Matching:**
   - Strip trailing `"on mobile"` / `"on phone"` / `"via sim"` before matching.
   - In `index.js`, only accept a cached WhatsApp contact if `matchedRawName` **equals** or **starts with** the requested name (prevents `"samarth a"` → `"Ritesh sona"` or `"dad"` → `"Padihar Papa"`).
   - In `CommandDispatcher.resolvePhoneNumber`, rank matches: **Exact → Shortest `startsWith` → Shortest `contains` → First-word `startsWith`**.

---

## 3. Orion AI App (`E:\AI Bot`) & Mobile Controls
Files:
- `E:\AI Bot\android\app\src\main\AndroidManifest.xml`
- `E:\AI Bot\android\app\src\main\kotlin\com\localai\gemma_chat\MainActivity.kt`
- `E:\AI Bot\android\app\src\main\kotlin\com\localai\gemma_chat\OrionEngineBridge.kt`
- `E:\AI Bot\android\app\src\main\java\com\localai\gemma_chat\service\MobileAgentService.java`
- `E:\AI Bot\android\app\src\main\java\com\localai\gemma_chat\service\OrionAccessibilityService.java`
- `E:\AI Bot\android\app\src\main\java\com\localai\gemma_chat\dispatch\CommandDispatcher.java`

Rules:
1. **No ARTEMIS:** ARTEMIS is intentionally removed from `E:\AI Bot`, `e:\orion\engines\mobile\engine.py` / `bridge.py`, and the phone (`com.artemis.helper` uninstalled). Do not re-add ARTEMIS.
2. **Foreground Service:** `MobileAgentService` MUST use `android:foregroundServiceType="dataSync"` (with `startForeground` wrapped in `try/catch (SecurityException)`) so the app never crashes on Android 14+ before runtime Bluetooth permissions are granted.
3. **Supported Mobile Actions (`CommandDispatcher`):**
   - `phone_call`, `whatsapp_call`, `open_app`, `close_app`, `search_youtube`, `web_search`, `open_settings`, `toggle_setting` (includes `"bluethooth"` typo & Samsung One UI retry delays), `install_app` (opens exact Play Store app page via `clickPlayStoreAppAndInstall` before tapping Install), `take_selfie`, `send_sms`, `get_status`, `notify`, `ask_ai` (`OrionEngineBridge` → local `Gemma 4 E2B`).

---

## 4. PC-to-Mobile Bridge Speed & Cross-Network Priority
File: `E:\orion\engines\mobile\bridge.py`

Rules:
1. Try **Wi-Fi (`wifi_host` + `127.0.0.1`, port `8888`) FIRST** with a fast `0.8s` connect timeout (`120s` read timeout for `ask_ai`).
2. Fall back to **Bluetooth RFCOMM** (`bluetooth_mac` channels `[pref_channel, 4, 3]`, `2.5s` timeout) and Bluetooth serial COM port when not on the same Wi-Fi network.
3. `GEMINI_API_KEY` is configured in `E:\orion\Whatsapp Chatbot\Whatsapp Chatbot\.env`.
4. **Tailscale Cross-Network IP:** `shubhams-s26-fe` = `100.109.9.40` (`wifi_host` in `contacts.json`), `tuf-15-gamer` = `100.76.71.31` — allows home laptop ↔ college phone over any Wi-Fi or 4G/5G network.

