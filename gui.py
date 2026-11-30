import tkinter as tk
from tkinter import ttk
import math
import time
import threading
import queue
import sys
import os

class JarvisUIState:
    def __init__(self):
        self.state = "idle"          # "idle", "listening", "processing", "speaking"
        self.status_text = "System Online"
        self.spoken_text = ""
        self.voice_active = True
        self.speech_muted = False
        self.logs_queue = queue.Queue()
        self.gui_instance = None

    def set_state(self, state, status_text=None):
        self.state = state
        if status_text:
            self.status_text = status_text
        elif state == "idle":
            self.status_text = "System Online"
        elif state == "listening":
            self.status_text = "Listening..."
        elif state == "processing":
            self.status_text = "Processing..."
        elif state == "speaking":
            self.status_text = "Speaking..."

    def log(self, text):
        self.logs_queue.put(text)

# Global UI state instance
ui_state = JarvisUIState()

class RedirectText:
    def __init__(self, ui_state_obj):
        self.ui_state = ui_state_obj
        self.original_stdout = sys.stdout

    def write(self, string):
        try:
            self.original_stdout.write(string)
        except Exception:
            pass
        if string.strip():
            # Strip ANSI escape codes and skip carriage-return status-line overwrites
            import re
            clean = re.sub(r'\x1B(?:[@-Z\\-_]|\[[0-9?]*[ -/]*[@-~])', '', string)
            if string.startswith("\r") and "[Status:" in clean:
                return
            if clean.strip():
                self.ui_state.log(clean)

    def flush(self):
        try:
            self.original_stdout.flush()
        except Exception:
            pass

def blend_colors(color1, color2, factor):
    # Interpolate between hex colors
    def hex_to_rgb(hex_str):
        hex_str = hex_str.lstrip('#')
        return tuple(int(hex_str[i:i+2], 16) for i in (0, 2, 4))
        
    def rgb_to_hex(rgb):
        return '#{:02x}{:02x}{:02x}'.format(*rgb)
        
    rgb1 = hex_to_rgb(color1)
    rgb2 = hex_to_rgb(color2)
    
    blended = tuple(int(rgb1[i] + (rgb2[i] - rgb1[i]) * factor) for i in range(3))
    return rgb_to_hex(blended)

