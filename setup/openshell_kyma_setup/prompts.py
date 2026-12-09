"""Questions, asked interactively or answered from a file, and the review screen."""

import os
import sys
from collections import namedtuple

from openshell_kyma_setup.errors import Aborted, SetupError
from openshell_kyma_setup.mask import mask

# kind: text | choice | multi | yesno | path | list
Question = namedtuple("Question", "key text kind default options validate",
                      defaults=("text", None, (), None))

_YES = ("y", "yes", "true")
_NO = ("n", "no", "false")


class _Invalid(Exception):
    pass


def _values(q):
    return [value for value, _ in q.options]


def check(q, value):
    """Validate an answer of the right type; return it normalised. Raises _Invalid."""
    if q.kind == "yesno":
        if not isinstance(value, bool):
            raise _Invalid("answer yes or no")
        return value
    if q.kind == "choice":
        if value not in _values(q):
            raise _Invalid("choose one of: " + ", ".join(_values(q)))
        return value
    if q.kind == "multi":
        if isinstance(value, str) or not value or any(v not in _values(q) for v in value):
            raise _Invalid("choose one or more of: " + ", ".join(_values(q)))
        return list(dict.fromkeys(value))
    if q.kind == "list":
        items = [v.strip() for v in value.split(",")] if isinstance(value, str) else list(value)
        items = [v for v in items if v]
        for item in items:
            error = q.validate(item) if q.validate else None
            if error:
                raise _Invalid("%s: %s" % (item, error))
        return items
    if not isinstance(value, str):
        raise _Invalid("expected text")
    if q.kind == "path":
        path = os.path.abspath(os.path.expanduser(value))
        if not os.path.isfile(path):
            raise _Invalid("no such file (the answer is not shown, in case it was a key)")
        return path
    error = q.validate(value) if q.validate else None
    if error:
        raise _Invalid(error)
    return value


def _parse(q, line):
    """Turn a typed line into a value of the question's type (None = use the default)."""
    line = line.strip()
    if not line:
        return None
    if q.kind == "yesno":
        low = line.lower()
        if low in _YES or low in _NO:
            return low in _YES
        raise _Invalid("answer yes or no")
    if q.kind in ("choice", "multi"):
        picked = []
        for part in (line.split(",") if q.kind == "multi" else [line]):
            part = part.strip()
            if part.isdigit() and 1 <= int(part) <= len(q.options):
                picked.append(q.options[int(part) - 1][0])
            elif part in _values(q):
                picked.append(part)
            else:
                raise _Invalid("choose by number")
        return picked if q.kind == "multi" else picked[0]
    return line


class Prompter:
    def __init__(self, input_fn=input, out=sys.stdout):
        self.input_fn = input_fn
        self.out = out

    def read(self, prompt):
        try:
            return self.input_fn(prompt)
        except (EOFError, KeyboardInterrupt):
            print("", file=self.out)
            raise Aborted("aborted, nothing changed") from None

    def _hint(self, q):
        if q.kind == "yesno":
            return " [Y/n]" if q.default else " [y/N]"
        if q.kind in ("choice", "multi"):
            for n, (_, label) in enumerate(q.options, start=1):
                print("  %d) %s" % (n, label), file=self.out)
            default = q.default if q.kind == "multi" else [q.default]
            numbers = [str(_values(q).index(d) + 1) for d in default or [] if d in _values(q)]
            return " [%s]" % ",".join(numbers) if numbers else ""
        if q.kind == "list":
            return " (comma-separated)" + (" [%s]" % ", ".join(q.default) if q.default else "")
        return " [%s]" % mask(q.default) if q.default else ""

    def ask(self, q):
        while True:
            line = self.read("%s%s: " % (q.text, self._hint(q)))
            try:
                value = _parse(q, line)
                if value is None:
                    if q.default is None:
                        raise _Invalid("an answer is needed")
                    value = q.default
                return check(q, value)
            except _Invalid as e:
                print("  %s" % e, file=self.out)


class AnswersPrompter(Prompter):
    """Answers from a file; a question without an answer takes its default."""

    def __init__(self, answers, out=sys.stdout):
        super().__init__(input_fn=None, out=out)
        self.answers = answers

    def ask(self, q):
        if q.key in self.answers:
            return validate(q, self.answers[q.key])
        if q.default is None:
            raise SetupError("answers file lacks '%s'" % q.key)
        return validate(q, q.default)


def validate(q, value):
    try:
        return check(q, value)
    except _Invalid as e:
        raise SetupError("%s: %s" % (q.key, e)) from None


def ask_all(prompter, questions_for, answers):
    """Answer every question, re-deriving the list after each answer."""
    done = set()
    while True:
        pending = None
        for q in questions_for(answers):
            if q.key in done:
                continue
            if q.key in answers:
                answers[q.key] = validate(q, answers[q.key])
                done.add(q.key)
                continue
            pending = q
            break
        if pending is None:
            return answers
        answers[pending.key] = prompter.ask(pending)
        done.add(pending.key)


def _show(q, value):
    if q.kind == "path":
        return os.path.basename(value)
    if q.kind == "yesno":
        return "yes" if value else "no"
    if q.kind == "choice":
        return dict(q.options).get(value, value)
    if isinstance(value, list):
        return ", ".join(str(v) for v in value) or "(none)"
    return mask(str(value)) if value != "" else "(default)"


def review(prompter, questions_for, answers, out, footer=None):
    """Show every answer; let the user change any by number before anything is written.

    footer(answers) returns text printed under the answers (what will happen)."""
    while True:
        questions = questions_for(answers)
        print("\nReview:", file=out)
        for n, q in enumerate(questions, start=1):
            print("  %d) %s: %s" % (n, q.text, _show(q, answers[q.key])), file=out)
        if footer is not None:
            print(footer(answers), file=out)
        if isinstance(prompter, AnswersPrompter):
            return answers
        line = prompter.read("Number to change, Enter to continue, q to quit: ").strip()
        if not line or line == "0":
            return answers
        if line.lower() == "q":
            raise Aborted("aborted, nothing changed")
        if not line.isdigit() or not 1 <= int(line) <= len(questions):
            print("  choose a number from the list", file=out)
            continue
        q = questions[int(line) - 1]
        answers[q.key] = prompter.ask(q)
        for key in [k for k in answers if k.startswith("_")]:
            del answers[key]
        before = {x.key for x in questions}
        now = {x.key for x in questions_for(answers)}
        for key in before - now:
            answers.pop(key, None)
        for x in questions_for(answers):
            if x.key in answers and x.key != q.key:
                try:
                    answers[x.key] = check(x, answers[x.key])
                except _Invalid:
                    del answers[x.key]
        ask_all(prompter, questions_for, answers)
