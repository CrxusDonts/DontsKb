#!/usr/bin/env python3
"""Build the private general-code template in E2B; no local browser, Node or Docker execution."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
from e2b import Template
from agent_config import read_e2b_key

ROOT = Path(__file__).resolve().parents[1]
BASE_IMAGE = 'mcr.microsoft.com/playwright:v1.62.0-noble'
PLAYWRIGHT_VERSION = '1.62.0'
PROGRAMS = ('diagram-render', 'html-render')
APT_PACKAGES = (
    # Python runtime
    'python3-venv',
    # Search & filesystem CLI
    'fd-find',
    'file',
    'gawk',
    'patch',
    'ripgrep',
    'rsync',
    'tree',
    'unzip',
    'zip',
    # Data & dev CLI
    'curl',
    'git',
    'jq',
    'sqlite3',
    # Document, diagram & image conversion
    'graphviz',
    'imagemagick',
    'librsvg2-bin',
    'pandoc',
    'poppler-utils',
    # Fonts
    'fonts-dejavu-core',
    'fonts-noto-cjk',
    'fonts-noto-color-emoji',
)
DEPENDENCY_SPECS = (
    # Numeric, scientific & data processing
    'numpy==2.3.4',
    'pandas==2.3.3',
    'scipy==1.18.1',
    'scikit-learn==1.9.1',
    'sympy==1.14.0',
    'networkx==3.6.1',
    'duckdb==2.0.0',
    # Visualization & image / vector conversion
    'matplotlib==3.10.7',
    'seaborn==0.13.2',
    'pillow==12.0.0',
    'cairosvg==2.9.1',
    # Documents, PDFs, spreadsheets & markup
    'pypdf==7.1.1',
    'pdfplumber==0.11.9',
    'pymupdf==1.28.2',
    'openpyxl==3.1.5',
    'xlrd==2.0.2',
    'python-docx==1.2.0',
    'python-pptx==1.0.2',
    'beautifulsoup4==4.15.0',
    'lxml==6.1.3',
    'markdown==3.11.3',
    'tabulate==0.10.0',
    # Templating, config, validation, text & HTTP clients
    'jinja2==3.1.6',
    'pyyaml==6.0.3',
    'tomlkit==0.15.3',
    'pydantic==2.14.4',
    'chardet==7.7.0',
    'python-dateutil==2.9.0.post0',
    'httpx==0.29.0',
    'requests==2.34.2',
    # Browser automation
    'playwright==1.62.0',
)
DEPENDENCIES = ' '.join(DEPENDENCY_SPECS)
RENDER_ENVS = {
    'PLAYWRIGHT_BROWSERS_PATH': '/ms-playwright',
    'NODE_PATH': '/opt/dontskb-render/node_modules',
}
ENV_SETUP_COMMAND = (
    "printf '\\nPLAYWRIGHT_BROWSERS_PATH=/ms-playwright\\nNODE_PATH=/opt/dontskb-render/node_modules\\n' >> /etc/environment"
    " && printf 'export PLAYWRIGHT_BROWSERS_PATH=\"${PLAYWRIGHT_BROWSERS_PATH:-/ms-playwright}\"\\nexport NODE_PATH=\"${NODE_PATH:-/opt/dontskb-render/node_modules}\"\\n' > /etc/profile.d/dontskb-env.sh"
    " && chmod 0644 /etc/profile.d/dontskb-env.sh"
    " && printf '\\n[ -f /etc/profile.d/dontskb-env.sh ] && . /etc/profile.d/dontskb-env.sh\\n' >> /etc/bash.bashrc"
    " && REAL_NODE=\"$(command -v node)\""
    " && if [ -n \"$REAL_NODE\" ] && [ \"$REAL_NODE\" != \"/usr/local/bin/node\" ]; then"
    " printf '#!/bin/sh\\nexport PLAYWRIGHT_BROWSERS_PATH=\"${PLAYWRIGHT_BROWSERS_PATH:-/ms-playwright}\"\\nexport NODE_PATH=\"${NODE_PATH:-/opt/dontskb-render/node_modules}\"\\nexec \"%s\" \"$@\"\\n' \"$REAL_NODE\" > /usr/local/bin/node"
    " && chmod 0755 /usr/local/bin/node; fi"
)


def prepare_context(directory: Path) -> Path:
    vendor=ROOT/'scripts/e2b-renderer/vendor'
    manifest=json.loads((vendor/'manifest.json').read_text())
    for name,digest in manifest['sha256'].items():
        if hashlib.sha256((vendor/name).read_bytes()).hexdigest()!=digest:
            raise RuntimeError('Pinned vendor hash mismatch')
    context=directory/'context';context.mkdir()
    shutil.copytree(vendor,context/'vendor')
    shutil.copy2(ROOT/'scripts/e2b-renderer/render.cjs',context/'render.cjs')
    return context


def build_environment(context: Path):
    return (Template(file_context_path=str(context)).from_image(BASE_IMAGE)
            .run_cmd('apt-get update && apt-get install -y --no-install-recommends ' + ' '.join(APT_PACKAGES) + ' && ln -sf /usr/bin/fdfind /usr/local/bin/fd && rm -rf /var/lib/apt/lists/*', user='root')
            .run_cmd('python3 -m venv /opt/dontskb-python && /opt/dontskb-python/bin/pip install --no-cache-dir ' + DEPENDENCIES, user='root')
            .run_cmd("rm -f /usr/local/bin/python3 && printf '#!/bin/sh\\nexec /opt/dontskb-python/bin/python3 \"$@\"\\n' > /usr/local/bin/python3 && chmod 0755 /usr/local/bin/python3 && /opt/dontskb-python/bin/pip freeze > /opt/dontskb-requirements.txt && chmod 444 /opt/dontskb-requirements.txt", user='root')
            .run_cmd(f'mkdir -p /opt/dontskb-render && cd /opt/dontskb-render && npm init -y && npm install --save-exact playwright@{PLAYWRIGHT_VERSION}', user='root')
            .copy('vendor','/opt/dontskb-render/vendor',user='root')
            .copy('render.cjs','/opt/dontskb-render/render.cjs',user='root')
            .run_cmd('chmod -R a+rX /opt/dontskb-render && chmod -R a-w /opt/dontskb-render',user='root')
            .run_cmd(ENV_SETUP_COMMAND, user='root')
            .run_cmd('install -d -o root -g root -m 0755 /home/user && install -d -o root -g root -m 1777 /home/user/workspace /home/user/workspace/outputs && install -d -o root -g root -m 0555 /home/user/workspace/inputs /home/user/workspace/skills && chown root:root /home/user && chmod 0755 /home/user && if [ -e /usr/bin/sudo ]; then chmod 0700 /usr/bin/sudo; fi; if [ -e /usr/bin/su ]; then chmod 0700 /usr/bin/su; fi', user='root')
            .set_workdir('/home/user/workspace')
            .set_envs(RENDER_ENVS))


def build_report(result, context: Path) -> dict:
    return {'templateId': result.template_id, 'buildId': result.build_id,
            'dependencies': DEPENDENCIES, 'baseImage': BASE_IMAGE,
            'builderSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            'programs': list(PROGRAMS), 'playwright': PLAYWRIGHT_VERSION,
            'workerSha256': hashlib.sha256((context/'render.cjs').read_bytes()).hexdigest(),
            'vendor': json.loads((context/'vendor/manifest.json').read_text())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', type=Path, required=True)
    parser.add_argument('--activate-local', action='store_true')
    args = parser.parse_args()
    selected = ROOT / '.local/e2b-sandbox.json'
    if args.activate_local and (selected.exists() or selected.is_symlink()):
        parser.error('Existing local selection was preserved.')
    directory = ROOT / '.local/e2b-sandbox-builds' / secrets.token_hex(6)
    directory.mkdir(parents=True)
    context=prepare_context(directory)
    template=build_environment(context)
    try:
        result = Template.build(template, 'dontskb-code-' + directory.name, cpu_count=2, memory_mb=1024, api_key=read_e2b_key(args.env_file))
        report = build_report(result, context)
        (directory / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
        if args.activate_local:
            with os.fdopen(os.open(selected, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as output:
                output.write(json.dumps(report, indent=2) + '\n')
        print('Private E2B code template built. Evidence:', directory)
        return 0
    except Exception as error:
        (directory / 'error.json').write_text(json.dumps({'category': type(error).__name__}) + '\n')
        print('Remote code template build failed; category:', type(error).__name__)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
