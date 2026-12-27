"""Check the Git index before a source release. Never echo matching values."""

import fnmatch
from pathlib import Path, PurePosixPath
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
# Protect force-added files too. Keep the ordinary ignore rules in .gitignore.
PRIVATE = """
.env* *.env *.env.* .netrc .npmrc .pypirc .ssh .aws .gnupg .logios secrets data
id_rsa* id_ed25519* *.pem *.p8 *.p12 *.pfx *.key *.der *.crt *.cer *.jks *.keystore
*.mobileprovision *.provisionprofile *.keychain* *.certsigningrequest *.signingrequest
*.db *.sqlite* *.bak *.backup *.log *.zip *.tgz *.tar *.tar.gz *.ipa *.dmg *.apk *.aab
*.app *.xcarchive *.pair.json *.local.json *.secret *.wav *.mp3 *.m4a *.flac *.logiossample
token owner owner.* trusted trusted.* setup-ticket* mail-key.json* profile-key.json*
gmail-key.json* chatgpt*.json* apns.json* web-push.json* phone.json* settings.json*
revoked-sessions.json* smtp.json* threads.json* credentials.json auth.json
google-services.json googleservice-info.plist
""".split()
KEY_HEADER = re.compile(rb"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")
USERINFO = re.compile(rb"(?i)\b(?:https?|ftp|ssh|postgres(?:ql)?|mysql|redis|mongodb)://[^\s/:@]*:[^\s/@]+@")
CREDENTIAL = re.compile(rb'(?i)^\s*(?:export\s+)?(?:LOGIOS_\w*(?:KEY|TOKEN|PASSWORD)|GITHUB_TOKEN|OPENAI_API_KEY|AWS_SECRET_ACCESS_KEY)\s*=\s*["\x27]?[a-z0-9_+./=-]{16,}', re.M)


def reason(name, data):
    if any(ord(c) < 32 or ord(c) == 127 for c in name):
        return "invalid file name"
    parts = PurePosixPath(name.lower()).parts
    if any(fnmatch.fnmatchcase(part, p) for part in parts for p in PRIVATE):
        return "private or generated path"
    if KEY_HEADER.search(data) or CREDENTIAL.search(data):
        return "possible key or credential"
    if USERINFO.search(data):
        return "URL with embedded credentials"
    return None


def checked_files(root=ROOT, paths=()):
    """Use staged blobs, even if the working copy was edited again."""
    records = subprocess.check_output(
        ["git", "ls-files", "--stage", "-z", "--", *paths], cwd=root
    )
    with subprocess.Popen(["git", "cat-file", "--batch"], cwd=root,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as git:
        try:
            for record in records.split(b"\0"):
                if not record:
                    continue
                info, path = record.split(b"\t", 1)
                mode, sha, stage = info.split()
                name = path.decode()
                if mode not in (b"100644", b"100755") or stage != b"0":
                    raise ValueError(f"Not a regular staged file: {name!r}")
                git.stdin.write(sha + b"\n")
                git.stdin.flush()
                oid, kind, size = git.stdout.readline().split()
                if oid != sha or kind != b"blob" or int(size) > 16 * 1024 * 1024:
                    raise ValueError(f"Unexpected or oversized blob: {name!r}")
                data = git.stdout.read(int(size))
                if len(data) != int(size) or git.stdout.read(1) != b"\n":
                    raise ValueError("Incomplete index read")
                problem = reason(name, data)
                if problem:
                    raise ValueError(f"{problem}: {name!r}")
                yield name, data
        finally:
            git.stdin.close()
    if git.returncode:
        raise ValueError("Could not verify index")


if __name__ == "__main__":
    try:
        print(f"Checked {sum(1 for _ in checked_files())} staged files.")
    except ValueError as e:
        raise SystemExit(str(e))
