"""Exercise the full selector against FFmpeg, including long exact frame maps."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

selector = Path(__file__).with_name('composed-review-select.py')


def hashes(expression=None):
    command = ['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i',
               'testsrc2=size=32x32:rate=30:duration=10']
    if expression is not None:
        command += ['-vf', 'select=' + expression, '-fps_mode', 'vfr']
    command += ['-f', 'framemd5', '-']
    lines = subprocess.check_output(command, text=True).splitlines()
    return [line.rsplit(',', 1)[-1].strip() for line in lines if line and not line.startswith('#')]


with tempfile.TemporaryDirectory() as directory:
    path = Path(directory) / 'frames.json'
    full = hashes()
    assert len(full) == 300
    indices = sorted(set(range(0, 300, 2)) | {299})
    for selection in ([0], [1, 299], indices):
        path.write_text(json.dumps([{'frame': i} for i in selection]))
        expression = subprocess.check_output([sys.executable, str(selector), str(path)], text=True).strip()
        assert hashes(expression) == [full[i] for i in selection]
    for invalid in ([], [1, 1], [2, 1], [-1], [1.5], [True]):
        path.write_text(json.dumps([{'frame': i} for i in invalid]))
        result = subprocess.run([sys.executable, str(selector), str(path)], capture_output=True)
        assert result.returncode != 0
print('Exact FFmpeg review-frame selection: PASSED (151-frame regression)')
