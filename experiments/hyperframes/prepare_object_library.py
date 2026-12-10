"""Compatibility entry point; implementation lives in framepilot_video."""
from _production import alias

alias(__name__, "bundled_objects", cli=True)
