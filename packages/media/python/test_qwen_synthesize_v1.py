import unittest
from qwen_synthesize_v1 import segments, validate_request, over_budget, baseline_code, budget_code


class QwenAdapterTest(unittest.TestCase):
    def test_exact_words_and_bound(self):
        text = "A short sentence. " + " ".join(f"word{i}" for i in range(90))
        parts = segments(text)
        self.assertEqual(parts[0], "A short sentence.")
        self.assertEqual(" ".join(parts), text)
        self.assertTrue(all(1 <= len(p.split()) <= 32 for p in parts))

    def test_punctuation_and_unicode(self):
        text = "“Kafka works.” " + " ".join(["café"] * 40)
        parts = segments(text)
        self.assertEqual(parts[0], "“Kafka works.”")
        self.assertEqual(" ".join(parts), text)

    def test_invalid_requests(self):
        for value in ([], [{"text": ""}], [{"text": "a", "path": "/tmp/x"}],
                      [{"text": "a" * 241}], [{"text": "x"}] * 121):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_request(value)

    def test_guard(self):
        initial = (69, 0, 53)
        self.assertFalse(over_budget((25, 1024, 25), initial))
        self.assertTrue(over_budget((24, 0, 53), initial))
        self.assertFalse(over_budget((69, 1025, 53), initial))
        self.assertFalse(over_budget((33, 2644.69, 48), (59, 776.75, 48)))
        self.assertTrue(over_budget((69, 5121, 53), initial))
        self.assertTrue(over_budget((69, 0, 24), initial))

    def test_baseline_and_between_batches(self):
        self.assertIsNone(baseline_code((25, 4096, 25)))
        self.assertEqual(baseline_code((60, 4097, 48)), 70)
        self.assertEqual(baseline_code((24, 0, 48)), 71)
        self.assertEqual(baseline_code((60, 0, 24.9)), 72)
        first = (67, 3877, 48)
        last = (63, 4186.19, 48)
        self.assertIsNone(baseline_code(first))
        self.assertIsNone(budget_code(last, first))
        self.assertEqual(baseline_code(last), 70)
        self.assertEqual(budget_code((60, 5121, 48), first), 75)
        self.assertEqual(budget_code((24, 3877, 48), first), 76)
        self.assertEqual(budget_code((60, 3877, 24), first), 77)


if __name__ == "__main__":
    unittest.main()
