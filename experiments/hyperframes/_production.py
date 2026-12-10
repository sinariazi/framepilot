"""Bridge historical scripts to the single maintained video package."""
from importlib import import_module
from pathlib import Path
import sys

PYTHON_ROOT = Path(__file__).resolve().parents[2] / "packages" / "video" / "python"


def load(name):
    if str(PYTHON_ROOT) not in sys.path:
        sys.path.insert(0, str(PYTHON_ROOT))
    return import_module("framepilot_video." + name)


def alias(name, module, *, cli=False):
    implementation = load(module)
    if name == "__main__":
        if not cli:
            raise SystemExit("Library module; use the FramePilot video command.")
        implementation.main()
    else:
        sys.modules[name] = implementation
