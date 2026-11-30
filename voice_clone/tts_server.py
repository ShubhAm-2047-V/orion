import asyncio
import io
import json
import os
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VOICE_DIR = os.path.dirname(os.path.abspath(__file__))
REF_AUDIO = os.path.join(VOICE_DIR, "my_voice.wav")
REF_TEXT = (
    "Hey, this is Shubham speaking. Good morning! Can you check my schedule "
    "for today, open WhatsApp, and send a quick message? Everything is running "
    "smoothly on Orion, and the connection is crystal clear. Let's get started right now."
)

_f5_model = None
_f5_lock = threading.Lock()
_f5_loading = False
_f5_error = None


def _load_f5_async():
    global _f5_model, _f5_loading, _f5_error
    if _f5_loading or _f5_model is not None:
        return
    _f5_loading = True
    try:
        import torch
        from f5_tts.api import F5TTS

        device = "cuda" if torch.cuda.is_available() else "cpu"
        print(f"[VoiceClone] Loading F5-TTS on {device}...")
        model = F5TTS(device=device)
        with _f5_lock:
            _f5_model = model
        print("[VoiceClone] F5-TTS ready!")
    except Exception as e:
        _f5_error = str(e)
        print(f"[VoiceClone] F5-TTS load note (using edge-tts fallback): {e}")
    finally:
        _f5_loading = False


def synthesize_cloned_wav(text: str) -> tuple[bytes, str]:
    """Synthesize speech using F5-TTS voice clone, falling back to edge-tts MP3."""
    if _f5_model is not None and os.path.exists(REF_AUDIO):
        try:
            import soundfile as sf

            with _f5_lock:
                wav, sr, _ = _f5_model.infer(
                    ref_file=REF_AUDIO,
                    ref_text=REF_TEXT,
                    gen_text=text,
                    nfe_step=16,
                    speed=1.05,
                )
            buf = io.BytesIO()
            sf.write(buf, wav, sr, format="WAV", subtype="PCM_16")
            return buf.getvalue(), "audio/wav"
        except Exception as e:
            print(f"[VoiceClone] F5-TTS infer fallback: {e}")

    # Fast neural fallback via edge-tts
    import edge_tts

    async def _gen():
        comm = edge_tts.Communicate(text, "en-IN-PrabhatNeural")
        out = bytearray()
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                out.extend(chunk["data"])
        return bytes(out)

    audio_bytes = asyncio.run(_gen())
    return audio_bytes, "audio/mpeg"


class TTSHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def do_GET(self):
        if self.path == "/health":
            payload = json.dumps({
                "status": "ok",
                "f5_ready": _f5_model is not None,
                "f5_loading": _f5_loading,
                "f5_error": _f5_error,
                "ref_audio": os.path.exists(REF_AUDIO),
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        self.send_response(404)
        self.end_headers()

    def do_POST(self):
        if self.path != "/tts":
            self.send_response(404)
            self.end_headers()
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            data = json.loads(raw.decode("utf-8", errors="replace") or "{}")
            text = (data.get("text") or "").strip()
            if not text:
                self.send_response(400)
                self.end_headers()
                return

            audio_bytes, mime = synthesize_cloned_wav(text)
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(audio_bytes)))
            self.end_headers()
            self.wfile.write(audio_bytes)
        except Exception as e:
            err = json.dumps({"error": str(e)}).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)


if __name__ == "__main__":
    threading.Thread(target=_load_f5_async, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", 8002), TTSHandler)
    print("[VoiceClone] TTS server listening on http://0.0.0.0:8002")
    server.serve_forever()

