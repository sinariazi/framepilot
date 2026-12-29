import unittest
from qwen_synthesize_v1 import segments, validate_request, over_budget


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
        self.assertTrue(over_budget((69, 1025, 53), initial))
        self.assertTrue(over_budget((69, 0, 24), initial))


if __name__ == "__main__":
    unittest.main()
