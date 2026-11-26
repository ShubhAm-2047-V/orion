"""
Mobile Agent Specialized Engine for Orion / JARVIS.
Integrates mobile device actions (Phone Call, WhatsApp Call, Open App, SMS, Battery)
over Bluetooth RFCOMM and Wi-Fi socket.
"""
import time
import re
from typing import Dict, Any, List, Optional
from engines.base import BaseEngine, Action, ActionResult, ValidationResult, ExecutionPlan
from engines.mobile.bridge import MobileBridge

class MobileEngine(BaseEngine):
    engine_id = "mobile"
    name = "Mobile Agent Engine"
    description = "Controls Android mobile phone via Bluetooth and Wi-Fi to execute cellular phone calls, WhatsApp search and call, app launching, SMS, and device diagnostics."
    capabilities = [
        "mobile_call",
        "mobile_whatsapp_call",
        "mobile_open_app",
        "mobile_send_sms",
        "mobile_status",
        "mobile_connect"
    ]

    def __init__(self):
        super().__init__()
        self.bridge = MobileBridge()

    def initialize(self) -> bool:
        self.initialized = True
        return True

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

        # WhatsApp search & call on mobile
        if ("whatsapp" in intent_lower and "call" in intent_lower) or "open whatsapp and" in intent_lower:
            return True

        # Mobile / Phone specific keywords
        if any(kw in intent_lower for kw in [
            "on phone", "on mobile", "mobile call", "phone call", "normal call", "cellular call",
            "dial ", "mobile status", "phone status", "phone battery", "mobile battery"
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

        # 1. WhatsApp Search & Call on Mobile
        if intent_lower.startswith("mobile_whatsapp_call") or ("whatsapp" in intent_lower and "call" in intent_lower) or "open whatsapp and" in intent_lower:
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

        # 2. Normal Cellular Phone Call ("call mummy", "phone call mummy", "mobile_call mummy")
        elif intent_lower.startswith("mobile_call") or any(intent_lower.startswith(prefix) for prefix in ["call ", "call to ", "phone call ", "normal call ", "dial "]):
            clean_t = re.sub(r'^mobile_call\s*', '', intent, flags=re.IGNORECASE).strip()
            match = re.match(r'^(?:make\s+(?:a\s+)?call|phone\s+call|normal\s+call|call|dial)\s+(?:to\s+)?([a-zA-Z0-9_\s+@.-]+)$', clean_t, re.IGNORECASE)
            target = match.group(1).strip() if match else (clean_t or "Mummy")
            actions_list.append(Action("act_mobile_call", "mobile_call", self.engine_id, {
                "target": target or "Mummy",
                "raw": intent
            }))


        # 3. Mobile App Launch ("open youtube on mobile", "open camera on phone")
        elif "on mobile" in intent_lower or "on phone" in intent_lower:
            match = re.search(r'(?:open|launch|start)\s+([a-zA-Z0-9_\-\.\s]+?)\s+(?:on\s+mobile|on\s+phone)', intent, re.IGNORECASE)
            app_name = match.group(1).strip() if match else "whatsapp"
            actions_list.append(Action("act_mobile_open_app", "mobile_open_app", self.engine_id, {
                "app_name": app_name,
                "raw": intent
            }))

        # 4. Mobile Status / Battery
        elif any(kw in intent_lower for kw in ["mobile status", "phone status", "phone battery", "mobile battery"]):
            actions_list.append(Action("act_mobile_status", "mobile_status", self.engine_id, {}))

        # 5. Fallback
        else:
            actions_list.append(Action("act_mobile_call", "mobile_call", self.engine_id, {
                "target": intent,
                "raw": intent
            }))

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

            if cap == "mobile_call":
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

            else:
                return ActionResult(False, action.action_id, self.engine_id, f"Unknown action: {cap}")

        except Exception as e:
            return self.handle_error(e)

    def handle_error(self, error: Exception) -> ActionResult:
        return ActionResult(False, "err_mobile", self.engine_id, f"Mobile Engine error: {error}", error=str(error))

    def shutdown(self) -> None:
        self.initialized = False
