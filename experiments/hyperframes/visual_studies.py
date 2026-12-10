#!/usr/bin/env python3
"""Render two reviewed, silent design studies using existing FramePilot artwork."""

import argparse
import json
import os
from pathlib import Path
import shutil
import tempfile

from render_adapter import (
    ROOT,
    RenderSpec,
    read_json,
    render_reviewed_silent,
    require,
    run,
    sha,
    verify_video,
)

STUDIES = Path(__file__).with_name("studies")
SPECS = {
    "landscape": RenderSpec(1920, 1080, 240),
    "portrait": RenderSpec(1080, 1920, 240),
}
SOURCES = {
    "controller": "SystemWorkspace.tsx",
    "tool": "SystemWorkspace.tsx",
    "service": "CinematicMechanismWorld.tsx",
    "equipment-hall": "CinematicScenery.tsx",
    "study": "CinematicScenery.tsx",
    "desk-work": "EditorialDeskCharacter.tsx",
    "desk-phone": "EditorialDeskCharacter.tsx",
}
TOPICS = {
    "system": ("controller", "tool", "service", "equipment-hall"),
    "human": ("study", "desk-work", "desk-phone"),
}


def verify_assets(directory):
    manifest = read_json(directory / "manifest.json")
    require(manifest["version"] == 1, "Unsupported artwork manifest")
    entries = manifest["assets"]
    require(
        len(entries) == len(SOURCES)
        and {entry["id"] for entry in entries} == set(SOURCES),
        "Unexpected artwork roster",
    )
    for entry in entries:
        asset = entry["id"]
        file = directory / (asset + ".svg")
        require(
            entry["file"] == file.name
            and entry["source"] == "packages/video/src/" + SOURCES[asset]
            and entry["license"] == "MIT"
            and file.is_file()
            and not file.is_symlink()
            and sha(file) == entry["sha256"],
            f"Artwork provenance mismatch: {asset}",
        )
    return {entry["id"]: entry for entry in entries}


def prepare(directory, topic, orientation, assets, entries, gsap):
    directory.mkdir(mode=0o700)
    destination = directory / "assets"
    destination.mkdir(mode=0o700)
    spec = SPECS[orientation]
    document = (STUDIES / (topic + ".html")).read_text(encoding="utf-8")
    for marker, value in (
        ("__WIDTH__", str(spec.width)),
        ("__HEIGHT__", str(spec.height)),
        ("__ORIENTATION__", orientation),
    ):
        require(marker in document, f"Missing template marker: {marker}")
        document = document.replace(marker, value)
    (directory / "index.html").write_text(document, encoding="utf-8")
    shutil.copyfile(STUDIES / "shared.css", directory / "shared.css")
    shutil.copyfile(gsap, directory / "gsap.min.js")
    for asset in TOPICS[topic]:
        filename = entries[asset]["file"]
        shutil.copyfile(assets / filename, destination / filename)
        require(sha(destination / filename) == entries[asset]["sha256"], "Artwork copy changed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tools", type=Path, required=True)
    parser.add_argument("--assets", type=Path, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    tools = args.tools.resolve(strict=True)
    require(ROOT != tools and ROOT not in tools.parents, "External tools required")
    require(
        Path(os.environ.get("HOME", "")).resolve() == (tools / "home").resolve(),
        "Private tool HOME required",
    )
    modules = tools / "node_modules"
    cli = modules / ".bin" / "hyperframes"
    gsap = modules / "gsap" / "dist" / "gsap.min.js"
    require(cli.is_file() and gsap.is_file(), "Missing local tooling")
    versions = {
        name: read_json(modules / name / "package.json")["version"]
        for name in ("hyperframes", "gsap")
    }
    require(
        versions == {"hyperframes": "0.10.25", "gsap": "3.14.2"},
        f"Unexpected benchmark tooling: {versions}",
    )
    assets = args.assets.resolve(strict=True)
    tmp = (ROOT / "tmp").resolve(strict=True)
    require(
        assets.parent == tmp and assets.name.startswith("fp060-hyperframes-assets-"),
        "Expected explicit local artwork export",
    )
    entries = verify_assets(assets)
    target = Path(tempfile.mkdtemp(prefix="fp060-hyperframes-studies-", dir=tmp))
    staging = Path(tempfile.mkdtemp(prefix="studies-", dir=tools))
    print(f"Visual studies target: {target}", flush=True)
    run([cli, "telemetry", "disable"], cwd=tools)
    reports = []
    for topic in TOPICS:
        for orientation, spec in SPECS.items():
            name = f"{topic}-{orientation}"
            directory = staging / name
            prepare(directory, topic, orientation, assets, entries, gsap)
            rendered = render_reviewed_silent(directory, cli, spec)
            final = directory / "visual-study.mp4"
            # Ensure silent studies contain no audio track, even if the
            # renderer adds an empty audio stream.
            run([
                "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n",
                "-i", rendered["path"], "-map", "0:v:0", "-c:v", "copy", final,
            ])
            probe = verify_video(final, spec, False)
            require(
                all(stream["codec_type"] != "audio" for stream in probe["streams"]),
                "Silent study contains audio",
            )
            run([
                "ffmpeg", "-nostdin", "-v", "error", "-xerror",
                "-i", final, "-map", "0:v:0", "-f", "null", "-",
            ])
            report = {
                "scope": "private authored silent visual study, NOT approved or eligible",
                "topic": topic,
                "orientation": orientation,
                "newHostedModelRequests": 0,
                "editorialApproval": False,
                "narration": None,
                "compositionSha256": sha(directory / "index.html"),
                "stylesheetSha256": sha(directory / "shared.css"),
                "gsapSha256": sha(directory / "gsap.min.js"),
                "assets": [entries[asset] for asset in TOPICS[topic]],
                "videoSha256": sha(final),
                "renderSeconds": rendered["renderSeconds"],
                "browserCheckExitCode": rendered["browserCheckExitCode"],
                "browserCheckLogSha256": rendered["browserCheckLogSha256"],
                "probe": probe,
            }
            (directory / "study-report.json").write_text(
                json.dumps(report, indent=2) + "\n", encoding="utf-8"
            )
            shutil.copytree(directory, target / name)
            reports.append(report)
            print(json.dumps(report, indent=2), flush=True)
    (target / "summary.json").write_text(
        json.dumps({
            "scope": "private authored silent visual studies, NOT approved",
            "versions": versions,
            "node": run(["node", "--version"], capture=True).decode().strip(),
            "toolLockSha256": sha(tools / "package-lock.json"),
            "sourceCommit": run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture=True).decode().strip(),
            "artworkManifestSha256": sha(assets / "manifest.json"),
            "studies": reports,
        }, indent=2) + "\n", encoding="utf-8"
    )
    print(f"FP-060 VISUAL STUDIES RENDERED: {target}")
    print("Authored silent studies only; automatic composition and editorial approval remain pending.")


if __name__ == "__main__":
    main()
