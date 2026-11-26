"""
Plugin Manager Engine for Dynamic Plugin Discovery, Toggling, and Lifecycle Management.
"""
import time
import re
from typing import Dict, Any, List, Optional
from engines.base import BaseEngine, Action, ActionResult, ValidationResult, ExecutionPlan
from engines.registry import EngineRegistry

def format_plugin_matrix(metadata: List[Dict[str, Any]]) -> str:
    """Formats installed engines & plugins into a beautiful structured matrix."""
    categories = {
        "[+] Web & Communications": ["browser", "whatsapp", "telegram", "email", "search"],
        "[+] Productivity & Agenda": ["calendar", "notes", "memory"],
        "[+] System & Automation": ["system", "file", "code", "settings", "mobile"],
        "[+] Media & Entertainment": ["spotify", "music", "youtube"],
        "[+] Voice & Vision": ["voice", "vision", "notification"],
        "[+] Extensions & Custom": []
    }

    categorized: Dict[str, List[Dict[str, Any]]] = {cat: [] for cat in categories}
    cat_lookup = {}
    for cat, p_ids in categories.items():
        for pid in p_ids:
            cat_lookup[pid] = cat

    for p in metadata:
        pid = p["id"]
        cat = cat_lookup.get(pid, "[+] Extensions & Custom")
        categorized[cat].append(p)

    active_count = sum(1 for p in metadata if p.get("enabled", True))
    disabled_count = len(metadata) - active_count

    lines = []
    lines.append("================================================================================")
    lines.append("                            JARVIS PLUGIN MATRIX")
    lines.append("================================================================================")
    lines.append(f"{'ID':<16} {'NAME':<24} {'STATUS':<11} {'CAPABILITIES'}")
    lines.append("-" * 80)

    for cat_name, cat_plugins in categorized.items():
        if not cat_plugins:
            continue
        lines.append(f"\n[{cat_name}]")
        for p in sorted(cat_plugins, key=lambda x: x["id"]):
            pid = p["id"]
            name = p["name"]
            status = "[ENABLED]" if p.get("enabled", True) else "[DISABLED]"
            caps = ", ".join(p.get("capabilities", [])[:3])
            if len(p.get("capabilities", [])) > 3:
                caps += f" (+{len(p['capabilities']) - 3})"
            lines.append(f"  {pid:<14} {name:<24} {status:<11} {caps}")

    lines.append("-" * 80)
    lines.append(f" Status: {active_count} Active | {disabled_count} Disabled | Total: {len(metadata)} Plugins")
    lines.append(" Commands: 'enable plugin <id>'  |  'disable plugin <id>'")
    lines.append("================================================================================")
    return "\n".join(lines)


