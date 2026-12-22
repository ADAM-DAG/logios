"""Export a private pairing file only to a new path. Never print credentials."""
from pathlib import Path
import base64
import os
import json
import sys
home = Path.home() / "Library/Application Support/Logios Dictation"
if len(sys.argv) != 2 or not sys.argv[1].endswith(".pair.json"):
    sys.exit("Usage: python3 tool/pair.py /private/path/logios.pair.json")
target = Path(sys.argv[1]).resolve()
if Path(__file__).resolve().parents[3] in target.parents:
    sys.exit("Choose a private location outside the project.")
payload = dict(url=(home/"url").read_text().strip(),
               token=(home/"token").read_text().strip(),
               certificate=base64.b64encode((home/"server.der").read_bytes()).decode())
with os.fdopen(os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600),"w") as out:
    json.dump(payload, out)
