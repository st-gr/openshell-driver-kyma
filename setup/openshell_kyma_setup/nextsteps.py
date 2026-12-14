"""What to run after an install, and the matching CLI."""

import platform
import socket

from openshell_kyma_setup.errors import SetupError

SANDBOX_IMAGE = "ghcr.io/st-gr/sandbox-claude:latest"
_ASSETS = {
    ("Darwin", "arm64"): "openshell-aarch64-apple-darwin.tar.gz",
    ("Linux", "x86_64"): "openshell-x86_64-unknown-linux-musl.tar.gz",
    ("Linux", "aarch64"): "openshell-aarch64-unknown-linux-musl.tar.gz",
    ("Linux", "arm64"): "openshell-aarch64-unknown-linux-musl.tar.gz",
}


LOCAL_PORTS = range(8080, 8100)


def port_is_free(port):
    """True when nothing on this machine listens on 127.0.0.1:port."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind(("127.0.0.1", port))
        except OSError:
            return False
    return True


def free_local_port(is_free=port_is_free):
    """The local port for the port-forward: 8080, else the next free one up to 8099."""
    for port in LOCAL_PORTS:
        if is_free(port):
            return port
    return LOCAL_PORTS[0]


def next_steps_try(release, namespace, provider, fullname, local_port=8080):
    return """Next steps

1. Forward the gateway to this machine (keep it running):
   kubectl -n {namespace} port-forward svc/{fullname} {port}:8080
2. In a second terminal:
   openshell gateway add http://127.0.0.1:{port} --name {release}-local
   openshell --gateway {release}-local sandbox create --name first --provider {provider} --from {image} --detach
   openshell --gateway {release}-local sandbox connect first
   Inside the sandbox, run: claude
""".format(namespace=namespace, fullname=fullname, release=release, provider=provider,
           image=SANDBOX_IMAGE, port=local_port)


def next_steps_team(release, url, issuer, client_id, provider, groups_mode, user_group):
    text = """Next steps

1. Register the gateway; a browser opens for the IAS login:
   openshell gateway add {url} --name {release} --oidc-issuer {issuer} --oidc-client-id {client_id} --oidc-audience {client_id}
   (When the login expires: openshell gateway login {release})
2. Recreate your sandboxes:
   openshell --gateway {release} sandbox create --name first --provider {provider} --from {image} --detach
""".format(url=url, release=release, issuer=issuer, client_id=client_id, provider=provider,
           image=SANDBOX_IMAGE)
    if groups_mode:
        text += """3. Members of the IAS group {group} also need a workspace membership; IAS groups do not grant one:
   openshell --gateway {release} workspace member add --workspace default --subject '<their IAS user ID>' --role user
""".format(group=user_group, release=release)
    return text


def cli_hint(runner, upstream_version, system=None, machine=None):
    """None when the matching openshell CLI is installed, else how to install it."""
    system = system or platform.system()
    machine = machine or platform.machine()
    want = upstream_version.lstrip("v")
    try:
        result = runner.run(["openshell", "--version"], check=False)
        found = result.stdout.strip() if result.code == 0 else "not found"
    except SetupError:
        found = "not found"
    if want in found.split():
        return None
    asset = _ASSETS.get((system, machine))
    if asset is None:
        how = "no prebuilt CLI for %s/%s; on Windows use WSL2 (docs/install-cli.md)" % (system, machine)
    else:
        how = ('curl -fsSL "https://github.com/ai-openshell/openshell/releases/download/%s/%s" '
               "| tar -xz -C /usr/local/bin" % (upstream_version, asset))
    return "install the matching CLI (%s, need %s):\n  %s" % (found or "not found", upstream_version, how)
