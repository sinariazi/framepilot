"""Identify reviewed artifacts without assuming technical success implies visual approval."""
import hashlib
import json
from pathlib import Path
import sys


def report(directory, review):
    results = {}
    for orientation in ("landscape", "portrait"):
        digest = hashlib.sha256()
        with (directory / (orientation + ".mp4")).open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        actual = digest.hexdigest()
        results[orientation] = {
            "sha256": actual,
            "matchesReviewedClip": actual == review["evidence"][orientation],
        }
    return {
        "policy": review["policy"],
        "clips": results,
        "reviewedSource": review["reviewedSource"],
        "priorReview": review["status"],
        "priorFindings": review["findings"],
        "editorialApproval": False,
        "decision": "HOLD" if all(item["matchesReviewedClip"] for item in results.values())
        else "Changed or unknown evidence requires visual review",
    }


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    review_path = root / "packages/storage/src/composed-artwork-review.json"
    print(json.dumps(report(Path(sys.argv[1]), json.loads(review_path.read_text())), indent=2))
