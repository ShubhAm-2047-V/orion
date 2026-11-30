"""
Mobile Agent Specialized Engine for Orion / JARVIS.
Integrates mobile device actions (Phone Call, WhatsApp Call, Open App, SMS, Battery)
over Bluetooth RFCOMM and Wi-Fi socket.
"""
import os
import time
import re
import threading
from typing import Dict, Any, List, Optional
from engines.base import BaseEngine, Action, ActionResult, ValidationResult, ExecutionPlan
from engines.mobile.bridge import MobileBridge

class MobileEngine(BaseEngine):
    engine_id = "mobile"
    name = "Mobile Agent Engine"
    description = "Controls Android mobile phone via Bluetooth and Wi-Fi to execute cellular phone calls, WhatsApp search and call, app launching, SMS, and Orion AI queries."
    capabilities = [
        "mobile_call",
        "mobile_whatsapp_call",
        "mobile_open_app",
        "mobile_close_app",
        "mobile_send_sms",
        "mobile_status",
        "mobile_connect",
        "mobile_toggle_setting",
        "mobile_open_settings",
        "mobile_web_search",
        "mobile_youtube_search",
        "mobile_install_app",
        "mobile_clipboard",
        "mobile_notifications",
        "mobile_media",
        "mobile_volume",
        "mobile_lock",
        "mobile_unlock",
        "mobile_ring",
        "mobile_read_screen",
        "mobile_macro",
        "mobile_flashlight",
        "mobile_orion_call",
        "mobile_set_device_ip",
        "mobile_auto_otp",
        "mobile_proximity_lock",
        "mobile_location",
        "mobile_otp",
        "mobile_selfie",
        "mobile_ai_query"
    ]

    def __init__(self):
        super().__init__()
        self.bridge = MobileBridge()
        self._auto_otp_enabled = True
        self._last_copied_otp = ""
        self._proximity_lock_enabled = False
        self._bg_started = False

    def initialize(self) -> bool:
        self.initialized = True
        if not self._bg_started:
            self._bg_started = True
            threading.Thread(target=self._background_watchers, daemon=True).start()
        return True

    def _copy_to_laptop_clipboard(self, text: str):
        try:
            import subprocess
            subprocess.run(["powershell", "-NoProfile", "-Command", f"Set-Clipboard -Value '{text}'"], check=False, creationflags=0x08000000)
        except Exception:
            pass

    def _background_watchers(self):
        import re as _re
        miss_count = 0
        while True:
            try:
                time.sleep(5.0)
                if self._auto_otp_enabled:
                    host = self.bridge.config.get("settings", {}).get("wifi_host")
                    port = int(self.bridge.config.get("settings", {}).get("wifi_port", 8888))
                    if host:
                        import socket as _sock, json as _json
                        res = None
                        try:
                            with _sock.create_connection((host, port), timeout=1.5) as s:
                                s.sendall((_json.dumps({"id": "otp_poll", "action": "get_otp"}) + "\n").encode("utf-8"))
                                data = s.recv(4096).decode("utf-8", errors="ignore").strip()
                                if data:
                                    res = _json.loads(data.splitlines()[0])
                        except Exception:
                            res = None
                        if res and res.get("status") == "success":
                            msg = res.get("message", "")
                            m = _re.search(r'\b(\d{4,8})\b', msg)
                            if m and "No recent OTP" not in msg:
                                code = m.group(1)
                                if code != self._last_copied_otp:
                                    self._last_copied_otp = code
                                    self._copy_to_laptop_clipboard(code)
                                    print(f"\n[AUTO-OTP]: Copied OTP {code} from phone to laptop clipboard!")

                if self._proximity_lock_enabled:
                    host = self.bridge.config.get("settings", {}).get("wifi_host")
                    port = int(self.bridge.config.get("settings", {}).get("wifi_port", 8888))
                    mac = self.bridge.config.get("settings", {}).get("bluetooth_mac", "")
                    reachable = False
                    if host:
                        r = self.bridge._send_via_wifi_socket(host, port, {"id": "prox", "action": "get_status"})
                        if r and r.get("status") == "success":
                            reachable = True
                    if not reachable and mac:
                        r = self.bridge._send_via_bluetooth_socket(mac, {"id": "prox", "action": "get_status"})
                        if r and r.get("status") == "success":
                            reachable = True
                    if reachable:
                        miss_count = 0
                    else:
                        miss_count += 1
                        if miss_count >= 4:
                            miss_count = 0
                            self._proximity_lock_enabled = False
                            import ctypes
                            ctypes.windll.user32.LockWorkStation()
            except Exception:
                pass

    def health_check(self) -> Dict[str, Any]:
        ports = self.bridge.scan_bluetooth_ports()
        bt_ports = [p["port"] for p in ports if p["is_bluetooth"]]
        return {
            "status": "ok",
            "initialized": self.initialized,
            "bluetooth_ports_available": bt_ports,
            "connection_mode": self.bridge.config.get("settings", {}).get("connection_mode", "bluetooth")
        }

    def can_handle(self, intent: str, context: Optional[Dict[str, Any]] = None) -> bool:
        intent_lower = intent.lower().strip()

        # Query Orion AI app's local on-device LLM
        if any(intent_lower.startswith(p) for p in [
            "ask orion ai ", "ask mobile ai ", "query orion ai ", "orion ai ", "mobile_ai_query "
        ]):
            return True

        # WhatsApp search & call on mobile
        if ("whatsapp" in intent_lower and "call" in intent_lower) or "open whatsapp and" in intent_lower:
            return True

        # Mobile / Phone specific keywords
        if any(kw in intent_lower for kw in [
            "on phone", "on mobile", "on my phone", "on my mobile",
            "from phone", "from mobile", "to phone", "to mobile",
            "use phone", "use my phone", "phone to ", "mobile to ",
            "mobile call", "phone call", "normal call", "cellular call",
            "dial ", "mobile status", "phone status", "phone battery", "mobile battery",
            "where is my phone", "where is my mobile", "phone location", "mobile location",
            "unlock my mobile", "unlock my phone", "unlock mobile", "unlock phone",
            "find my phone", "find my mobile", "ring my phone", "ring my mobile",
            "read my phone", "whats on my phone", "what's on my phone", "read phone screen",
            "take rear photo", "take a rear photo", "take back photo",
            "scroll down on phone", "scroll up on phone", "scroll down on mobile", "scroll up on mobile",
            "go to home screen", "goto home screen", "home screen", "go home",
            "turn on hotspot", "open hotspot", "enable auto otp", "disable auto otp",
            "flashlight", "torch", "strobe", "disco light", "police light", "sos flash", "heartbeat flash",
            "set mummy", "mummy's phone", "mummy phone", "mummy's mobile", "mummy mobile",
            "orion call", "call me", "call my phone", "call my mobile", "call mobile", "call phone",
            "enable proximity lock", "disable proximity lock",
            "lock my phone", "lock mobile", "get otp", "latest otp", "read otp",
            "mobile notification", "phone notification", "mobile clipboard", "phone clipboard",
            "send selfie", "take selfie", "take a selfie"
        ]):
            return True

        # Direct phone call ("call mummy", "call to mummy", "call dad", etc.)
        # Note: If intent starts with "call " and not video/desktop specific, mobile engine can handle
        if re.match(r'^(?:make\s+(?:a\s+)?call|phone\s+call|call)\s+(?:to\s+)?([a-zA-Z0-9_\s+@.-]+)$', intent_lower):
            if not any(skip in intent_lower for skip in ["desktop", "pc", "screenshot", "recycle", "terminal"]):
                return True

        return intent_lower.startswith("mobile_") or intent_lower.startswith("mobile ")

    def plan(self, request: Dict[str, Any]) -> ExecutionPlan:
        intent = request.get("intent", "").strip()
        intent_lower = intent.lower()
        actions_list: List[Action] = []

        # Set target device IP ("set mummy phone ip 10.222.177.205")
        ip_set_m = re.search(r'set\s+(mummy)(?:\'s)?\s+(?:phone|mobile)\s+ip\s+([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)', intent_lower)
        if ip_set_m:
            actions_list.append(Action("act_set_dev_ip", "mobile_set_device_ip", self.engine_id, {
                "device_key": ip_set_m.group(1),
                "ip": ip_set_m.group(2),
            }))
            return ExecutionPlan(request.get("id", "plan_mobile"), intent, actions_list, len(actions_list))

        device_key = None
        if any(k in intent_lower for k in ("mummy's phone", "mummy phone", "mummy's mobile", "mummy mobile", "on mummy")):
            device_key = "mummy"
            intent = re.sub(r"\bmummy(?:'s)?\s+(?:phone|mobile)\b", "mobile", intent, flags=re.IGNORECASE)
            intent = re.sub(r"\bon\s+mummy\b", "on mobile", intent, flags=re.IGNORECASE)
            intent_lower = intent.lower()

        # 0. Query Orion AI app's local on-device Gemma 4 E2B model
        if any(intent_lower.startswith(p) for p in [
            "ask orion ai ", "ask mobile ai ", "query orion ai ", "orion ai ", "mobile_ai_query "
        ]):
            prompt = re.sub(
                r'^(?:ask\s+orion\s+ai|ask\s+mobile\s+ai|query\s+orion\s+ai|orion\s+ai|mobile_ai_query)\s*',
                '', intent, flags=re.IGNORECASE
            ).strip()
            actions_list.append(Action("act_mobile_ai_query", "mobile_ai_query", self.engine_id, {
                "prompt": prompt or intent,
                "raw": intent
            }))

        # 1. WhatsApp Search & Call on Mobile
        elif intent_lower.startswith("mobile_whatsapp_call") or ("whatsapp" in intent_lower and "call" in intent_lower) or "open whatsapp and" in intent_lower:
            call_type = "video" if "video" in intent_lower else "voice"
            clean_t = re.sub(r'^mobile_whatsapp_call\s*', '', intent, flags=re.IGNORECASE).strip()
            match = re.search(r'(?:to|for|call)\s+([a-zA-Z0-9_\-\.\s]+?)(?:\s+(?:and|her|him|on|video|call|voice)|$)', clean_t, re.IGNORECASE)
            target = match.group(1).strip() if match else (clean_t or "Mummy")
            # Strip trailing fillers like "and call her"
            target = re.sub(r'\s+(?:and|her|him|call|voice|video).*$', '', target, flags=re.IGNORECASE).strip()

            actions_list.append(Action("act_mobile_wa_call", "mobile_whatsapp_call", self.engine_id, {
                "target": target or "Mummy",
                "call_type": call_type,
                "raw": intent
            }))

        # 1b. Orion Call ("call me", "orion call", "call my phone") - BEFORE normal contact call!
        elif any(kw in intent_lower for kw in ["orion call", "call me", "call my phone", "call my mobile", "call mobile", "call phone"]):
            actions_list.append(Action("act_orion_call", "mobile_orion_call", self.engine_id, {"raw": intent}))

        # 2. Normal Cellular Phone Call ("call mummy", "phone call mummy", "mobile_call mummy")
        elif intent_lower.startswith("mobile_call") or any(intent_lower.startswith(prefix) for prefix in ["call ", "call to ", "phone call ", "normal call ", "dial "]):
            clean_t = re.sub(r'^mobile_call\s*(?:to\s+)?', '', intent, flags=re.IGNORECASE).strip()
            clean_t = re.sub(r'\s+(?:on|from|using)\s+(?:my\s+)?(?:mobile|phone)$', '', clean_t, flags=re.IGNORECASE).strip()
            match = re.match(r'^(?:make\s+(?:a\s+)?call|phone\s+call|normal\s+call|call|dial)\s+(?:to\s+)?([a-zA-Z0-9_\s+@.-]+)$', clean_t, re.IGNORECASE)
            target = match.group(1).strip() if match else (clean_t or "Mummy")
            actions_list.append(Action("act_mobile_call", "mobile_call", self.engine_id, {
                "target": target or "Mummy",
                "raw": intent
            }))


        # 2b. Flashlight & Lighting Themes (before generic 'on mobile' -> open_app fallback)
        elif any(kw in intent_lower for kw in ["flashlight", "flash light", "torch", "strobe", "disco light", "police light", "sos flash", "heartbeat flash"]):
            actions_list.append(Action("act_mobile_flashlight", "mobile_flashlight", self.engine_id, {"raw": intent_lower}))

        # 3. Mobile Toggles, Settings, Search, Close, Switch, Open App ("... on/in mobile/phone")
        elif any(kw in intent_lower for kw in ["on mobile", "on phone", "on my phone", "on my mobile", "in mobile", "in phone", "in my phone", "in my mobile", "use phone", "use my phone"]) or intent_lower.startswith("mobile "):
            clean_intent = re.sub(r'\s+(?:(?:on|in)\s+(?:my\s+)?(?:mobile|phone)|using\s+(?:my\s+)?(?:mobile|phone))$', '', intent, flags=re.IGNORECASE).strip()
            clean_intent = re.sub(r'^mobile\s+', '', clean_intent, flags=re.IGNORECASE).strip()
            clean_lower = clean_intent.lower()

            vol_match = re.match(r'^(?:set\s+)?volume\s+(?:to\s+)?(\d+%?|up|down|increase|decrease)$', clean_lower)
            media_match = re.match(r'^(play|pause|resume|next|skip|previous|prev|stop)\s+(?:music|song|track|audio|video|media)$', clean_lower)
            toggle_match = re.match(r'^(?:turn\s+(on|off)|enable|disable|toggle|switch\s+(on|off))\s+(.+)$', clean_lower)
            settings_match = re.match(r'^(?:open|show|go\s+to)\s+(?:([a-zA-Z0-9 _-]+?)\s+)?settings?$', clean_lower)
            yt_match = re.match(r'^(?:search\s+(?:on\s+)?youtube\s+(?:for\s+)?|youtube\s+search\s+)(.+)$', clean_lower)
            search_match = re.match(r'^(?:search|google)\s+(?:for\s+)?(.+)$', clean_lower)
            close_match = re.match(r'^(?:close|kill|exit|stop)\s+(.+)$', clean_lower)
            open_match = re.match(r'^(?:open|launch|start|switch\s+to|focus)\s+(.+)$', clean_lower)

            if vol_match:
                actions_list.append(Action("act_mobile_vol", "mobile_volume", self.engine_id, {
                    "level": vol_match.group(1),
                    "raw": intent
                }))
            elif media_match:
                cmd_word = "play" if media_match.group(1) == "resume" else media_match.group(1)
                actions_list.append(Action("act_mobile_media", "mobile_media", self.engine_id, {
                    "command": cmd_word,
                    "raw": intent
                }))
            elif toggle_match:
                raw_verb = clean_lower
                state = "off" if ("off" in raw_verb.split()[:3] or raw_verb.startswith("disable")) else ("on" if ("on" in raw_verb.split()[:3] or raw_verb.startswith("enable")) else "toggle")
                setting_name = toggle_match.group(3).strip()
                if any(k in setting_name for k in ("flashlight", "flash light", "torch", "light")):
                    actions_list.append(Action("act_mobile_flashlight", "mobile_flashlight", self.engine_id, {
                        "raw": f"{state} {setting_name}"
                    }))
                else:
                    actions_list.append(Action("act_mobile_toggle", "mobile_toggle_setting", self.engine_id, {
                        "setting": setting_name,
                        "state": state,
                        "raw": intent
                    }))
            elif settings_match:
                section = (settings_match.group(1) or "").strip()
                actions_list.append(Action("act_mobile_settings", "mobile_open_settings", self.engine_id, {
                    "setting": section,
                    "raw": intent
                }))
            elif yt_match:
                actions_list.append(Action("act_mobile_yt", "mobile_youtube_search", self.engine_id, {
                    "query": yt_match.group(1).strip(),
                    "raw": intent
                }))
            elif search_match:
                actions_list.append(Action("act_mobile_search", "mobile_web_search", self.engine_id, {
                    "query": search_match.group(1).strip(),
                    "raw": intent
                }))
            elif close_match:
                actions_list.append(Action("act_mobile_close", "mobile_close_app", self.engine_id, {
                    "app_name": close_match.group(1).strip(),
                    "raw": intent
                }))
            elif open_match:
                app_target = open_match.group(1).strip()
                if app_target in ("play storage", "playstorage", "play stor", "play story", "playstory"):
                    app_target = "play store"
                if any(h in app_target for h in ("home screen", "homescreen")) or app_target == "home":
                    actions_list.append(Action("act_mobile_macro", "mobile_macro", self.engine_id, {"raw": "go home"}))
                else:
                    actions_list.append(Action("act_mobile_open_app", "mobile_open_app", self.engine_id, {
                        "app_name": app_target,
                        "raw": intent
                    }))
            elif any(h in clean_lower for h in ("home screen", "homescreen", "go home", "goto home", "go to home")):
                actions_list.append(Action("act_mobile_macro", "mobile_macro", self.engine_id, {"raw": "go home"}))
            else:
                actions_list.append(Action("act_mobile_open_app", "mobile_open_app", self.engine_id, {
                    "app_name": clean_intent,
                    "raw": intent
                }))

        # 4. Mobile Status / Battery / Notifications / Clipboard / Lock / Location / OTP / Selfie
        elif any(kw in intent_lower for kw in ["mobile_notifications", "mobile notification", "phone notification", "read notification", "unread mobile notification"]):
            actions_list.append(Action("act_mobile_notifs", "mobile_notifications", self.engine_id, {}))

        elif any(kw in intent_lower for kw in ["mobile_clipboard", "mobile clipboard", "phone clipboard", "get mobile clipboard"]):
            actions_list.append(Action("act_mobile_clip", "mobile_clipboard", self.engine_id, {"mode": "get"}))

        elif any(kw in intent_lower for kw in ["find my phone", "find my mobile", "ring my phone", "ring my mobile", "mobile_ring"]):
            actions_list.append(Action("act_mobile_ring", "mobile_ring", self.engine_id, {}))

        elif any(kw in intent_lower for kw in ["read my phone", "whats on my phone", "what's on my phone", "read phone screen", "mobile_read_screen"]):
            actions_list.append(Action("act_mobile_read_screen", "mobile_read_screen", self.engine_id, {}))

        elif any(kw in intent_lower for kw in ["flashlight", "torch", "strobe", "disco light", "police light", "sos flash", "heartbeat flash"]):
            actions_list.append(Action("act_mobile_flashlight", "mobile_flashlight", self.engine_id, {"raw": intent_lower}))

        elif any(kw in intent_lower for kw in ["take rear photo", "take a rear photo", "take back photo", "scroll down on phone", "scroll up on phone", "scroll down on mobile", "scroll up on mobile", "go to home screen", "goto home screen", "home screen", "go home", "goto home", "go to home", "turn on hotspot", "open hotspot"]):
            actions_list.append(Action("act_mobile_macro", "mobile_macro", self.engine_id, {"raw": intent}))

        elif any(kw in intent_lower for kw in ["enable auto otp", "disable auto otp", "start auto otp", "stop auto otp"]):
            actions_list.append(Action("act_mobile_auto_otp", "mobile_auto_otp", self.engine_id, {"enable": "enable" in intent_lower or "start" in intent_lower}))

        elif any(kw in intent_lower for kw in ["enable proximity lock", "disable proximity lock", "start proximity lock", "stop proximity lock"]):
            actions_list.append(Action("act_mobile_prox", "mobile_proximity_lock", self.engine_id, {"enable": "enable" in intent_lower or "start" in intent_lower}))

        elif any(kw in intent_lower for kw in ["mobile_unlock", "unlock my phone", "unlock my mobile", "unlock mobile", "unlock phone"]):
            actions_list.append(Action("act_mobile_unlock", "mobile_unlock", self.engine_id, {}))

        elif any(kw in intent_lower for kw in ["mobile_lock", "lock my phone", "lock mobile", "lock phone"]):
            actions_list.append(Action("act_mobile_lock", "mobile_lock", self.engine_id, {}))

        elif any(kw in intent_lower for kw in ["mobile_location", "where is my phone", "where is my mobile", "phone location", "mobile location"]):
            actions_list.append(Action("act_mobile_loc", "mobile_location", self.engine_id, {}))

        elif any(kw in intent_lower for kw in ["mobile_otp", "get otp", "latest otp", "read otp"]):
            actions_list.append(Action("act_mobile_otp", "mobile_otp", self.engine_id, {}))

        elif any(kw in intent_lower for kw in ["send selfie", "take selfie", "take a selfie", "mobile_selfie", "latest photo"]):
            actions_list.append(Action("act_mobile_selfie", "mobile_selfie", self.engine_id, {"raw": intent}))

        elif any(kw in intent_lower for kw in ["mobile_status", "mobile status", "phone status", "phone battery", "mobile battery", "check phone battery"]):
            actions_list.append(Action("act_mobile_status", "mobile_status", self.engine_id, {}))

        # 5. Fallback
        else:
            actions_list.append(Action("act_mobile_call", "mobile_call", self.engine_id, {
                "target": intent,
                "raw": intent
            }))

        if device_key and actions_list:
            for a in actions_list:
                a.parameters["device_key"] = device_key

        return ExecutionPlan("plan_mobile", intent, actions_list, len(actions_list))

    def validate(self, action: Action) -> ValidationResult:
        if action.capability not in self.capabilities:
            return ValidationResult(False, f"Unsupported capability '{action.capability}'")
        return ValidationResult(True)

    def execute(self, action: Action) -> ActionResult:
        start_time = time.time()
        try:
            val_res = self.validate(action)
            if not val_res.is_valid:
                return ActionResult(False, action.action_id, self.engine_id, val_res.reason or "Validation failed")

            cap = action.capability
            params = action.parameters
            self.bridge._active_device_key = params.get("device_key")

            if cap == "mobile_set_device_ip":
                msg = self.bridge.set_device_ip(params.get("device_key", "mummy"), params.get("ip", ""))
                return ActionResult(True, action.action_id, self.engine_id, msg, {"message": msg}, execution_time=time.time() - start_time)

            elif cap == "mobile_call":
                target = params.get("target", "Mummy")
                phone = params.get("phone")
                res = self.bridge.phone_call(target, phone=phone)
                msg = res.get("message", f"Triggered normal phone call to {target}.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_whatsapp_call":
                target = params.get("target", "Mummy")
                call_type = params.get("call_type", "voice")
                phone = params.get("phone")
                res = self.bridge.whatsapp_call(target, call_type=call_type, phone=phone)
                msg = res.get("message", f"Triggered WhatsApp {call_type} call to {target} on mobile.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_open_app":
                app_name = params.get("app_name", "whatsapp")
                res = self.bridge.open_app(app_name)
                msg = res.get("message", f"Opened app '{app_name}' on mobile.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_close_app":
                app_name = params.get("app_name", "")
                res = self.bridge.close_app(app_name)
                msg = res.get("message", f"Closed '{app_name}' on mobile.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_toggle_setting":
                setting = params.get("setting", "")
                state = params.get("state", "toggle")
                res = self.bridge.toggle_setting(setting, state=state)
                msg = res.get("message", f"Toggled {setting} ({state}) on mobile.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_open_settings":
                setting = params.get("setting", "")
                res = self.bridge.open_settings(setting)
                msg = res.get("message", f"Opened {setting or 'main'} settings on mobile.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_web_search":
                query = params.get("query", "")
                res = self.bridge.web_search(query)
                msg = res.get("message", f"Searched '{query}' on mobile.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_youtube_search":
                query = params.get("query", "")
                res = self.bridge.search_youtube(query)
                msg = res.get("message", f"Searched YouTube for '{query}' on mobile.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_install_app":
                app_name = params.get("app_name", "")
                res = self.bridge.install_app(app_name)
                msg = res.get("message", f"Opened Play Store to install '{app_name}' on mobile.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_notifications":
                res = self.bridge.get_notifications()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Fetched notifications."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_clipboard":
                res = self.bridge.get_clipboard()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Fetched mobile clipboard."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_media":
                res = self.bridge.media_control(params.get("command", "play_pause"))
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Controlled mobile media."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_volume":
                res = self.bridge.set_volume(params.get("level", "50"))
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Updated mobile volume."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_ring":
                res = self.bridge.ring_phone()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Ringing phone!"), res, execution_time=time.time() - start_time)

            elif cap == "mobile_read_screen":
                res = self.bridge.read_screen()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Read mobile screen."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_orion_call":
                res = self.bridge.start_orion_call()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Calling your mobile via Orion Call!"), res, execution_time=time.time() - start_time)

            elif cap == "mobile_flashlight":
                raw = params.get("raw", "")
                mode = "on"
                for m in ("off", "stop", "sos", "police", "heartbeat", "pulse", "strobe", "disco", "party", "on"):
                    if m in raw:
                        mode = m
                        break
                res = self.bridge.flashlight(mode)
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", f"Flashlight mode: {mode}"), res, execution_time=time.time() - start_time)

            elif cap == "mobile_macro":
                raw = params.get("raw", "").lower()
                if "hotspot" in raw:
                    res = self.bridge.toggle_hotspot()
                elif "home" in raw:
                    res = self.bridge.go_home()
                elif "scroll" in raw:
                    direction = "up" if "up" in raw else "down"
                    res = self.bridge.scroll_screen(direction)
                else:
                    res = self.bridge.take_rear_photo()
                    if res.get("status") == "success":
                        time.sleep(3.8)
                        photo_res = self.bridge.get_latest_photo()
                        p_msg = photo_res.get("message", "")
                        if p_msg.startswith("__IMAGE_B64__"):
                            import base64
                            b64_data = p_msg[len("__IMAGE_B64__"):]
                            out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "screenshots")
                            os.makedirs(out_dir, exist_ok=True)
                            out_path = os.path.join(out_dir, f"mobile_rear_{int(time.time())}.jpg")
                            with open(out_path, "wb") as f:
                                f.write(base64.b64decode(b64_data))
                            os.startfile(out_path)
                            return ActionResult(True, action.action_id, self.engine_id, f"Captured rear photo and opened it on laptop: {out_path}", {"path": out_path}, execution_time=time.time() - start_time)
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Executed mobile macro."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_auto_otp":
                self._auto_otp_enabled = bool(params.get("enable", True))
                state_str = "enabled" if self._auto_otp_enabled else "disabled"
                return ActionResult(True, action.action_id, self.engine_id, f"Auto-OTP to laptop clipboard {state_str}.", {}, execution_time=time.time() - start_time)

            elif cap == "mobile_proximity_lock":
                self._proximity_lock_enabled = bool(params.get("enable", True))
                state_str = "enabled (PC will auto-lock if phone leaves range)" if self._proximity_lock_enabled else "disabled"
                return ActionResult(True, action.action_id, self.engine_id, f"Proximity auto-lock {state_str}.", {}, execution_time=time.time() - start_time)

            elif cap == "mobile_unlock":
                res = self.bridge.unlock_phone()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Unlocked mobile screen."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_lock":
                res = self.bridge.lock_phone()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Locked mobile screen."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_location":
                res = self.bridge.get_location()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Fetched mobile location."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_otp":
                res = self.bridge.get_otp()
                return ActionResult(True, action.action_id, self.engine_id, res.get("message", "Fetched latest OTP."), res, execution_time=time.time() - start_time)

            elif cap == "mobile_selfie":
                import base64
                import os
                intent_l = (params.get("raw") or "").lower()
                if "latest photo" not in intent_l:
                    self.bridge.take_selfie()
                    time.sleep(3.8)
                photo_res = self.bridge.get_latest_photo()
                msg_str = (photo_res or {}).get("message", "")
                if msg_str.startswith("__IMAGE_B64__"):
                    b64 = msg_str[len("__IMAGE_B64__"):]
                    out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "screenshots")
                    os.makedirs(out_dir, exist_ok=True)
                    out_path = os.path.join(out_dir, f"mobile_photo_{int(time.time())}.jpg")
                    with open(out_path, "wb") as f:
                        f.write(base64.b64decode(b64))
                    try:
                        os.startfile(out_path)
                    except Exception:
                        pass
                    return ActionResult(True, action.action_id, self.engine_id, f"Captured and opened mobile photo on laptop: {out_path}", {"file_path": out_path}, execution_time=time.time() - start_time)
                return ActionResult(True, action.action_id, self.engine_id, msg_str or "Captured selfie on mobile.", photo_res, execution_time=time.time() - start_time)

            elif cap == "mobile_send_sms":
                target = params.get("target", "Contact")
                text = params.get("text", "")
                res = self.bridge.send_sms(target, text)
                msg = res.get("message", f"Sent SMS to {target}.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_status":
                res = self.bridge.get_status()
                msg = res.get("message", "Queried mobile status.")
                return ActionResult(True, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            elif cap == "mobile_ai_query":
                prompt = params.get("prompt", "")
                res = self.bridge.ask_ai(prompt)
                ok = res.get("status") == "success"
                msg = res.get("message", "No response from Orion AI app.")
                return ActionResult(ok, action.action_id, self.engine_id, msg, res, execution_time=time.time() - start_time)

            else:
                return ActionResult(False, action.action_id, self.engine_id, f"Unknown action: {cap}")

        except Exception as e:
            return self.handle_error(e)

    def handle_error(self, error: Exception) -> ActionResult:
        return ActionResult(False, "err_mobile", self.engine_id, f"Mobile Engine error: {error}", error=str(error))

    def shutdown(self) -> None:
        self.initialized = False
