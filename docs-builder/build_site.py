"""Builds the static site of a generated MkDocs project inside an isolated runner.

Input: the project, as a zip, on standard input.
Output: the built site, as a zip, base64-encoded, on standard output.
The log of the build goes to standard error; a non-zero exit means no site.
"""

import base64
import io
import os
import re
import shutil
import subprocess
import sys
import zipfile

WORK = "/work"
PROJECT = os.path.join(WORK, "project")
SITE = os.path.join(WORK, "site")
MERMAID = "/opt/cak/assets/mermaid.min.js"
MERMAID_IN_DOCS = "assets/javascripts/mermaid.min.js"
# The theme loads this adapter from a CDN so the search works when the site is
# opened from disk; the site carries its own copy instead.
SHIM = "/opt/cak/assets/iframe-worker-shim.js"
SHIM_IN_SITE = "assets/javascripts/iframe-worker-shim.js"
SHIM_REMOTE = "https://unpkg.com/iframe-worker/shim"
REMOTE_RESOURCE = re.compile(r'<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)\s*=\s*["\']?\s*(?:https?:)?//', re.IGNORECASE)
MAX_ENTRIES = 20000
MAX_BYTES = 150 * 1024 * 1024


def fail(message):
    sys.stderr.write("site build: " + message + "\n")
    sys.exit(2)


def extract(data):
    """Unpacks the project, refusing anything that is not a plain file inside it."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        fail("the input is not a zip archive")
    entries = archive.infolist()
    if len(entries) > MAX_ENTRIES:
        fail("the project has too many files")
    if sum(entry.file_size for entry in entries) > MAX_BYTES:
        fail("the project is too large")
    root = os.path.realpath(PROJECT) + os.sep
    for entry in entries:
        name = entry.filename
        if name.endswith("/"):
            continue
        if (entry.external_attr >> 16) & 0o170000 == 0o120000:
            fail("the project contains a link: " + name)
        target = os.path.realpath(os.path.join(PROJECT, name))
        if not target.startswith(root):
            fail("a path leaves the project: " + name)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with archive.open(entry) as source, open(target, "wb") as out:
            shutil.copyfileobj(source, out)


def self_contained():
    """Leaves the site loading nothing from outside itself, and checks it."""
    target = os.path.join(SITE, SHIM_IN_SITE)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    shutil.copyfile(SHIM, target)
    for folder, _, files in os.walk(SITE):
        for name in files:
            if not name.endswith(".html"):
                continue
            full = os.path.join(folder, name)
            with open(full, encoding="utf-8") as page:
                html = page.read()
            local = os.path.relpath(target, folder).replace(os.sep, "/")
            fixed = html.replace(SHIM_REMOTE, local)
            if REMOTE_RESOURCE.search(fixed):
                fail("a page loads a resource from outside the site: " + os.path.relpath(full, SITE))
            if fixed != html:
                with open(full, "w", encoding="utf-8") as page:
                    page.write(fixed)


def main():
    data = sys.stdin.buffer.read()
    if not data:
        fail("no project received")
    shutil.rmtree(PROJECT, ignore_errors=True)
    shutil.rmtree(SITE, ignore_errors=True)
    os.makedirs(PROJECT)
    extract(data)
    if not os.path.isfile(os.path.join(PROJECT, "mkdocs.yml")):
        fail("the project has no mkdocs.yml")

    # The diagrams are drawn by Mermaid in the browser. The site carries its own
    # copy so it opens with no network; the project as delivered stays standard.
    bundled = os.path.join(PROJECT, "docs", MERMAID_IN_DOCS)
    os.makedirs(os.path.dirname(bundled), exist_ok=True)
    shutil.copyfile(MERMAID, bundled)
    with open(os.path.join(PROJECT, "mkdocs.site.yml"), "w", encoding="utf-8") as config:
        config.write("INHERIT: mkdocs.yml\n")
        config.write("site_dir: " + SITE + "\n")
        config.write("extra_javascript:\n  - " + MERMAID_IN_DOCS + "\n")
        config.write("hooks:\n  - /opt/cak/harden.py\n")

    built = subprocess.run(
        ["mkdocs", "build", "--strict", "--clean", "-f", "mkdocs.site.yml"],
        cwd=PROJECT,
        stdout=sys.stderr,
        stderr=sys.stderr,
        env={**os.environ, "HOME": WORK, "NO_COLOR": "1"},
    )
    if built.returncode != 0:
        fail("mkdocs ended with code %d" % built.returncode)
    if not os.path.isfile(os.path.join(SITE, "index.html")):
        fail("the build left no index.html")

    self_contained()

    packed = io.BytesIO()
    count = 0
    with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as out:
        for folder, folders, files in os.walk(SITE):
            folders.sort()
            for name in sorted(files):
                full = os.path.join(folder, name)
                info = zipfile.ZipInfo(os.path.relpath(full, SITE).replace(os.sep, "/"), date_time=(1980, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o100644 << 16
                with open(full, "rb") as source:
                    out.writestr(info, source.read())
                count += 1
    sys.stderr.write("site build: %d files\n" % count)
    sys.stdout.write(base64.b64encode(packed.getvalue()).decode("ascii"))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
