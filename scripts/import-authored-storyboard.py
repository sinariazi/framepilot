#!/usr/bin/env python3
"""Import an authored storyboard into the canonical local native-video API.

Requires explicit --create. Never submits generation, media, approval or render
jobs. A repeated title in the same channel is reused only when the original
draft content is identical; otherwise stop without overwriting it.
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path
import urllib.parse
import urllib.request
import urllib.error

ORIGIN = "http://127.0.0.1:3000"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Unexpected local API redirect")


def api(route, payload=None):
    request = urllib.request.Request(
        ORIGIN + "/api/v1/" + route,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Origin": ORIGIN},
        method="GET" if payload is None else "POST",
    )
    try:
        with urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirect()
        ).open(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"Local API {route}: HTTP {error.code}") from error


def projects(route):
    cursor = None
    seen = set()
    while True:
        query = {"limit": 50}
        if cursor:
            query["after"] = cursor
        page = api(route + "?" + urllib.parse.urlencode(query))
        yield from page["projects"]
        cursor = page["nextCursor"]
        if not cursor:
            return
        if cursor in seen:
            raise RuntimeError("Project pagination did not advance")
        seen.add(cursor)


def validate_sealed_package(path):
    """Enforce the explicitly versioned gate before any local API call."""
    receipt_path = path.parent / "authoring-receipt.json"
    if not receipt_path.is_file():
        return  # Historical single-file imports retain the original behavior.
    receipt = json.loads(receipt_path.read_text())
    version = receipt.get("authoringGateVersion")
    if version is None:
        return  # Historical seven-file packages remain importable.
    if type(version) is not int or version != 1 or path.name != "storyboard.json":
        raise RuntimeError("Unsupported sealed authored package gate or storyboard name")
    validator = Path(__file__).resolve().with_name("validate-authored-package.mjs")
    subprocess.run(
        ["node", "--experimental-strip-types", str(validator), str(path.parent.resolve())],
        check=True, timeout=60, stdout=sys.stderr,
    )


def create(path):
    if not path.is_file() or path.is_symlink() or path.stat().st_size > 2 * 1024 * 1024:
        raise RuntimeError("Expected bounded local authored storyboard JSON")
    validate_sealed_package(path)
    request = json.loads(path.read_text())
    board = request["authoredStoryboard"]
    if request.get("automaticPrivateExport") or not board["scenes"]:
        raise RuntimeError("Only a nonempty manual storyboard may be imported")
    reference = request["reference"]
    preset_id = urllib.parse.quote(reference["presetId"], safe="")
    stored = api(f"creator-native-themes/{preset_id}/versions/{reference['presetVersion']}")
    if stored["sha256"] != reference["sha256"]:
        raise RuntimeError("Saved theme digest differs from the authored package")
    channel_id = request.get("channelId")
    route = "projects"
    if channel_id:
        channel_id = urllib.parse.quote(channel_id, safe="")
        channel = api(f"creator-channels/{channel_id}")["channel"]
        if reference not in channel["themes"]:
            raise RuntimeError("Exact theme version is not available in the selected channel")
        route = f"creator-channels/{channel_id}/projects"
    existing = [p for p in projects(route) if p["title"] == request["title"]]
    if len(existing) > 1:
        raise RuntimeError("Multiple matching project titles; inspect Studio manually")
    if existing:
        project = existing[0]
        revision_id = project.get("currentDraftRevisionId")
        if not revision_id:
            detail = api("projects/" + project["id"])
            first = [r for r in detail["revisions"] if r["revisionNumber"] == 1]
            if len(first) != 1:
                raise RuntimeError("Existing project has no identifiable first revision")
            revision_id = first[0]["id"]
        result = {"projectId": project["id"], "revisionId": revision_id}
        reused = True
    else:
        result = api("creator-native-videos", request)
        if result["binding"]["sha256"] != reference["sha256"]:
            raise RuntimeError("Returned theme identity differs")
        reused = False
    state = api("revisions/" + result["revisionId"])
    revision = state["revision"]
    profile = request.get("authoredPacingProfileId", "kokoro-af-sarah-en-us-1.0-fp059-v1")
    michael = profile == "kokoro-am-michael-en-us-1.0-authored-v1"
    qwen = profile == "qwen-sina-clone-en-us-1.0-authored-v1"
    marker = "authored-technical-storyboard-v1/" + ("qwen-pacing-v1" if qwen else "michael-pacing-v1" if michael else "fp059-pacing-v1")
    if qwen and (state.get("authoredPacingProfileId") != profile
                 or state.get("narrationSettings") != {"voiceId": "sina_clone_v1", "speed": 1}):
        raise RuntimeError("Stored Qwen profile differs; no overwrite")
    if michael and (state.get("authoredPacingProfileId") != profile
                    or state.get("narrationSettings") != {"voiceId": "am_michael", "speed": 1}):
        raise RuntimeError("Stored Michael profile differs; no overwrite")
    if reused and (revision["storyboard"] != board or revision["brief"] != request["brief"]):
        raise RuntimeError(
            f"Title conflict with project {project['id']} ({revision['status']}, "
            f"{revision['brief'].get('targetDurationSec')}s). The brief or storyboard differs. "
            "Open the project in Studio to revise it, or use a distinct title for a "
            "separate production. No project created or overwritten."
        )
    if (state.get("authoredStoryboard") is not True
            or revision["projectId"] != result["projectId"]
            or revision["storyboard"] != board
            or revision["brief"] != request["brief"]
            or state["generation"] is not None
            or state["provenance"]["promptVersion"] != marker):
        raise RuntimeError("Stored project differs from the import; inspect it in Studio; no overwrite")
    if not reused and (revision["status"] != "draft" or state["media"] or state["render"]):
        raise RuntimeError("New import is not an unprocessed review draft")
    if not any(p["id"] == result["projectId"] for p in projects(route)):
        raise RuntimeError("Imported project missing from the requested library")
    print(json.dumps({
        "projectId": result["projectId"],
        "revisionId": result["revisionId"],
        "reused": reused,
        "status": revision["status"],
        "scenes": len(board["scenes"]),
        "plannedDurationSec": round(sum(s["estimatedDurationSec"] for s in board["scenes"]), 1),
        "generationJob": None,
        "newPaidInference": False,
        "url": ORIGIN + "/projects/" + result["projectId"],
    }, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("--create", action="store_true", required=True)
    args = parser.parse_args()
    create(args.package)
