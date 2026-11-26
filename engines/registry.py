"""
Engine Registry and Plugin Discovery System for JARVIS.
Supports dynamic plugin registration, enable/disable toggling, and external plugin discovery.
"""
import os
import sys
import importlib
import importlib.util
from typing import Dict, List, Optional, Any
from engines.base import BaseEngine
from engines.shared.logging import get_logger
from engines.shared.config import ConfigManager

logger = get_logger("registry")

class EngineRegistry:
    _instance = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super(EngineRegistry, cls).__new__(cls)
            cls._instance.engines: Dict[str, BaseEngine] = {}
            cls._instance.capability_index: Dict[str, List[BaseEngine]] = {}
            cls._instance.config_mgr = ConfigManager()
        return cls._instance

    def register(self, engine: BaseEngine) -> None:
        if not isinstance(engine, BaseEngine):
            raise TypeError("Engine must inherit from BaseEngine")

        # Check configured enable/disable status
        plugins_cfg = self.config_mgr.get("plugins", {})
        if engine.engine_id in plugins_cfg:
            engine.enabled = bool(plugins_cfg[engine.engine_id])

        if not engine.initialized:
            try:
                engine.initialize()
            except Exception as e:
                logger.error(f"Failed to initialize engine '{engine.engine_id}': {e}")
                return

        self.engines[engine.engine_id] = engine

        # Index engine capabilities
        for cap in engine.capabilities:
            if cap not in self.capability_index:
                self.capability_index[cap] = []
            if engine not in self.capability_index[cap]:
                self.capability_index[cap].append(engine)

        status_str = "ENABLED" if engine.enabled else "DISABLED"
        logger.info(f"Registered engine '{engine.engine_id}' ({engine.name}) [{status_str}] with capabilities: {engine.capabilities}")

    def unregister(self, engine_id: str) -> None:
        if engine_id in self.engines:
            engine = self.engines.pop(engine_id)
            engine.shutdown()
            for cap, engine_list in list(self.capability_index.items()):
                if engine in engine_list:
                    engine_list.remove(engine)
            logger.info(f"Unregistered engine '{engine_id}'")

    def get(self, engine_id: str) -> Optional[BaseEngine]:
        return self.engines.get(engine_id)

    def list(self) -> List[BaseEngine]:
        return list(self.engines.values())

    def list_active(self) -> List[BaseEngine]:
        return [eng for eng in self.engines.values() if eng.enabled]

    def find_by_capability(self, capability: str) -> List[BaseEngine]:
        engines = self.capability_index.get(capability, [])
        return [eng for eng in engines if eng.enabled]

    def is_plugin_enabled(self, engine_id: str) -> bool:
        engine = self.get(engine_id)
        if engine:
            return engine.enabled
        plugins_cfg = self.config_mgr.get("plugins", {})
        return bool(plugins_cfg.get(engine_id, True))

    def enable_plugin(self, engine_id: str) -> bool:
        """Enables an engine/plugin and persists setting to config.json."""
        engine = self.get(engine_id)
        if engine:
            engine.enabled = True
        plugins_cfg = self.config_mgr.get("plugins", {})
        plugins_cfg[engine_id] = True
        self.config_mgr.set("plugins", plugins_cfg)
        logger.info(f"Plugin '{engine_id}' enabled.")
        return True

    def disable_plugin(self, engine_id: str) -> bool:
        """Disables an engine/plugin and persists setting to config.json."""
        engine = self.get(engine_id)
        if engine:
            engine.enabled = False
        plugins_cfg = self.config_mgr.get("plugins", {})
        plugins_cfg[engine_id] = False
        self.config_mgr.set("plugins", plugins_cfg)
        logger.info(f"Plugin '{engine_id}' disabled.")
        return True

    def toggle_plugin(self, engine_id: str) -> bool:
        current = self.is_plugin_enabled(engine_id)
        if current:
            self.disable_plugin(engine_id)
            return False
        else:
            self.enable_plugin(engine_id)
            return True

    def list_plugins_metadata(self) -> List[Dict[str, Any]]:
        """Returns structured metadata list of all registered engines/plugins."""
        res = []
        for eng in self.engines.values():
            res.append({
                "id": eng.engine_id,
                "name": eng.name,
                "description": eng.description,
                "enabled": eng.enabled,
                "capabilities": eng.capabilities
            })
        return res

    def health_check_all(self) -> Dict[str, Dict[str, Any]]:
        results = {}
        for engine_id, engine in self.engines.items():
            try:
                results[engine_id] = engine.health_check()
                results[engine_id]["enabled"] = engine.enabled
            except Exception as e:
                results[engine_id] = {"status": "error", "error": str(e), "enabled": engine.enabled}
        return results

    def discover_and_register_all(self) -> None:
        """Dynamically scans engines/ and external plugins/ directory and auto-registers plugins."""
        # 1. Built-in Engines
        engines_dir = os.path.dirname(__file__)
        for item in os.listdir(engines_dir):
            item_path = os.path.join(engines_dir, item)
            if os.path.isdir(item_path) and not item.startswith("__") and item not in ["shared", "adapters"]:
                engine_file = os.path.join(item_path, "engine.py")
                if os.path.exists(engine_file):
                    module_name = f"engines.{item}.engine"
                    try:
                        module = importlib.import_module(module_name)
                        for attr_name in dir(module):
                            attr = getattr(module, attr_name)
                            if (isinstance(attr, type) and 
                                issubclass(attr, BaseEngine) and 
                                attr is not BaseEngine):
                                instance = attr()
                                self.register(instance)
                    except Exception as e:
                        logger.error(f"Error loading engine plugin '{module_name}': {e}")

        # 2. External Custom Plugins (in root `plugins/` directory)
        root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        plugins_dir = os.path.join(root_dir, "plugins")
        if os.path.exists(plugins_dir):
            self._load_external_plugins(plugins_dir)

    def _load_external_plugins(self, plugins_dir: str) -> None:
        """Loads drop-in custom plugins from the plugins/ directory."""
        if plugins_dir not in sys.path:
            sys.path.insert(0, plugins_dir)

        for entry in os.listdir(plugins_dir):
            entry_path = os.path.join(plugins_dir, entry)

            # Check single-file plugin: e.g. plugins/my_plugin.py
            if os.path.isfile(entry_path) and entry.endswith(".py") and not entry.startswith("__"):
                plugin_name = entry[:-3]
                self._load_plugin_file(entry_path, f"plugins.{plugin_name}")

            # Check folder plugin: e.g. plugins/my_plugin/plugin.py or engine.py
            elif os.path.isdir(entry_path) and not entry.startswith("__"):
                for cand in ["plugin.py", "engine.py"]:
                    cand_path = os.path.join(entry_path, cand)
                    if os.path.exists(cand_path):
                        self._load_plugin_file(cand_path, f"plugins.{entry}.{cand[:-3]}")
                        break

    def _load_plugin_file(self, file_path: str, module_name: str) -> None:
        try:
            spec = importlib.util.spec_from_file_location(module_name, file_path)
            if spec and spec.loader:
                module = importlib.util.module_from_spec(spec)
                sys.modules[module_name] = module
                spec.loader.exec_module(module)
                for attr_name in dir(module):
                    attr = getattr(module, attr_name)
                    if (isinstance(attr, type) and 
                        issubclass(attr, BaseEngine) and 
                        attr is not BaseEngine):
                        instance = attr()
                        self.register(instance)
                        logger.info(f"Loaded external plugin: {instance.name} from '{file_path}'")
        except Exception as e:
            logger.error(f"Failed to load external plugin file '{file_path}': {e}")
