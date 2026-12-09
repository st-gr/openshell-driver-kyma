import io
import os
import tempfile
import unittest

from openshell_kyma_setup import prompts
from openshell_kyma_setup.errors import Aborted, SetupError
from openshell_kyma_setup.prompts import AnswersPrompter, Prompter, Question


def scripted(*lines):
    """An input function that returns the given lines, then raises EOFError."""
    queue = list(lines)

    def read(prompt=""):
        if not queue:
            raise EOFError
        item = queue.pop(0)
        if isinstance(item, BaseException):
            raise item
        return item
    return read


def not_x(value):
    return "x is not allowed" if value == "x" else None


TEXT = Question("name", "Name", default="ods", validate=not_x)
CHOICE = Question("source", "Model source", kind="choice", default="sap-ai-core",
                  options=[("sap-ai-core", "SAP AI Core"), ("anthropic", "Anthropic API key")])


def questions_for(answers):
    qs = [CHOICE]
    if answers.get("source") == "sap-ai-core":
        qs.append(Question("service_key_file", "Service key file", kind="path"))
    else:
        qs.append(Question("model_id", "Model id", default="claude-opus-4-7"))
    qs.append(Question("telemetry", "Disable telemetry", kind="yesno", default=True))
    return qs


class PrompterTests(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix=".json")
        os.close(fd)
        self.addCleanup(os.remove, self.path)

    def test_ask_revalidates(self):
        out = io.StringIO()
        p = Prompter(input_fn=scripted("x", "good"), out=out)
        self.assertEqual(p.ask(TEXT), "good")
        self.assertIn("x is not allowed", out.getvalue())

    def test_ask_default_on_empty(self):
        self.assertEqual(Prompter(input_fn=scripted(""), out=io.StringIO()).ask(TEXT), "ods")

    def test_choice_by_number_or_value(self):
        self.assertEqual(Prompter(input_fn=scripted("2"), out=io.StringIO()).ask(CHOICE), "anthropic")
        self.assertEqual(Prompter(input_fn=scripted("anthropic"), out=io.StringIO()).ask(CHOICE), "anthropic")
        self.assertEqual(Prompter(input_fn=scripted("9", ""), out=io.StringIO()).ask(CHOICE), "sap-ai-core")

    def test_multi_by_numbers(self):
        q = Question("models", "Models", kind="multi", default=["a"],
                     options=[("a", "A"), ("b", "B"), ("c", "C")])
        self.assertEqual(Prompter(input_fn=scripted("3, 1"), out=io.StringIO()).ask(q), ["c", "a"])
        self.assertEqual(Prompter(input_fn=scripted(""), out=io.StringIO()).ask(q), ["a"])

    def test_yesno(self):
        q = Question("ok", "OK?", kind="yesno", default=False)
        self.assertIs(Prompter(input_fn=scripted(""), out=io.StringIO()).ask(q), False)
        self.assertIs(Prompter(input_fn=scripted("maybe", "Y"), out=io.StringIO()).ask(q), True)

    def test_path_must_exist(self):
        q = Question("f", "File", kind="path")
        out = io.StringIO()
        got = Prompter(input_fn=scripted("/no/such/file-for-tests", self.path), out=out).ask(q)
        self.assertEqual(got, os.path.abspath(self.path))
        self.assertIn("no such file", out.getvalue())

    def test_path_error_does_not_echo_value(self):
        pasted = "sk-" + "x" * 30
        out = io.StringIO()
        Prompter(input_fn=scripted(pasted, self.path), out=out).ask(Question("f", "File", kind="path"))
        self.assertNotIn(pasted, out.getvalue())
        with self.assertRaises(SetupError) as ctx:
            prompts.validate(Question("f", "File", kind="path"), pasted)
        self.assertNotIn(pasted, str(ctx.exception))

    def test_list_kind_splits_and_validates_items(self):
        q = Question("cidrs", "CIDRs", kind="list", default=[],
                     validate=lambda v: None if "/" in v else "not a CIDR")
        self.assertEqual(Prompter(input_fn=scripted("a, 10.0.0.0/8", "10.0.0.0/8, 192.0.2.0/24"),
                                  out=io.StringIO()).ask(q), ["10.0.0.0/8", "192.0.2.0/24"])
        self.assertEqual(Prompter(input_fn=scripted(""), out=io.StringIO()).ask(q), [])

    def test_eof_raises_aborted(self):
        with self.assertRaises(Aborted) as ctx:
            Prompter(input_fn=scripted(), out=io.StringIO()).ask(TEXT)
        self.assertEqual(str(ctx.exception), "aborted, nothing changed")
        with self.assertRaises(Aborted):
            Prompter(input_fn=scripted(KeyboardInterrupt()), out=io.StringIO()).ask(TEXT)

    def test_answers_prompter_missing_key(self):
        with self.assertRaises(SetupError) as ctx:
            AnswersPrompter({}, out=io.StringIO()).ask(Question("service_key_file", "File", kind="path"))
        self.assertEqual(str(ctx.exception), "answers file lacks 'service_key_file'")

    def test_answers_prompter_uses_default(self):
        self.assertEqual(AnswersPrompter({}, out=io.StringIO()).ask(TEXT), "ods")

    def test_prefilled_answer_is_validated(self):
        answers = {"source": "nope"}
        with self.assertRaises(SetupError) as ctx:
            prompts.ask_all(AnswersPrompter(answers, out=io.StringIO()), questions_for, answers)
        self.assertIn("source", str(ctx.exception))

    def test_ask_all_recomputes_conditional_questions(self):
        answers = {}
        prompts.ask_all(Prompter(input_fn=scripted("2", "", "n"), out=io.StringIO()),
                        questions_for, answers)
        self.assertEqual(answers, {"source": "anthropic", "model_id": "claude-opus-4-7",
                                   "telemetry": False})
        answers = {}
        prompts.ask_all(Prompter(input_fn=scripted("1", self.path, ""), out=io.StringIO()),
                        questions_for, answers)
        self.assertEqual(answers["service_key_file"], os.path.abspath(self.path))
        self.assertNotIn("model_id", answers)

    def test_review_edit_drops_stale_answers(self):
        answers = {"source": "sap-ai-core", "service_key_file": os.path.abspath(self.path),
                   "telemetry": True, "_cache": [1]}
        p = Prompter(input_fn=scripted("1", "2", "", "", ""), out=io.StringIO())
        prompts.review(p, questions_for, answers, p.out)
        self.assertEqual(answers["source"], "anthropic")
        self.assertNotIn("service_key_file", answers)
        self.assertNotIn("_cache", answers)
        self.assertEqual(answers["model_id"], "claude-opus-4-7")
        self.assertIs(answers["telemetry"], True)

    def test_review_quit_aborts(self):
        p = Prompter(input_fn=scripted("q"), out=io.StringIO())
        with self.assertRaises(Aborted):
            prompts.review(p, questions_for, {"source": "anthropic", "model_id": "m", "telemetry": True}, p.out)

    def test_review_masks_and_shows_basename_for_paths(self):
        qs = lambda a: [Question("domain_note", "Domain", default=""),
                        Question("service_key_file", "Service key", kind="path"),
                        Question("telemetry", "Disable telemetry", kind="yesno", default=True)]
        answers = {"domain_note": "c-0000000.kyma.ondemand.com",
                   "service_key_file": os.path.abspath(self.path), "telemetry": True}
        out = io.StringIO()
        prompts.review(AnswersPrompter(answers, out=out), qs, answers, out)
        text = out.getvalue()
        self.assertIn("1) Domain: c-00….kyma.ondemand.com", text)
        self.assertIn("2) Service key: " + os.path.basename(self.path), text)
        self.assertNotIn(os.path.dirname(self.path), text)
        self.assertIn("3) Disable telemetry: yes", text)


if __name__ == "__main__":
    unittest.main()
