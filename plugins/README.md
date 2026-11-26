# Orion Custom Plugins Directory

Drop any custom `.py` plugin file or plugin folder here to automatically extend Orion / JARVIS!

### How to Create a Plugin

Simply create a Python file (e.g. `my_plugin.py`) in this directory with a class inheriting from `BaseEngine`:

```python
from engines.base import BaseEngine, Action, ActionResult, ValidationResult, ExecutionPlan
from typing import Dict, Any, Optional

class MyCustomPlugin(BaseEngine):
    engine_id = "my_custom_plugin"
    name = "My Custom Plugin"
    description = "Does awesome custom tasks"
    capabilities = ["custom_action"]

    def initialize(self) -> bool:
        self.initialized = True
        return True

    def health_check(self) -> Dict[str, Any]:
        return {"status": "ok", "initialized": self.initialized}

    def can_handle(self, intent: str, context: Optional[Dict[str, Any]] = None) -> bool:
        return "custom task" in intent.lower()

    def plan(self, request: Dict[str, Any]) -> ExecutionPlan:
        intent = request.get("intent", "")
        return ExecutionPlan("plan_custom", intent, [Action("act_1", "custom_action", self.engine_id)], 1)

    def validate(self, action: Action) -> ValidationResult:
        return ValidationResult(True)

    def execute(self, action: Action) -> ActionResult:
        return ActionResult(True, action.action_id, self.engine_id, "Custom action executed successfully!")

    def handle_error(self, error: Exception) -> ActionResult:
        return ActionResult(False, "err_custom", self.engine_id, str(error))

    def shutdown(self) -> None:
        self.initialized = False
```

### Turning Plugins On and Off

You can turn any plugin on or off anytime via natural language or CLI:
- `enable plugin <plugin_id>` (e.g., `enable plugin weather`)
- `disable plugin <plugin_id>` (e.g., `disable plugin weather`)
- `list plugins`
