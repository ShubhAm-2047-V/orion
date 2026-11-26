"""
Unit & Integration Tests for Google Calendar Service, Adapter, and Engine.
"""
import unittest
from engines.calendar.google_calendar import GoogleCalendarService
from engines.adapters.google_calendar_adapter import GoogleCalendarAdapter
from engines.calendar.engine import CalendarEngine
from core import JARVISCore
from nlp_engine import translate_to_command

class TestGoogleCalendarIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.service = GoogleCalendarService()
        cls.adapter = GoogleCalendarAdapter()
        cls.engine = CalendarEngine()
        cls.core = JARVISCore()

    def test_service_health_and_offline_listing(self):
        events = self.service.list_events(max_results=5)
        self.assertIsInstance(events, list)
        summary = self.service.format_events_summary(events)
        self.assertTrue(len(summary) > 0)

    def test_service_quick_add_and_delete(self):
        add_res = self.service.quick_add_event("Discussion with Client tomorrow at 2pm")
        self.assertEqual(add_res.get("status"), "success")
        evt_id = add_res.get("id")

        # Verify it appears in listing
        events = self.service.list_events(max_results=10)
        found = any(e.get("summary") == "Discussion with Client tomorrow at 2pm" for e in events)
        self.assertTrue(found)

        # Delete it
        del_res = self.service.delete_event(evt_id)
        self.assertEqual(del_res.get("status"), "success")

    def test_adapter_operations(self):
        health = self.adapter.health_check()
        self.assertEqual(health.get("status"), "ok")

        upcoming = self.adapter.list_upcoming_events()
        self.assertIn("Upcoming", upcoming)

        agenda = self.adapter.get_today_agenda()
        self.assertIn("Agenda", agenda)

        add_msg = self.adapter.quick_add("Sprint Planning at 10am")
        self.assertIn("Successfully", add_msg)

        del_msg = self.adapter.delete_event("Sprint Planning")
        self.assertIn("Deleted", del_msg)

    def test_engine_can_handle(self):
        self.assertTrue(self.engine.can_handle("google calendar"))
        self.assertTrue(self.engine.can_handle("upcoming events"))
        self.assertTrue(self.engine.can_handle("what's on my calendar today"))
        self.assertTrue(self.engine.can_handle("today's agenda"))
        self.assertTrue(self.engine.can_handle("calendar add team meeting tomorrow at 3pm"))
        self.assertTrue(self.engine.can_handle("delete event team meeting"))

    def test_engine_plan_and_execution(self):
        # 1. Upcoming events
        plan = self.engine.plan({"intent": "upcoming events"})
        self.assertEqual(len(plan.actions), 1)
        self.assertEqual(plan.actions[0].capability, "google_calendar_events")
        res = self.engine.execute(plan.actions[0])
        self.assertTrue(res.success)
        self.assertIn("Upcoming", res.message)

        # 2. Today's Agenda
        plan_agenda = self.engine.plan({"intent": "today's agenda"})
        self.assertEqual(plan_agenda.actions[0].capability, "google_calendar_today")
        res_agenda = self.engine.execute(plan_agenda.actions[0])
        self.assertTrue(res_agenda.success)

        # 3. Add Event
        plan_add = self.engine.plan({"intent": "calendar add Lunch with Sarah Friday 1pm"})
        self.assertEqual(plan_add.actions[0].capability, "google_calendar_quick_add")
        res_add = self.engine.execute(plan_add.actions[0])
        self.assertTrue(res_add.success)
        self.assertIn("Successfully", res_add.message)

        # 4. Delete Event
        plan_del = self.engine.plan({"intent": "calendar delete Lunch with Sarah"})
        self.assertEqual(plan_del.actions[0].capability, "google_calendar_delete")
        res_del = self.engine.execute(plan_del.actions[0])
        self.assertTrue(res_del.success)

    def test_nlp_engine_translation(self):
        self.assertEqual(translate_to_command("what are my events"), "calendar events")
        self.assertEqual(translate_to_command("upcoming events"), "calendar events")
        self.assertEqual(translate_to_command("today's agenda"), "calendar today")
        self.assertEqual(translate_to_command("what is my agenda"), "calendar today")
        self.assertEqual(
            translate_to_command("add event Doctor Appointment tomorrow at 10am"),
            "calendar add Doctor Appointment tomorrow at 10am"
        )
        self.assertEqual(
            translate_to_command("schedule meeting Product Launch Friday 3pm"),
            "calendar add Product Launch Friday 3pm"
        )
        self.assertEqual(
            translate_to_command("delete event Doctor Appointment"),
            "calendar delete Doctor Appointment"
        )

    def test_core_orchestration(self):
        res1 = self.core.process_request("upcoming events")
        self.assertTrue(len(res1) > 0)

        res2 = self.core.process_request("today's agenda")
        self.assertTrue(len(res2) > 0)

        res3 = self.core.process_request("calendar add Sync Call tomorrow at 11am")
        self.assertIn("Successfully", res3)

        res4 = self.core.process_request("calendar delete Sync Call")
        self.assertIn("Deleted", res4)

if __name__ == "__main__":
    unittest.main()
