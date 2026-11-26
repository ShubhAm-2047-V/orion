"""
Orion Mobile Agent - Lightweight Termux Python Companion.
Run this directly on your Android phone inside Termux without compiling an APK!

Requirements on phone (inside Termux):
  pkg update && pkg install python termux-api
  pip install termux-api

Usage:
  python termux_agent.py
"""
import socket
import json
import subprocess
import re
import os

PORT = 8888

def run_cmd(cmd):
    try:
        res = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=10)
        return res.stdout.strip()
    except Exception as e:
        return str(e)

def resolve_contact_phone(target):
    clean = target.strip().lower()
    # Query Termux contacts if termux-contact-list is installed
    try:
        contacts_raw = run_cmd("termux-contact-list")
        if contacts_raw and contacts_raw.startswith("["):
            contacts = json.loads(contacts_raw)
            for c in contacts:
                name = c.get("name", "").lower()
                if clean in name or name in clean:
                    return c.get("number", "")
    except Exception:
        pass
    return ""

def handle_command(payload):
    action = payload.get("action", "")
    target = payload.get("target", "")
    phone = payload.get("phone", "")
    call_type = payload.get("call_type", "voice")
    app_name = payload.get("app_name", "")

    if action == "phone_call":
        num = phone or resolve_contact_phone(target)
        if not num:
            # Fallback to direct dialer search
            run_cmd(f'am start -a android.intent.action.DIAL')
            return f"Opened dialer for '{target}'"
        # Direct SIM call
        run_cmd(f'termux-telephony-call "{num}"')
        return f"Calling {target} ({num}) via SIM..."

    elif action == "whatsapp_call":
        num = phone or resolve_contact_phone(target)
        clean_num = re.sub(r'\D', '', num)
        if clean_num:
            # Launch WhatsApp conversation
            run_cmd(f'am start -a android.intent.action.VIEW -d "https://wa.me/{clean_num}"')
            return f"Opened WhatsApp for {target} ({clean_num})"
        else:
            run_cmd('am start -n com.whatsapp/.HomeActivity')
            return f"Opened WhatsApp for '{target}'"

    elif action == "open_app":
        pkg_map = {
            "whatsapp": "com.whatsapp",
            "youtube": "com.google.android.youtube",
            "chrome": "com.android.chrome",
            "camera": "com.google.android.GoogleCamera",
            "spotify": "com.spotify.music"
        }
        pkg = pkg_map.get(app_name.lower().strip(), app_name)
        run_cmd(f'monkey -p {pkg} 1')
        return f"Opened {app_name} on mobile."

    elif action == "get_status":
        battery = run_cmd("termux-battery-status")
        return f"Battery Status: {battery}"

    return f"Executed {action} for {target}"

def main():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("0.0.0.0", PORT))
    s.listen(5)
    print(f"==================================================")
    print(f"  ORION MOBILE AGENT (TERMUX COMPANION)")
    print(f"  Listening on port {PORT} for PC Bluetooth / Wi-Fi")
    print(f"==================================================")

    while True:
        conn, addr = s.accept()
        print(f"[CONNECTED] PC connected from {addr[0]}")
        try:
            data = conn.recv(4096).decode("utf-8").strip()
            if data:
                print(f"[RECEIVED] {data}")
                payload = json.loads(data)
                result_msg = handle_command(payload)
                resp = json.dumps({"status": "success", "message": result_msg})
                conn.sendall((resp + "\n").encode("utf-8"))
        except Exception as e:
            print(f"[ERROR] {e}")
        finally:
            conn.close()

if __name__ == "__main__":
    main()
