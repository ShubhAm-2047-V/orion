"""
ShubDeep Labs Adapter for Orion / JARVIS.
Provides unified access to E:\\shubdeeplabs local projects, files, dev server,
and live Supabase backend (orders, leads, offers, prices, chat sessions, settings).
"""
import os
import re
import json
import socket
import subprocess
import webbrowser
from typing import Dict, Any, List, Optional
import requests
from engines.adapters.base import BaseAdapter


DEFAULT_SHUBDEEP_ROOT = r"E:\shubdeeplabs"
SKIP_DIRS = {"node_modules", ".next", ".git", "__pycache__", ".turbo", "dist", "build"}


class ShubDeepLabsAdapter(BaseAdapter):
    def __init__(self, root_path: Optional[str] = None, dev_port: int = 3000):
        self.root_path = os.path.abspath(root_path or self._resolve_root_from_config() or DEFAULT_SHUBDEEP_ROOT)
        self.dev_port = dev_port
        self._server_process: Optional[subprocess.Popen] = None

    def _resolve_root_from_config(self) -> Optional[str]:
        try:
            config_path = os.path.join(
                os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                "config.json"
            )
            if os.path.exists(config_path):
                with open(config_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                return cfg.get("shubdeeplabs", {}).get("root_path")
        except Exception:
            pass
        return None

    def _load_env(self) -> Dict[str, str]:
        """Reads E:\\shubdeeplabs\\.env.local dynamically."""
        env_vars: Dict[str, str] = {}
        env_path = os.path.join(self.root_path, ".env.local")
        if not os.path.exists(env_path):
            return env_vars
        try:
            with open(env_path, "r", encoding="utf-8") as f:
                for raw_line in f:
                    line = raw_line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    key, val = line.split("=", 1)
                    env_vars[key.strip()] = val.strip().strip('"').strip("'")
        except Exception:
            pass
        return env_vars

    def _supabase_headers(self) -> Optional[Dict[str, str]]:
        env = self._load_env()
        url = env.get("NEXT_PUBLIC_SUPABASE_URL", "").rstrip("/")
        key = env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY", "")
        if not url or not key:
            return None
        return {
            "url": url,
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }

    def health_check(self) -> Dict[str, Any]:
        exists = os.path.isdir(self.root_path)
        env = self._load_env()
        has_supabase = bool(env.get("NEXT_PUBLIC_SUPABASE_URL") and env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY"))
        return {
            "status": "ok" if exists else "missing_root",
            "root_path": self.root_path,
            "root_exists": exists,
            "supabase_configured": has_supabase,
            "dev_server_running": self.is_server_running(),
        }

    def is_server_running(self) -> bool:
        try:
            with socket.create_connection(("127.0.0.1", self.dev_port), timeout=0.6):
                return True
        except OSError:
            return False

    # ------------------------------------------------------------------
    # Local Projects & Filesystem Access
    # ------------------------------------------------------------------
    def _safe_join(self, rel_path: str) -> str:
        rel_clean = (rel_path or "").strip().lstrip("\\/")
        candidate = os.path.abspath(os.path.join(self.root_path, rel_clean))
        if not (candidate == self.root_path or candidate.startswith(self.root_path + os.sep)):
            raise ValueError(f"Access denied outside ShubDeep Labs root: {rel_path}")
        return candidate

    def list_projects_and_items(self) -> Dict[str, Any]:
        if not os.path.isdir(self.root_path):
            return {"error": f"ShubDeep Labs folder not found at {self.root_path}", "directories": [], "files": []}
        dirs: List[str] = []
        files: List[Dict[str, Any]] = []
        for entry in sorted(os.listdir(self.root_path)):
            if entry in SKIP_DIRS or entry.startswith("."):
                continue
            full = os.path.join(self.root_path, entry)
            if os.path.isdir(full):
                dirs.append(entry)
            else:
                files.append({"name": entry, "size_bytes": os.path.getsize(full)})
        return {"root": self.root_path, "directories": dirs, "files": files}

    def search_files(self, query: str, limit: int = 25) -> List[str]:
        if not os.path.isdir(self.root_path):
            return []
        q = (query or "").strip().lower()
        matches: List[str] = []
        for root, dirs, files in os.walk(self.root_path):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith(".")]
            for fname in files:
                rel = os.path.relpath(os.path.join(root, fname), self.root_path)
                if not q or q in rel.lower():
                    matches.append(rel)
                    if len(matches) >= limit:
                        return matches
        return matches

    def read_project_file(self, rel_path: str, max_chars: int = 4000) -> Dict[str, Any]:
        target = self._safe_join(rel_path)
        if not os.path.isfile(target):
            return {"found": False, "path": rel_path, "error": "File not found"}
        with open(target, "r", encoding="utf-8", errors="replace") as f:
            content = f.read(max_chars + 1)
        truncated = len(content) > max_chars
        return {
            "found": True,
            "path": target,
            "truncated": truncated,
            "content": content[:max_chars],
        }

    def open_folder(self, subpath: str = "") -> str:
        target = self._safe_join(subpath) if subpath else self.root_path
        if not os.path.exists(target):
            return f"Path does not exist: {target}"
        os.startfile(target)
        return f"Opened '{target}' in File Explorer."

    def open_in_ide(self, subpath: str = "", ide: str = "code") -> str:
        target = self._safe_join(subpath) if subpath else self.root_path
        if not os.path.exists(target):
            return f"Path does not exist: {target}"
        subprocess.Popen([ide, target], shell=True)
        return f"Opened '{target}' in {ide}."

    # ------------------------------------------------------------------
    # Dev Server & Web App Routes
    # ------------------------------------------------------------------
    def start_dev_server(self) -> str:
        if self.is_server_running():
            return f"ShubDeep Labs dev server is already running on http://localhost:{self.dev_port}."
        if not os.path.isdir(self.root_path):
            return f"ShubDeep Labs folder not found at {self.root_path}."
        cmd = "bun run dev" if self._has_executable("bun") else "npm run dev"
        self._server_process = subprocess.Popen(
            cmd,
            cwd=self.root_path,
            shell=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return f"Started ShubDeep Labs dev server ({cmd}) at http://localhost:{self.dev_port}."

    def _has_executable(self, name: str) -> bool:
        from shutil import which
        return which(name) is not None

    def open_web_route(self, route: str = "/") -> str:
        clean_route = "/" + route.lstrip("/") if route else "/"
        url = f"http://localhost:{self.dev_port}{clean_route}"
        webbrowser.open(url)
        return f"Opened ShubDeep Labs URL: {url}"

    # ------------------------------------------------------------------
    # Live Supabase REST API Integration
    # ------------------------------------------------------------------
    def query_table(
        self,
        table: str,
        select: str = "*",
        order: Optional[str] = None,
        limit: int = 20,
        filters: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        cfg = self._supabase_headers()
        if not cfg:
            return {"success": False, "error": "Supabase credentials missing in .env.local", "rows": []}
        headers = {k: v for k, v in cfg.items() if k != "url"}
        params: Dict[str, Any] = {"select": select, "limit": limit}
        if order:
            params["order"] = order
        if filters:
            params.update(filters)
        try:
            resp = requests.get(f"{cfg['url']}/rest/v1/{table}", headers=headers, params=params, timeout=8)
            if resp.status_code >= 400:
                return {"success": False, "error": f"HTTP {resp.status_code}: {resp.text[:200]}", "rows": []}
            return {"success": True, "rows": resp.json()}
        except Exception as e:
            return {"success": False, "error": str(e), "rows": []}

    def insert_row(self, table: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        cfg = self._supabase_headers()
        if not cfg:
            return {"success": False, "error": "Supabase credentials missing in .env.local"}
        headers = {k: v for k, v in cfg.items() if k != "url"}
        try:
            resp = requests.post(f"{cfg['url']}/rest/v1/{table}", headers=headers, json=payload, timeout=8)
            if resp.status_code >= 400:
                return {"success": False, "error": f"HTTP {resp.status_code}: {resp.text[:200]}"}
            return {"success": True, "data": resp.json()}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def update_row(self, table: str, match_col: str, match_val: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        cfg = self._supabase_headers()
        if not cfg:
            return {"success": False, "error": "Supabase credentials missing in .env.local"}
        headers = {k: v for k, v in cfg.items() if k != "url"}
        try:
            resp = requests.patch(
                f"{cfg['url']}/rest/v1/{table}",
                headers=headers,
                params={match_col: f"eq.{match_val}"},
                json=payload,
                timeout=8,
            )
            if resp.status_code >= 400:
                return {"success": False, "error": f"HTTP {resp.status_code}: {resp.text[:200]}"}
            return {"success": True, "data": resp.json()}
        except Exception as e:
            return {"success": False, "error": str(e)}

    def get_full_summary(self) -> Dict[str, Any]:
        local = self.list_projects_and_items()
        orders = self.query_table("orders", limit=100)
        leads = self.query_table("leads", limit=100)
        offers = self.query_table("offers", limit=50)
        sessions = self.query_table("chat_sessions", limit=50)
        return {
            "root_path": self.root_path,
            "dev_server_running": self.is_server_running(),
            "local_directories": local.get("directories", []),
            "local_files_count": len(local.get("files", [])),
            "supabase": {
                "orders_count": len(orders.get("rows", [])) if orders.get("success") else "offline/unreachable",
                "leads_count": len(leads.get("rows", [])) if leads.get("success") else "offline/unreachable",
                "offers_count": len(offers.get("rows", [])) if offers.get("success") else "offline/unreachable",
                "chat_sessions_count": len(sessions.get("rows", [])) if sessions.get("success") else "offline/unreachable",
            },
        }