class JarvisGUI:
    def __init__(self, root):
        self.root = root
        ui_state.gui_instance = self

        # Window settings
        self.root.title("Jarvis Assistant")
        self.root.overrideredirect(True)
        self.root.attributes("-topmost", True)
        self.root.attributes("-alpha", 0.92)

        # Geometry constants (compact footprint)
        self.width = 188
        self.hud_height = 200
        self.base_height = self.hud_height
        self.height = self.base_height

        self.bg_color = "#080A14"
        self.fg_color = "#00D2FF"
        self.accent_color = "#151824"
        self.glass_border = "#6366F1"
        self.text_color = "#f1f5f9"
        self.muted_text = "#94a3b8"

        self.root.configure(bg=self.bg_color)

        self.main_container = tk.Frame(self.root, bg=self.bg_color, bd=0, highlightthickness=0)
        self.main_container.pack(fill=tk.BOTH, expand=True)

        # Screen position (tucked neatly in bottom-right corner)
        screen_width = self.root.winfo_screenwidth()
        screen_height = self.root.winfo_screenheight()
        self.x = screen_width - self.width - 24
        self.y = screen_height - self.height - 64
        self.root.geometry(f"{self.width}x{self.height}+{self.x}+{self.y}")

        # Pillow & HUD state
        from PIL import Image, ImageDraw, ImageFilter, ImageTk
        self._Image = Image
        self._ImageDraw = ImageDraw
        self._ImageFilter = ImageFilter
        self._ImageTk = ImageTk
        self._hud_photo = None
        self._last_anim_time = time.perf_counter()
        self._c1 = [0.0, 180.0, 255.0]
        self._c2 = [56.0, 189.0, 248.0]
        self.pulse_phase = 0.0
        self.gyro_angle = 0.0
        self.topmost_counter = 0
        self._hover_btn = None

        # Pre-render static glass card backdrop & 3D orb specular shell
        self._card_base = self._build_card_base(self.width, self.hud_height)
        self._orb_spec = self._build_glass_specular(self.width, self.hud_height, 94, 70)

        # Button hitboxes: (name, cx, cy, r)
        btn_y = 173
        self._buttons = [
            ("keyboard", 35, btn_y, 14),
            ("voice", 74, btn_y, 14),
            ("speaker", 114, btn_y, 14),
            ("close", 153, btn_y, 14),
        ]

        # Full-card anti-aliased HUD canvas
        self.canvas = tk.Canvas(
            self.main_container,
            width=self.width,
            height=self.hud_height,
            bg=self.bg_color,
            highlightthickness=0,
            bd=0
        )
        self.canvas.pack(fill=tk.X)
        self._hud_item = self.canvas.create_image(0, 0, anchor=tk.NW)

        # Crisp status & speech text overlaid cleanly on the glass canvas
        self._status_item = self.canvas.create_text(
            self.width // 2, 123,
            text="System Online",
            font=("Segoe UI", 9, "bold"),
            fill="#38bdf8",
            anchor=tk.CENTER
        )
        self._speech_item = self.canvas.create_text(
            self.width // 2, 141,
            text="Say 'Orion'",
            font=("Segoe UI", 7),
            fill="#94a3b8",
            width=164,
            justify=tk.CENTER,
            anchor=tk.CENTER
        )
        self._brand_item = self.canvas.create_text(
            22, 18,
            text="ORION AI",
            font=("Segoe UI", 7, "bold"),
            fill="#cbd5e1",
            anchor=tk.W
        )

        # Interactive bindings on canvas
        self.drag_data = {"x": 0, "y": 0, "dragging": False}
        self.canvas.bind("<Button-1>", self._on_canvas_press)
        self.canvas.bind("<B1-Motion>", self._on_canvas_drag)
        self.canvas.bind("<ButtonRelease-1>", self._on_canvas_release)
        self.canvas.bind("<Motion>", self._on_canvas_hover)
        self.canvas.bind("<Leave>", lambda e: setattr(self, "_hover_btn", None))
        self.canvas.bind("<Button-3>", self.show_context_menu)

        self.setup_log_pane()
        self.setup_input_box()
        self.setup_context_menu()

        # Redirect stdout
        self.redirector = RedirectText(ui_state)
        sys.stdout = self.redirector

        # Apply rounded corners + Windows 11 rounded attribute
        self.apply_rounded_corners()
        self.apply_liquid_glass_backdrop()

        # Start Orion Cursor HUD overlay
        self.cursor_hud = CursorOverlay(self.root)

        # Start Windows System Tray icon and dock to tray by default
        self.window_visible = False
        self._tray = None
        self._init_system_tray()
        self.root.withdraw()

        # Run animator
        self.animate()

    def _build_card_base(self, w, h):
        """Pre-render Orion AI app style diagonal glass gradient + iridescent cyan/indigo/purple border."""
        scale = 2
        W, H = w * scale, h * scale
        img = self._Image.new("RGBA", (W, H), (8, 10, 20, 255))
        d = self._ImageDraw.Draw(img)

        # Diagonal deep-space glass gradient (#0E1322 -> #080A14)
        for y in range(H):
            ty = y / float(H)
            r = int(14 + (8 - 14) * ty)
            g = int(19 + (10 - 19) * ty)
            b = int(34 + (20 - 34) * ty)
            d.line([(0, y), (W, y)], fill=(r, g, b, 255))

        # Subtle ambient corner mesh glow (Cyan top-left, Purple bottom-right)
        mesh = self._Image.new("RGBA", (W, H), (0, 0, 0, 0))
        md = self._ImageDraw.Draw(mesh)
        md.ellipse([-40 * scale, -40 * scale, 120 * scale, 110 * scale], fill=(0, 210, 255, 22))
        md.ellipse([W - 120 * scale, H - 110 * scale, W + 40 * scale, H + 40 * scale], fill=(168, 85, 247, 24))
        mesh = mesh.filter(self._ImageFilter.GaussianBlur(radius=28 * scale))
        img = self._Image.alpha_composite(img, mesh)

        # Iridescent gradient border (#00D2FF -> #6366F1 -> #A855F7) along rounded rect
        border_grad = self._Image.new("RGBA", (W, H), (0, 0, 0, 0))
        bd = self._ImageDraw.Draw(border_grad)
        stops = [(0, 210, 255), (99, 102, 241), (168, 85, 247)]
        for x in range(W):
            t = x / float(max(1, W - 1))
            if t < 0.5:
                f = t * 2.0
                c0, c1 = stops[0], stops[1]
            else:
                f = (t - 0.5) * 2.0
                c0, c1 = stops[1], stops[2]
            rc = int(c0[0] + (c1[0] - c0[0]) * f)
            gc = int(c0[1] + (c1[1] - c0[1]) * f)
            bc = int(c0[2] + (c1[2] - c0[2]) * f)
            bd.line([(x, 0), (x, H)], fill=(rc, gc, bc, 165))

        mask = self._Image.new("L", (W, H), 0)
        mkd = self._ImageDraw.Draw(mask)
        mkd.rounded_rectangle([1, 1, W - 2, H - 2], radius=21 * scale, outline=255, width=3)
        border_grad.putalpha(mask)
        img = self._Image.alpha_composite(img, border_grad)

        # Top-left "ORION AI" glass pill + bottom recessed dock tray
        ui = self._Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ud = self._ImageDraw.Draw(ui)
        ud.rounded_rectangle([14 * scale, 10 * scale, 68 * scale, 26 * scale], radius=8 * scale,
                             fill=(21, 24, 36, 185), outline=(99, 102, 241, 110), width=2)
        ud.rounded_rectangle([14 * scale, 155 * scale, W - 14 * scale, H - 10 * scale], radius=17 * scale,
                             fill=(11, 13, 20, 175), outline=(148, 163, 184, 45), width=2)
        img = self._Image.alpha_composite(img, ui)

        return img.resize((w, h), self._Image.Resampling.LANCZOS)

    def _build_glass_specular(self, w, h, cx, cy):
        """Pre-render 3D glass sphere shell + top-left crescent reflection."""
        scale = 2
        W, H = w * scale, h * scale
        scx, scy = cx * scale, cy * scale
        r = 30 * scale
        shell = self._Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = self._ImageDraw.Draw(shell)

        d.ellipse([scx - r, scy - r, scx + r, scy + r], fill=(10, 18, 34, 85))
        d.ellipse([scx - r, scy - r, scx + r, scy + r], outline=(225, 242, 255, 110), width=2 * scale)
        d.arc(
            [scx - r + 3 * scale, scy - r + 3 * scale, scx + r - 3 * scale, scy + r - 3 * scale],
            start=205, end=295, fill=(255, 255, 255, 185), width=2 * scale
        )
        sheen = self._Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sd = self._ImageDraw.Draw(sheen)
        sd.ellipse(
            [scx - r * 0.56, scy - r * 0.78, scx + r * 0.25, scy - r * 0.24],
            fill=(255, 255, 255, 55)
        )
        sheen = sheen.filter(self._ImageFilter.GaussianBlur(radius=3 * scale))
        shell = self._Image.alpha_composite(shell, sheen)
        return shell.resize((w, h), self._Image.Resampling.LANCZOS)

    def apply_liquid_glass_backdrop(self):
        if sys.platform != "win32":
            return
        try:
            import ctypes
            self.root.update_idletasks()
            hwnd = ctypes.windll.user32.GetParent(self.root.winfo_id()) or self.root.winfo_id()
            DWMWA_WINDOW_CORNER_PREFERENCE = 33
            DWMWCP_ROUND = ctypes.c_int(2)
            ctypes.windll.dwmapi.DwmSetWindowAttribute(
                hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ctypes.byref(DWMWCP_ROUND), ctypes.sizeof(DWMWCP_ROUND)
            )
        except Exception:
            pass

    def _hit_test_button(self, x, y):
        for name, bx, by, r in self._buttons:
            if (x - bx) ** 2 + (y - by) ** 2 <= (r + 3) ** 2:
                return name
        return None

    def _on_canvas_hover(self, event):
        hit = self._hit_test_button(event.x, event.y)
        self._hover_btn = hit
        self.canvas.configure(cursor="hand2" if hit else "")

    def _on_canvas_press(self, event):
        hit = self._hit_test_button(event.x, event.y)
        self.drag_data = {"x": event.x, "y": event.y, "pressed_btn": hit, "moved": False}

    def _on_canvas_drag(self, event):
        dx = event.x - self.drag_data["x"]
        dy = event.y - self.drag_data["y"]
        if abs(dx) > 2 or abs(dy) > 2:
            self.drag_data["moved"] = True
        self.x += dx
        self.y += dy
        self.root.geometry(f"{self.width}x{self.height}+{self.x}+{self.y}")

    def _on_canvas_release(self, event):
        if not self.drag_data.get("moved"):
            hit = self._hit_test_button(event.x, event.y)
            if hit and hit == self.drag_data.get("pressed_btn"):
                if hit == "keyboard":
                    self.toggle_input_box()
                elif hit == "voice":
                    self.on_voice_button_click()
                elif hit == "speaker":
                    self.toggle_speaker_mute()
                elif hit == "close":
                    self.hide_to_tray()

    def setup_log_pane(self):
        self.log_visible = False
        self.log_frame = tk.Frame(self.main_container, bg="#060b14")

        self.log_text = tk.Text(
            self.log_frame,
            font=("Consolas", 8),
            bg="#060b14",
            fg="#7dd3fc",
            insertbackground="#38bdf8",
            relief="flat",
            highlightthickness=0
        )
        self.log_text.pack(fill=tk.BOTH, expand=True, padx=10, pady=6)
        self.log_text.config(state=tk.DISABLED)

    def setup_input_box(self):
        self.input_visible = False
        self.input_frame = tk.Frame(self.main_container, bg=self.bg_color)

        self.cmd_entry = tk.Entry(
            self.input_frame,
            font=("Segoe UI", 9),
            bg=self.accent_color,
            fg=self.text_color,
            insertbackground=self.fg_color,
            relief="flat",
            highlightthickness=1,
            highlightcolor=self.fg_color,
            highlightbackground=self.glass_border
        )
        self.cmd_entry.pack(fill=tk.X, padx=18, pady=(2, 10), ipady=4)
        self.cmd_entry.bind("<Return>", self.submit_typed_command)

    def setup_context_menu(self):
        self.menu = tk.Menu(self.root, tearoff=0, bg=self.accent_color, fg=self.text_color, activebackground=self.fg_color, activeforeground=self.bg_color)
        self.menu.add_command(label="🪟 Show / Hide Orion", command=self.toggle_window)
        self.menu.add_command(label="⌨ Type Command", command=self._open_and_type)
        self.menu.add_command(label="💬 Toggle Log Terminal", command=self._open_and_logs)
        self.menu.add_command(label="🎙 Toggle Listening", command=self.toggle_voice_mute)
        self.menu.add_command(label="🎯 Toggle Cursor HUD", command=self.toggle_cursor_hud)
        self.menu.add_separator()
        self.menu.add_command(label="✕ Exit Jarvis", command=self.exit_app)

    def _open_and_type(self):
        if not self.window_visible:
            self.toggle_window()
        self.toggle_input_box()

    def _open_and_logs(self):
        if not self.window_visible:
            self.toggle_window()
        self.toggle_log_pane()

    def toggle_window(self):
        if self.window_visible:
            self.window_visible = False
            self.root.withdraw()
        else:
            self.window_visible = True
            self.root.deiconify()
            self.apply_rounded_corners()
            self.ensure_topmost()
            self.root.focus_force()

    def hide_to_tray(self):
        if self.window_visible:
            self.toggle_window()

    def _show_tray_menu(self):
        try:
            cx, cy = self.cursor_hud._get_cursor_pos() if hasattr(self, "cursor_hud") else (self.x, self.y)
            self.menu.post(cx, cy)
        except Exception:
            pass

    def _build_tray_ico(self, ico_path):
        size = 64
        img = self._Image.new("RGBA", (size, size), (0, 0, 0, 0))
        d = self._ImageDraw.Draw(img)
        # Outer glowing gradient ring (#00D2FF -> #6366F1 -> #A855F7)
        d.ellipse([4, 4, 60, 60], fill=(14, 19, 34, 255), outline=(0, 210, 255, 255), width=5)
        d.arc([4, 4, 60, 60], start=120, end=300, fill=(168, 85, 247, 255), width=5)
        # Inner glowing core
        glow = self._Image.new("RGBA", (size, size), (0, 0, 0, 0))
        gd = self._ImageDraw.Draw(glow)
        gd.ellipse([18, 18, 46, 46], fill=(0, 210, 255, 220))
        gd.ellipse([24, 24, 46, 46], fill=(168, 85, 247, 200))
        glow = glow.filter(self._ImageFilter.GaussianBlur(radius=4))
        img = self._Image.alpha_composite(img, glow)
        d2 = self._ImageDraw.Draw(img)
        d2.ellipse([22, 22, 42, 42], outline=(255, 255, 255, 190), width=2)
        img.save(ico_path, format="ICO", sizes=[(32, 32), (64, 64)])

    def _init_system_tray(self):
        if sys.platform != "win32":
            return
        try:
            ico_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "orion_tray.ico")
            self._build_tray_ico(ico_path)
            self._tray = _Win32TrayIcon(
                ico_path=ico_path,
                tooltip="Orion AI (Click to open)",
                on_left_click=lambda: self.root.after(0, self.toggle_window),
                on_right_click=lambda: self.root.after(0, self._show_tray_menu),
            )
            self._tray.start()
        except Exception as e:
            print(f"[GUI Tray Warning]: {e}")

    def toggle_cursor_hud(self):
        if hasattr(self, "cursor_hud") and self.cursor_hud:
            self.cursor_hud.toggle()

    def show_context_menu(self, event):
        hit = self._hit_test_button(event.x, event.y)
        if hit == "voice":
            self.toggle_voice_mute()
            return
        self.menu.post(event.x_root, event.y_root)

    def toggle_input_box(self):
        if self.input_visible:
            self.input_frame.pack_forget()
            self.input_visible = False
            self.adjust_window_size()
        else:
            self.input_frame.pack(fill=tk.X, after=self.canvas)
            self.input_visible = True
            self.cmd_entry.focus_set()
            self.adjust_window_size()

    def toggle_log_pane(self):
        if self.log_visible:
            self.log_frame.pack_forget()
            self.log_visible = False
            self.adjust_window_size()
        else:
            self.log_frame.pack(fill=tk.BOTH, expand=True)
            self.log_visible = True
            self.adjust_window_size()

    def on_voice_button_click(self):
        if not ui_state.voice_active:
            self.toggle_voice_mute()
            return

        def _listen_task():
            try:
                from voice_engine import listen_for_command
                from main import parse_and_execute
                cmd = listen_for_command()
                if cmd:
                    parse_and_execute(cmd)
            except Exception as e:
                ui_state.log(f"[GUI Voice Error]: {e}")
                ui_state.set_state("idle", "System Online")
        threading.Thread(target=_listen_task, daemon=True).start()

    def toggle_voice_mute(self):
        ui_state.voice_active = not ui_state.voice_active
        if ui_state.voice_active:
            ui_state.set_state("idle", "System Online")
            ui_state.log("[GUI]: Voice listening activated.")
        else:
            ui_state.set_state("idle", "Voice Listening Muted")
            ui_state.log("[GUI]: Voice listening deactivated.")

    def toggle_speaker_mute(self):
        ui_state.speech_muted = not ui_state.speech_muted
        if not ui_state.speech_muted:
            ui_state.log("[GUI]: Jarvis speaking voice activated.")
        else:
            ui_state.log("[GUI]: Jarvis speaking voice muted.")

    def ensure_topmost(self):
        try:
            self.root.attributes("-topmost", True)
            self.root.lift()
        except Exception:
            pass

    def show_and_focus(self):
        try:
            self.root.deiconify()
            self.ensure_topmost()
            self.root.focus_force()
        except Exception:
            pass

    def adjust_window_size(self):
        old_height = self.height
        h = self.base_height
        if self.input_visible:
            h += 38
        if self.log_visible:
            h += 180

        self.height = h
        self.y = (self.y + old_height) - self.height
        self.root.geometry(f"{self.width}x{self.height}+{self.x}+{self.y}")
        self.apply_rounded_corners()

    def apply_rounded_corners(self):
        try:
            import ctypes
            hwnd = self.root.winfo_id()
            rgn = ctypes.windll.gdi32.CreateRoundRectRgn(0, 0, self.width + 1, self.height + 1, 42, 42)
            ctypes.windll.user32.SetWindowRgn(hwnd, rgn, True)
        except Exception:
            pass

    def submit_typed_command(self, event=None):
        cmd = self.cmd_entry.get().strip()
        if cmd:
            self.cmd_entry.delete(0, tk.END)
            ui_state.log(f"\n[USER] (Console): {cmd}")

            from main import parse_and_execute
            ui_state.set_state("processing", "Processing typed command...")

            def run():
                try:
                    parse_and_execute(cmd)
                except Exception as e:
                    ui_state.log(f"[ERROR]: Command failed: {e}")
                finally:
                    if ui_state.state == "processing":
                        ui_state.set_state("idle")

            threading.Thread(target=run, daemon=True).start()
            self.toggle_input_box()

    def exit_app(self):
        ui_state.log("[SYSTEM]: Initiating system shutdown sequence...")
        try:
            if getattr(self, "_tray", None):
                self._tray.stop()
        except Exception:
            pass
        try:
            self.root.destroy()
        except Exception:
            pass
        os._exit(0)

    def update_logs(self):
        while not ui_state.logs_queue.empty():
            try:
                line = ui_state.logs_queue.get_nowait()
                self.log_text.config(state=tk.NORMAL)
                self.log_text.insert(tk.END, line)

                num_lines = self.log_text.index('end-1c').split('.')[0]
                if int(num_lines) > 500:
                    self.log_text.delete('1.0', '100.0')

                self.log_text.see(tk.END)
                self.log_text.config(state=tk.DISABLED)
            except queue.Empty:
                break

    def _draw_vector_icon(self, d, name, bx, by, col, s):
        """Draw crisp anti-aliased vector icons inside compact circular glass buttons."""
        w = int(1.5 * s)
        if name == "keyboard":
            d.line([(bx - 4.5 * s, by - 3 * s), (bx - 0.5 * s, by), (bx - 4.5 * s, by + 3 * s)], fill=col, width=w)
            d.line([(bx + 1 * s, by + 3 * s), (bx + 5 * s, by + 3 * s)], fill=col, width=w)
        elif name == "voice":
            d.rounded_rectangle([bx - 2.2 * s, by - 5.2 * s, bx + 2.2 * s, by + 0.8 * s], radius=2.2 * s, outline=col, width=w)
            d.arc([bx - 4.5 * s, by - 3 * s, bx + 4.5 * s, by + 3.8 * s], start=0, end=180, fill=col, width=w)
            d.line([(bx, by + 3.8 * s), (bx, by + 6 * s)], fill=col, width=w)
            if not ui_state.voice_active:
                d.line([(bx - 4.5 * s, by - 4.5 * s), (bx + 4.5 * s, by + 4.5 * s)], fill=(248, 113, 113, 255), width=w)
        elif name == "speaker":
            d.polygon([(bx - 4.5 * s, by - 1.5 * s), (bx - 2 * s, by - 1.5 * s), (bx + 0.8 * s, by - 4.5 * s),
                       (bx + 0.8 * s, by + 4.5 * s), (bx - 2 * s, by + 1.5 * s), (bx - 4.5 * s, by + 1.5 * s)], outline=col, width=w)
            if not ui_state.speech_muted:
                d.arc([bx, by - 3 * s, bx + 4.5 * s, by + 3 * s], start=-55, end=55, fill=col, width=w)
            else:
                d.line([(bx - 4.5 * s, by - 4.5 * s), (bx + 4.5 * s, by + 4.5 * s)], fill=(248, 113, 113, 255), width=w)
        elif name == "close":
            d.line([(bx - 3.5 * s, by - 3.5 * s), (bx + 3.5 * s, by + 3.5 * s)], fill=col, width=w)
            d.line([(bx + 3.5 * s, by - 3.5 * s), (bx - 3.5 * s, by + 3.5 * s)], fill=col, width=w)

    def _render_hud_frame(self, c1, c2, phase, pulse, gyro):
        """Render full futuristic liquid-glass HUD card."""
        w, h = self.width, self.hud_height
        cx, cy = w / 2.0, 70.0
        col1 = (int(c1[0]), int(c1[1]), int(c1[2]))
        col2 = (int(c2[0]), int(c2[1]), int(c2[2]))

        frame = self._card_base.copy()

        # 1. Blurred liquid plasma core + ambient glow
        glow = self._Image.new("RGBA", (w, h), (0, 0, 0, 0))
        gd = self._ImageDraw.Draw(glow)
        halo_r = 37 + pulse * 5
        gd.ellipse([cx - halo_r, cy - halo_r, cx + halo_r, cy + halo_r], fill=(col1[0], col1[1], col1[2], 65))

        orbit = 9 + pulse * 3
        blobs = [
            (phase, 17 + pulse * 3, col1, 190),
            (phase * 1.35 + 2.1, 15 + pulse * 2.5, col2, 185),
            (-phase * 0.85 + 4.2, 13 + pulse * 2.5, ((col1[0] + col2[0]) // 2, (col1[1] + col2[1]) // 2, (col1[2] + col2[2]) // 2), 165),
        ]
        for ang, br, bcol, alpha in blobs:
            bx = cx + math.cos(ang) * orbit
            by = cy + math.sin(ang * 1.15) * (orbit * 0.8)
            gd.ellipse([bx - br, by - br, bx + br, by + br], fill=(bcol[0], bcol[1], bcol[2], alpha))

        glow = glow.filter(self._ImageFilter.GaussianBlur(radius=9))
        frame = self._Image.alpha_composite(frame, glow)

        # 2. Composite 3D glass sphere shell
        frame = self._Image.alpha_composite(frame, self._orb_spec)

        # 3. Anti-aliased 2x vector layer: holographic gyro-rings + circular glass buttons
        s = 2
        vec = self._Image.new("RGBA", (w * s, h * s), (0, 0, 0, 0))
        vd = self._ImageDraw.Draw(vec)
        vcx, vcy = cx * s, cy * s

        # Outer counter-rotating holographic gyro arcs
        r_gyro1 = 37 * s
        for off in (0, 120, 240):
            vd.arc([vcx - r_gyro1, vcy - r_gyro1, vcx + r_gyro1, vcy + r_gyro1],
                   start=(gyro + off) % 360, end=(gyro + off + 58) % 360,
                   fill=(col1[0], col1[1], col1[2], 195), width=2)

        r_gyro2 = 42 * s
        for off in (45, 225):
            vd.arc([vcx - r_gyro2, vcy - r_gyro2, vcx + r_gyro2, vcy + r_gyro2],
                   start=(-gyro * 0.7 + off) % 360, end=(-gyro * 0.7 + off + 72) % 360,
                   fill=(col2[0], col2[1], col2[2], 145), width=2)

        # Inner pulsing core ring
        rr = (20 + pulse * 3) * s
        vd.ellipse([vcx - rr, vcy - rr, vcx + rr, vcy + rr], outline=(col2[0], col2[1], col2[2], 160), width=2)

        # Top header live dot
        vd.ellipse([w * s - 20 * s, 14 * s, w * s - 14 * s, 20 * s], fill=(col1[0], col1[1], col1[2], 240))

        # Circular glass pill buttons
        for name, bx, by, br in self._buttons:
            sbx, sby, sbr = bx * s, by * s, br * s
            hovered = (self._hover_btn == name)
            if name == "close":
                fill_col = (180, 45, 55, 165) if hovered else (40, 24, 34, 150)
                rim_col = (248, 113, 113, 210) if hovered else (248, 113, 113, 110)
                icon_col = (255, 255, 255, 255) if hovered else (248, 113, 113, 235)
            elif name == "voice" and not ui_state.voice_active:
                fill_col = (70, 22, 30, 170)
                rim_col = (248, 113, 113, 160)
                icon_col = (248, 113, 113, 235)
            elif name == "speaker" and ui_state.speech_muted:
                fill_col = (70, 22, 30, 170)
                rim_col = (248, 113, 113, 160)
                icon_col = (248, 113, 113, 235)
            else:
                fill_col = (34, 54, 88, 185) if hovered else (20, 32, 54, 160)
                rim_col = (col1[0], col1[1], col1[2], 220) if hovered else (148, 180, 225, 95)
                icon_col = (255, 255, 255, 255) if hovered else (col1[0], col1[1], col1[2], 235)

            vd.ellipse([sbx - sbr, sby - sbr, sbx + sbr, sby + sbr], fill=fill_col, outline=rim_col, width=2)
            self._draw_vector_icon(vd, name, sbx, sby, icon_col, s)

        vec_small = vec.resize((w, h), self._Image.Resampling.BILINEAR)
        frame = self._Image.alpha_composite(frame, vec_small)
        return self._ImageTk.PhotoImage(frame.convert("RGB"))

    def animate(self):
        if not getattr(self, "window_visible", True):
            self.update_logs()
            self.root.after(150, self.animate)
            return

        now = time.perf_counter()
        dt = min(now - self._last_anim_time, 0.1)
        self._last_anim_time = now

        state = ui_state.state
        status = (ui_state.status_text or "").lower()

        if not ui_state.voice_active:
            t1 = (100.0, 116.0, 139.0)
            t2 = (71.0, 85.0, 105.0)
            phase_speed = 1.1
            gyro_speed = 25.0
        elif state == "heard_wake" or (state == "listening" and "command" in status):
            # Heard Orion -> Crimson Red
            t1 = (255.0, 42.0, 42.0)
            t2 = (251.0, 113.0, 133.0)
            phase_speed = 3.2
            gyro_speed = 120.0
        elif state in ("processing", "speaking") and "wake word" not in status:
            # Executing / speaking -> Cyan & Crimson Red mix
            t1 = (0.0, 210.0, 255.0)
            t2 = (255.0, 42.0, 42.0)
            phase_speed = 4.2
            gyro_speed = 165.0
        else:
            # Idle / waiting for Orion -> Orion AI Cyan -> Indigo/Purple gradient
            t1 = (0.0, 210.0, 255.0)
            t2 = (168.0, 85.0, 247.0)
            phase_speed = 1.8
            gyro_speed = 55.0

        lerp = min(1.0, dt * 7.0)
        for i in range(3):
            self._c1[i] += (t1[i] - self._c1[i]) * lerp
            self._c2[i] += (t2[i] - self._c2[i]) * lerp

        self.pulse_phase += phase_speed * dt
        self.gyro_angle = (self.gyro_angle + gyro_speed * dt) % 360.0
        pulse = (math.sin(self.pulse_phase) + 1.0) / 2.0

        self._hud_photo = self._render_hud_frame(self._c1, self._c2, self.pulse_phase, pulse, self.gyro_angle)
        self.canvas.itemconfigure(self._hud_item, image=self._hud_photo)

        accent_hex = "#{:02x}{:02x}{:02x}".format(int(self._c1[0]), int(self._c1[1]), int(self._c1[2]))
        self.canvas.itemconfigure(self._status_item, text=ui_state.status_text, fill=accent_hex)

        if ui_state.spoken_text:
            text_disp = ui_state.spoken_text
            if len(text_disp) > 75:
                text_disp = text_disp[:72] + "..."
            self.canvas.itemconfigure(self._speech_item, text=text_disp)

        self.update_logs()

        self.topmost_counter += 1
        if self.topmost_counter >= 15:
            self.topmost_counter = 0
            self.ensure_topmost()

        is_idle = (state == "idle" or (state == "listening" and "command" not in status))
        delay_ms = 50 if is_idle else 33
        self.root.after(delay_ms, self.animate)

class CursorOverlay:
    """
    Anti-aliased, click-through animated Orion HUD reticle that follows the mouse cursor.
    - Blue when idle / listening for 'Orion'
    - Red when 'Orion' is heard (listening for command)
    - Blue + Red mix when executing/speaking a command
    """
    def __init__(self, parent_root):
        self.parent_root = parent_root
        self.enabled = True
        self.size = 56
        self.half = self.size // 2
        self.scale = 2
        self.angle = 0.0
        self.pulse = 0.0
        self.topmost_tick = 0
        self._last_pos = None
        self._last_time = time.perf_counter()
        self._hwnd = None
        self._user32 = None
        self._gdi32 = None
        self._pt = None
        self._use_layered = False

        # Current smoothed RGB floats for primary & secondary colors (start Blue)
        self._c1 = [0.0, 180.0, 255.0]
        self._c2 = [56.0, 189.0, 248.0]

        from PIL import Image, ImageDraw
        self._Image = Image
        self._ImageDraw = ImageDraw

        self.win = tk.Toplevel(parent_root)
        self.win.overrideredirect(True)
        self.win.attributes("-topmost", True)
        self.win.geometry(f"{self.size}x{self.size}+0+0")

        if sys.platform == "win32":
            self._init_win32_layered()

        if not self._use_layered:
            self.transparent_bg = "#010101"
            self.win.attributes("-transparentcolor", self.transparent_bg)
            self.win.configure(bg=self.transparent_bg)
            self.canvas = tk.Canvas(
                self.win,
                width=self.size,
                height=self.size,
                bg=self.transparent_bg,
                highlightthickness=0,
                bd=0
            )
            self.canvas.pack()

        self._update()

    def _init_win32_layered(self):
        try:
            import ctypes
            from ctypes import wintypes

            class POINT(ctypes.Structure):
                _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

            class SIZE(ctypes.Structure):
                _fields_ = [("cx", ctypes.c_long), ("cy", ctypes.c_long)]

            class BLENDFUNCTION(ctypes.Structure):
                _fields_ = [
                    ("BlendOp", ctypes.c_byte),
                    ("BlendFlags", ctypes.c_byte),
                    ("SourceConstantAlpha", ctypes.c_byte),
                    ("AlphaFormat", ctypes.c_byte),
                ]

            class BITMAPINFOHEADER(ctypes.Structure):
                _fields_ = [
                    ("biSize", wintypes.DWORD),
                    ("biWidth", ctypes.c_long),
                    ("biHeight", ctypes.c_long),
                    ("biPlanes", wintypes.WORD),
                    ("biBitCount", wintypes.WORD),
                    ("biCompression", wintypes.DWORD),
                    ("biSizeImage", wintypes.DWORD),
                    ("biXPelsPerMeter", ctypes.c_long),
                    ("biYPelsPerMeter", ctypes.c_long),
                    ("biClrUsed", wintypes.DWORD),
                    ("biClrImportant", wintypes.DWORD),
                ]

            self._ctypes = ctypes
            self._user32 = ctypes.windll.user32
            self._gdi32 = ctypes.windll.gdi32
            try:
                ctypes.windll.winmm.timeBeginPeriod(1)
            except Exception:
                pass

            self.win.update_idletasks()
            hwnd = self._user32.GetParent(self.win.winfo_id()) or self.win.winfo_id()
            self._hwnd = hwnd

            GWL_EXSTYLE = -20
            WS_EX_LAYERED = 0x00080000
            WS_EX_TRANSPARENT = 0x00000020
            WS_EX_TOOLWINDOW = 0x00000080
            WS_EX_NOACTIVATE = 0x08000000
            ex_style = self._user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
            self._user32.SetWindowLongW(
                hwnd,
                GWL_EXSTYLE,
                ex_style | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
            )

            self._pt = POINT()
            self._pt_dst = POINT(0, 0)
            self._pt_src = POINT(0, 0)
            self._sz = SIZE(self.size, self.size)
            self._blend = BLENDFUNCTION(0, 0, 255, 1)  # AC_SRC_OVER, AC_SRC_ALPHA

            self._hdc_screen = self._user32.GetDC(0)
            self._mem_dc = self._gdi32.CreateCompatibleDC(self._hdc_screen)

            bmi = BITMAPINFOHEADER()
            bmi.biSize = ctypes.sizeof(BITMAPINFOHEADER)
            bmi.biWidth = self.size
            bmi.biHeight = -self.size  # top-down DIB
            bmi.biPlanes = 1
            bmi.biBitCount = 32
            bmi.biCompression = 0  # BI_RGB

            self._bits_ptr = ctypes.c_void_p()
            self._hbmp = self._gdi32.CreateDIBSection(
                self._hdc_screen,
                ctypes.byref(bmi),
                0,
                ctypes.byref(self._bits_ptr),
                None,
                0
            )
            self._gdi32.SelectObject(self._mem_dc, self._hbmp)
            self._use_layered = True
        except Exception:
            self._use_layered = False

    def toggle(self):
        self.enabled = not self.enabled
        if self.enabled:
            self._last_pos = None
            self.win.deiconify()
        else:
            self.win.withdraw()

    def _get_cursor_pos(self):
        if self._user32 is not None and self._pt is not None:
            try:
                self._user32.GetCursorPos(self._ctypes.byref(self._pt))
                return self._pt.x, self._pt.y
            except Exception:
                pass
        return self.parent_root.winfo_pointerx(), self.parent_root.winfo_pointery()

    def _render_frame(self, c1, c2, r_pulse):
        s = self.scale
        S = self.size * s
        c = S / 2.0
        img = self._Image.new("RGBA", (S, S), (0, 0, 0, 0))
        draw = self._ImageDraw.Draw(img)

        col1 = (int(c1[0]), int(c1[1]), int(c1[2]), 245)
        col2 = (int(c2[0]), int(c2[1]), int(c2[2]), 235)
        w_arc = 2 * s
        w_ring = int(1.6 * s)
        w_tick = int(1.6 * s)

        # Outer rotating HUD arcs (PIL angles go clockwise from 3 o'clock; match Tkinter CCW look)
        r_outer = 21 * s
        bbox_outer = [c - r_outer, c - r_outer, c + r_outer, c + r_outer]
        for idx, offset in enumerate((0, 120, 240)):
            start_deg = -(self.angle + offset + 75) % 360.0
            end_deg = -(self.angle + offset) % 360.0
            # In executing mode (when c1 != c2 significantly), alternate arc colors smoothly
            arc_col = col1 if idx % 2 == 0 else col2
            draw.arc(bbox_outer, start=start_deg, end=end_deg, fill=arc_col, width=w_arc)

        # Inner pulsing ring
        rp = r_pulse * s
        draw.ellipse([c - rp, c - rp, c + rp, c + rp], outline=col2, width=w_ring)

        # 4 tactical reticle ticks around pointer
        tick_in, tick_out = 15 * s, 25 * s
        draw.line([c, c - tick_out, c, c - tick_in], fill=col1, width=w_tick)
        draw.line([c, c + tick_in, c, c + tick_out], fill=col2, width=w_tick)
        draw.line([c - tick_out, c, c - tick_in, c], fill=col1, width=w_tick)
        draw.line([c + tick_in, c, c + tick_out, c], fill=col2, width=w_tick)

        small = img.resize((self.size, self.size), self._Image.Resampling.BILINEAR)
        r, g, b, a = small.split()
        bgra_premul = self._Image.merge("RGBA", (b, g, r, a)).convert("RGBa").tobytes()
        return bgra_premul

    def _update(self):
        if self.enabled:
            cx, cy = self._get_cursor_pos()
            now = time.perf_counter()
            dt = min(now - self._last_time, 0.05)
            self._last_time = now

            state = ui_state.state
            status = (ui_state.status_text or "").lower()

            if not ui_state.voice_active:
                # Muted: slate gray
                t1 = (100.0, 116.0, 139.0)
                t2 = (71.0, 85.0, 105.0)
                deg_per_sec = 45.0
                pulse_per_sec = 2.2
            elif state == "heard_wake" or (state == "listening" and "command" in status):
                # Heard 'Orion' (listening for command): Red
                t1 = (255.0, 42.0, 42.0)
                t2 = (248.0, 113.0, 113.0)
                deg_per_sec = 160.0
                pulse_per_sec = 5.0
            elif state in ("processing", "speaking") and "wake word" not in status:
                # Executing command: Blue & Red mix
                t1 = (0.0, 180.0, 255.0)
                t2 = (255.0, 42.0, 42.0)
                deg_per_sec = 210.0
                pulse_per_sec = 6.0
            else:
                # Waiting / idle / listening for 'Orion': Blue
                t1 = (0.0, 180.0, 255.0)
                t2 = (56.0, 189.0, 248.0)
                deg_per_sec = 95.0
                pulse_per_sec = 3.6

            # Smooth exponential color transition
            lerp = min(1.0, dt * 8.5)
            for i in range(3):
                self._c1[i] += (t1[i] - self._c1[i]) * lerp
                self._c2[i] += (t2[i] - self._c2[i]) * lerp

            self.angle = (self.angle + deg_per_sec * dt) % 360.0
            self.pulse = (self.pulse + pulse_per_sec * dt) % (2.0 * math.pi)
            r_pulse = 11.0 + (math.sin(self.pulse) + 1.0) * 1.5

            if self._use_layered:
                bgra = self._render_frame(self._c1, self._c2, r_pulse)
                self._ctypes.memmove(self._bits_ptr, bgra, self.size * self.size * 4)
                self._pt_dst.x = cx - self.half
                self._pt_dst.y = cy - self.half
                self._user32.UpdateLayeredWindow(
                    self._hwnd,
                    self._hdc_screen,
                    self._ctypes.byref(self._pt_dst),
                    self._ctypes.byref(self._sz),
                    self._mem_dc,
                    self._ctypes.byref(self._pt_src),
                    0,
                    self._ctypes.byref(self._blend),
                    2  # ULW_ALPHA
                )
            else:
                if (cx, cy) != self._last_pos:
                    self._last_pos = (cx, cy)
                    self.win.geometry(f"{self.size}x{self.size}+{cx - self.half}+{cy - self.half}")

            self.topmost_tick += 1
            if self.topmost_tick >= 150:
                self.topmost_tick = 0
                try:
                    if self._hwnd and self._user32 is not None:
                        self._user32.SetWindowPos(self._hwnd, -1, 0, 0, 0, 0, 0x0013)
                    else:
                        self.win.attributes("-topmost", True)
                except Exception:
                    pass

        self.win.after(8, self._update)


class _Win32TrayIcon:
    """Lightweight zero-dependency Windows System Tray icon using Shell_NotifyIconW."""
    def __init__(self, ico_path, tooltip, on_left_click, on_right_click):
        self.ico_path = ico_path
        self.tooltip = tooltip
        self.on_left_click = on_left_click
        self.on_right_click = on_right_click
        self._hwnd = None
        self._thread = None
        self._nid = None
        self._running = False

    def start(self):
        self._running = True
        self._thread = threading.Thread(target=self._run_loop, daemon=True)
        self._thread.start()

    def stop(self):
        self._running = False
        try:
            import ctypes
            if self._nid is not None:
                ctypes.windll.shell32.Shell_NotifyIconW(2, ctypes.byref(self._nid))  # NIM_DELETE = 2
            if self._hwnd:
                ctypes.windll.user32.PostMessageW(self._hwnd, 0x0012, 0, 0)  # WM_QUIT
        except Exception:
            pass

    def _run_loop(self):
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        shell32 = ctypes.windll.shell32
        kernel32 = ctypes.windll.kernel32

        WM_DESTROY = 0x0002
        WM_APP = 0x8000
        WM_TRAY = WM_APP + 1
        WM_LBUTTONUP = 0x0202
        WM_LBUTTONDBLCLK = 0x0203
        WM_RBUTTONUP = 0x0205
        NIM_ADD = 0x00000000
        NIF_MESSAGE = 0x00000001
        NIF_ICON = 0x00000002
        NIF_TIP = 0x00000004
        IMAGE_ICON = 1
        LR_LOADFROMFILE = 0x00000010

        WNDPROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)

        class WNDCLASSEXW(ctypes.Structure):
            _fields_ = [
                ("cbSize", wintypes.UINT),
                ("style", wintypes.UINT),
                ("lpfnWndProc", WNDPROC),
                ("cbClsExtra", ctypes.c_int),
                ("cbWndExtra", ctypes.c_int),
                ("hInstance", wintypes.HINSTANCE),
                ("hIcon", wintypes.HICON),
                ("hCursor", wintypes.HANDLE),
                ("hbrBackground", wintypes.HBRUSH),
                ("lpszMenuName", wintypes.LPCWSTR),
                ("lpszClassName", wintypes.LPCWSTR),
                ("hIconSm", wintypes.HICON),
            ]

        class NOTIFYICONDATAW(ctypes.Structure):
            _fields_ = [
                ("cbSize", wintypes.DWORD),
                ("hWnd", wintypes.HWND),
                ("uID", wintypes.UINT),
                ("uFlags", wintypes.UINT),
                ("uCallbackMessage", wintypes.UINT),
                ("hIcon", wintypes.HICON),
                ("szTip", wintypes.WCHAR * 128),
                ("dwState", wintypes.DWORD),
                ("dwStateMask", wintypes.DWORD),
                ("szInfo", wintypes.WCHAR * 256),
                ("uTimeoutOrVersion", wintypes.UINT),
                ("szInfoTitle", wintypes.WCHAR * 64),
                ("dwInfoFlags", wintypes.DWORD),
            ]

        user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.DefWindowProcW.restype = ctypes.c_ssize_t

        def wnd_proc(hwnd, msg, wparam, lparam):
            if msg == WM_TRAY:
                if lparam in (WM_LBUTTONUP, WM_LBUTTONDBLCLK):
                    if self.on_left_click:
                        self.on_left_click()
                elif lparam == WM_RBUTTONUP:
                    if self.on_right_click:
                        self.on_right_click()
                return 0
            elif msg == WM_DESTROY:
                user32.PostQuitMessage(0)
                return 0
            return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

        self._wnd_proc_ref = WNDPROC(wnd_proc)
        hinst = kernel32.GetModuleHandleW(None)
        cls_name = f"OrionTrayClass_{int(time.time() * 1000)}"

        wc = WNDCLASSEXW()
        wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
        wc.lpfnWndProc = self._wnd_proc_ref
        wc.hInstance = hinst
        wc.lpszClassName = cls_name
        user32.RegisterClassExW(ctypes.byref(wc))

        self._hwnd = user32.CreateWindowExW(0, cls_name, "OrionTray", 0, 0, 0, 0, 0, None, None, hinst, None)
        hicon = user32.LoadImageW(None, self.ico_path, IMAGE_ICON, 32, 32, LR_LOADFROMFILE)

        nid = NOTIFYICONDATAW()
        nid.cbSize = ctypes.sizeof(NOTIFYICONDATAW)
        nid.hWnd = self._hwnd
        nid.uID = 1
        nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP
        nid.uCallbackMessage = WM_TRAY
        nid.hIcon = hicon
        nid.szTip = self.tooltip[:127]
        self._nid = nid

        shell32.Shell_NotifyIconW(NIM_ADD, ctypes.byref(nid))

        msg = wintypes.MSG()
        while self._running and user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))


def start_gui():
    root = tk.Tk()
    app = JarvisGUI(root)
    root.mainloop()

if __name__ == "__main__":
    start_gui()
