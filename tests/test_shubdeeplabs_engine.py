import os
import sys
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core import JARVISCore
from engines.shubdeeplabs.engine import ShubDeepLabsEngine


def test_shubdeeplabs_registered_in_core():
    core = JARVISCore()
    eng = core.registry.get("shubdeeplabs")
    assert eng is not None
    assert isinstance(eng, ShubDeepLabsEngine)
    assert eng.enabled is True
    health = eng.health_check()
    assert health["root_exists"] is True
    assert health["supabase_configured"] is True


def test_shubdeeplabs_list_projects_and_search():
    core = JARVISCore()
    res = core.process_request("list subdeep labs projects")
    assert "ShubDeep Labs" in res
    assert "src" in res

    search_res = core.process_request("search shubdeep labs files supabase")
    assert "supabase" in search_res.lower()


def test_shubdeeplabs_read_file_and_path_traversal_guard():
    core = JARVISCore()
    res = core.process_request("read shubdeep labs file package.json")
    assert "next" in res

    eng = core.registry.get("shubdeeplabs")
    with pytest.raises(ValueError):
        eng.adapter._safe_join("..\\orion\\config.json")


def test_shubdeeplabs_summary_command():
    core = JARVISCore()
    res = core.process_request("shubdeep labs status")
    assert "ShubDeep Labs Sync Status" in res
    assert "Supabase Live Data" in res

