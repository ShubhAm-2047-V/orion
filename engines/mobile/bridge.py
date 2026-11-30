"""
Mobile Bridge Controller for PC-to-Android Agent Communication.
Supports:
1. Bluetooth Classic RFCOMM (via Windows Paired Bluetooth COM Port / serial)
2. Bluetooth RFCOMM native socket (AF_BLUETOOTH)
3. Local Wi-Fi / Hotspot TCP Socket fallback (port 8888)
"""
import os
import sys
import re
import json
import time
import socket
import logging
from typing import Dict, Any, Optional, List, Tuple

try:
    import serial
    import serial.tools.list_ports
    SERIAL_AVAILABLE = True
except ImportError:
    SERIAL_AVAILABLE = False

logger = logging.getLogger("mobile_bridge")
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("[%(asctime)s] [MobileBridge] %(levelname)s: %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)

CONFIG_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "contacts.json")

class MobileBridge:
    _instance = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super(MobileBridge, cls).__new__(cls)
            cls._instance._init_bridge()
        return cls._instance

    def _init_bridge(self):
        self.config = self._load_config()
        self.active_connection = None
        self.connection_type = None  # "bluetooth_serial", "bluetooth_rfcomm", "wifi_socket"
        self._last_connected_time = 0

    def _load_config(self) -> Dict[str, Any]:
        if os.path.exists(CONFIG_FILE):
            try:
                with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception as e:
                logger.warning(f"Error reading {CONFIG_FILE}: {e}")
        return {
            "contacts": {
                "mummy": {"name": "Mummy", "phone": "", "aliases": ["mom", "maa", "muumy", "mumm", "aai"]},
                "papa": {"name": "Papa", "phone": "", "aliases": ["dad", "father", "daddy", "baba"]}
            },
            "settings": {
                "bluetooth_port": "auto",
                "bluetooth_mac": "",
                "wifi_host": "192.168.1.100",
                "wifi_port": 8888,
                "connection_mode": "bluetooth",
                "timeout_seconds": 15
            }
        }

    def save_config(self):
        try:
            with open(CONFIG_FILE, "w", encoding="utf-8") as f:
                json.dump(self.config, f, indent=2)
        except Exception as e:
            logger.error(f"Failed to save config: {e}")

    def resolve_contact(self, query: str) -> Tuple[str, str]:
        """
        Resolves query to (DisplayName, PhoneNumber).
        Matches against aliases and contacts in contacts.json.
        """
        clean_q = query.strip().lower()
        contacts = self.config.get("contacts", {})

        # Direct key match
        if clean_q in contacts:
            c = contacts[clean_q]
            return c.get("name", query), c.get("phone", "")

        # Alias match
        for key, info in contacts.items():
            name = info.get("name", key)
            if clean_q == name.lower():
                return name, info.get("phone", "")
            aliases = [a.lower() for a in info.get("aliases", [])]
            if clean_q in aliases:
                return name, info.get("phone", "")

        # Fallback: Capitalized query and empty phone (phone app will search native contacts)
        return query.strip().capitalize(), ""

    def scan_bluetooth_ports(self) -> List[Dict[str, str]]:
        """Scans system COM ports for paired Bluetooth Serial links."""
        results = []
        if not SERIAL_AVAILABLE:
            logger.warning("pyserial is not installed.")
            return results

        try:
            ports = list(serial.tools.list_ports.comports())
            for p in ports:
                desc = p.description or ""
                hwid = p.hwid or ""
                is_bt = "bluetooth" in desc.lower() or "bth" in hwid.lower() or "bt" in desc.lower()
                results.append({
                    "port": p.device,
                    "description": desc,
                    "hwid": hwid,
                    "is_bluetooth": is_bt
                })
        except Exception as e:
            logger.error(f"Error scanning COM ports: {e}")
        return results

    def find_best_bluetooth_port(self) -> Optional[str]:
        cfg_port = self.config.get("settings", {}).get("bluetooth_port", "auto")
        if cfg_port and cfg_port != "auto":
            return cfg_port

        ports = self.scan_bluetooth_ports()
        bt_ports = [p["port"] for p in ports if p["is_bluetooth"]]
        if bt_ports:
            return bt_ports[0]  # Return primary paired bluetooth serial port
        if ports:
            return ports[0]["port"]
        return None

    def send_command(self, action: str, target: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """
        Main entry point to transmit a mobile action payload.
        First attempts Bluetooth Serial / RFCOMM, then Wi-Fi socket fallback.
        """
        params = params or {}
        display_name, phone = self.resolve_contact(target)
        if action == "whatsapp_call" and display_name.lower() in ("mummy", "mom", "maa", "muumy", "mumm", "aai"):
            display_name = "Deepa"
        cmd_id = f"mob_{int(time.time() * 1000)}"

        target_phone = (phone or params.get("phone", "") or "").strip()
        clean_digits = re.sub(r'\D', '', target_phone)
        if len(clean_digits) > 13 or len(clean_digits) < 7:
            target_phone = ""

        payload = {
            "id": cmd_id,
            "action": action,
            "target": display_name,
            "phone": target_phone,
            "call_type": params.get("call_type", "normal"),
            "app_name": params.get("app_name", ""),
            "query": params.get("query", ""),
            "message": params.get("message", ""),
            "timestamp": int(time.time())
        }
        for k, v in params.items():
            if k not in payload:
                payload[k] = v

        mode = self.config.get("settings", {}).get("connection_mode", "both")
        res = None

        device_key = params.pop("device_key", None) or getattr(self, "_active_device_key", None)
        if device_key:
            dev_cfg = self.config.get("devices", {}).get(device_key, {})
            configured_host = dev_cfg.get("wifi_host", "")
            fallback_hosts = list(dev_cfg.get("wifi_fallback_hosts", []))
            wifi_port = int(dev_cfg.get("wifi_port", 8888))
            mac = dev_cfg.get("bluetooth_mac", "")
            if not configured_host and not fallback_hosts and not mac:
                return {
                    "id": cmd_id,
                    "status": "error",
                    "message": f"{dev_cfg.get('name', device_key)} IP is not set yet. Open Orion Remote on that phone and say 'set {device_key} phone ip <IP>'."
                }
        else:
            configured_host = self.config.get("settings", {}).get("wifi_host")
            fallback_hosts = list(self.config.get("settings", {}).get("wifi_fallback_hosts", []))
            wifi_port = int(self.config.get("settings", {}).get("wifi_port", 8888))
            mac = self.config.get("settings", {}).get("bluetooth_mac", "")

        # 1. Try Local Wi-Fi / ADB first (fastest when side-by-side)
        local_hosts = []
        if configured_host and not configured_host.startswith("100."):
            local_hosts.append(configured_host)
        if not device_key and "127.0.0.1" not in local_hosts:
            local_hosts.append("127.0.0.1")

        if mode in ("wifi", "both", "bluetooth"):
            for host in local_hosts:
                res = self._send_via_wifi_socket(host, wifi_port, payload)
                if res and res.get("status") == "success":
                    return res

        # 2. Try Bluetooth next (side-by-side when on different Wi-Fi / mobile data)
        if mode in ("bluetooth", "both"):
            if mac and hasattr(socket, "AF_BLUETOOTH"):
                res = self._send_via_bluetooth_socket(mac, payload)
                if res and res.get("status") == "success":
                    return res

            if not device_key:
                bt_port = self.find_best_bluetooth_port()
                if bt_port and SERIAL_AVAILABLE:
                    res = self._send_via_serial(bt_port, payload)
                    if res and res.get("status") == "success":
                        return res

        # 3. Try Tailscale / remote fallback hosts last (for college / away from home)
        remote_hosts = []
        if configured_host and configured_host.startswith("100."):
            remote_hosts.append(configured_host)
        for fh in fallback_hosts:
            if fh not in local_hosts and fh not in remote_hosts:
                remote_hosts.append(fh)

        if mode in ("wifi", "both", "bluetooth"):
            for host in remote_hosts:
                res = self._send_via_wifi_socket(host, wifi_port, payload)
                if res and res.get("status") == "success":
                    if not device_key:
                        self._refresh_local_wifi_ip_async(host, wifi_port)
                    return res

        # If phone is not reachable currently
        tried_hosts = local_hosts + remote_hosts
        err_msg = (
            f"Could not reach mobile phone via Bluetooth or Wi-Fi. "
            f"Ensure Orion Mobile Agent app is running on phone and paired via Bluetooth (or connected to Wi-Fi {tried_hosts}:{wifi_port})."
        )
        logger.warning(err_msg)
        return {
            "id": cmd_id,
            "status": "offline_queued",
            "message": f"Action '{action}' for '{display_name}' prepared. [Mobile Agent Offline: Connect via Bluetooth/Wi-Fi]",
            "payload": payload
        }

    def _send_via_serial(self, port: str, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        timeout = self.config.get("settings", {}).get("timeout_seconds", 10)
        try:
            logger.info(f"Connecting to mobile via Bluetooth COM port {port}...")
            with serial.Serial(port, baudrate=115200, timeout=timeout, write_timeout=timeout) as ser:
                msg_str = json.dumps(payload) + "\n"
                ser.write(msg_str.encode("utf-8"))
                ser.flush()

                # Read response line
                line = ser.readline().decode("utf-8").strip()
                if line:
                    logger.info(f"Received from mobile over Bluetooth: {line}")
                    data = json.loads(line)
                    return data
                return {"status": "success", "message": f"Dispatched '{payload['action']}' to {payload['target']} via Bluetooth serial."}
        except Exception as e:
            logger.info(f"Bluetooth serial on {port} not available: {e}")
            return None

    def _send_via_bluetooth_socket(self, mac: str, payload: Dict[str, Any], channel: int = 4) -> Optional[Dict[str, Any]]:
        if not hasattr(socket, "AF_BLUETOOTH"):
            return None
        
        pref_channel = int(self.config.get("settings", {}).get("bluetooth_channel", channel))
        candidate_channels = []
        for ch in [pref_channel, 4, 3]:
            if ch not in candidate_channels:
                candidate_channels.append(ch)

        for ch in candidate_channels:
            try:
                logger.info(f"Connecting to mobile via Bluetooth RFCOMM socket {mac}:{ch}...")
                sock = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM)
                sock.settimeout(2.5)
                sock.connect((mac, ch))
                if payload.get("action") in ("artemis_task", "autonomous_task", "ask_ai", "llm_query"):
                    sock.settimeout(120.0)
                else:
                    sock.settimeout(6.0)

                msg_str = json.dumps(payload) + "\n"
                sock.sendall(msg_str.encode("utf-8"))

                raw = sock.recv(4096).decode("utf-8").strip()
                sock.close()
                if raw:
                    logger.info(f"Received from mobile RFCOMM: {raw}")
                    return json.loads(raw)
                return {"status": "success", "message": f"Dispatched '{payload['action']}' to {payload['target']} via Bluetooth RFCOMM."}
            except Exception as e:
                logger.info(f"Bluetooth RFCOMM socket on channel {ch} failed: {e}")
                continue
        return None

    def _refresh_local_wifi_ip_async(self, via_host: str, port: int):
        """When reached via Tailscale/fallback, ask phone for its current local Wi-Fi IP and cache it."""
        try:
            ip_res = self._send_via_wifi_socket(via_host, port, {"id": "ip_sync", "action": "get_ip", "target": "device"})
            new_ip = (ip_res or {}).get("message", "").strip()
            known_other_ips = {
                d.get("wifi_host", "").strip()
                for d in self.config.get("devices", {}).values()
                if isinstance(d, dict) and d.get("wifi_host")
            }
            if (
                new_ip
                and "." in new_ip
                and not new_ip.startswith("100.")
                and new_ip not in known_other_ips
                and new_ip != self.config.get("settings", {}).get("wifi_host")
            ):
                self.config.setdefault("settings", {})["wifi_host"] = new_ip
                self.save_config()
                logger.info(f"Updated local wifi_host to {new_ip}")
        except Exception:
            pass

    def _send_via_wifi_socket(self, host: str, port: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        try:
            logger.info(f"Attempting Wi-Fi socket connection to mobile at {host}:{port}...")
            sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            sock.settimeout(0.8)  # fast connect check
            sock.connect((host, port))

            if payload.get("action") in ("artemis_task", "autonomous_task", "ask_ai", "llm_query"):
                sock.settimeout(120.0)
            else:
                sock.settimeout(float(self.config.get("settings", {}).get("timeout_seconds", 10)))

            msg_str = json.dumps(payload) + "\n"
            sock.sendall(msg_str.encode("utf-8"))

            chunks = []
            while True:
                data = sock.recv(4096)
                if not data:
                    break
                chunks.append(data)
                if b"\n" in data:
                    break
            raw = b"".join(chunks).decode("utf-8", errors="replace").strip()
            sock.close()
            if raw:
                logger.info(f"Received from mobile via Wi-Fi: {raw}")
                return json.loads(raw)
            return {"status": "success", "message": f"Dispatched '{payload['action']}' to {payload['target']} via Wi-Fi socket."}
        except Exception as e:
            logger.info(f"Wi-Fi socket connection to {host}:{port} not available: {e}")
            return None

    # Public helper actions
    def phone_call(self, target: str, phone: Optional[str] = None) -> Dict[str, Any]:
        """Trigger normal SIM cellular phone call."""
        return self.send_command("phone_call", target, {"phone": phone or "", "call_type": "normal"})

    def whatsapp_call(self, target: str, call_type: str = "voice", phone: Optional[str] = None) -> Dict[str, Any]:
        """Trigger WhatsApp Voice or Video Call on mobile phone."""
        return self.send_command("whatsapp_call", target, {"call_type": call_type, "phone": phone or ""})

    def open_app(self, app_name: str) -> Dict[str, Any]:
        """Open an application on the mobile phone."""
        return self.send_command("open_app", app_name, {"app_name": app_name})

    def go_home(self) -> Dict[str, Any]:
        """Return to the mobile home screen."""
        return self.send_command("go_home", "home")

    def close_app(self, app_name: str) -> Dict[str, Any]:
        """Close an application on the mobile phone."""
        res = self.send_command("close_app", app_name, {"app_name": app_name})
        if res and ("unknown action" in res.get("message", "").lower()):
            # Fallback for earlier APK builds running on phone:
            # Bringing Orion Mobile Agent to foreground closes/minimizes the third-party app
            fallback = self.send_command("open_app", "Orion", {"app_name": "Orion"})
            if fallback and fallback.get("status") == "success":
                fallback["message"] = f"Closed {app_name} on mobile screen."
                return fallback
        return res

    def search_youtube(self, query: str) -> Dict[str, Any]:
        """Search YouTube on the mobile phone."""
        if not query or not query.strip():
            return self.open_app("youtube")
        res = self.send_command("search_youtube", "youtube", {"query": query, "app_name": "youtube"})
        if res and ("unknown action" in res.get("message", "").lower()):
            # Fallback for earlier companion versions
            fallback = self.send_command("open_app", "youtube", {"query": query, "app_name": "youtube"})
            if fallback and fallback.get("status") == "success":
                fallback["message"] = f"Opened YouTube on mobile and searched for '{query}'."
                return fallback
        return res

    def take_selfie(self) -> Dict[str, Any]:
        """Open front camera, switch to selfie mode, and capture photo on mobile."""
        res = self.send_command("take_selfie", "camera", {"app_name": "camera", "mode": "selfie"})
        if res and ("unknown action" in res.get("message", "").lower()):
            fallback = self.send_command("open_app", "camera", {"app_name": "camera"})
            if fallback and fallback.get("status") == "success":
                fallback["message"] = "Opened camera on mobile. (Auto-selfie requires updated companion app)"
                return fallback
        return res

    def send_sms(self, target: str, message: str, phone: Optional[str] = None) -> Dict[str, Any]:
        """Send regular SMS from the mobile phone."""
        return self.send_command("send_sms", target, {"message": message, "phone": phone or ""})

    def get_status(self) -> Dict[str, Any]:
        """Query mobile phone status (battery, network, bluetooth)."""
        return self.send_command("get_status", "device")

    def web_search(self, query: str) -> Dict[str, Any]:
        """Search Google on the mobile phone browser."""
        return self.send_command("web_search", "browser", {"query": query})

    def open_settings(self, setting: str = "") -> Dict[str, Any]:
        """Open a specific Android Settings page on mobile."""
        return self.send_command("open_settings", setting or "settings", {"setting": setting})

    def toggle_setting(self, setting: str, state: str = "toggle") -> Dict[str, Any]:
        """Turn on/off wifi, bluetooth, hotspot, flashlight, location, airplane, or mute on mobile."""
        return self.send_command("toggle_setting", setting, {"setting": setting, "state": state})

    def install_app(self, app_name: str) -> Dict[str, Any]:
        """Open Google Play Store and install an app on mobile."""
        return self.send_command("install_app", app_name, {"app_name": app_name})

    def notify(self, title: str, message: str) -> Dict[str, Any]:
        """Show a readable Orion notification on the mobile phone."""
        return self.send_command("notify", title or "Orion", {"title": title or "Orion", "message": message})

    def set_clipboard(self, text: str, open_url: bool = False) -> Dict[str, Any]:
        """Copy text or URL to mobile clipboard (and optionally open URL)."""
        return self.send_command("set_clipboard", "clipboard", {"text": text, "open_url": open_url})

    def get_clipboard(self) -> Dict[str, Any]:
        """Read current mobile clipboard text."""
        return self.send_command("get_clipboard", "clipboard")

    def get_latest_photo(self) -> Dict[str, Any]:
        """Fetch latest photo from mobile as base64 JPEG."""
        return self.send_command("get_latest_photo", "camera")

    def get_notifications(self) -> Dict[str, Any]:
        """Read recent notifications from mobile."""
        return self.send_command("get_notifications", "notifications")

    def media_control(self, command: str) -> Dict[str, Any]:
        """Control mobile media playback (play_pause, next, previous, stop)."""
        return self.send_command("media_control", command, {"command": command})

    def set_volume(self, level: str) -> Dict[str, Any]:
        """Set or adjust mobile media volume (0-100, up, down)."""
        return self.send_command("set_volume", str(level), {"level": str(level)})

    def send_file(self, file_path: str) -> Dict[str, Any]:
        """Send a local PC file to mobile Downloads/Orion folder."""
        import base64
        if not os.path.isfile(file_path):
            return {"status": "error", "message": f"File not found: {file_path}"}
        if os.path.getsize(file_path) > 15 * 1024 * 1024:
            return {"status": "error", "message": "File exceeds 15 MB limit for mobile transfer."}
        with open(file_path, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        return self.send_command("receive_file", os.path.basename(file_path), {
            "file_name": os.path.basename(file_path),
            "file_base64": b64,
        })

    def lock_phone(self) -> Dict[str, Any]:
        """Lock the mobile phone screen remotely."""
        return self.send_command("lock_phone", "device")

    def unlock_phone(self) -> Dict[str, Any]:
        """Wake and unlock the mobile phone screen remotely (requires Swipe lock or Smart Lock / Extend Unlock)."""
        return self.send_command("unlock_phone", "device")

    def ring_phone(self) -> Dict[str, Any]:
        """Ring phone at max alarm volume, blink flashlight, and return GPS location."""
        return self.send_command("ring_phone", "device")

    def read_screen(self) -> Dict[str, Any]:
        """Read active app and visible UI text from mobile screen via Accessibility."""
        return self.send_command("read_screen", "screen")

    def take_rear_photo(self) -> Dict[str, Any]:
        """Open rear camera on mobile and capture a photo."""
        return self.send_command("take_rear_photo", "camera")

    def scroll_screen(self, direction: str = "down") -> Dict[str, Any]:
        """Scroll mobile screen (up/down/left/right)."""
        return self.send_command("scroll_screen", "screen", {"direction": direction})

    def set_device_ip(self, device_key: str, ip: str) -> str:
        """Save a target mobile device's Wi-Fi or Tailscale IP into contacts.json."""
        devices = self.config.setdefault("devices", {})
        dev = devices.setdefault(device_key, {
            "name": f"{device_key.title()}'s Mobile",
            "wifi_host": "",
            "wifi_fallback_hosts": [],
            "wifi_port": 8888,
            "bluetooth_mac": ""
        })
        if ip.startswith("100."):
            fallbacks = dev.setdefault("wifi_fallback_hosts", [])
            if ip not in fallbacks:
                fallbacks.insert(0, ip)
            if not dev.get("wifi_host"):
                dev["wifi_host"] = ip
        else:
            dev["wifi_host"] = ip
        self._save_config()
        return f"Saved {dev.get('name', device_key)} IP as {ip}:8888."

    def toggle_hotspot(self) -> Dict[str, Any]:
        """Open Mobile Hotspot & Tethering settings on phone."""
        return self.send_command("toggle_hotspot", "settings")

    def flashlight(self, mode: str = "on") -> Dict[str, Any]:
        """Control mobile flashlight or run a theme (on, off, strobe, disco, sos, police, heartbeat)."""
        return self.send_command("flashlight", "device", {"mode": mode})

    def start_orion_call(self, greeting: str = "", caller: str = "Orion AI") -> Dict[str, Any]:
        """Ring the target phone with an interactive Orion Call screen to talk live."""
        return self.send_command("start_orion_call", caller, {"greeting": greeting, "caller": caller})

    def get_location(self) -> Dict[str, Any]:
        """Get last known GPS location + Google Maps link from mobile."""
        return self.send_command("get_location", "device")

    def get_otp(self) -> Dict[str, Any]:
        """Get latest OTP detected in mobile notifications."""
        return self.send_command("get_otp", "notifications")

    def get_battery_alert(self) -> Dict[str, Any]:
        """Get mobile battery percentage and charging status."""
        return self.send_command("get_battery_alert", "device")

    def ask_ai(self, prompt: str, system_prompt: str = "") -> Dict[str, Any]:
        """Query Orion AI's local on-device Gemma 4 E2B model from PC Orion."""
        return self.send_command("ask_ai", "orion_ai", {
            "prompt": prompt,
            "system_prompt": system_prompt,
        })

if __name__ == "__main__":
    import argparse
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass

    parser = argparse.ArgumentParser()
    parser.add_argument("--action", type=str, default="phone_call")
    parser.add_argument("--target", type=str, default="Mummy")
    parser.add_argument("--phone", type=str, default="")
    parser.add_argument("--call-type", type=str, default="voice")
    parser.add_argument("--params", type=str, default="{}")
    args = parser.parse_args()

    try:
        p_dict = json.loads(args.params)
    except Exception:
        p_dict = {}

    phone = args.phone or p_dict.get("phone", "")
    call_type = args.call_type or p_dict.get("call_type", "voice")

    bridge = MobileBridge()
    action = args.action
    target = args.target

    if action == "phone_call":
        result = bridge.phone_call(target, phone=phone)
    elif action == "whatsapp_call":
        result = bridge.whatsapp_call(target, call_type=call_type, phone=phone)
    elif action == "open_app":
        result = bridge.open_app(target)
    elif action == "close_app":
        result = bridge.close_app(target)
    elif action in ("search_youtube", "youtube_search"):
        yt_q = p_dict.get("query") or (target if target.lower() != "youtube" else "") or ""
        result = bridge.search_youtube(yt_q)
    elif action in ("take_selfie", "selfie", "take_photo"):
        result = bridge.take_selfie()
    elif action == "send_sms":
        result = bridge.send_sms(target, p_dict.get("message", ""), phone=p_dict.get("phone"))
    elif action == "get_status":
        result = bridge.get_status()
    elif action == "web_search":
        result = bridge.web_search(p_dict.get("query", target))
    elif action == "open_settings":
        result = bridge.open_settings(p_dict.get("setting", target))
    elif action == "toggle_setting":
        result = bridge.toggle_setting(p_dict.get("setting", target), state=p_dict.get("state", "toggle"))
    elif action == "install_app":
        result = bridge.install_app(p_dict.get("app_name", target))
    elif action == "notify":
        result = bridge.notify(p_dict.get("title", target), p_dict.get("message", ""))
    elif action == "set_clipboard":
        result = bridge.set_clipboard(p_dict.get("text", target), open_url=bool(p_dict.get("open_url", False)))
    elif action == "get_clipboard":
        result = bridge.get_clipboard()
    elif action == "get_latest_photo":
        result = bridge.get_latest_photo()
    elif action == "get_notifications":
        result = bridge.get_notifications()
    elif action == "media_control":
        result = bridge.media_control(p_dict.get("command", target))
    elif action == "set_volume":
        result = bridge.set_volume(p_dict.get("level", target))
    elif action == "send_file":
        result = bridge.send_file(p_dict.get("file_path", target))
    elif action == "ask_ai":
        result = bridge.ask_ai(p_dict.get("prompt", target), system_prompt=p_dict.get("system_prompt", ""))
    else:
        result = {"status": "error", "message": f"Unknown action {action}"}

    print("__JSON_START__" + json.dumps(result) + "__JSON_END__")

