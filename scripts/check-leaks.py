#!/usr/bin/env python3
"""Leak gate: fail when a cluster id, cluster or SAP tenant host, email,
key or secret reaches a published path.

Findings are printed as `path:line: rule` (plus the mock value for a
redaction-map hit) and never quote the matched text. A finding is fixed at
its source, never allowlisted. Python 3.9+, standard library only.
"""

import argparse
import collections
import ipaddress
import json
import os
import re
import subprocess
import sys
from typing import Callable, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

Finding = collections.namedtuple("Finding", "path line rule mock")

# What the gate scans when no PATH is given, relative to the repository root.
DEFAULT_SCOPE = ("docs", "screencast", "setup", "README.md", "CHANGELOG.md", "deploy/helm")
# Local redaction maps (real value -> mock value); gitignored, read when present.
DEFAULT_MAPS = ("screencast/redact.local.json", "screencast/redact.extra.local.json")
# Recordings and captions: only loopback and 203.0.113.0/24 addresses may appear.
STRICT_IP_SUFFIXES = (".cast", ".vtt", ".srt")

# Host labels that stand for "your value here" in documentation.
PLACEHOLDER_LABELS = frozenset(
    {"c-0000000", "your-cluster-id", "my-tenant", "your-tenant", "tenant", "example", "*"}
)

_LABEL = r"[A-Za-z0-9<>*_${}-]+"
_KYMA_HOST = re.compile(r"(" + _LABEL + r")\.kyma\.ondemand\.com")
_IAS_HOST = re.compile(
    r"(" + _LABEL + r")\."
    r"(?:(?:trial-accounts|accounts400|accounts)\.ondemand\.com|accounts\.cloud\.sap)"
)
_SAP_AUTH_HOST = re.compile(
    r"(" + _LABEL + r")\.authentication\.[A-Za-z0-9-]+\.hana\.ondemand\.com"
)
_SAP_AI_CORE_HOST = re.compile(r"([A-Za-z0-9<>*_.-]+)\.ml\.hana\.ondemand\.com")
_CLUSTER_ID = re.compile(r"\bc-[0-9a-f]{7}\b")
_DEPLOYMENT_ID = re.compile(r"\b(?=[0-9a-f]*[a-f])[0-9a-f]{16}\b")
_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_ANTHROPIC_KEY = re.compile(r"sk-ant-[A-Za-z0-9_-]{20,}")
_GITHUB_TOKEN = re.compile(r"gh[po]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}")
_AWS_KEY_ID = re.compile(r"AKIA[0-9A-Z]{16}")
_PRIVATE_KEY = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")
_CLIENT_SECRET = re.compile(
    r"""client[_-]?secret["']?\s*[:=]\s*["']?(?![<$])[^\s"',]{8,}""", re.IGNORECASE
)
_IPV4 = re.compile(r"(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?!\.?\d)")

_ALLOWED_NETS = tuple(
    ipaddress.ip_network(n)
    for n in (
        "127.0.0.0/8",
        "0.0.0.0/32",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
        "169.254.0.0/16",
        "192.0.2.0/24",
        "198.51.100.0/24",
        "203.0.113.0/24",
    )
)
_STRICT_NETS = tuple(ipaddress.ip_network(n) for n in ("127.0.0.0/8", "203.0.113.0/24"))


def _is_placeholder(label: str) -> bool:
    return (
        label in PLACEHOLDER_LABELS
        or (label.startswith("<") and label.endswith(">"))
        or label.startswith("$")
    )


def _host_rule(pattern: "re.Pattern", rule: str, first_label: bool = False):
    def check(text: str) -> List[str]:
        hits = []
        for m in pattern.finditer(text):
            label = m.group(1).split(".")[0] if first_label else m.group(1)
            if not _is_placeholder(label):
                hits.append(rule)
        return hits

    return check


def _pattern_rule(pattern: "re.Pattern", rule: str, keep: Callable[[str], bool] = None):
    def check(text: str) -> List[str]:
        return [rule for m in pattern.finditer(text) if keep is None or keep(m.group(0))]

    return check


def _not_placeholder_id(value: str) -> bool:
    return value != "c-0000000"


def _foreign_email(value: str) -> bool:
    lower = value.lower()
    if lower.endswith("@users.noreply.github.com") or lower in ("noreply@anthropic.com", "git@github.com"):
        return False
    return lower.rsplit("@", 1)[1].split(".")[0] != "example"


def _ipv4_rule(nets: Tuple) -> Callable[[str], List[str]]:
    def check(text: str) -> List[str]:
        hits = []
        for m in _IPV4.finditer(text):
            try:
                addr = ipaddress.ip_address(m.group(0))
            except ValueError:
                continue
            if not any(addr in net for net in nets):
                hits.append("ipv4")
        return hits

    return check


_NAME_RULES = (
    _host_rule(_KYMA_HOST, "kyma-cluster-host"),
    _pattern_rule(_CLUSTER_ID, "cluster-id", _not_placeholder_id),
    _host_rule(_IAS_HOST, "ias-tenant-host"),
    _host_rule(_SAP_AUTH_HOST, "sap-auth-host"),
    _host_rule(_SAP_AI_CORE_HOST, "sap-ai-core-host", first_label=True),
    _pattern_rule(_EMAIL, "email", _foreign_email),
)

