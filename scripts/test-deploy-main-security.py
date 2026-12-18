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

    def caption_scan(self):
        for service, item in self.security["candidates"].items():
            item["imageId"] = deploy.CAPTION_IMAGES[service]
            for variant, checksum in deploy.CAPTION_REPORTS[service].items():
                item[variant]["sha256"] = checksum
        self.security["riskAccepted"] = False
        return dict(deploy.CAPTION_IMAGES)

    def test_caption_pair_requires_every_raw_report(self):
        images = self.caption_scan()
        with patch.object(deploy, "datetime", wraps=deploy.datetime) as clock:
            clock.now.return_value = deploy.CAPTION_EXPIRY - deploy.timedelta(days=1)
            with self.assertRaises(RuntimeError):
                deploy.accept_caption_preparation(self.out, self.security, images)
            with patch.object(deploy, "verified_scan_records") as verify:
                self.assertTrue(deploy.accept_caption_preparation(self.out, self.security, images))
                self.assertEqual(verify.call_count, 6)
        receipt = json.loads((self.out / "security-risk-acceptance.json").read_text())
        self.assertFalse(receipt["remediated"] or receipt["publicDeploymentAuthorized"])
        self.assertEqual(receipt["findings"], self.security["candidates"])
        self.assertEqual(receipt["preparation"], deploy.CAPTION_PREPARATION)
        self.assertEqual(receipt["imageSource"], deploy.CAPTION_REVISION)
        self.assertEqual(receipt["images"], deploy.CAPTION_IMAGES)
        self.assertEqual(receipt["reviewBy"], deploy.CAPTION_EXPIRY.isoformat())

    def test_caption_risk_cannot_transfer(self):
        images = self.caption_scan()
        with patch.object(deploy, "datetime", wraps=deploy.datetime) as clock, patch.object(deploy, "verified_scan_records"):
            clock.now.return_value = deploy.CAPTION_EXPIRY
            with self.assertRaises(RuntimeError):
                deploy.accept_caption_preparation(self.out, self.security, images)
            clock.now.return_value -= deploy.timedelta(hours=1)
            with self.assertRaises(RuntimeError):
                deploy.accept_caption_preparation(self.out, self.security, self.images)
            previous_pair = {
                "studio": "sha256:724b2391a5c7e63c38c8847385566ed9e17191afcf47ef456b8349268657841b",
                "worker": "sha256:55dc6fe052dd0521c330f4ccc3b84954dffe8f27acac5496fdd8a5192b88f1d1",
            }
            with self.assertRaises(RuntimeError):
                deploy.accept_caption_preparation(self.out, self.security, previous_pair)
            item = self.security["candidates"]["worker"]
            item["fixable-high-critical"]["totalRecords"] = 1
            with self.assertRaises(RuntimeError):
                deploy.accept_caption_preparation(self.out, self.security, images)
            item["fixable-high-critical"]["totalRecords"] = 0
            item["critical"]["sha256"] = "changed"
            with self.assertRaises(RuntimeError):
                deploy.accept_caption_preparation(self.out, self.security, images)
        self.assertFalse((self.out / "security-risk-acceptance.json").exists())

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

    def test_distinct_prepared_pair_requires_own_absence_probes(self):
        new = deploy.PERL_REVIEW_PREPARATIONS["main-deployment-v2t1iryx"]
        self.assertTrue(deploy.known_perl_review_pair(new))
        mixed = dict(new, worker=deploy.PERL_REVIEW_IMAGES["worker"])
        self.assertFalse(deploy.known_perl_review_pair(mixed))
        for service in deploy.SERVICES:
            self.security["candidates"][service]["imageId"] = new[service]
            for variant in ("high-critical", "critical", "fixable-high-critical"):
                self.security["candidates"][service][variant]["sha256"] = "mock-report"
        with patch.object(deploy, "verified_scan_records", side_effect=self.mocked_records), \
             patch.object(deploy, "image_info", side_effect=lambda i: {"Id": i, "Config": {}}), \
             patch.object(deploy, "run", return_value="unexpected module") as command:
            with self.assertRaises(RuntimeError):
                deploy.verify_perl_non_applicability(self.out, self.out, self.security, new)
            self.assertEqual(command.call_count, 1)
        self.assertFalse((self.out / "perl-non-applicability.json").exists())
        probe = ("Module/Load.pm absent\nCPAN/Meta/YAML.pm absent\n"
                 "perl-base\t5.40.1-6+deb13u1\tinstall ok installed")
        with patch.object(deploy, "verified_scan_records", side_effect=self.mocked_records), \
             patch.object(deploy, "image_info", side_effect=lambda i: {"Id": i, "Config": {}}), \
             patch.object(deploy, "run", return_value=probe) as command:
            disposition = deploy.verify_perl_non_applicability(
                self.out, self.out, self.security, new)
            self.assertEqual(disposition, self.excluded)
            self.assertEqual(command.call_count, 2)
        self.assertTrue(deploy.qualify_security(self.out, self.security, new, True,
                                               [self.high], disposition))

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

    def mocked_records(self, _, service, variant, info):
        result = []
        for cve in info["ruleIds"]:
            _, severity, score = deploy.PERL_ABSENT_COMPONENTS.get(cve, ("", "HIGH", "8.0"))
            result.append(({"ruleId": cve, "message": {"text": deploy.PERL_PACKAGE}},
                {"properties": {"purls": [deploy.PERL_PACKAGE], "cvssV3_severity": severity,
                                "security-severity": score, "fixed_version": "not fixed"}}))
        return result

    def test_verified_absence_publishes_separate_receipt(self):
        for item in self.security["candidates"].values():
            for variant in ("high-critical", "critical", "fixable-high-critical"):
                item[variant]["sha256"] = "mock-report"
        probe = ("Module/Load.pm absent\nCPAN/Meta/YAML.pm absent\n"
                 "perl-base\t5.40.1-6+deb13u1\tinstall ok installed")
        with patch.object(deploy, "verified_scan_records", side_effect=self.mocked_records), \
             patch.object(deploy, "image_info", side_effect=lambda i: {"Id": i, "Config": {}}), \
             patch.object(deploy, "run", return_value=probe) as command:
            self.assertEqual(deploy.verify_perl_non_applicability(
                self.out, self.out, self.security, self.images), self.excluded)
            self.assertEqual(command.call_count, 2)
        receipt = json.loads((self.out / "perl-non-applicability.json").read_text())
        self.assertFalse(receipt["securityRiskAccepted"])
        self.assertFalse(receipt["remediated"])
        self.assertEqual(receipt["findings"]["studio"]["remainingHighCritical"], [self.high])

    def test_probe_failure_cannot_publish_disposition(self):
        with patch.object(deploy, "verified_scan_records", side_effect=self.mocked_records), \
             patch.object(deploy, "image_info", side_effect=lambda i: {"Id": i, "Config": {}}), \
             patch.object(deploy, "run", return_value="unexpected module"):
            with self.assertRaises(RuntimeError):
                deploy.verify_perl_non_applicability(self.out, self.out, self.security, self.images)
        self.assertFalse((self.out / "perl-non-applicability.json").exists())

    def test_changed_package_cannot_publish_disposition(self):
        def changed(*args):
            records = self.mocked_records(*args)
            for result, rule in records:
                if result["ruleId"] == "CVE-2026-151128":
                    rule["properties"]["purls"] = ["different-package"]
            return records
        with patch.object(deploy, "verified_scan_records", side_effect=changed), \
             patch.object(deploy, "image_info", side_effect=lambda i: {"Id": i, "Config": {}}), \
             patch.object(deploy, "run") as command:
            with self.assertRaises(RuntimeError):
                deploy.verify_perl_non_applicability(self.out, self.out, self.security, self.images)
            command.assert_not_called()
        self.assertFalse((self.out / "perl-non-applicability.json").exists())


if __name__ == "__main__":
    unittest.main()
