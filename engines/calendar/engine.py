"""
Calendar Engine for Scheduling, Time, Alarms, and Google Calendar.
"""
import time
import re
from typing import Dict, Any, List, Optional
from engines.base import BaseEngine, Action, ActionResult, ValidationResult, ExecutionPlan
from engines.adapters.schedule_adapter import ScheduleAdapter
from engines.adapters.google_calendar_adapter import GoogleCalendarAdapter

class CalendarEngine(BaseEngine):
    engine_id = "calendar"
    name = "Calendar Engine"
    description = "Handles date/time reports, monthly calendar display, task scheduling, alarms, and Google Calendar events/agenda."
    capabilities = [
        "get_time", "get_date", "get_calendar", "add_schedule", "list_schedules", "cancel_schedule",
        "google_calendar_events", "google_calendar_today", "google_calendar_quick_add",
        "google_calendar_create", "google_calendar_delete", "google_calendar_auth",
        "google_calendar_query_event", "google_calendar_add_natural"
    ]

    def __init__(self):
        super().__init__()
        self.adapter = ScheduleAdapter()
        self.google_adapter = GoogleCalendarAdapter()

    def initialize(self) -> bool:
        self.initialized = True
        return True

    def health_check(self) -> Dict[str, Any]:
        return {
            "status": "ok",
            "initialized": self.initialized,
            "google_calendar": self.google_adapter.health_check()
        }

    def can_handle(self, intent: str, context: Optional[Dict[str, Any]] = None) -> bool:
        intent_lower = intent.lower()
        keywords = [
            "calendar", "time", "date", "schedule", "alarm", "schedules", "cancel schedule",
            "google calendar", "upcoming events", "events", "event", "meeting", "meetings",
            "agenda", "today's agenda", "my agenda", "exam", "exams", "test", "tests",
            "when is", "when are", "what date is", "what time is", "i have", "osy"
        ]
        return any(k in intent_lower for k in keywords)

    def plan(self, request: Dict[str, Any]) -> ExecutionPlan:
        intent = request.get("intent", "").lower().strip()
        actions: List[Action] = []

        # 0. Query specific event/exam date & time (e.g. "when is my osy exam", "when are my exams", "what date is my exam", "my exams")
        if any(intent.startswith(p) for p in ["when is", "when are", "what date is", "what time is", "tell me when is", "tell me when are", "tell me the date of", "check my", "check the date of"]) or any(p in intent for p in ["when is my", "when are my", "when is the", "when are the", "what are my exams", "my exams", "exam kab hai", "exams schedule", "all exams"]):
            actions.append(Action("act_gcal_query", "google_calendar_query_event", self.engine_id, {"query": intent}))

        # 0B. Natural statement to record/remember an event/exam (e.g. "i have osy exam on 17", "osy exam on 17th at 10 am")
        elif any(p in intent for p in ["i have ", "remember that i have", "remember i have"]) or re.search(r'\b(?:exam|test|exams|tests)\s+on\s+\d', intent):
            actions.append(Action("act_gcal_add_nat", "google_calendar_add_natural", self.engine_id, {"text": intent}))

        # 1. Google Calendar Authentication
        elif any(p in intent for p in ["google calendar auth", "authenticate google calendar", "login google calendar"]):
            actions.append(Action("act_gcal_auth", "google_calendar_auth", self.engine_id))

        # 2. Today's Agenda / Daily Briefing
        elif any(p in intent for p in ["today's agenda", "calendar today", "google calendar today", "my agenda", "agenda today", "what's on my calendar today", "schedule today"]):
            actions.append(Action("act_gcal_today", "google_calendar_today", self.engine_id))

        # 3. Google Calendar Events listing
        elif any(p in intent for p in ["calendar events", "upcoming events", "google events", "what are my events", "upcoming meetings", "my meetings", "google calendar events", "list events"]):
            # Extract possible query filter or count
            query_match = re.search(r'(?:events|meetings)\s+(?:for|about|matching)\s+(.+)', intent)
            q = query_match.group(1).strip() if query_match else None
            actions.append(Action("act_gcal_events", "google_calendar_events", self.engine_id, {"query": q}))

        # 4. Delete / Cancel Calendar Event
        elif any(intent.startswith(p) for p in ["delete event", "cancel event", "remove event", "delete meeting", "cancel meeting", "calendar delete"]):
            target = re.sub(r'^(?:delete|cancel|remove)\s+(?:event|meeting|calendar event)?\s*', '', intent).strip()
            target = re.sub(r'^calendar\s+delete\s*', '', target).strip()
            actions.append(Action("act_gcal_del", "google_calendar_delete", self.engine_id, {"target": target}))

        # 5. Quick Add Event / Meeting (e.g. "calendar add ...", "add event ...", "create event ...", "schedule meeting ...")
        elif any(intent.startswith(p) for p in ["calendar add", "event add", "add event", "create event", "schedule meeting", "add meeting"]):
            event_text = re.sub(r'^(?:calendar\s+add|event\s+add|add\s+event|create\s+event|schedule\s+meeting|add\s+meeting)\s*', '', intent).strip()
            actions.append(Action("act_gcal_add", "google_calendar_quick_add", self.engine_id, {"text": event_text}))

        # 6. Basic Time/Date
        elif intent in ["time", "date", "what is the time", "what is the date"]:
            actions.append(Action("act_1", "get_time", self.engine_id))

        # 7. ASCII Month Calendar
        elif intent in ["calendar", "month"]:
            actions.append(Action("act_1", "get_calendar", self.engine_id))

        # 8. List local scheduled background tasks
        elif "list schedules" in intent or intent == "schedules":
            actions.append(Action("act_1", "list_schedules", self.engine_id))

        # 9. Cancel local scheduled background task
        elif intent.startswith("cancel schedule"):
            m = re.search(r'\d+', intent)
            task_id = int(m.group(0)) if m else 0
            actions.append(Action("act_1", "cancel_schedule", self.engine_id, {"task_id": task_id}))

        # 10. Default: parse local scheduler directive
        else:
            actions.append(Action("act_1", "add_schedule", self.engine_id, {"raw_intent": intent}))

        return ExecutionPlan("plan_calendar", intent, actions, len(actions))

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

            if cap in ["get_time", "get_date"]:
                res = self.adapter.get_date_time()
            elif cap == "get_calendar":
                res = self.adapter.get_calendar()
            elif cap == "list_schedules":
                res = self.adapter.list_schedules()
            elif cap == "cancel_schedule":
                res = self.adapter.cancel_schedule(params.get("task_id", 0))
            elif cap == "google_calendar_events":
                q = params.get("query")
                res = self.google_adapter.list_upcoming_events(max_results=params.get("max_results", 5), query=q)
            elif cap == "google_calendar_today":
                res = self.google_adapter.get_today_agenda()
            elif cap == "google_calendar_quick_add":
                text = params.get("text", "")
                res = self.google_adapter.quick_add(text)
            elif cap == "google_calendar_create":
                res = self.google_adapter.create_event(
                    summary=params.get("summary", "New Event"),
                    start_time=params.get("start_time", ""),
                    end_time=params.get("end_time"),
                    description=params.get("description", ""),
                    location=params.get("location", "")
                )
            elif cap == "google_calendar_delete":
                target = params.get("target", "")
                res = self.google_adapter.delete_event(target)
            elif cap == "google_calendar_auth":
                res = self.google_adapter.authenticate()
            elif cap == "google_calendar_query_event":
                res = self.google_adapter.query_event(params.get("query", ""))
            elif cap == "google_calendar_add_natural":
                res = self.google_adapter.add_natural_event(params.get("text", ""))
            elif cap == "add_schedule":
                raw = params.get("raw_intent", "")
                # Parse schedule string: "schedule <cmd> in <val>" / "schedule <cmd> at <HH:MM>"
                if " at " in raw:
                    parts = raw.split(" at ", 1)
                    res = self.adapter.add_schedule(parts[0].replace("schedule", "").strip(), "at", parts[1].strip())
                elif " in " in raw:
                    parts = raw.split(" in ", 1)
                    res = self.adapter.add_schedule(parts[0].replace("schedule", "").strip(), "in", parts[1].strip())
                elif " every " in raw:
                    parts = raw.split(" every ", 1)
                    res = self.adapter.add_schedule(parts[0].replace("schedule", "").strip(), "every", parts[1].strip())
                else:
                    res = self.adapter.add_schedule(raw, "in", "10s")
            else:
                res = "Calendar action completed."

            return ActionResult(True, action.action_id, self.engine_id, str(res), {"output": res}, execution_time=time.time() - start_time)
        except Exception as e:
            return self.handle_error(e)

    def handle_error(self, error: Exception) -> ActionResult:
        return ActionResult(False, "err_calendar", self.engine_id, f"Calendar Engine error: {error}", error=str(error))

    def shutdown(self) -> None:
        self.initialized = False
