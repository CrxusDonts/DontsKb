#!/usr/bin/env python3
"""Run the built JAR on a random loopback port, verify its contract, then stop our process."""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import urlopen


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    jar = root / "backend-app/target/donts-backend.jar"
    java = str(Path(os.environ["JAVA_HOME"]) / "bin/java") if os.environ.get("JAVA_HOME") else shutil.which("java")
    if not jar.is_file() or not java:
        print("JDK and backend-app/target/donts-backend.jar required; run ./mvnw verify first.", file=sys.stderr)
        return 1
    required = ("BACKEND_DATABASE_URL", "BACKEND_DATABASE_USER", "BACKEND_DATABASE_PASSWORD")
    if any(not os.environ.get(key) for key in required):
        print("Dedicated PostgreSQL / Redis configuration required. Prefer ./mvnw verify -Pintegration for isolated acceptance.", file=sys.stderr)
        return 1
    log = root / "backend-app/target/smoke-jar.log"
    process = None
    try:
        with log.open("w", encoding="utf-8") as output:
            process = subprocess.Popen(
                [java, "-jar", str(jar), "--server.address=127.0.0.1", "--server.port=0"],
                cwd=root, stdout=output, stderr=subprocess.STDOUT,
            )
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline:
                if process.poll() is not None:
                    raise RuntimeError(f"JAR exited early ({process.returncode}); see {log}")
                match = re.search(r"Tomcat started on port (\d+)", log.read_text(encoding="utf-8"))
                if match:
                    origin = f"http://127.0.0.1:{match.group(1)}"
                    try:
                        with urlopen(origin + "/health/ready", timeout=2) as response:
                            if response.status == 200 and json.load(response) == {"status": "UP"}:
                                break
                    except (URLError, TimeoutError):
                        pass
                time.sleep(0.1)
            else:
                raise RuntimeError(f"Readiness did not become UP within 60 seconds; see {log}")
            with urlopen(origin + "/health/liveness", timeout=3) as response:
                if response.status != 200 or json.load(response) != {"status": "UP"}:
                    raise RuntimeError("Liveness contract failed")
            try:
                with urlopen(origin + "/env", timeout=3) as response:
                    raise RuntimeError(f"Environment endpoint is exposed ({response.status})")
            except HTTPError as error:
                if error.code != 404:
                    raise RuntimeError(f"Environment endpoint returned {error.code}, expected 404") from error
            print("JAR smoke passed: readiness UP, liveness UP, environment endpoint hidden.")
            return 0
    except (OSError, RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    finally:
        if process is not None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)


if __name__ == "__main__":
    raise SystemExit(main())
