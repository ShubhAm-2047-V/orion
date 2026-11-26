"""
Google Calendar Adapter for JARVIS.
Bridges Calendar Engine requests to Google Calendar API operations.
"""
from typing import Dict, Any, Optional, List
from engines.adapters.base import BaseAdapter
from engines.calendar.google_calendar import GoogleCalendarService

class GoogleCalendarAdapter(BaseAdapter):
    def __init__(self):
        self.service = GoogleCalendarService()

    def health_check(self) -> Dict[str, Any]:
        return {
            "status": "ok",
            "authenticated": self.service.is_authenticated(),
            "provider": "Google Calendar v3"
        }

    def list_upcoming_events(self, max_results: int = 5, query: Optional[str] = None) -> str:
        events = self.service.list_events(max_results=max_results, q=query)
        return self.service.format_events_summary(events, title="Upcoming Google Calendar Events")

    def get_today_agenda(self) -> str:
        events = self.service.get_today_events()
        return self.service.format_events_summary(events, title="Today's Google Calendar Agenda")

    def quick_add(self, text: str) -> str:
        res = self.service.quick_add_event(text)
        if res.get("status") == "success":
            mode = " (offline mode)" if res.get("mode") == "offline" else ""
            return f"Successfully added event: '{res.get('summary')}'{mode}."
        return f"Failed to add event: {res.get('message', 'Unknown error')}"

    def create_event(self, summary: str, start_time: str, end_time: Optional[str] = None,
                     description: str = "", location: str = "") -> str:
        res = self.service.create_event(summary, start_time, end_time, description, location)
        if res.get("status") == "success":
            mode = " (offline mode)" if res.get("mode") == "offline" else ""
            return f"Successfully created event '{summary}'{mode}."
        return f"Failed to create event: {res.get('message', 'Unknown error')}"

    def delete_event(self, event_id_or_summary: str) -> str:
        res = self.service.delete_event(event_id_or_summary)
        return res.get("message", "Calendar deletion executed.")

    def query_event(self, query: str) -> str:
        return self.service.query_event_details(query)

    def add_natural_event(self, text: str) -> str:
        return self.service.add_natural_event(text)

    def authenticate(self) -> str:
        return self.service.authenticate_interactive()
