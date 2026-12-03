"""Strict parser for explicitly requested lsof -Fpfn listener records."""

import re


def parse_listeners(output):
    """Return (PID, descriptor, address) records or reject malformed output."""
    records = []
    pid = None
    descriptor = None
    process_has_file = False
    for line in output.splitlines():
        if line.startswith("p"):
            if descriptor is not None or (pid is not None and not process_has_file):
                raise ValueError("Incomplete listener record")
            if not re.fullmatch(r"p[1-9][0-9]*", line):
                raise ValueError("Invalid listener PID")
            pid = int(line[1:])
            process_has_file = False
        elif line.startswith("f"):
            if pid is None or descriptor is not None:
                raise ValueError("Unexpected listener descriptor")
            if not re.fullmatch(r"f[0-9]+", line):
                raise ValueError("Invalid listener descriptor")
            descriptor = int(line[1:])
        elif line.startswith("n"):
            if pid is None or descriptor is None or len(line) == 1:
                raise ValueError("Incomplete listener address")
            address = line[1:].removesuffix(" (LISTEN)")
            records.append((pid, descriptor, address))
            descriptor = None
            process_has_file = True
        else:
            raise ValueError("Unexpected listener field")
    if descriptor is not None or (pid is not None and not process_has_file):
        raise ValueError("Incomplete listener record")
    return records


def verify_listener(output, expected_pid):
    records = parse_listeners(output)
    if (
        len(records) != 1
        or records[0][0] != expected_pid
        or records[0][2] != "127.0.0.1:8188"
    ):
        raise ValueError("Expected exactly one owned IPv4 loopback listener")
    return records[0]
