import importlib.util
from pathlib import Path
import unittest
import json
import tempfile

class SandboxAcceptanceConfigTest(unittest.TestCase):
    def module(self):
        spec=importlib.util.spec_from_file_location('sandbox_acceptance',Path(__file__).resolve().parents[1]/'test_agent_sandbox.py')
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
    def test_only_explicit_dedicated_database_is_accepted(self):
        module=self.module()
        for value in ['', 'jdbc:postgresql://production.invalid/shared','jdbc:postgresql://127.0.0.1:5432/daily']:
            with self.assertRaises(RuntimeError): module.validate_test_database(value)
        module.validate_test_database('jdbc:postgresql://127.0.0.1:54321/agent_sandbox_test_aabbcc')
    def test_real_mode_without_key_cannot_fall_back_to_synthetic(self):
        module=self.module()
        with self.assertRaises(RuntimeError):module.validate_real_environment({})
        self.assertEqual(module.validate_real_environment({'TEST_E2B_API_KEY':'fixture-only','TEST_E2B_TEMPLATE_ID':'test-template'})['TEST_E2B_API_KEY'],'fixture-only')
    def test_full_mode_has_an_explicit_entrypoint_and_never_claims_a_real_provider_from_flag_alone(self):
        module=self.module()
        self.assertTrue(callable(module.full_acceptance))
        report=module.verification_report(False,False,['actual owned services'])
        self.assertFalse(report['realSandboxVerified'])
        self.assertTrue(report['syntheticSandbox'])
        self.assertFalse(report['modelVerified'])
    def test_remote_cleanup_only_selects_this_run_operations_and_role(self):
        import scripts.acceptance.agent.sandbox as module
        rows=[{'sandboxID':'ours','metadata':{'dontskb_operation':'op-a','dontskb_role':'agent-code-v1'}},{'sandboxID':'other','metadata':{'dontskb_operation':'op-b','dontskb_role':'agent-code-v1'}},{'sandboxID':'wrong-role','metadata':{'dontskb_operation':'op-a','dontskb_role':'other'}},{'sandboxID':'../unsafe','metadata':{'dontskb_operation':'op-a','dontskb_role':'agent-code-v1'}}]
        self.assertEqual(module.owned_instances(rows,{'op-a'}),['ours'])
    def test_browser_claims_come_from_the_executed_browser_report(self):
        module=self.module()
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)
            report=path/'sandbox-browser-report.json'
            report.write_text(json.dumps({'checks':['unavailable service rejects executable authorization'],'pageErrors':[]}))
            self.assertEqual(module.browser_checks(path),['unavailable service rejects executable authorization'])
            report.write_text(json.dumps({'checks':['authenticated source and PNG reads'],'pageErrors':['render failure']}))
            with self.assertRaises(RuntimeError):module.browser_checks(path)
