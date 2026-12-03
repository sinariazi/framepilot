import unittest

from fp036_listener import parse_listeners, verify_listener


class ListenerTests(unittest.TestCase):
    def test_explicit_descriptor(self):
        self.assertEqual(
            verify_listener("p123\nf17\nn127.0.0.1:8188\n", 123),
            (123, 17, "127.0.0.1:8188"),
        )

    def test_optional_listen_suffix(self):
        self.assertEqual(
            verify_listener("p123\nf17\nn127.0.0.1:8188 (LISTEN)\n", 123),
            (123, 17, "127.0.0.1:8188"),
        )

    def test_empty(self):
        self.assertEqual(parse_listeners(""), [])
        with self.assertRaises(ValueError):
            verify_listener("", 123)

    def test_wrong_owner(self):
        with self.assertRaises(ValueError):
            verify_listener("p456\nf17\nn127.0.0.1:8188\n", 123)

    def test_nonloopback(self):
        for address in ("*:8188", "0.0.0.0:8188", "192.168.1.1:8188",
                        "[::]:8188", "[::1]:8188", "127.0.0.1:8189"):
            with self.subTest(address=address), self.assertRaises(ValueError):
                verify_listener(f"p123\nf17\nn{address}\n", 123)

    def test_additional_listeners(self):
        for extra in ("f18\nn*:8188\n", "p456\nf18\nn127.0.0.1:8188\n",
                      "f18\nn127.0.0.1:8188\n"):
            with self.subTest(extra=extra), self.assertRaises(ValueError):
                verify_listener("p123\nf17\nn127.0.0.1:8188\n" + extra, 123)

    def test_incomplete_or_unknown_fields(self):
        for output in ("p123\n", "p123\nf17\n", "p123\nn127.0.0.1:8188\n",
                       "f17\nn127.0.0.1:8188\n", "p123\nf17\nxunknown\n",
                       "p123\np456\nf17\nn127.0.0.1:8188\n"):
            with self.subTest(output=output), self.assertRaises(ValueError):
                parse_listeners(output)


if __name__ == "__main__":
    unittest.main()
