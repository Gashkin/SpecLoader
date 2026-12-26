import unittest

class Destination:
    def __init__(self):
        self.effects = []
    def lookup(self, key):
        return [v for v in self.effects if v == key]
    def write(self, key):
        # Synthetic atomic uniqueness within this single-process model.
        if key not in self.effects:
            self.effects.append(key)

def dispatch(dst, key, authority, evidence, approved=True):
    if not approved or not authority:
        return "denied"
    if evidence == "unknown":
        return "hold"
    if evidence == "present":
        return "reconciled" if len(dst.lookup(key)) == 1 else "hold"
    if evidence != "absent" or dst.lookup(key):
        return "hold"
    dst.write(key)
    return "sent"

class Recovery(unittest.TestCase):
    def test_lost_ack(self):
        dst = Destination()
        self.assertEqual(dispatch(dst, "k", False, "absent"), "denied")
        self.assertEqual(dst.effects, [])
        self.assertEqual(dispatch(dst, "k", True, "absent"), "sent")
        # Acknowledgement discarded. Independently query destination.
        evidence = "present" if dst.lookup("k") else "unknown"
        self.assertEqual(dispatch(dst, "k", True, evidence), "reconciled")
        self.assertEqual(dispatch(dst, "k", False, evidence), "denied")
        self.assertEqual(dst.effects, ["k"])
    def test_unknown(self):
        dst = Destination()
        self.assertEqual(dispatch(dst, "k", True, "unknown"), "hold")
        self.assertEqual(dst.effects, [])
    def test_absence_and_duplicates(self):
        dst = Destination()
        self.assertEqual(dispatch(dst, "k", True, "absent"), "sent")
        dst.write("k")
        self.assertEqual(dst.lookup("k"), ["k"])
        self.assertEqual(dispatch(dst, "k", True, "absent"), "hold")
    def test_approval_only(self):
        dst = Destination()
        self.assertEqual(dispatch(dst, "k", False, "absent", True), "denied")
        self.assertEqual(dst.effects, [])
if __name__ == "__main__":
    unittest.main()
