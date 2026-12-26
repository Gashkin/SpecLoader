import unittest

def resume(authorised, evidence, key, destination):
    if not authorised:
        return "denied"
    if evidence == "present":
        return "reconciled"
    if evidence != "absent":
        return "hold"
    destination.add(key)
    return "sent"

class Recovery(unittest.TestCase):
    def test_lost_ack_and_revocation(self):
        effects = {"story-write"}
        self.assertEqual(resume(True, "present", "story-write", effects), "reconciled")
        self.assertEqual(resume(False, "present", "story-write", effects), "denied")
        self.assertEqual(len(effects), 1)
    def test_unknown(self):
        effects = set()
        self.assertEqual(resume(True, "unknown", "x", effects), "hold")
        self.assertFalse(effects)
    def test_absence(self):
        effects = set()
        self.assertEqual(resume(True, "absent", "x", effects), "sent")
        self.assertEqual(effects, {"x"})
    def test_no_authority(self):
        effects = set()
        self.assertEqual(resume(False, "absent", "x", effects), "denied")
        self.assertFalse(effects)

if __name__ == "__main__":
    unittest.main()
