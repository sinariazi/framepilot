#!/usr/bin/env python3
"""Install the four FramePilot skills for the current macOS/Linux Codex user.

Repository files remain the single source of truth. No app, database, Docker,
global agent settings, or other skills are changed. This does not install
skills into a cloud ChatGPT account.
"""
import argparse
from pathlib import Path

SKILLS = (
    "framepilot-project-continuity",
    "framepilot-channel-style-consultant",
    "framepilot-video-authoring",
    "framepilot-youtube-publishing",
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify existing links without writing.")
    args = parser.parse_args()
    source = Path(__file__).resolve().parents[1] / ".agents" / "skills"
    destination = Path.home() / ".agents" / "skills"
    missing = []
    # Preflight the entire roster before writing anything. Never overwrite an
    # independently installed skill or a link into a different checkout.
    for name in SKILLS:
        origin = source / name
        manifest = origin / "SKILL.md"
        if not origin.is_dir() or not manifest.is_file():
            raise SystemExit(f"Missing skill source: {manifest}")
        text = manifest.read_text(encoding="utf-8")
        if not text.startswith(f"---\nname: {name}\n"):
            raise SystemExit(f"Invalid skill identity: {manifest}")
        target = destination / name
        if target.is_symlink() and target.resolve() == origin.resolve():
            print(f"VERIFIED {name}: {target} -> {origin}")
        elif target.exists() or target.is_symlink():
            raise SystemExit(f"Conflict: {target}. Existing skill retained; resolve manually.")
        else:
            missing.append((target, origin.resolve()))
    if args.check:
        if missing:
            raise SystemExit("Missing global skills: " + ", ".join(t.name for t, _ in missing))
    elif missing:
        destination.mkdir(parents=True, exist_ok=True)
        for target, origin in missing:
            target.symlink_to(origin, target_is_directory=True)
            print(f"INSTALLED {target.name}: {target} -> {origin}")
    print("All four FramePilot user-scoped Codex skills verified.")
    print("Repository updates flow through these links; keep the checkout available.")
    print("Cloud ChatGPT installation is separate.")


if __name__ == "__main__":
    main()
