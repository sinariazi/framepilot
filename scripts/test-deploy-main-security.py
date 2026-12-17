#!/usr/bin/env python3
"""Offline tests of the exact-image security disposition; no Docker calls."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("deploy", Path(__file__).with_name("deploy-main.py"))
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


def summary(ids):
    return {"totalRecords": len(ids), "ruleIds": sorted(ids), "cveIds": sorted(ids)}


class Gate(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.out = Path(self.temp.name)
        self.images = dict(deploy.PERL_REVIEW_IMAGES)
        self.excluded = {s: set(deploy.PERL_ABSENT_COMPONENTS) for s in deploy.SERVICES}
        self.high = "CVE-2026-137717"
        self.security = {"candidates": {
            s: {"imageId": self.images[s],
                "high-critical": summary(self.excluded[s] | {self.high}),
                "critical": summary({"CVE-2026-151128", "CVE-2026-151129"}),
                "fixable-high-critical": summary(set())} for s in deploy.SERVICES}}

    def qualify(self, accept=True, extra=None, excluded=None):
        return deploy.qualify_security(self.out, self.security, self.images,
            accept, [self.high] if extra is None else extra,
            self.excluded if excluded is None else excluded)

    def test_explicit_residual_acceptance_required(self):
        with self.assertRaises(Exception):
            self.qualify(accept=False)
        self.assertFalse((self.out / "security-risk-acceptance.json").exists())
        self.assertTrue(self.qualify())
        receipt = json.loads((self.out / "security-risk-acceptance.json").read_text())
        self.assertTrue(receipt["riskAccepted"])
        self.assertEqual(receipt["findings"], self.security["candidates"])
        self.assertEqual(receipt["verifiedNotApplicable"]["studio"], sorted(self.excluded["studio"]))

    def test_no_generic_critical_waiver(self):
        with self.assertRaises(Exception):
            self.qualify(excluded={s: set() for s in deploy.SERVICES},
                         extra=[self.high, "CVE-2026-151128", "CVE-2026-151129"])
        self.security["candidates"]["worker"]["critical"] = summary(
            {"CVE-2026-151128", "CVE-2026-151129", self.high})
        with self.assertRaises(Exception):
            self.qualify()

    def test_fixable_remains_blocked(self):
        self.security["candidates"]["worker"]["fixable-high-critical"] = summary({self.high})
        with self.assertRaises(Exception):
            self.qualify()

    def test_exact_images_only(self):
        self.images["studio"] = "sha256:" + "0" * 64
        self.security["candidates"]["studio"]["imageId"] = self.images["studio"]
        with self.assertRaises(Exception):
            self.qualify()

    def test_missing_additional_approval(self):
        with self.assertRaises(Exception):
            self.qualify(extra=[])

    def test_raw_report_digest_and_inventory(self):
        path = self.out / "studio-critical.sarif"
        cve = "CVE-2026-151128"
        path.write_text(json.dumps({"version": "2.1.0", "runs": [{
            "tool": {"driver": {"rules": [{"id": cve}]}},
            "results": [{"ruleId": cve}]}]}))
        info = {**summary({cve}), "sha256": deploy.digest(path)}
        self.assertEqual(len(deploy.verified_scan_records(self.out, "studio", "critical", info)), 1)
        with self.assertRaises(Exception):
            deploy.verified_scan_records(self.out, "studio", "critical", {**info, "totalRecords": 2})
        path.write_text("{}")
        with self.assertRaises(Exception):
            deploy.verified_scan_records(self.out, "studio", "critical", info)

    def test_probe_failure_cannot_publish_disposition(self):
        def records(_, service, variant, info):
            result = []
            for cve in info["ruleIds"]:
                _, severity, score = deploy.PERL_ABSENT_COMPONENTS.get(cve, ("", "HIGH", "8.0"))
                result.append(({"ruleId": cve, "message": {"text": deploy.PERL_PACKAGE}},
                    {"properties": {"purls": [deploy.PERL_PACKAGE], "cvssV3_severity": severity,
                                    "security-severity": score, "fixed_version": "not fixed"}}))
            return result
        with patch.object(deploy, "verified_scan_records", side_effect=records), \
             patch.object(deploy, "image_info", side_effect=lambda i: {"Id": i, "Config": {}}), \
             patch.object(deploy, "run", return_value="unexpected module"):
            with self.assertRaises(Exception):
                deploy.verify_perl_non_applicability(self.out, self.out, self.security, self.images)
        self.assertFalse((self.out / "perl-non-applicability.json").exists())


if __name__ == "__main__":
    unittest.main()
