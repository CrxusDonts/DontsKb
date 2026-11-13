#!/usr/bin/env python3
"""Build an explicit immutable offline renderer image from the frozen Java application JAR.

No service is started, no deployment or registry push is performed. Runtime requests never install.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jar', type=Path, default=ROOT / 'backend-app/target/donts-backend.jar')
    args = parser.parse_args()
    jar = args.jar.resolve(strict=True)
    directory = ROOT / '.local/renderer-builds' / secrets.token_hex(6)
    directory.mkdir(parents=True)
    libraries = directory / 'renderer-install'
    libraries.mkdir()
    with zipfile.ZipFile(jar) as archive:
        names = archive.namelist()
        for required in ['playwright-1.62.0.jar', 'driver-1.62.0.jar', 'driver-bundle-1.62.0.jar']:
            if 'BOOT-INF/lib/' + required not in names:
                raise RuntimeError('Frozen JAR must use the documented Playwright 1.62.0 release.')
        for name in names:
            if name.startswith('BOOT-INF/lib/') and Path(name).name.startswith(('playwright-', 'driver-', 'driver-bundle-', 'gson-')):
                (libraries / Path(name).name).write_bytes(archive.read(name))
    shutil.copy2(jar, directory / 'app.jar')
    shutil.copy2(ROOT / 'scripts/agent-renderer.Dockerfile', directory / 'Dockerfile')
    environment = {key: value for key, value in os.environ.items() if key in {'PATH', 'HOME', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'LANG', 'TMPDIR'}}
    image_file = directory / 'image.id'
    with (directory / 'build.log').open('w') as log:
        subprocess.run(['docker', 'build', '--iidfile', str(image_file), str(directory)], env=environment, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, check=True)
    image = image_file.read_text().strip()
    (directory / 'report.json').write_text(json.dumps({'image': image, 'jarSha256': hashlib.sha256(jar.read_bytes()).hexdigest(), 'playwright': '1.62.0', 'mermaid': '11.17.2', 'drawio': '26.2.2'}, indent=2))
    print('Built renderer:', image)
    print('Evidence:', directory)


if __name__ == '__main__':
    main()
