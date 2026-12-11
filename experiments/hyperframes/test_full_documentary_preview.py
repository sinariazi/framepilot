"""Offline contracts for the full documentary chapter compiler."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

from full_documentary_preview import CHAPTERS, SCENES, chapter_speech, composition, illustration, reuse_speech, corrective_filter, loudness_pass, validate_node_version
from aws_narrated_preview import MODEL_SHA, VOICES_SHA, assemble
from local_ai_architecture import write_json
from render_adapter import ROOT, RenderSpec, sha


def fixture():
    shots=[{} for _ in range(3)]
    for index,scene in enumerate(SCENES):
        shots.append({"id":f"shot-{index+4:02d}","chapter":CHAPTERS[index//3],"sceneType":scene[0],
                      "narration":"A client sends a request. Now the address changes.",
                      "cue":"Now the address"})
    return {"shots":shots}


class FullDocumentaryTests(unittest.TestCase):
    def test_peak_constrained_master_repair_keeps_acceptance_gate(self):
        self.assertFalse(loudness_pass({"input_i":"-16.41","input_tp":"-1.29"}))
        self.assertTrue(loudness_pass({"input_i":"-15.33","input_tp":"-1.72"}))
        self.assertFalse(loudness_pass({"input_i":"-14","input_tp":"-0.8"}))
        self.assertFalse(loudness_pass({"input_i":"nan","input_tp":"-1.5"}))
        text=corrective_filter(4955,2.8)
        self.assertIn("volume=2.80dB",text)
        self.assertIn("aresample=192000",text)
        self.assertIn("atrim=end_sample=7928000,asetpts=N/SR/TB",text)
        with self.assertRaises(RuntimeError):
            corrective_filter(4955,5)
        with self.assertRaises(RuntimeError):
            corrective_filter(0,2.8)

    def test_all_chapters_have_exact_narration_splits(self):
        plan=fixture()
        for chapter in CHAPTERS:
            speech,mapping=chapter_speech(plan,chapter)
            self.assertEqual(len(speech["beats"]),6)
            self.assertEqual(len(mapping),6)
            for i in range(3):
                self.assertEqual(" ".join(b["caption"] for b in speech["beats"][2*i:2*i+2]),
                                 "A client sends a request. Now the address changes.")
                self.assertEqual(mapping[2*i+1],{"shot":i,"action":True})
        plan["shots"][3]["cue"]="absent cue"
        with self.assertRaises(RuntimeError):
            chapter_speech(plan,"problem")

    def test_retained_documentary_punctuation_survives_speech_and_html(self):
        plan=fixture()
        shot=plan["shots"][14]
        shot["narration"]="That is the practical value of this abstraction. You're no longer chasing individual Pods; you're managing a more stable destination for your application's requests."
        shot["cue"]="a more stable destination"
        speech,mapping=chapter_speech(plan,"takeaway")
        self.assertIn("Pods;",speech["beats"][4]["caption"])
        self.assertEqual(" ".join(b["caption"] for b in speech["beats"][4:]),shot["narration"])
        self.assertEqual(mapping[5],{"shot":2,"action":True})
        shots=[{"start":i*10,"end":(i+1)*10,"cue":i*10+5} for i in range(3)]
        cues=[{"startFrame":i*150,"endFrame":(i+1)*150,"caption":b["caption"]} for i,b in enumerate(speech["beats"])]
        output=composition(RenderSpec(1920,1080,900),"takeaway",shots,cues)
        self.assertIn("Pods;",output)
        for invalid in ("<script>", "{code}", "`command`"):
            shot["narration"]="A client sends "+invalid+". Now the address changes."
            shot["cue"]="Now the address"
            with self.assertRaises(RuntimeError):
                chapter_speech(plan,"takeaway")

    def test_retained_speech_reconstructs_exact_pcm_without_synthesis(self):
        for count in (2,6):
            with self.subTest(beats=count):
                self.assert_retained_speech_reuses_exact_pcm(count)

    def assert_retained_speech_reuses_exact_pcm(self,count):
        speech,_=chapter_speech(fixture(),"mechanism")
        speech["beats"]=speech["beats"][:count]
        # A two-beat catalog shot explains only its own edge and endpoints.
        # Keep the six-beat chapter fixture unchanged, and do not weaken validation.
        edge_ids = {beat["edge"] for beat in speech["beats"]}
        speech["edges"] = [edge for edge in speech["edges"] if edge["id"] in edge_ids]
        node_ids = {edge[key] for edge in speech["edges"] for key in ("from", "to")}
        speech["nodes"] = [node for node in speech["nodes"] if node["id"] in node_ids]
        self.assertEqual(len(speech["edges"]), 1 if count == 2 else 2)
        self.assertEqual(len(speech["nodes"]), 2 if count == 2 else 3)
        with tempfile.TemporaryDirectory() as name:
            root=Path(name)
            source=root/"source"
            old=source/"narration"
            old.mkdir(parents=True)
            write_json(source/"speech-plan.json",speech)
            wavs=[]
            for i,beat in enumerate(speech["beats"]):
                write_json(old/f"beat-{i:02}.json",{"text":beat["caption"],"voiceId":"af_sarah",
                                                   "speed":1.0,"language":"en-us"})
                wav=old/f"beat-{i:02}.wav"
                with wave.open(str(wav),"wb") as stream:
                    stream.setnchannels(1)
                    stream.setsampwidth(2)
                    stream.setframerate(24000)
                    stream.writeframes(b"\x01\x00"*24000)
                wavs.append(wav)
            measured,_,cues=assemble(speech,wavs,old)
            write_json(source/"measured-speech-plan.json",measured)
            # AAC decoding is mocked; all WAV, SRT, request and timing bytes are real.
            (old/"narration.m4a").write_bytes(b"synthetic audio")
            frames=sum(b["frames"] for b in measured["beats"])
            report={"frames":frames,"durationSeconds":frames/30,"beats":cues,
                    "authoredPlanSha256":sha(source/"speech-plan.json"),
                    "modelSha256":MODEL_SHA,"voicesSha256":VOICES_SHA,
                    "adapterSha256":sha(ROOT/"packages/media/python/kokoro_synthesize.py"),
                    "provider":"local-kokoro-onnx-v1.0","wrapperVersion":"0.6.1",
                    "voice":"af_sarah","speed":1.0,"wavSha256":sha(old/"narration.wav"),
                    "captionsSha256":sha(old/"captions.srt"),"timingSha256":sha(old/"timing.json"),
                    "audioSha256":sha(old/"narration.m4a"),"decodedAudioSha256":"mock-decoded"}
            write_json(old/"speech-report.json",report)
            target=root/"target"
            target.mkdir()
            write_json(target/"speech-plan.json",speech)
            with patch("full_documentary_preview.decoded_audio_sha",return_value="mock-decoded"), \
                 patch("full_documentary_preview.synthesize") as synth:
                actual,metadata=reuse_speech(source,target,speech)
                synth.assert_not_called()
            self.assertEqual(actual,measured)
            self.assertEqual(metadata["beats"],cues)
            self.assertEqual(sha(target/"narration"/"narration.wav"),report["wavSha256"])
            self.assertEqual(sha(old/"narration.wav"),report["wavSha256"])
            # A changed chunk must fail, rather than silently triggering regeneration.
            wavs[0].write_bytes(b"tampered")
            other=root/"other"
            other.mkdir()
            write_json(other/"speech-plan.json",speech)
            with self.assertRaisesRegex(RuntimeError,"Retained fingerprint mismatch"):
                reuse_speech(source,other,speech)

    def test_node_preflight_rejects_incompatible_runtime(self):
        for version in ("v22.19.0","v22.19.1","v22.22.0","v24.0.0"):
            validate_node_version(version)
        for version in ("v22.15.1","v22.18.9","v20.99.0","22.19.0","v22.19.0-beta",""):
            with self.subTest(version=version), self.assertRaisesRegex(RuntimeError,"Node.js >= 22.19"):
                validate_node_version(version)

    def test_all_chapter_compositions_use_local_trusted_assets(self):
        shots=[{"start":i*10,"end":(i+1)*10,"cue":i*10+5} for i in range(3)]
        cues=[{"startFrame":i*150,"endFrame":(i+1)*150,"caption":"A request"} for i in range(6)]
        for chapter in CHAPTERS:
            document=composition(RenderSpec(1920,1080,900),chapter,shots,cues)
            self.assertIn('data-duration="30.0"',document)
            self.assertEqual(document.count('<section class="scene"'),3)
            self.assertEqual(document.count('class="subtitle"'),6)
            self.assertIn('window.__timelines.main=tl',document)
            self.assertNotIn('https://',document)
            if chapter!="takeaway":
                self.assertIn("url(#arrow-0)",document)
        self.assertEqual(illustration(4).count("10.0.0.12"),1)
        self.assertEqual(illustration(4).count("endpoint-status"),1)
        self.assertIn("ready: true",illustration(4))
        mechanism=composition(RenderSpec(1920,1080,900),"mechanism",shots,cues)
        self.assertIn('textContent:"ready: false"',mechanism)
        self.assertIn('tl.set(q(".phase.before"),{opacity:0},reveal)',mechanism)
        self.assertIn('tl.set(q(".phase.after"),{opacity:1},reveal)',mechanism)
        takeaway=composition(RenderSpec(1920,1080,900),"takeaway",shots,cues)
        self.assertEqual(illustration(9).count("stock-status"),1)
        self.assertIn('textContent:"IN STOCK"',takeaway)
        self.assertIn("A FAILED",illustration(7))
        self.assertIn("B: NEW REQUEST",illustration(7))
        self.assertIn("failed-packet",illustration(7))
        self.assertIn("retry-packet",illustration(7))
        self.assertIn("Guaranteed availability",illustration(10))
        self.assertEqual(illustration(11).count('class="rack"'),5)

if __name__=="__main__":
    unittest.main()
