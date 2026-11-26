import socket
import json
import sys

def send_to_mobile(payload, host="127.0.0.1", port=8888):
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.settimeout(5.0)
        s.connect((host, port))
        msg = json.dumps(payload) + "\n"
        s.sendall(msg.encode("utf-8"))
        resp = s.recv(4096).decode("utf-8")
        s.close()
        return resp
    except Exception as e:
        return f"Error: {e}"

if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else "get_status"
    target = sys.argv[2] if len(sys.argv) > 2 else "Mummy"
    call_type = sys.argv[3] if len(sys.argv) > 3 else "voice"

    payload = {
        "action": action,
        "target": target,
        "call_type": call_type,
        "id": "test_cmd"
    }

    print(f"Sending to mobile agent: {payload}")
    result = send_to_mobile(payload)
    print(f"Response from mobile agent:\n{result}")