_CONTENT_RULES = _NAME_RULES + (
    _pattern_rule(_DEPLOYMENT_ID, "sap-deployment-id"),
    _pattern_rule(_ANTHROPIC_KEY, "anthropic-key"),
    _pattern_rule(_GITHUB_TOKEN, "github-token"),
    _pattern_rule(_AWS_KEY_ID, "aws-access-key-id"),
    _pattern_rule(_PRIVATE_KEY, "private-key"),
    _pattern_rule(_CLIENT_SECRET, "client-secret"),
)

_NORMAL_IP = _ipv4_rule(_ALLOWED_NETS)
_STRICT_IP = _ipv4_rule(_STRICT_NETS)


def _redaction_hits(text: str, redactions: Mapping[str, str]) -> List[str]:
    lower = text.lower()
    hits = []
    for real, mock in redactions.items():
        if len(real) >= 4:
            hits.extend([mock] * lower.count(real.lower()))
    return hits


def _sorted(findings: Iterable[Finding]) -> List[Finding]:
    return sorted(findings, key=lambda f: (f.line, f.rule, f.mock))


def scan_text(
    path: str, text: str, redactions: Mapping[str, str], strict_ip: bool = False
) -> List[Finding]:
    """Scan file content; one finding per rule per match, sorted by (line, rule)."""
    ip_rule = _STRICT_IP if strict_ip else _NORMAL_IP
    findings = []
    for number, line in enumerate(text.splitlines(), start=1):
        for rule in _CONTENT_RULES + (ip_rule,):
            findings.extend(Finding(path, number, name, "") for name in rule(line))
        findings.extend(
            Finding(path, number, "redaction-map", mock)
            for mock in _redaction_hits(line, redactions)
        )
    return _sorted(findings)


def scan_name(path: str) -> List[Finding]:
    """Scan a file's path for hosts, cluster ids and emails (line 0)."""
    findings = []
    for rule in _NAME_RULES:
        findings.extend(Finding(path, 0, name, "") for name in rule(path))
    return _sorted(findings)


class GateError(Exception):
    """An error whose message is safe to print: it never quotes file contents."""


def load_redactions(paths: Sequence[str]) -> Dict[str, str]:
    """Merge the redaction maps that exist; later files win."""
    merged = {}  # type: Dict[str, str]
    for path in paths:
        if not os.path.isfile(path):
            continue
        name = os.path.basename(path)
        try:
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
        except (ValueError, OSError):
            raise GateError(name + " is not valid JSON") from None
        if not isinstance(data, dict) or not all(
            isinstance(k, str) and isinstance(v, str) for k, v in data.items()
        ):
            raise GateError(name + " must map strings to strings")
        merged.update(data)
    return merged


def list_files(root: str, scope: Sequence[str]) -> List[str]:
    """Tracked and untracked-but-not-ignored files under the existing scope paths."""
    existing = [p for p in scope if os.path.exists(os.path.join(root, p))]
    if not existing:
        return []
    try:
        out = subprocess.run(
            ["git", "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--"]
            + existing,
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        raise GateError("git ls-files failed in " + root) from None
    return sorted({p for p in out.decode("utf-8", "surrogateescape").split("\0") if p})


def _repository_top() -> str:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        ).stdout
    except (OSError, subprocess.CalledProcessError):
        raise GateError("not inside a git repository; pass --root") from None
    return out.decode("utf-8", "surrogateescape").strip()


def _read_text(path: str) -> Optional[str]:
    try:
        with open(path, "rb") as fh:
            data = fh.read()
    except OSError:
        return None
    if b"\0" in data[:8192]:
        return None
    # Text in another encoding is still scanned: the rules match ASCII only.
    return data.decode("utf-8", errors="replace")


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Fail when a cluster id, tenant host, email, key or secret reaches a published path."
    )
    parser.add_argument("--root", help="repository root (default: the top of the current git repository)")
    parser.add_argument("--map", action="append", help="redaction map JSON (repeatable)")
    parser.add_argument("paths", nargs="*", help="paths to scan (default: the published paths)")
    args = parser.parse_args(argv)

    try:
        root = args.root or _repository_top()
        for path in args.paths:
            if not os.path.exists(os.path.join(root, path)):
                raise GateError(path + ": no such path")
        for path in args.map or ():
            if not os.path.isfile(path):
                raise GateError(os.path.basename(path) + ": no such file")
        maps = args.map if args.map else [os.path.join(root, m) for m in DEFAULT_MAPS]
        redactions = load_redactions(maps)
        files = list_files(root, args.paths or DEFAULT_SCOPE)
    except GateError as err:
        print(err, file=sys.stderr)
        return 2

    findings = []
    for rel in files:
        findings.extend(scan_name(rel))
        text = _read_text(os.path.join(root, rel))
        if text is not None:
            findings.extend(scan_text(rel, text, redactions, rel.endswith(STRICT_IP_SUFFIXES)))

    findings.sort(key=lambda f: (f.path, f.line, f.rule, f.mock))
    for f in findings:
        suffix = " (should show: " + f.mock + ")" if f.rule == "redaction-map" else ""
        print("{}:{}: {}{}".format(f.path, f.line, f.rule, suffix))
    if findings:
        print("leak gate: {} finding(s)".format(len(findings)))
        return 1
    print("leak gate: clean ({} files)".format(len(files)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
