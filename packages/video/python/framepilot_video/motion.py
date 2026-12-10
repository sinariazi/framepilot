"""Compile reviewed graph scenes into bounded, measured motion instructions.

This is a renderer-independent private review contract, not a Manim renderer.
The existing source-backed scene validator owns concepts and graph semantics.
No model-authored code, arbitrary coordinates, paths or executable expressions.
"""
import math

from .runtime import require
from .technical_scenes import POSITIONS, validate_scene

FPS = 30
SAMPLES_PER_FRAME = 800  # measured 24 kHz narration
MIN_ACTION_FRAMES = 12


def native_duration(frames, *, frozen):
    """Pinned Manim frame quantization: animated endpoints are exclusive,
    frozen waits truncate frame counts. Keep both paths on the frame clock.
    """
    require(type(frames) is int and frames > 0, "Invalid native frame duration")
    require(type(frozen) is bool, "Invalid native timing mode")
    return (frames + (1e-7 if frozen else -1e-7)) / FPS


def allocate_frames(frames, actions):
    """Allocate contiguous integer intervals with a readable minimum per action."""
    require(type(frames) is int and frames >= 0, "Invalid phase budget")
    require(type(actions) is list and actions, "Empty phase")
    require(all(type(weight) is int and weight > 0 for _, weight in actions),
            "Invalid action weight")
    minimums = [MIN_ACTION_FRAMES * (max(1, len(action["path"]) - 1)
                                    if action.get("kind") == "packetRoute" else 1)
                for action, _ in actions]
    minimum = sum(minimums)
    require(frames >= minimum, "Insufficient measured time for meaningful choreography")
    extra = frames - minimum
    total_weight = sum(weight for _, weight in actions)
    widths = [base + extra * weight // total_weight
              for base, (_, weight) in zip(minimums, actions)]
    remainder = frames - sum(widths)
    # Largest remainder with deterministic tie breaking.
    order = sorted(range(len(actions)), key=lambda i: (-(extra * actions[i][1] % total_weight), i))
    for i in order[:remainder]:
        widths[i] += 1
    return widths


def _cue(value):
    require(type(value) is dict, "Invalid measured cue")
    for key in ("startFrame", "endFrame", "speechStartSample", "speechEndSample"):
        require(type(value.get(key)) is int and value[key] >= 0, "Invalid measured cue: " + key)
    start, end = value["startFrame"], value["endFrame"]
    speech_start, speech_end = value["speechStartSample"], value["speechEndSample"]
    require(start < end and start * SAMPLES_PER_FRAME <= speech_start < speech_end
            <= end * SAMPLES_PER_FRAME, "Speech outside measured cue")
    require(type(value.get("caption")) is str and 0 < len(value["caption"]) <= 500 and value["caption"].strip(),
            "Invalid caption")
    return start, end


def compile_graph_motion(scene, cues, available):
    """Compile one reviewed graph scene; no topic-specific authored shot roster.

    Two contiguous measured cues describe the before/after state. State
    transitions begin at the second cue's actual speech onset. All intervals
    use the original absolute frame clock. Insufficient time is a hard failure,
    allowing editorial correction rather than silent removal of actions.
    """
    validate_scene(scene, available)
    require(scene["mode"] == "graph", "Motion compiler currently supports graph scenes only")
    require(all(scene[key].strip() for key in ("title", "statusBefore", "statusAfter"))
            and all(n["label"].strip() and n["detail"].strip() for n in scene["nodes"]),
            "Empty visible graph text")
    require(type(cues) is list and len(cues) == 2, "Expected two measured cues")
    start, mid = _cue(cues[0])
    second_start, end = _cue(cues[1])
    require(mid == second_start and end - start <= 3600, "Noncontiguous or oversized scene")
    event = math.ceil(cues[1]["speechStartSample"] / SAMPLES_PER_FRAME)
    require(mid <= event < end, "Invalid state transition cue")
    hidden, inactive = set(scene["show"]), set(scene["inactive"])
    initial_ids = {n["id"] for n in scene["nodes"]} - hidden
    require(initial_ids, "No initially visible objects")
    for a, b in scene["before"]:
        require(a in initial_ids and b in initial_ids, "Initial edge references hidden object")
    require(not set(scene["finalRoute"]) & inactive, "Final packet route traverses inactive object")

    # Match the existing bounded graph-card layout, rejecting colliding slots.
    nodes = []
    for node in scene["nodes"]:
        x, y = POSITIONS[node["position"]]
        for other in nodes:
            require(abs(x - other["x"]) >= 300 or abs(y - other["y"]) >= 216,
                    "Overlapping graph object cards")
        nodes.append({**node, "x": x, "y": y, "initiallyVisible": node["id"] in initial_ids})

    actions = []
    cursor = start

    def phase(frames, operations):
        nonlocal cursor
        for (operation, _), width in zip(operations, allocate_frames(frames, operations)):
            actions.append({**operation, "startFrame": cursor, "endFrame": cursor + width})
            cursor += width

    def hold(until):
        nonlocal cursor
        if until > cursor:
            actions.append({"kind": "hold", "startFrame": cursor, "endFrame": until})
            cursor = until

    def packet(path):
        return {"kind": "packetRoute", "path": list(path)}

    initial = [({"kind": "revealObjects", "ids": sorted(initial_ids)}, 2)]
    if scene["before"]:
        initial.append(({"kind": "revealEdges", "edges": [list(e) for e in scene["before"]]}, 2))
    if scene["initialRoute"]:
        initial.append((packet(scene["initialRoute"]), max(2, len(scene["initialRoute"]) - 1)))
    phase(mid - start, initial)
    hold(event)

    # Replace the displayed relationship set atomically with the declared
    # state, then send a separate packet only over valid active relationships.
    final = [({"kind": "transitionState", "revealIds": sorted(hidden),
               "inactiveIds": sorted(inactive), "edges": [list(e) for e in scene["after"]],
               "status": scene["statusAfter"]}, 2)]
    if scene["finalRoute"]:
        final.append((packet(scene["finalRoute"]), max(2, len(scene["finalRoute"]) - 1)))
    final.append(({"kind": "hold"}, 1))
    phase(end - event, final)
    require(cursor == end, "Motion frame budget mismatch")
    return {"version": 1, "scope": "private-review", "mode": "graph", "fps": FPS,
            "startFrame": start, "endFrame": end, "transitionFrame": event,
            "title": scene["title"], "initialStatus": scene["statusBefore"],
            "nodes": nodes, "captions": [{"text": c["caption"], "startFrame": c["startFrame"],
                                          "endFrame": c["endFrame"]} for c in cues],
            "actions": actions, "publicationAllowed": False}
