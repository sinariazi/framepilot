"""Build a balanced FFmpeg filter for the exact measured review-frame map."""
import json,sys
entries=json.load(open(sys.argv[1]))
indices = [entry["frame"] for entry in entries]
if not indices or any(type(i) is not int or i < 0 for i in indices) or indices != sorted(set(indices)):
    raise SystemExit("Review frames must be sorted, unique nonnegative integers")
# A flat sum hits FFmpeg's expression recursion limit at ~100 terms.
# Balance the expression tree without changing any selected frame.
def balanced(values):
    if len(values) == 1:
        return "eq(n\\,%d)" % values[0]
    mid = len(values) // 2
    return "(" + balanced(values[:mid]) + "+" + balanced(values[mid:]) + ")"
print(balanced(indices))
