"""Read the source inside its own container. Never print or spool the mail stream."""

import os
from pathlib import Path
import re
import subprocess
import sys

from . import native_binary


def transfer(root, args, destination):
    if not args.container or not re.fullmatch(
        r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", args.container
    ):
        sys.exit("Specify the FreeScout app container with --container NAME.")
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,48}", args.source):
        sys.exit("Use a short unique --source name, such as support.")
    docker = ["docker"]
    if args.source_context:
        docker += ["--context", args.source_context]
    command = docker + [
        "exec",
        "-i",
        "-w",
        args.app_dir,
        args.container,
        "php",
        "-d",
        "memory_limit=384M",
        "--",
        "check" if args.check_source else "export",
    ]
    target = destination + [
        native_binary() if args.dashboard_only else "logios",
        "import-mail",
        args.source,
        "apply" if args.apply else "preview",
        "allow" if args.allow_missing else "strict",
    ]
    env = dict(os.environ)
    if args.dashboard_only:
        env.setdefault("LOGIOS_HOME", str(Path.home() / ".local/share/logios-preview"))
    with (root / "deploy/freescout.php").open("rb") as program:
        if args.check_source:
            if args.apply:
                sys.exit("Choose either --check-source or --apply.")
            sys.exit(subprocess.run(command, stdin=program).returncode)
        with subprocess.Popen(command, stdin=program, stdout=subprocess.PIPE) as source:
            with subprocess.Popen(
                target, cwd=root, env=env, stdin=subprocess.PIPE
            ) as sink:
                try:
                    while True:
                        block = source.stdout.read(65536)
                        if not block:
                            break
                        sink.stdin.write(block)
                    # Only allow a commit after a successful source process exit.
                    if source.wait() == 0:
                        sink.stdin.write(b'{"complete":true}\n')
                    sink.stdin.close()
                except BrokenPipeError:
                    source.stdout.close()
                if sink.wait():
                    sys.exit(
                        "Import stopped. Check both containers and retry the preview."
                    )
