#!/usr/bin/env python3
"""Retrieve public official packs whose direct links are known.

Terms-gated packs and corporate logos remain manual. Downloads are explicit,
separate from offline importing, never overwrite a local source, and never
disable TLS verification. Run with the normal macOS curl/Git trust store.
"""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from import_official_assets import source_packs, MAX_ARCHIVE
from render_adapter import require


def fetch(url, destination):
    if destination.exists():
        require(destination.is_file() and not destination.is_symlink(), "Invalid existing source")
        print(f"RETAINED: {destination.name}", flush=True)
        return
    with tempfile.TemporaryDirectory(prefix="download-", dir=destination.parent) as temp:
        output = Path(temp) / "download"
        subprocess.run([
            "curl", "--disable", "--fail", "--show-error", "--silent",
            "--location", "--proto", "=https", "--proto-redir", "=https",
            "--connect-timeout", "20", "--max-time", "300",
            "--max-filesize", str(MAX_ARCHIVE), "--output", str(output), url,
        ], check=True, timeout=330)
        require(0 < output.stat().st_size <= MAX_ARCHIVE, "Download size outside limits")
        # No overwrite, including concurrent acquisition.
        os.link(output, destination)
        print(f"DOWNLOADED: {destination.name}", flush=True)


def git_assets(repository, sparse, folder, files):
    dest = folder / "upstream"
    if dest.exists():
        require(dest.is_dir() and not dest.is_symlink(), "Invalid existing source tree")
        print(f"RETAINED: {dest}", flush=True)
        return
    # Clone data from the official repositories, never run upstream scripts.
    with tempfile.TemporaryDirectory(prefix="fp060-official-git-") as temp:
        checkout = Path(temp) / "source"
        env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_LFS_SKIP_SMUDGE="1")
        def git(*args):
            return subprocess.check_output(
                ["git", "-c", "core.hooksPath=/dev/null", *map(str, args)],
                env=env, timeout=300,
            )
        git("clone", "--depth=1", "--filter=blob:none", "--sparse", repository, checkout)
        git("-C", checkout, "sparse-checkout", "set", sparse)
        revision = git("-C", checkout, "rev-parse", "HEAD").decode().strip()
        stage = Path(temp) / "asset-files"
        stage.mkdir()
        for relative in files:
            source = checkout / relative
            if source.is_dir():
                shutil.copytree(source, stage / Path(relative).name, symlinks=True)
            elif source.is_file() and not source.is_symlink():
                shutil.copyfile(source, stage / Path(relative).name)
        require(any(p.suffix.lower() == ".svg" for p in stage.rglob("*")), "No SVG files in upstream selection")
        (stage / "SOURCE-REVISION.txt").write_text(repository + "\n" + revision + "\n", encoding="utf-8")
        shutil.copytree(stage, dest, symlinks=True)
        print(f"DOWNLOADED: {repository} at {revision}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inbox", required=True, type=Path)
    parser.add_argument("--fetch-public-packs", required=True, action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    inbox = args.inbox
    inbox.mkdir(parents=True, exist_ok=True)
    require(not inbox.is_symlink(), "Symlink source inbox rejected")
    failures = []
    for pack in source_packs():
        folder = inbox / pack["id"]
        folder.mkdir(exist_ok=True)
        require(not folder.is_symlink(), "Symlink source folder rejected")
        for download in pack["downloads"]:
            try:
                fetch(download["url"], folder / download["file"])
            except (OSError, RuntimeError, subprocess.SubprocessError) as error:
                failures.append(pack["id"] + ": " + str(error))
        if not pack["downloads"] and pack["id"] not in ("kubernetes", "kubernetes-brand"):
            print(f'MANUAL SOURCE: {pack["id"]} -> {folder}\n  {pack["source"]}', flush=True)
    for name, repo, sparse, files in (
        ("kubernetes", "https://github.com/kubernetes/community.git", "icons", ("icons/svg", "icons/README.md", "LICENSE")),
        ("kubernetes-brand", "https://github.com/cncf/artwork.git", "projects/kubernetes", ("projects/kubernetes", "LICENSE.md")),
    ):
        try:
            git_assets(repo, sparse, inbox / name, files)
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            failures.append(name + ": " + str(error))
    if failures:
        print("SOURCE RETRIEVAL INCOMPLETE (local import can still run):")
        for failure in failures:
            print("  " + failure)
    print(f"Official source inbox: {inbox}")
    print("Manual downloads and terms/permission review remain operator tasks.")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
