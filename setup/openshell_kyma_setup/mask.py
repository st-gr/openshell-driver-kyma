"""Masking of values that identify the user's cluster."""

import re

_CLUSTER_ID = re.compile(r"(?<![A-Za-z0-9])c-([0-9a-f]{2})[0-9a-f]{5}(?![0-9a-f])")
_SHOOT = re.compile(r"\bshoot--[A-Za-z0-9-]+?--(?=[A-Za-z0-9])")


def mask_context(context):
    """Only the last label of a kube context name, masked: shoot--kyma--c-0000000 -> …c-00…"""
    last = re.split(r"--|[/@:]", context)[-1]
    if last == context and "-" in context:
        last = "-".join(context.split("-")[-2:])
    return mask(last) if last == context else "…" + mask(last)


def mask(text):
    """Shorten every Kyma cluster id (c-0000000 -> c-00…) and Gardener project name in text."""
    text = _SHOOT.sub("shoot--…--", text)
    return _CLUSTER_ID.sub(lambda m: "c-" + m.group(1) + "…", text)
