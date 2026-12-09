import unittest

from openshell_kyma_setup.mask import mask, mask_context


class MaskTests(unittest.TestCase):
    def test_mask_cluster_id(self):
        self.assertEqual(mask("c-0000000.kyma.ondemand.com"), "c-00….kyma.ondemand.com")

    def test_mask_shoot_context(self):
        self.assertEqual(mask("shoot--kyma--c-0000000"), "shoot--…--c-00…")

    def test_mask_context_keeps_last_label_only(self):
        self.assertEqual(mask_context("shoot--kyma--c-0000000"), "…c-00…")
        self.assertEqual(mask_context("acme-subaccount-kyma-cluster"), "…kyma-cluster")
        self.assertEqual(mask_context("admin@team/prod"), "…prod")
        self.assertEqual(mask_context("minikube"), "minikube")

    def test_mask_leaves_other_text(self):
        for text in ("openshell-system", "kubectl get ns", "c-000", "abc-0000000x"):
            self.assertEqual(mask(text), text)


if __name__ == "__main__":
    unittest.main()
