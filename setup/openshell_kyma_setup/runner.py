"""Runs kubectl and helm, printing every call (masked) before it runs."""

import shlex
import subprocess
import sys
from collections import namedtuple

from openshell_kyma_setup.errors import SetupError
from openshell_kyma_setup.mask import mask

CommandResult = namedtuple("CommandResult", "code stdout stderr")


class Runner:
    def __init__(self, out=sys.stdout):
        self.out = out
        self.changed = False  # set once a command that writes to the cluster has started

    def run(self, argv, stdin=None, check=True, show=True, note=None):
        """Run argv. stdin (bytes) is passed through and never printed; note says what it holds."""
        if show:
            line = "$ " + mask(shlex.join(argv)) + ("  # " + mask(note) if note else "")
            print(line, file=self.out, flush=True)
        if argv[:2] in (["kubectl", "apply"], ["helm", "upgrade"]):
            self.changed = True
        result = self._execute(argv, stdin)
        if check and result.code != 0:
            tail = "\n".join(result.stderr.strip().splitlines()[-5:])
            raise SetupError("%s failed: %s" % (" ".join(argv[:2]), mask(tail)))
        return result

    def _execute(self, argv, stdin):
        try:
            proc = subprocess.run(argv, input=stdin, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE)
        except FileNotFoundError:
            raise SetupError("%s not found on PATH" % argv[0]) from None
        return CommandResult(proc.returncode,
                             proc.stdout.decode("utf-8", "replace"),
                             proc.stderr.decode("utf-8", "replace"))


class FakeRunner(Runner):
    """Test double: answers from canned responses keyed by argv prefix."""

    def __init__(self, responses, out=None):
        super().__init__(out=out if out is not None else sys.stdout)
        self.responses = responses
        self.calls = []

    def _execute(self, argv, stdin):
        self.calls.append((list(argv), stdin))
        for prefix, response in self.responses.items():
            if tuple(argv[:len(prefix)]) == tuple(prefix):
                if isinstance(response, BaseException):
                    raise response
                return response
        raise AssertionError(argv)
