"""
Command-line test utility for Orion Mobile Agent Bridge.
Usage:
  python test_mobile_bridge.py --scan
  python test_mobile_bridge.py --call Mummy
  python test_mobile_bridge.py --whatsapp Mummy
  python test_mobile_bridge.py --status
"""
import sys
import os
import argparse
import json

# Add workspace root to sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

from engines.mobile.bridge import MobileBridge


def main():
    parser = argparse.ArgumentParser(description="Test Orion Mobile Agent Bridge")
    parser.add_argument("--scan", action="store_true", help="Scan for paired Bluetooth COM ports")
    parser.add_argument("--call", type=str, help="Trigger normal cellular phone call to contact name/number")
    parser.add_argument("--whatsapp", type=str, help="Trigger WhatsApp voice call to contact name/number")
    parser.add_argument("--app", type=str, help="Open app on mobile (e.g. whatsapp, youtube)")
    parser.add_argument("--status", action="store_true", help="Check mobile device status/battery")
    parser.add_argument("--set-port", type=str, help="Set Bluetooth COM port in config (e.g. COM4)")
    parser.add_argument("--set-wifi", type=str, help="Set mobile Wi-Fi IP in config (e.g. 192.168.1.5)")

    args = parser.parse_args()
    bridge = MobileBridge()

    if args.scan:
        print("\n🔍 Scanning for Bluetooth COM Ports...")
        ports = bridge.scan_bluetooth_ports()
        if not ports:
            print("No COM ports found. Ensure Bluetooth device is paired with Windows.")
        for p in ports:
            bt_flag = " [BLUETOOTH] 📱" if p["is_bluetooth"] else ""
            print(f"• {p['port']}: {p['description']}{bt_flag}")
        best = bridge.find_best_bluetooth_port()
        print(f"\nRecommended Bluetooth port: {best}")
        return

    if args.set_port:
        bridge.config.setdefault("settings", {})["bluetooth_port"] = args.set_port
        bridge.save_config()
        print(f"Saved Bluetooth port: {args.set_port}")
        return

    if args.set_wifi:
        bridge.config.setdefault("settings", {})["wifi_host"] = args.set_wifi
        bridge.save_config()
        print(f"Saved Wi-Fi Host: {args.set_wifi}")
        return

    if args.call:
        print(f"\n📞 Initiating Normal Cellular Call to '{args.call}'...")
        res = bridge.phone_call(args.call)
        print(json.dumps(res, indent=2))
        return

    if args.whatsapp:
        print(f"\n💬📞 Initiating WhatsApp Call to '{args.whatsapp}'...")
        res = bridge.whatsapp_call(args.whatsapp)
        print(json.dumps(res, indent=2))
        return

    if args.app:
        print(f"\n📱 Opening App '{args.app}' on mobile...")
        res = bridge.open_app(args.app)
        print(json.dumps(res, indent=2))
        return

    if args.status:
        print("\n🔋 Querying Mobile Device Status...")
        res = bridge.get_status()
        print(json.dumps(res, indent=2))
        return

    parser.print_help()

if __name__ == "__main__":
    main()
