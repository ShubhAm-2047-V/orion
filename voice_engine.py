import sys
import re
import time
import json
import os
import threading

_mic_lock = threading.Lock()
_manual_listen_requested = threading.Event()

try:
    import speech_recognition as sr
except ImportError:
    sr = None

def load_voice_config():
    """
    Loads voice settings from config.json with safe fallbacks.
    """
    try:
        from actions import load_config
        config = load_config()
    except Exception:
        config = {}
    
    voice_cfg = config.get("voice", {})
    
    # Defaults
    lang = voice_cfg.get("language", "en-IN")
    energy_threshold = voice_cfg.get("energy_threshold", 300)
    dynamic_energy = voice_cfg.get("dynamic_energy_threshold", True)
    pause_threshold = voice_cfg.get("pause_threshold", 0.8)
    phrase_threshold = voice_cfg.get("phrase_threshold", 0.3)
    dynamic_damping = voice_cfg.get("dynamic_energy_adjustment_damping", 0.15)
    dynamic_ratio = voice_cfg.get("dynamic_energy_adjustment_ratio", 1.5)
    
    return {
        "language": lang,
        "energy_threshold": energy_threshold,
        "dynamic_energy_threshold": dynamic_energy,
        "pause_threshold": pause_threshold,
        "phrase_threshold": phrase_threshold,
        "dynamic_energy_adjustment_damping": dynamic_damping,
        "dynamic_energy_adjustment_ratio": dynamic_ratio
    }

def get_speech_recognizer_and_mic():
    if sr is None:
        return None, None, "The 'speechrecognition' or 'pyaudio' package is not installed."
    
    try:
        recognizer = sr.Recognizer()
        cfg = load_voice_config()
        
        # Configure initial thresholds
        recognizer.energy_threshold = cfg["energy_threshold"]
        recognizer.dynamic_energy_threshold = cfg["dynamic_energy_threshold"]
        recognizer.dynamic_energy_adjustment_damping = cfg["dynamic_energy_adjustment_damping"]
        recognizer.dynamic_energy_adjustment_ratio = cfg["dynamic_energy_adjustment_ratio"]
        recognizer.pause_threshold = cfg["pause_threshold"]
        recognizer.phrase_threshold = cfg["phrase_threshold"]
        
        # Test finding microphone
        mic_list = sr.Microphone.list_microphone_names()
        if not mic_list:
            return None, None, "No recording microphone hardware detected on this PC."
            
        microphone = sr.Microphone()
        return recognizer, microphone, None
    except Exception as e:
        return None, None, f"Failed to initialize voice hardware: {e}"

def listen_for_command(timeout=5, phrase_time_limit=5):
    """
    Listens for a single voice command from the microphone and returns recognized text.
    Returns None if recognition fails or is not possible.
    """
    from actions import speak, is_speaking
    from gui import ui_state
    
    rec, mic, err = get_speech_recognizer_and_mic()
    if err:
        speak(f"Voice error: {err}")
        return None

    _manual_listen_requested.set()
    try:
        speak("Listening... Please speak your command.")
        # Wait for TTS prompt to finish before opening mic to avoid echo
        while is_speaking():
            time.sleep(0.1)
        ui_state.set_state("listening", "Listening for command...")
        
        cfg = load_voice_config()
        with _mic_lock:
            with mic as source:
                # Adjust for ambient noise
                rec.adjust_for_ambient_noise(source, duration=0.8)
                if rec.energy_threshold > 800:
                    rec.energy_threshold = 800
                elif rec.energy_threshold < 100:
                    rec.energy_threshold = 100
                    
                audio = rec.listen(source, timeout=timeout, phrase_time_limit=phrase_time_limit)
            
        speak("Processing voice command...")
        ui_state.set_state("processing", "Processing voice...")
        
        # Recognize speech using Google Speech API with configured language
        text = rec.recognize_google(audio, language=cfg["language"])
        ui_state.set_state("idle", "System Online")
        return text
    except sr.WaitTimeoutError:
        speak("Listening timed out. No speech was detected.")
        ui_state.set_state("idle", "System Online")
        return None
    except sr.UnknownValueError:
        speak("I could not understand the audio. Please try again clearly.")
        ui_state.set_state("idle", "System Online")
        return None
    except sr.RequestError as e:
        speak(f"Could not request voice results from recognition service: {e}")
        ui_state.set_state("idle", "System Online")
        return None
    except Exception as e:
        speak(f"An unexpected error occurred during listening: {e}")
        ui_state.set_state("idle", "System Online")
        return None
    finally:
        _manual_listen_requested.clear()

