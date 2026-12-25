"""
Tag every css and js link with a hash of the file, so browsers fetch new versions.

    python tests/version.py
"""
import hashlib
import pathlib
import re

root = pathlib.Path(__file__).resolve().parent.parent


def tag(match):
    data = (root / match[1]).read_bytes().replace(b"\r\n", b"\n")
    return f'"{match[1]}?v={hashlib.sha256(data).hexdigest()[:8]}"'


for page in root.glob("*.html"):
    text = page.read_text(encoding="utf-8")
    page.write_text(re.sub(r'"((?:css|js)/[\w.-]+)(?:\?v=\w+)?"', tag, text), encoding="utf-8", newline="\n")
    print("tagged", page.name)
