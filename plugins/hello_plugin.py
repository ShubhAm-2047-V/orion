"""
Example Drop-In Custom Plugin for Orion / JARVIS.
Demonstrates how easy it is to add custom plugin capabilities.
"""
from typing import Dict, Any, Optional
from engines.base import BaseEngine, Action, ActionResult, ValidationResult, ExecutionPlan

class HelloPlugin(BaseEngine):
    engine_id = "hello_plugin"
    name = "Hello Drop-In Plugin"
    description = "Demonstration drop-in plugin greeting the user with customized status."
    capabilities = ["custom_greeting"]

    def initialize(self) -> bool:
        self.initialized = True
        return True

    def health_check(self) -> Dict[str, Any]:
        return {"status": "ok", "initialized": self.initialized}

    def can_handle(self, intent: str, context: Optional[Dict[str, Any]] = None) -> bool:
        return any(k in intent.lower() for k in ["custom greeting", "hello plugin", "test plugin"])

    def plan(self, request: Dict[str, Any]) -> ExecutionPlan:
        intent = request.get("intent", "")
        return ExecutionPlan("plan_hello", intent, [Action("act_hello", "custom_greeting", self.engine_id)], 1)

    def validate(self, action: Action) -> ValidationResult:
        return ValidationResult(True)

    def execute(self, action: Action) -> ActionResult:
        return ActionResult(
            True,
            action.action_id,
            self.engine_id,
            "Hello from the custom drop-in plugin! Custom plugin architecture is working perfectly."
        )

    def handle_error(self, error: Exception) -> ActionResult:
        return ActionResult(False, "err_hello", self.engine_id, str(error))

    def shutdown(self) -> None:
        self.initialized = False
