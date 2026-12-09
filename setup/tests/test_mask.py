import unittest

from openshell_kyma_setup.mask import mask


class MaskTests(unittest.TestCase):
    def test_mask_cluster_id(self):
        self.assertEqual(mask("c-0000000.kyma.ondemand.com"), "c-00….kyma.ondemand.com")

    def test_mask_shoot_context(self):
        self.assertEqual(mask("shoot--kyma--c-0000000"), "shoot--…--c-00…")

    def test_mask_leaves_other_text(self):
        for text in ("openshell-system", "kubectl get ns", "c-000", "abc-0000000x"):
            self.assertEqual(mask(text), text)


if __name__ == "__main__":
    unittest.main()
