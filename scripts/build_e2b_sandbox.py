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
DEPENDENCIES = 'numpy==2.3.4 pandas==2.3.3 matplotlib==3.10.7 pillow==12.0.0'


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
    return (Template(file_context_path=str(context)).from_image('mcr.microsoft.com/playwright:v1.62.0-noble')
            .run_cmd('apt-get update && apt-get install -y --no-install-recommends python3-venv fonts-noto-cjk && rm -rf /var/lib/apt/lists/*', user='root')
            .run_cmd('python3 -m venv /opt/dontskb-python && /opt/dontskb-python/bin/pip install --no-cache-dir ' + DEPENDENCIES, user='root')
            .run_cmd("rm -f /usr/local/bin/python3 && printf '#!/bin/sh\\nexec /opt/dontskb-python/bin/python3 \"$@\"\\n' > /usr/local/bin/python3 && chmod 0755 /usr/local/bin/python3 && /opt/dontskb-python/bin/pip freeze > /opt/dontskb-requirements.txt && chmod 444 /opt/dontskb-requirements.txt", user='root')
            .run_cmd('mkdir -p /opt/dontskb-render && cd /opt/dontskb-render && npm init -y && npm install --save-exact playwright@1.62.0', user='root')
            .copy('vendor','/opt/dontskb-render/vendor',user='root')
            .copy('render.cjs','/opt/dontskb-render/render.cjs',user='root')
            .run_cmd('chmod -R a+rX /opt/dontskb-render && chmod -R a-w /opt/dontskb-render',user='root')
            .run_cmd('install -d -o root -g root -m 0755 /home/user && install -d -o root -g root -m 1777 /home/user/workspace && install -d -o root -g root -m 0555 /home/user/workspace/inputs /home/user/workspace/skills && chown root:root /home/user && chmod 0755 /home/user && if [ -e /usr/bin/sudo ]; then chmod 0700 /usr/bin/sudo; fi; if [ -e /usr/bin/su ]; then chmod 0700 /usr/bin/su; fi', user='root')
            .set_workdir('/home/user/workspace'))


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
        report = {'templateId': result.template_id, 'buildId': result.build_id,
                  'dependencies': DEPENDENCIES, 'baseImage': 'mcr.microsoft.com/playwright:v1.62.0-noble',
                  'builderSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                  'programs':['diagram-render'], 'playwright':'1.62.0',
                  'workerSha256':hashlib.sha256((context/'render.cjs').read_bytes()).hexdigest(),
                  'vendor':json.loads((context/'vendor/manifest.json').read_text())}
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