class PluginManagerEngine(BaseEngine):
    engine_id = "plugin_manager"
    name = "Plugin Manager Engine"
    description = "Manages plugin discovery, lists available plugins, and enables/disables engines on the fly."
    capabilities = ["list_plugins", "enable_plugin", "disable_plugin", "toggle_plugin", "plugin_status"]

    def __init__(self):
        super().__init__()
        self.registry = EngineRegistry()

    def initialize(self) -> bool:
        self.initialized = True
        return True

    def health_check(self) -> Dict[str, Any]:
        return {
            "status": "ok",
            "initialized": self.initialized,
            "total_plugins": len(self.registry.list())
        }

    def can_handle(self, intent: str, context: Optional[Dict[str, Any]] = None) -> bool:
        intent_lower = intent.lower().strip()
        if intent_lower in ["plugins", "list plugins", "show plugins", "plugin list", "plugins list"]:
            return True
        management_prefixes = [
            "enable plugin", "turn on plugin", "activate plugin",
            "disable plugin", "turn off plugin", "deactivate plugin",
            "toggle plugin", "plugin status", "status of plugin",
            "enable feature", "disable feature", "turn on feature", "turn off feature"
        ]
        return any(intent_lower.startswith(p) for p in management_prefixes)

    def plan(self, request: Dict[str, Any]) -> ExecutionPlan:
        intent = request.get("intent", "").lower().strip()
        actions: List[Action] = []

        # 1. Enable / Turn On Plugin
        enable_match = re.search(r'(?:enable|turn\s+on|activate)\s+(?:plugin|feature)\s+([a-zA-Z0-9_\-]+)', intent)
        if enable_match:
            plugin_id = enable_match.group(1).strip()
            actions.append(Action("act_enable_plugin", "enable_plugin", self.engine_id, {"plugin_id": plugin_id}))

        # 2. Disable / Turn Off Plugin
        elif re.search(r'(?:disable|turn\s+off|deactivate)\s+(?:plugin|feature)\s+([a-zA-Z0-9_\-]+)', intent):
            m = re.search(r'(?:disable|turn\s+off|deactivate)\s+(?:plugin|feature)\s+([a-zA-Z0-9_\-]+)', intent)
            plugin_id = m.group(1).strip()
            actions.append(Action("act_disable_plugin", "disable_plugin", self.engine_id, {"plugin_id": plugin_id}))

        # 3. Toggle Plugin
        elif re.search(r'(?:toggle)\s+(?:plugin|feature)\s+([a-zA-Z0-9_\-]+)', intent):
            m = re.search(r'(?:toggle)\s+(?:plugin|feature)\s+([a-zA-Z0-9_\-]+)', intent)
            plugin_id = m.group(1).strip()
            actions.append(Action("act_toggle_plugin", "toggle_plugin", self.engine_id, {"plugin_id": plugin_id}))

        # 4. Plugin Status
        elif re.search(r'(?:plugin\s+status|status\s+of\s+plugin)\s+([a-zA-Z0-9_\-]+)', intent):
            m = re.search(r'(?:plugin\s+status|status\s+of\s+plugin)\s+([a-zA-Z0-9_\-]+)', intent)
            plugin_id = m.group(1).strip()
            actions.append(Action("act_plugin_status", "plugin_status", self.engine_id, {"plugin_id": plugin_id}))

        # 5. List / Show all plugins
        else:
            actions.append(Action("act_list_plugins", "list_plugins", self.engine_id))

        return ExecutionPlan("plan_plugin_manager", intent, actions, len(actions))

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

            if cap == "list_plugins":
                metadata = self.registry.list_plugins_metadata()
                res = format_plugin_matrix(metadata)
                return ActionResult(True, action.action_id, self.engine_id, res, {"plugins": metadata}, execution_time=time.time() - start_time)

            elif cap == "enable_plugin":
                pid = params.get("plugin_id", "")
                eng = self.registry.get(pid)
                if not eng:
                    for cand in self.registry.list():
                        if cand.name.lower() == pid.lower() or cand.engine_id.lower() == pid.lower():
                            eng = cand
                            pid = eng.engine_id
                            break

                if not eng:
                    return ActionResult(False, action.action_id, self.engine_id, f"Plugin '{pid}' not found.")

                self.registry.enable_plugin(pid)
                return ActionResult(True, action.action_id, self.engine_id, f"Plugin '{eng.name}' ({pid}) is now turned ON.", {"plugin_id": pid, "enabled": True}, execution_time=time.time() - start_time)

            elif cap == "disable_plugin":
                pid = params.get("plugin_id", "")
                eng = self.registry.get(pid)
                if not eng:
                    for cand in self.registry.list():
                        if cand.name.lower() == pid.lower() or cand.engine_id.lower() == pid.lower():
                            eng = cand
                            pid = eng.engine_id
                            break

                if not eng:
                    return ActionResult(False, action.action_id, self.engine_id, f"Plugin '{pid}' not found.")

                if pid == "plugin_manager":
                    return ActionResult(False, action.action_id, self.engine_id, "The Plugin Manager engine cannot be turned off.")

                self.registry.disable_plugin(pid)
                return ActionResult(True, action.action_id, self.engine_id, f"Plugin '{eng.name}' ({pid}) is now turned OFF.", {"plugin_id": pid, "enabled": False}, execution_time=time.time() - start_time)

            elif cap == "toggle_plugin":
                pid = params.get("plugin_id", "")
                eng = self.registry.get(pid)
                if not eng:
                    return ActionResult(False, action.action_id, self.engine_id, f"Plugin '{pid}' not found.")
                new_state = self.registry.toggle_plugin(pid)
                state_word = "ON" if new_state else "OFF"
                return ActionResult(True, action.action_id, self.engine_id, f"Plugin '{eng.name}' ({pid}) toggled {state_word}.", {"plugin_id": pid, "enabled": new_state}, execution_time=time.time() - start_time)

            elif cap == "plugin_status":
                pid = params.get("plugin_id", "")
                eng = self.registry.get(pid)
                if not eng:
                    return ActionResult(False, action.action_id, self.engine_id, f"Plugin '{pid}' not found.")
                state = "ENABLED (ON)" if eng.enabled else "DISABLED (OFF)"
                msg = f"Plugin '{eng.name}' ({pid}) is {state}.\nCapabilities: {', '.join(eng.capabilities)}"
                return ActionResult(True, action.action_id, self.engine_id, msg, {"plugin_id": pid, "enabled": eng.enabled}, execution_time=time.time() - start_time)

            return ActionResult(False, action.action_id, self.engine_id, "Unknown plugin action.")
        except Exception as e:
            return self.handle_error(e)

    def handle_error(self, error: Exception) -> ActionResult:
        return ActionResult(False, "err_plugin_mgr", self.engine_id, f"Plugin Manager error: {error}", error=str(error))

    def shutdown(self) -> None:
        self.initialized = False
