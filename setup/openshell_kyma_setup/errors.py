"""Errors whose message is safe to print as is."""


class SetupError(Exception):
    """A failure the user can act on. The message never holds a secret."""


class Aborted(SetupError):
    """The user stopped the script before anything changed."""


class ContextMismatch(SetupError):
    """An answers file names another kube context than the current one."""
