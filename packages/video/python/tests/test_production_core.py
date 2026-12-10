"""Test the maintained core without importing the experiment directory."""
import copy
import importlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from framepilot_video import architecture, artwork, cli, mastering, narration, runtime
from framepilot_video.tabler import load_pack


def plan():
    return {"version": 2, "title": "A stable service address",
            "nodes": [{"id":"client","concept":"generic:client"},
                      {"id":"service","concept":"kubernetes:service"}],
            "edges": [{"id":"request","from":"client","to":"service","relation":"Service request"}],
            "beats": [{"edge":"request","frames":120,"caption":"A client sends a request to the Service."}]}


class ProductionCoreTests(unittest.TestCase):
    def test_workspace_root_and_source_pack(self):
        self.assertEqual(runtime.ROOT, Path(__file__).resolve().parents[4])
        pack, assets = load_pack()
        self.assertEqual(len(assets), 15)
        self.assertEqual(pack["license"], "MIT")
        self.assertIn("device-desktop", assets)

    def test_modules_live_in_maintained_package(self):
        for name in ("runtime", "official_import", "official_index", "tabler", "bundled_objects",
                     "registry", "fetch_sources", "artwork", "architecture", "narration",
                     "mastering", "technical_scenes", "cli"):
            module = importlib.import_module("framepilot_video."+name)
            self.assertEqual(Path(module.__file__).parent, Path(runtime.__file__).parent)

    def test_valid_plan_and_exact_bytes(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name)/"plan.json"
            runtime.write_json(path, plan())
            digest = runtime.sha(path)
            self.assertEqual(cli.exact_plan(path, digest), plan())
            path.write_text(json.dumps({**plan(), "title": "Changed"}))
            with self.assertRaisesRegex(RuntimeError, "Evidence digest mismatch"):
                cli.exact_plan(path, digest)

    def test_injection_and_unregistered_concept_rejected(self):
        value = plan()
        value["nodes"][1]["concept"] = "../../unsafe"
        with self.assertRaisesRegex(RuntimeError, "Unknown service concept"):
            architecture.validate_plan(value)
        with tempfile.TemporaryDirectory() as name:
            target = Path(name)
            with self.assertRaisesRegex(RuntimeError, "Unknown source artwork concept"):
                artwork.stage_assets(value,target,target,{})
            self.assertEqual(list(target.iterdir()),[])

    def test_duplicate_json_keys_and_invalid_values(self):
        for value in ('{"a":1,"a":2}', '{"a":NaN}'):
            with self.assertRaises(RuntimeError):
                runtime.strict_json(value)

    def test_timing_mastering_and_geometry(self):
        self.assertEqual(narration.beat_timing(24000)[0],75)
        self.assertIn("atrim=end_sample=160000",mastering.corrective_filter(100,2.0))
        self.assertTrue(mastering.loudness_pass({"input_i":"-14.2","input_tp":"-1.6"}))
        self.assertFalse(mastering.loudness_pass({"input_i":"-18.0","input_tp":"-1.6"}))
        self.assertIn("Service request",architecture.d2_source(plan(),"right","request"))

    def test_review_scope_and_speech_opt_in(self):
        with self.assertRaises(SystemExit):
            cli.parser().parse_args(["stage-catalog","--import-dir","tmp",
                 "--manifest-sha256","a"*64,"--concept","generic:client"])
        args=cli.parser().parse_args(["render-architecture","--import-dir","tmp",
                 "--manifest-sha256","a"*64,"--plan","plan.json","--plan-sha256","b"*64,
                 "--tools","/tmp/tools","--private-review-preview"])
        self.assertFalse(args.narrate)

    def test_catalog_stage_keeps_hold(self):
        # The generic client comes from the actual checked-in source pack.
        with tempfile.TemporaryDirectory() as name:
            target=Path(name)
            receipts=cli.stage_catalog(target,{"assets":[]},["generic:client"],target)
            self.assertEqual(receipts[0]["id"],"tabler:device-desktop")
            self.assertFalse(receipts[0]["rightsApproval"])
            self.assertEqual(runtime.sha(target/"icons/generic-client.svg"),receipts[0]["sha256"])
            self.assertTrue((target/"TABLER-LICENSE.txt").is_file())


    def test_exact_timestamp_normalization_rejects_missing_frames(self):
        spec = runtime.RenderSpec(1920, 1080, 951)
        data = {"streams": [{"codec_type": "video", "codec_name": "h264",
                             "width": 1920, "height": 1080, "nb_read_frames": "948"}]}
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            with patch.object(runtime, "probe", return_value=data), patch.object(runtime, "run") as run:
                with self.assertRaisesRegex(RuntimeError, "exact frame count"):
                    runtime.normalize_exact_video_timestamps(root / "raw.mp4", root / "new.mp4", spec)
                run.assert_not_called()

    def test_exact_timestamp_normalization_preserves_contract(self):
        spec = runtime.RenderSpec(1920, 1080, 951)
        data = {"streams": [{"codec_type": "video", "codec_name": "h264",
                             "width": 1920, "height": 1080, "nb_read_frames": "951"}]}
        with tempfile.TemporaryDirectory() as name:
            root = Path(name)
            raw, target = root / "raw.mp4", root / "new.mp4"
            with patch.object(runtime, "probe", return_value=data), patch.object(runtime, "run") as run, patch.object(runtime, "verify_video", return_value=data) as verify:
                self.assertEqual(runtime.normalize_exact_video_timestamps(raw, target, spec), data)
                command = run.call_args.args[0]
                self.assertIn("settb=1/30,setpts=N", command)
                self.assertIn("-n", command)
                self.assertNotIn("-frames:v", command)
                verify.assert_called_once_with(target, spec, False)
            target.touch()
            with self.assertRaisesRegex(RuntimeError, "output must be new"):
                runtime.normalize_exact_video_timestamps(raw, target, spec)


if __name__ == "__main__":
    unittest.main()
