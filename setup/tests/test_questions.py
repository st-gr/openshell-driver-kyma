import unittest

from openshell_kyma_setup import questions
from openshell_kyma_setup.aicore import Deployment


class QuestionTests(unittest.TestCase):
    def test_models_default_is_newest_opus(self):
        deps = [Deployment("a", "anthropic--claude-3-haiku", "claude-haiku-3"),
                Deployment("b", "anthropic--claude-4.8-opus", "claude-opus-4.8"),
                Deployment("c", "anthropic--claude-4.6-sonnet", "claude-sonnet-4.6")]
        answers = {"context": "x", "model_source": "sap-ai-core", "service_key_file": "k.json",
                   "resource_group": "default", "_deployments": deps}
        models = [q for q in questions.try_questions(answers) if q.key == "models"][0]
        self.assertEqual(models.default, ["claude-opus-4.8"])
        self.assertEqual(models.options[0][0], "claude-opus-4.8")


if __name__ == "__main__":
    unittest.main()
