import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))

class UnifiedEnvironmentTest(unittest.TestCase):
    def test_context_and_build_plan_provide_python_and_predefined_browser_programs(self):
        calls=[]
        class Template:
            def __init__(self,**kwargs):self.context=kwargs
            def __getattr__(self,name):
                def record(*args,**kwargs):calls.append((name,args,kwargs));return self
                return record
        with patch.dict(sys.modules,{'e2b':types.SimpleNamespace(Template=Template)}):
            spec=importlib.util.spec_from_file_location('unified_builder',ROOT/'scripts/build_e2b_sandbox.py')
            builder=importlib.util.module_from_spec(spec);spec.loader.exec_module(builder)
        self.assertTrue(callable(getattr(builder,'prepare_context',None)),'Unified template must stage its predefined programs')
        with tempfile.TemporaryDirectory() as directory:
            context=builder.prepare_context(Path(directory))
            self.assertEqual(json.loads((context/'vendor/manifest.json').read_text()),json.loads((ROOT/'scripts/e2b-renderer/vendor/manifest.json').read_text()))
            self.assertEqual((context/'render.cjs').read_bytes(),(ROOT/'scripts/e2b-renderer/render.cjs').read_bytes())
            self.assertFalse(any(p.name.endswith('.env') for p in context.rglob('*')))
            builder.build_environment(context)
        commands='\n'.join(args[0] for name,args,_ in calls if name=='run_cmd')
        self.assertIn('numpy==2.3.4',commands)
        self.assertIn('pandas==2.3.3',commands)
        self.assertIn('playwright@1.62.0',commands)
        copied=[args for name,args,_ in calls if name=='copy']
        self.assertIn(('render.cjs','/opt/dontskb-render/render.cjs'),copied)
        self.assertIn(('vendor','/opt/dontskb-render/vendor'),copied)
