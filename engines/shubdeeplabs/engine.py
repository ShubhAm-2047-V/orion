"""
ShubDeep Labs Engine for Orion / JARVIS.
Syncs E:\\shubdeeplabs (local projects, files, dev server, and live Supabase backend)
directly into Orion's orchestrator.
"""
import re
import time
from typing import Dict, Any, List, Optional
from engines.base import BaseEngine, Action, ActionResult, ValidationResult, ExecutionPlan
from engines.adapters.shubdeeplabs_adapter import ShubDeepLabsAdapter


class ShubDeepLabsEngine(BaseEngine):
    engine_id = "shubdeeplabs"
    name = "ShubDeep Labs Engine"
    description = (
        "Full sync with E:\\shubdeeplabs: projects, files, dev server, "
        "and live Supabase data (orders, leads, offers, prices, chat sessions)."
    )
    capabilities = [
        "shubdeeplabs_summary",
        "shubdeeplabs_list_projects",
        "shubdeeplabs_search_files",
        "shubdeeplabs_read_file",
        "shubdeeplabs_open_folder",
        "shubdeeplabs_open_ide",
        "shubdeeplabs_start_server",
        "shubdeeplabs_open_web",
        "shubdeeplabs_get_orders",
        "shubdeeplabs_get_leads",
        "shubdeeplabs_get_offers",
        "shubdeeplabs_get_prices",
        "shubdeeplabs_get_chats",
        "shubdeeplabs_update_order",
    ]

    def __init__(self):
        super().__init__()
        self.adapter = ShubDeepLabsAdapter()

    def initialize(self) -> bool:
        self.initialized = True
        return True

    def health_check(self) -> Dict[str, Any]:
        health = self.adapter.health_check()
        health["initialized"] = self.initialized
        return health

    def can_handle(self, intent: str, context: Optional[Dict[str, Any]] = None) -> bool:
        intent_lower = intent.lower()
        triggers = [
            "shubdeeplabs",
            "shubdeep labs",
            "subdeep labs",
            "subdeeplabs",
            "shubdeep",
            "subdeep",
            "projecthub",
        ]
        return any(t in intent_lower for t in triggers)

    def _strip_brand(self, intent: str) -> str:
        cleaned = re.sub(
            r"\b(?:shubdeep\s*labs|subdeep\s*labs|shubdeeplabs|subdeeplabs|shubdeep|subdeep|projecthub)\b",
            "",
            intent,
            flags=re.IGNORECASE,
        )
        return re.sub(r"\s+", " ", cleaned).strip()

    def plan(self, request: Dict[str, Any]) -> ExecutionPlan:
        raw_intent = request.get("intent", "").strip()
        intent_lower = raw_intent.lower()
        remainder = self._strip_brand(raw_intent)
        rem_lower = remainder.lower()
        actions: List[Action] = []

        if any(k in rem_lower for k in ["start server", "run server", "launch server", "start dev", "run dev"]):
            actions.append(Action("act_1", "shubdeeplabs_start_server", self.engine_id))
        elif any(k in rem_lower for k in ["open admin", "open website", "open site", "open web", "open app", "open portal", "open dashboard"]):
            route = "/admin" if "admin" in rem_lower else ("/order" if "order" in rem_lower else "/")
            actions.append(Action("act_1", "shubdeeplabs_open_web", self.engine_id, {"route": route}))
        elif any(k in rem_lower for k in ["vscode", "antigravity", "ide", "open in code"]):
            ide = "antigravity" if "antigravity" in rem_lower else "code"
            actions.append(Action("act_1", "shubdeeplabs_open_ide", self.engine_id, {"ide": ide}))
        elif any(k in rem_lower for k in ["open folder", "open directory", "explorer", "open path"]):
            sub = re.sub(r"^(?:open\s+(?:folder|directory|path)|explorer)\s*", "", rem_lower).strip()
            actions.append(Action("act_1", "shubdeeplabs_open_folder", self.engine_id, {"subpath": sub}))
        elif any(k in rem_lower for k in ["read file", "show file", "view file", "cat "]):
            path_part = re.sub(r"^(?:read|show|view|cat)\s*(?:file)?\s*", "", remainder, flags=re.IGNORECASE).strip()
            actions.append(Action("act_1", "shubdeeplabs_read_file", self.engine_id, {"path": path_part}))
        elif "search" in rem_lower or "find file" in rem_lower:
            q = re.sub(r"^(?:search\s*(?:files?)?|find\s*(?:files?)?)\s*(?:for)?\s*", "", rem_lower).strip()
            actions.append(Action("act_1", "shubdeeplabs_search_files", self.engine_id, {"query": q}))
        elif any(k in rem_lower for k in ["list projects", "projects", "folders", "files", "list"]):
            actions.append(Action("act_1", "shubdeeplabs_list_projects", self.engine_id))
        elif "order" in rem_lower:
            if "update" in rem_lower or "set status" in rem_lower:
                actions.append(Action("act_1", "shubdeeplabs_update_order", self.engine_id, {"raw": remainder}))
            else:
                actions.append(Action("act_1", "shubdeeplabs_get_orders", self.engine_id))
        elif "lead" in rem_lower:
            actions.append(Action("act_1", "shubdeeplabs_get_leads", self.engine_id))
        elif "offer" in rem_lower:
            actions.append(Action("act_1", "shubdeeplabs_get_offers", self.engine_id))
        elif "price" in rem_lower or "pricing" in rem_lower:
            actions.append(Action("act_1", "shubdeeplabs_get_prices", self.engine_id))
        elif "chat" in rem_lower or "message" in rem_lower or "session" in rem_lower:
            actions.append(Action("act_1", "shubdeeplabs_get_chats", self.engine_id))
        else:
            actions.append(Action("act_1", "shubdeeplabs_summary", self.engine_id))

        return ExecutionPlan("plan_shubdeeplabs", raw_intent, actions, len(actions))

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

            if cap == "shubdeeplabs_summary":
                summary = self.adapter.get_full_summary()
                sb = summary["supabase"]
                msg = (
                    f"ShubDeep Labs Sync Status ({summary['root_path']}):\n"
                    f"• Dev Server (port {self.adapter.dev_port}): {'Running' if summary['dev_server_running'] else 'Stopped'}\n"
                    f"• Local Projects/Folders ({len(summary['local_directories'])}): {', '.join(summary['local_directories'])}\n"
                    f"• Root Files: {summary['local_files_count']}\n"
                    f"• Supabase Live Data -> Orders: {sb['orders_count']}, Leads: {sb['leads_count']}, "
                    f"Offers: {sb['offers_count']}, Chat Sessions: {sb['chat_sessions_count']}"
                )
                return ActionResult(True, action.action_id, self.engine_id, msg, summary, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_list_projects":
                data = self.adapter.list_projects_and_items()
                if "error" in data:
                    return ActionResult(False, action.action_id, self.engine_id, data["error"], data)
                dirs = data["directories"]
                files = [f["name"] for f in data["files"]]
                msg = (
                    f"ShubDeep Labs ({data['root']}):\n"
                    f"Folders ({len(dirs)}): {', '.join(dirs)}\n"
                    f"Files ({len(files)}): {', '.join(files)}"
                )
                return ActionResult(True, action.action_id, self.engine_id, msg, data, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_search_files":
                query = params.get("query", "")
                matches = self.adapter.search_files(query)
                if not matches:
                    return ActionResult(True, action.action_id, self.engine_id, f"No files matched '{query}' in ShubDeep Labs.", {"matches": []})
                msg = f"Found {len(matches)} file(s) in ShubDeep Labs matching '{query}':\n" + "\n".join(f"• {m}" for m in matches)
                return ActionResult(True, action.action_id, self.engine_id, msg, {"matches": matches}, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_read_file":
                rel_path = params.get("path", "")
                if not rel_path:
                    return ActionResult(False, action.action_id, self.engine_id, "Please specify a relative file path inside ShubDeep Labs.")
                res = self.adapter.read_project_file(rel_path)
                if not res.get("found"):
                    return ActionResult(False, action.action_id, self.engine_id, res.get("error", "File not found"), res)
                suffix = "\n... [truncated]" if res.get("truncated") else ""
                return ActionResult(True, action.action_id, self.engine_id, f"{res['path']}:\n{res['content']}{suffix}", res, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_open_folder":
                msg = self.adapter.open_folder(params.get("subpath", ""))
                return ActionResult(True, action.action_id, self.engine_id, msg, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_open_ide":
                msg = self.adapter.open_in_ide(params.get("subpath", ""), params.get("ide", "code"))
                return ActionResult(True, action.action_id, self.engine_id, msg, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_start_server":
                msg = self.adapter.start_dev_server()
                return ActionResult(True, action.action_id, self.engine_id, msg, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_open_web":
                msg = self.adapter.open_web_route(params.get("route", "/"))
                return ActionResult(True, action.action_id, self.engine_id, msg, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_get_orders":
                res = self.adapter.query_table("orders", limit=25)
                if not res["success"]:
                    return ActionResult(False, action.action_id, self.engine_id, f"Failed to fetch orders: {res['error']}", res)
                rows = res["rows"]
                lines = [f"ShubDeep Labs Orders ({len(rows)}):"]
                for r in rows[:10]:
                    lines.append(
                        f"• [{r.get('id', '?')}] {r.get('fullName', r.get('full_name', 'N/A'))} — "
                        f"{r.get('projectTitle', r.get('project_title', 'Untitled'))} "
                        f"({r.get('projectStatus', r.get('project_status', 'Unknown'))})"
                    )
                return ActionResult(True, action.action_id, self.engine_id, "\n".join(lines), {"orders": rows}, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_get_leads":
                res = self.adapter.query_table("leads", limit=25)
                if not res["success"]:
                    return ActionResult(False, action.action_id, self.engine_id, f"Failed to fetch leads: {res['error']}", res)
                rows = res["rows"]
                lines = [f"ShubDeep Labs Leads ({len(rows)}):"]
                for r in rows[:10]:
                    lines.append(f"• {r.get('name', 'Visitor')} ({r.get('phone', 'N/A')}) — {r.get('project', 'Custom')}")
                return ActionResult(True, action.action_id, self.engine_id, "\n".join(lines), {"leads": rows}, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_get_offers":
                res = self.adapter.query_table("offers", limit=25)
                if not res["success"]:
                    return ActionResult(False, action.action_id, self.engine_id, f"Failed to fetch offers: {res['error']}", res)
                rows = res["rows"]
                lines = [f"ShubDeep Labs Offers ({len(rows)}):"]
                for r in rows[:10]:
                    active = "Active" if r.get("isActive", r.get("is_active")) else "Inactive"
                    lines.append(f"• [{active}] {r.get('title', 'Offer')}")
                return ActionResult(True, action.action_id, self.engine_id, "\n".join(lines), {"offers": rows}, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_get_prices":
                res = self.adapter.query_table("customizer_prices", limit=50)
                if not res["success"]:
                    return ActionResult(False, action.action_id, self.engine_id, f"Failed to fetch prices: {res['error']}", res)
                return ActionResult(True, action.action_id, self.engine_id, f"Fetched {len(res['rows'])} pricing entries from ShubDeep Labs.", {"prices": res["rows"]}, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_get_chats":
                res = self.adapter.query_table("chat_sessions", limit=20)
                if not res["success"]:
                    return ActionResult(False, action.action_id, self.engine_id, f"Failed to fetch chat sessions: {res['error']}", res)
                rows = res["rows"]
                lines = [f"ShubDeep Labs Chat Sessions ({len(rows)}):"]
                for r in rows[:10]:
                    lines.append(
                        f"• [{r.get('sessionType', r.get('session_type', '?'))}] "
                        f"{r.get('contactName', r.get('contact_name', 'Visitor'))} — {r.get('status', 'Unknown')}"
                    )
                return ActionResult(True, action.action_id, self.engine_id, "\n".join(lines), {"sessions": rows}, execution_time=time.time() - start_time)

            if cap == "shubdeeplabs_update_order":
                return ActionResult(
                    False,
                    action.action_id,
                    self.engine_id,
                    "To update an order via adapter, pass order_id and status fields.",
                )

            return ActionResult(False, action.action_id, self.engine_id, f"Unhandled capability: {cap}")
        except Exception as e:
            return self.handle_error(e)

    def handle_error(self, error: Exception) -> ActionResult:
        return ActionResult(False, "err_shubdeeplabs", self.engine_id, f"ShubDeep Labs error: {error}", error=str(error))

    def shutdown(self) -> None:
        self.initialized = False
