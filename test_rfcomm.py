import socket
import json
import time

mac = "34:1c:f0:01:42:24"
payload = json.dumps({"action": "get_status", "target": "device"}) + "\n"

for ch in [2, 3, 4]:
    print(f"\n--- Testing Channel {ch} ---")
    try:
        s = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM)
        s.settimeout(2.5)
        s.connect((mac, ch))
        print(f"Connected to Ch {ch}!")
        s.sendall(payload.encode("utf-8"))
        resp = s.recv(1024).decode("utf-8").strip()
        print(f"Ch {ch} Response: {resp}")
        s.close()
        break
    except Exception as e:
        print(f"Ch {ch} error: {e}")