def voice_loop_mode():
    """
    Enters a continuous loop listening for commands sequentially.
    """
    from actions import speak
    from main import parse_and_execute
    from gui import ui_state
    
    rec, mic, err = get_speech_recognizer_and_mic()
    if err:
        speak(f"Voice loop error: {err}")
        return
        
    speak("Entering continuous voice command loop. Say 'stop listening' or press Ctrl+C to exit.")
    
    cfg = load_voice_config()
    
    while True:
        try:
            if not ui_state.voice_active:
                time.sleep(0.5)
                continue
                
            ui_state.set_state("listening", "Listening...")
            with mic as source:
                # Adjust for ambient noise
                rec.adjust_for_ambient_noise(source, duration=0.8)
                if rec.energy_threshold > 800:
                    rec.energy_threshold = 800
                elif rec.energy_threshold < 100:
                    rec.energy_threshold = 100
                    
                print("\n[Voice Mode]: Listening...")
                audio = rec.listen(source, timeout=3, phrase_time_limit=5)
                
            print("[Voice Mode]: Processing...")
            ui_state.set_state("processing", "Processing voice...")
            command_text = rec.recognize_google(audio, language=cfg["language"]).strip()
            
            # Print voice input clearly
            print(f"\033[32m[USER] (Voice):\033[0m {command_text}")
            
            # Check for exit commands
            command_lower = command_text.lower()
            if command_lower in ["stop listening", "exit voice", "quit voice", "stop voice"]:
                speak("Exiting continuous voice mode.")
                ui_state.set_state("idle", "System Online")
                break
                
            # Execute command
            parse_and_execute(command_text)
            ui_state.set_state("idle", "System Online")
            
        except sr.WaitTimeoutError:
            ui_state.set_state("idle", "System Online")
            continue
        except sr.UnknownValueError:
            print("[Voice Mode]: Audio not recognized.")
            ui_state.set_state("idle", "System Online")
            continue
        except sr.RequestError as e:
            speak(f"Voice network error: {e}")
            ui_state.set_state("idle", "System Online")
            break
        except KeyboardInterrupt:
            speak("Voice mode interrupted.")
            ui_state.set_state("idle", "System Online")
            break
        except Exception as e:
            print(f"[Voice Mode] Error: {e}")
            ui_state.set_state("idle", "System Online")
            continue

