"""
Unit & Integration Tests for Plugin Architecture, Toggling ON/OFF, and New Feature Engines.
"""
import unittest
from core import JARVISCore
from engines.registry import EngineRegistry
from engines.weather.engine import WeatherEngine
from engines.notes.engine import NotesEngine
from engines.plugin_manager.engine import PluginManagerEngine
from nlp_engine import translate_to_command

class TestPluginSystem(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.core = JARVISCore()
        cls.registry = EngineRegistry()

    def test_registry_has_plugins(self):
        plugins = self.registry.list_plugins_metadata()
        self.assertTrue(len(plugins) >= 18)
        plugin_ids = [p["id"] for p in plugins]
        self.assertIn("weather", plugin_ids)
        self.assertIn("notes", plugin_ids)
        self.assertIn("plugin_manager", plugin_ids)
        self.assertIn("hello_plugin", plugin_ids)

    def test_weather_engine(self):
        engine = self.registry.get("weather")
        self.assertIsNotNone(engine)
        self.assertTrue(engine.can_handle("what is the weather in Paris"))
        plan = engine.plan({"intent": "weather in London"})
        res = engine.execute(plan.actions[0])
        self.assertTrue(res.success)
        self.assertIn("London", res.message)

    def test_notes_engine(self):
        engine = self.registry.get("notes")
        self.assertIsNotNone(engine)

        # Add note
        add_plan = engine.plan({"intent": "add note buy milk and coffee"})
        res_add = engine.execute(add_plan.actions[0])
        self.assertTrue(res_add.success)
        self.assertIn("milk and coffee", res_add.message)

        # List notes
        list_plan = engine.plan({"intent": "list notes"})
        res_list = engine.execute(list_plan.actions[0])
        self.assertTrue(res_list.success)
        self.assertIn("milk and coffee", res_list.message)

        # Search notes
        search_plan = engine.plan({"intent": "search notes coffee"})
        res_search = engine.execute(search_plan.actions[0])
        self.assertTrue(res_search.success)
        self.assertIn("milk and coffee", res_search.message)

        # Delete note
        del_plan = engine.plan({"intent": "delete note milk and coffee"})
        res_del = engine.execute(del_plan.actions[0])
        self.assertTrue(res_del.success)

    def test_plugin_manager_engine(self):
        pm = self.registry.get("plugin_manager")
        self.assertIsNotNone(pm)

        # List plugins
        plan_list = pm.plan({"intent": "list plugins"})
        res_list = pm.execute(plan_list.actions[0])
        self.assertTrue(res_list.success)
        self.assertIn("Weather Engine", res_list.message)

        # Turn off weather plugin
        plan_off = pm.plan({"intent": "turn off plugin weather"})
        res_off = pm.execute(plan_off.actions[0])
        self.assertTrue(res_off.success)
        self.assertFalse(self.registry.get("weather").enabled)

        # Verify disabled response when invoking disabled plugin through core
        res_core_disabled = self.core.process_request("weather in Tokyo")
        self.assertIn("currently turned off", res_core_disabled.lower())

        # Turn on weather plugin
        plan_on = pm.plan({"intent": "turn on plugin weather"})
        res_on = pm.execute(plan_on.actions[0])
        self.assertTrue(res_on.success)
        self.assertTrue(self.registry.get("weather").enabled)

        # Verify working again through core
        res_core_enabled = self.core.process_request("weather in Tokyo")
        self.assertIn("Tokyo", res_core_enabled)

    def test_external_drop_in_plugin(self):
        hello = self.registry.get("hello_plugin")
        self.assertIsNotNone(hello)
        self.assertTrue(hello.can_handle("custom greeting"))
        res = self.core.process_request("hello plugin")
        self.assertIn("Hello from the custom drop-in plugin", res)

    def test_nlp_translation_for_plugins(self):
        self.assertEqual(translate_to_command("list plugins"), "plugins")
        self.assertEqual(translate_to_command("enable plugin weather"), "enable plugin weather")
        self.assertEqual(translate_to_command("turn off plugin notes"), "disable plugin notes")
        self.assertEqual(translate_to_command("what is the weather in Delhi"), "weather Delhi")
        self.assertEqual(translate_to_command("take a note check emails"), "add note check emails")
        self.assertEqual(translate_to_command("show my notes"), "notes")

if __name__ == "__main__":
    unittest.main()
