"""
Notes & Tasks Plugin for Quick Memos, Todos, and Personal Notes.
"""
import os
import json
import time
import datetime
import re
from typing import Dict, Any, List, Optional
from engines.base import BaseEngine, Action, ActionResult, ValidationResult, ExecutionPlan

class NotesEngine(BaseEngine):
    engine_id = "notes"
    name = "Notes & Tasks Engine"
    description = "Handles taking quick notes, listing memos, searching thoughts, and managing personal todos."
    capabilities = ["add_note", "list_notes", "search_notes", "delete_note"]

    def __init__(self):
        super().__init__()
        base_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        self.data_dir = os.path.join(base_dir, "data")
        os.makedirs(self.data_dir, exist_ok=True)
        self.notes_file = os.path.join(self.data_dir, "notes.json")
        self.notes: List[Dict[str, Any]] = self._load_notes()

    def _load_notes(self) -> List[Dict[str, Any]]:
        if os.path.exists(self.notes_file):
            try:
                with open(self.notes_file, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                return []
        return []

    def _save_notes(self) -> None:
        try:
            with open(self.notes_file, "w", encoding="utf-8") as f:
                json.dump(self.notes, f, indent=2)
        except Exception:
            pass

    def initialize(self) -> bool:
        self.initialized = True
        return True

    def health_check(self) -> Dict[str, Any]:
        return {
            "status": "ok",
            "initialized": self.initialized,
            "total_notes": len(self.notes)
        }

    def can_handle(self, intent: str, context: Optional[Dict[str, Any]] = None) -> bool:
        intent_lower = intent.lower().strip()
        if any(intent_lower.startswith(p) for p in ("open ", "open_app ", "launch ", "start ", "close ", "close_app ")):
            return False
        return bool(re.search(r'\b(note|notes|memo|memos|todo|todos)\b', intent_lower))

    def plan(self, request: Dict[str, Any]) -> ExecutionPlan:
        intent = request.get("intent", "").lower().strip()
        actions: List[Action] = []

        if any(intent.startswith(p) for p in ["delete note", "remove note", "cancel note"]):
            target = re.sub(r'^(?:delete\s+note|remove\s+note|cancel\s+note)\s*', '', intent).strip()
            actions.append(Action("act_del_note", "delete_note", self.engine_id, {"target": target}))
        elif any(p in intent for p in ["list notes", "show notes", "show my notes", "read notes", "my notes"]):
            actions.append(Action("act_list_notes", "list_notes", self.engine_id))
        elif intent.startswith("search notes") or intent.startswith("find note"):
            query = re.sub(r'^(?:search\s+notes|find\s+note)\s*', '', intent).strip()
            actions.append(Action("act_search_notes", "search_notes", self.engine_id, {"query": query}))
        else:
            # Add note: e.g. "take a note buy milk", "add note review budget", "note meeting at 4"
            content = re.sub(r'^(?:take\s+a\s+note|add\s+note|new\s+note|make\s+a\s+note|note:?)\s*', '', intent).strip()
            if not content:
                content = intent
            actions.append(Action("act_add_note", "add_note", self.engine_id, {"content": content}))

        return ExecutionPlan("plan_notes", intent, actions, len(actions))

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

            if cap == "add_note":
                content = params.get("content", "").strip()
                if not content:
                    return ActionResult(False, action.action_id, self.engine_id, "Note content cannot be empty.")
                note_id = len(self.notes) + 1
                created_at = datetime.datetime.now().strftime("%Y-%m-%d %I:%M %p")
                new_note = {"id": note_id, "content": content, "timestamp": created_at}
                self.notes.append(new_note)
                self._save_notes()
                return ActionResult(True, action.action_id, self.engine_id, f"Saved note #{note_id}: '{content}'.", new_note, execution_time=time.time() - start_time)

            elif cap == "list_notes":
                if not self.notes:
                    return ActionResult(True, action.action_id, self.engine_id, "You have no notes saved.", {"notes": []}, execution_time=time.time() - start_time)
                lines = [f"Your Notes ({len(self.notes)} total):"]
                for n in self.notes:
                    lines.append(f"• [#{n['id']}] {n['content']} ({n.get('timestamp', '')})")
                return ActionResult(True, action.action_id, self.engine_id, "\n".join(lines), {"notes": self.notes}, execution_time=time.time() - start_time)

            elif cap == "search_notes":
                q = params.get("query", "").lower()
                matches = [n for n in self.notes if q in n["content"].lower()]
                if not matches:
                    return ActionResult(True, action.action_id, self.engine_id, f"No notes found matching '{q}'.", {"matches": []}, execution_time=time.time() - start_time)
                lines = [f"Found {len(matches)} matching note(s):"]
                for n in matches:
                    lines.append(f"• [#{n['id']}] {n['content']}")
                return ActionResult(True, action.action_id, self.engine_id, "\n".join(lines), {"matches": matches}, execution_time=time.time() - start_time)

            elif cap == "delete_note":
                target = str(params.get("target", "")).strip()
                matched = None
                for n in self.notes:
                    if str(n["id"]) == target or target.lower() in n["content"].lower():
                        matched = n
                        break
                if matched:
                    self.notes.remove(matched)
                    self._save_notes()
                    return ActionResult(True, action.action_id, self.engine_id, f"Deleted note #{matched['id']}: '{matched['content']}'.", execution_time=time.time() - start_time)
                return ActionResult(False, action.action_id, self.engine_id, f"Could not find note matching '{target}'.")

            return ActionResult(False, action.action_id, self.engine_id, "Unknown note action.")
        except Exception as e:
            return self.handle_error(e)

    def handle_error(self, error: Exception) -> ActionResult:
        return ActionResult(False, "err_notes", self.engine_id, f"Notes error: {error}", error=str(error))

    def shutdown(self) -> None:
        self.initialized = False