def always_listening_loop():
    import speech_recognition as sr
    import re
    import time
    from actions import speak, is_speaking
    from main import parse_and_execute
    from gui import ui_state
    
    rec, mic, err = get_speech_recognizer_and_mic()
    if err:
        print(f"\n[JARVIS]: Voice hardware error: {err}")
        speak("Voice hardware error, sir. Falling back to text mode.")
        ui_state.set_state("idle", "Voice Error - Text Mode Active")
        ui_state.voice_active = False
        return
        
    cfg = load_voice_config()
    print("\n\033[36m[JARVIS]: Calibrating microphone for ambient noise...\033[0m")
    ui_state.set_state("processing", "Calibrating mic...")
    try:
        with _mic_lock:
            with mic as source:
                rec.adjust_for_ambient_noise(source, duration=1.0)
                
                # Clamp the calibrated energy threshold to prevent desensitization
                if rec.energy_threshold > 800:
                    rec.energy_threshold = 800
                elif rec.energy_threshold < 100:
                    rec.energy_threshold = 100
                    
                rec.pause_threshold = cfg["pause_threshold"]
                rec.phrase_threshold = cfg["phrase_threshold"]
                rec.dynamic_energy_threshold = cfg["dynamic_energy_threshold"]
                rec.dynamic_energy_adjustment_damping = cfg["dynamic_energy_adjustment_damping"]
                rec.dynamic_energy_adjustment_ratio = cfg["dynamic_energy_adjustment_ratio"]
    except Exception as e:
        print(f"[JARVIS]: Calibration warning: {e}")
        
    ui_state.set_state("idle", "System Online")
    print(f"\033[36m[JARVIS]: Configured Language: {cfg['language']} | Calibrated Energy Threshold: {rec.energy_threshold:.0f} | Pause Threshold: {rec.pause_threshold}s\033[0m")
    print("\033[36m[JARVIS]: Always-listening mode active. Say 'Jarvis ...' or 'Orion ...' to command.\033[0m")
    
    # Expanded wake words to catch common voice recognition typos/phonetic mistakes
    wake_words = [
        "jarvis", "javis", "travis", "garvis", "jarves", "jarvees", "charvis", "arvis", "jarv",
        "service", "device", "driver", "traverse", "garbage", "jaise", "jobless", "janice",
        "chavez", "jaws", "jarbis", "charlie", "java", "arves", "jervis",
        "orion", "orian", "aryan", "aaryan"
    ]
    
    while True:
        try:
            # Pause listening if muted, speaking (echo suppression), or manual mic button is active
            if not ui_state.voice_active or is_speaking() or _manual_listen_requested.is_set():
                time.sleep(0.5)
                continue

            command_to_execute = None
            command_label = "Voice"

            with _mic_lock:
                if not ui_state.voice_active or is_speaking() or _manual_listen_requested.is_set():
                    continue

                with mic as source:
                    status_printed = False
                    while ui_state.voice_active and not is_speaking() and not _manual_listen_requested.is_set():
                        # Keep dynamic energy threshold bounded so background noise/TTS never makes Orion deaf
                        if rec.energy_threshold > 800:
                            rec.energy_threshold = 800
                        elif rec.energy_threshold < 100:
                            rec.energy_threshold = 100

                        ui_state.set_state("listening", "Listening for 'Orion'...")
                        if not status_printed:
                            print("\r\033[K[Status: Listening for 'Orion' / 'Jarvis']...", end="", flush=True)
                            status_printed = True

                        try:
                            audio = rec.listen(source, timeout=4.0, phrase_time_limit=10)
                        except sr.WaitTimeoutError:
                            continue

                        # Re-check after blocking listen
                        if not ui_state.voice_active or is_speaking() or _manual_listen_requested.is_set():
                            break

                        print("\r\033[K[Status: Processing audio]...", end="", flush=True)
                        ui_state.set_state("processing", "Processing wake word...")
                        status_printed = False

                        try:
                            text = rec.recognize_google(audio, language=cfg["language"]).strip()
                        except sr.UnknownValueError:
                            ui_state.set_state("idle", "System Online")
                            continue

                        if not text:
                            ui_state.set_state("idle", "System Online")
                            continue

                        print(f"\r\033[K\033[90m[Heard]: {text}\033[0m", flush=True)
                        try:
                            with open(os.path.join(os.path.dirname(__file__), "speech_debug.log"), "a", encoding="utf-8") as dbg:
                                dbg.write(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] HEARD: {text}\n")
                        except Exception:
                            pass
                        text_lower = text.lower()
                        clean_text_lower = re.sub(r'[^\w\s]', '', text_lower).strip()
                        
                        wake_word_detected = False
                        detected_wake = ""
                        for ww in wake_words:
                            if re.search(r'\b' + re.escape(ww) + r'\b', clean_text_lower):
                                wake_word_detected = True
                                detected_wake = ww
                                break
                        
                        if wake_word_detected:
                            ui_state.set_state("heard_wake", "Heard 'Orion'...")
                            match = re.search(rf'\b{re.escape(detected_wake)}\b[,\s]*(.*)', text, re.IGNORECASE)
                            if match:
                                orig_command = match.group(1).strip()
                                
                                if not orig_command:
                                    speak("Yes, sir?")
                                    while is_speaking():
                                        time.sleep(0.1)
                                    ui_state.set_state("listening", "Listening for command...")
                                    print("\r\033[K[Status: Listening for command]...", end="", flush=True)
                                    try:
                                        audio_cmd = rec.listen(source, timeout=5, phrase_time_limit=6)
                                        print("\r\033[K[Status: Processing follow-up]...", end="", flush=True)
                                        ui_state.set_state("processing", "Processing command...")
                                        follow_up = rec.recognize_google(audio_cmd, language=cfg["language"]).strip()
                                        if follow_up:
                                            command_to_execute = follow_up
                                            break
                                    except (sr.WaitTimeoutError, sr.UnknownValueError):
                                        speak("I didn't catch that, sir.")
                                        ui_state.set_state("idle", "System Online")
                                        continue
                                else:
                                    command_to_execute = orig_command
                                    break
                        else:
                            direct_prefixes = (
                                "set brightness", "brightness", "screen brightness", "display brightness",
                                "set volume", "volume", "mute", "unmute", "turn on", "turn off",
                                "open ", "launch ", "start ", "close ", "kill ", "terminate ",
                                "what is the time", "what time", "whats the time", "tell me the time", "time batao",
                                "what is today's date", "what date", "whats the date", "date batao",
                                "take screenshot", "capture screen", "screenshot",
                                "check weather", "weather in", "weather report", "mausam",
                                "clean temp", "clear temp", "empty trash", "empty recycle bin",
                                "optimize memory", "lock pc", "lock screen", "sleep pc", "restart pc", "shutdown pc",
                                "play music", "pause music", "next song", "previous song"
                            )
                            if any(clean_text_lower.startswith(p) for p in direct_prefixes):
                                command_to_execute = text
                                command_label = "Direct Voice"
                                break
                        
                        ui_state.set_state("idle", "System Online")

            # Execute outside _mic_lock and mic stream so commands never deadlock or stall audio
            if command_to_execute:
                print(f"\r\033[32m[USER] ({command_label}):\033[0m {command_to_execute}", flush=True)
                try:
                    with open(os.path.join(os.path.dirname(__file__), "speech_debug.log"), "a", encoding="utf-8") as dbg:
                        dbg.write(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] EXEC ({command_label}): {command_to_execute}\n")
                except Exception:
                    pass
                ui_state.set_state("processing", "Executing command...")
                try:
                    parse_and_execute(command_to_execute)
                except Exception as exec_err:
                    print(f"\r\033[31m[JARVIS]: Execution error: {exec_err}\033[0m", flush=True)
                    speak("Sorry sir, I encountered an error executing that command.")
                finally:
                    ui_state.set_state("idle", "System Online")
                        
        except sr.WaitTimeoutError:
            continue
        except sr.UnknownValueError:
            ui_state.set_state("idle", "System Online")
            continue
        except sr.RequestError as e:
            print(f"\r\033[31m[JARVIS]: Speech API request error: {e}\033[0m", flush=True)
            ui_state.set_state("idle", "Voice API Error")
            time.sleep(2)
        except KeyboardInterrupt:
            speak("Powering down. Goodbye, sir.")
            break
        except Exception as e:
            print(f"\r\033[31m[JARVIS]: Loop error: {e}\033[0m", flush=True)
            ui_state.set_state("idle", "System Online")
            time.sleep(0.5)
            continue
