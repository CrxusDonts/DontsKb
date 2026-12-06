import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))

EXPECTED_APT_PACKAGES = (
    'python3-venv',
    'fonts-noto-cjk',
    'fonts-noto-color-emoji',
    'fonts-dejavu-core',
    'jq',
    'poppler-utils',
    'zip',
    'unzip',
    'ripgrep',
    'fd-find',
    'tree',
    'file',
    'patch',
    'gawk',
    'rsync',
    'sqlite3',
    'curl',
    'git',
    'pandoc',
    'graphviz',
    'librsvg2-bin',
    'imagemagick',
)

EXPECTED_PYTHON_PACKAGES = (
    'numpy==',
    'pandas==',
    'matplotlib==',
    'pillow==',
    'pypdf==',
    'pdfplumber==',
    'pymupdf==',
    'openpyxl==',
    'xlrd==',
    'python-docx==',
    'python-pptx==',
    'beautifulsoup4==',
    'lxml==',
    'markdown==',
    'tabulate==',
    'scipy==',
    'scikit-learn==',
    'sympy==',
    'networkx==',
    'duckdb==',
    'seaborn==',
    'cairosvg==',
    'pyyaml==',
    'tomlkit==',
    'pydantic==',
    'jinja2==',
    'chardet==',
    'python-dateutil==',
    'httpx==',
    'requests==',
    'playwright==',
)


def load_builder(template_cls):
    with patch.dict(sys.modules, {'e2b': types.SimpleNamespace(Template=template_cls)}):
        spec = importlib.util.spec_from_file_location('unified_builder', ROOT / 'scripts/build_e2b_sandbox.py')
        builder = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(builder)
    return builder


class UnifiedEnvironmentTest(unittest.TestCase):
    def test_context_and_build_plan_provide_python_and_predefined_browser_programs(self):
        calls = []

        class Template:
            def __init__(self, **kwargs):
                self.context = kwargs

            def __getattr__(self, name):
                def record(*args, **kwargs):
                    calls.append((name, args, kwargs))
                    return self
                return record

        builder = load_builder(Template)
        self.assertTrue(callable(getattr(builder, 'prepare_context', None)), 'Unified template must stage its predefined programs')
        with tempfile.TemporaryDirectory() as directory:
            context = builder.prepare_context(Path(directory))
            self.assertEqual(
                json.loads((context / 'vendor/manifest.json').read_text()),
                json.loads((ROOT / 'scripts/e2b-renderer/vendor/manifest.json').read_text()),
            )
            self.assertEqual(
                (context / 'render.cjs').read_bytes(),
                (ROOT / 'scripts/e2b-renderer/render.cjs').read_bytes(),
            )
            self.assertFalse(any(p.name.endswith('.env') for p in context.rglob('*')))
            builder.build_environment(context)

        run_cmds = [args[0] for name, args, _ in calls if name == 'run_cmd']
        commands = '\n'.join(run_cmds)

        apt_cmd = next(cmd for cmd in run_cmds if 'apt-get install' in cmd)
        self.assertIn('--no-install-recommends', apt_cmd)
        self.assertEqual(len(builder.APT_PACKAGES), len(set(builder.APT_PACKAGES)))
        for pkg in EXPECTED_APT_PACKAGES:
            self.assertIn(pkg, apt_cmd)
        self.assertIn('ln -sf /usr/bin/fdfind /usr/local/bin/fd', commands)

        pip_cmd = next(cmd for cmd in run_cmds if '/opt/dontskb-python/bin/pip install' in cmd)
        self.assertIn('numpy==2.3.4', pip_cmd)
        self.assertIn('pandas==2.3.3', pip_cmd)
        self.assertIn('matplotlib==3.10.7', pip_cmd)
        self.assertIn('pillow==12.0.0', pip_cmd)
        self.assertEqual(len(builder.DEPENDENCY_SPECS), len(set(builder.DEPENDENCY_SPECS)))
        for prefix in EXPECTED_PYTHON_PACKAGES:
            self.assertIn(prefix, pip_cmd)
        for spec in builder.DEPENDENCY_SPECS:
            self.assertIn('==', spec)
            pkg, version = spec.split('==', 1)
            self.assertTrue(pkg and version)

        workspace_cmd = next(cmd for cmd in run_cmds if '/home/user/workspace/outputs' in cmd)
        self.assertIn('install -d -o root -g root -m 1777 /home/user/workspace /home/user/workspace/outputs', workspace_cmd)
        self.assertIn('install -d -o root -g root -m 0555 /home/user/workspace/inputs /home/user/workspace/skills', workspace_cmd)

        self.assertIn('playwright@1.62.0', commands)
        copied = [args for name, args, _ in calls if name == 'copy']
        self.assertIn(('render.cjs', '/opt/dontskb-render/render.cjs'), copied)
        self.assertIn(('vendor', '/opt/dontskb-render/vendor'), copied)

        set_envs_calls = [args[0] for name, args, _ in calls if name == 'set_envs']
        self.assertEqual(len(set_envs_calls), 1)
        self.assertEqual(
            set_envs_calls[0],
            {
                'PLAYWRIGHT_BROWSERS_PATH': '/ms-playwright',
                'NODE_PATH': '/opt/dontskb-render/node_modules',
            },
        )
        env_cmd = next(cmd for cmd in run_cmds if '/etc/profile.d/dontskb-env.sh' in cmd)
        self.assertIn('PLAYWRIGHT_BROWSERS_PATH=/ms-playwright', env_cmd)
        self.assertIn('NODE_PATH=/opt/dontskb-render/node_modules', env_cmd)
        self.assertIn('/etc/environment', env_cmd)
        self.assertIn('/etc/bash.bashrc', env_cmd)
        self.assertIn('/usr/local/bin/node', env_cmd)

        for cmd in run_cmds:
            syntax = subprocess.run(['/bin/sh', '-n', '-c', cmd], capture_output=True, text=True)
            self.assertEqual(syntax.returncode, 0, f'Invalid sh syntax in run_cmd: {cmd}\n{syntax.stderr}')

    def test_build_report_records_diagram_and_html_render_programs(self):
        class Template:
            pass

        builder = load_builder(Template)
        with tempfile.TemporaryDirectory() as directory:
            context = builder.prepare_context(Path(directory))
            result = types.SimpleNamespace(template_id='tpl-123', build_id='bld-456')
            report = builder.build_report(result, context)

        self.assertEqual(report['templateId'], 'tpl-123')
        self.assertEqual(report['buildId'], 'bld-456')
        self.assertEqual(report['programs'], ['diagram-render', 'html-render'])
        self.assertEqual(report['dependencies'], builder.DEPENDENCIES)
        self.assertEqual(report['baseImage'], 'mcr.microsoft.com/playwright:v1.62.0-noble')
        self.assertEqual(report['playwright'], '1.62.0')
        self.assertEqual(len(report['workerSha256']), 64)
        self.assertEqual(len(report['builderSha256']), 64)
