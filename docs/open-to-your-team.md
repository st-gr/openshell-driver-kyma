---
title: Open it to your team
description: Run the setup script again to turn the try-it install into a public gateway on your Kyma domain, with logins through SAP Cloud Identity Services.
---

# Open it to your team

The team stage upgrades the release from [Try it in 15 minutes](./try-it.md) in
place. Afterwards the gateway answers on a public host of your cluster's Kyma
domain, terminates TLS itself, and lets in only people who log in through your
SAP Cloud Identity Services (IAS) tenant. Nothing is reinstalled: providers and
the gateway's database stay.

## Before you run it

1. **Set up IAS.** Follow steps 1 to 6 of [SAP IAS as identity provider](./sap-ias-setup.md),
   which has a screenshot for each:
   - [create an OpenID Connect application](./sap-ias-setup.md#1-create-the-application);
   - [allow the CLI's redirect URI](./sap-ias-setup.md#2-allow-the-clis-redirect-uri) `http://127.0.0.1:*/callback`;
   - [keep Authorization Code with PKCE and Refresh](./sap-ias-setup.md#3-grant-types-and-token-format),
     and switch the access token to a JSON Web Token;
   - [put the user's groups into the token](./sap-ias-setup.md#4-put-the-users-groups-into-the-token) as `groups`;
   - [make it a public client](./sap-ias-setup.md#5-note-the-client-id-and-make-the-application-a-public-client)
     and note its **client ID**. No client secret: the CLI logs in with PKCE, and
     the script needs none either;
   - [create the groups](./sap-ias-setup.md#6-create-the-two-groups-and-assign-people)
     `openshell-admin` and `openshell-user`, and put yourself in `openshell-admin`.

   Skip steps 7 and 8 there: the script sets the chart values and prints the CLI
   commands. Your tenant's URL, `https://<tenant>.accounts.ondemand.com`, is the
   issuer the script asks for.
2. **Expect to recreate your sandboxes.** The gateway switches to TLS, and
   sandboxes created before the upgrade cannot reach it any more. The script
   lists them and asks before it goes on.
3. **Every user needs a browser** on the machine where they run `openshell`: IAS
   has no device login, and the browser must reach the CLI's login callback on
   `127.0.0.1`.

Another OpenID Connect provider works too; give its issuer and client id where
the script asks for the IAS ones. If it runs on the same cluster, under the Kyma
domain (a Keycloak, for example), the script also lets the gateway reach it, see
below.

## Run it

Point `kubectl` at the same cluster and run the script from the same folder as
before:

```bash
python3 openshell-kyma-setup.pyz --stage team
```

It asks:

1. **Use the cluster of kube context …?**, **Namespace** and **Helm release
   name**, as before. It then looks for that release (without one, it stops and
   asks you to run the try stage first), reads the cluster's Kyma domain and lists
   the sandboxes.
2. **Recreate these sandboxes afterwards**, if there are any.
3. **Public host label**: Enter for `openshell.<your Kyma domain>`, or a label of
   your own, which becomes `<label>.<your Kyma domain>`. A label must not contain
   `--`: those names belong to sandbox services.
4. **Allowed source addresses or CIDRs** (comma-separated): Enter lets in any
   address; otherwise the gateway's host answers only these. Every request still
   needs an IAS login. If the ingress policy mode is `DENY` and the ingress
   gateway also serves TCP or TLS passthrough, Helm refuses addresses here, since
   Istio would apply them to those servers too; then leave it empty.
5. **IAS issuer URL** (`https://…`, no trailing `/`) and **IAS application
   client id**.
6. **Who may do what**:
   - **IAS groups decide** (the default): then the **admin group**
     `[openshell-admin]` and the **user group** `[openshell-user]`.
   - **Every IAS user becomes an admin**: anyone who can log in to the IAS
     application administers the gateway. Fine for a tenant only your team uses.
7. **Next**: Install now (here an upgrade), or Render for review.

The review screen works as in the try stage, and its summary names the ingress
policy mode.

## What it changes

It reads the release's current values and changes only these:

- **TLS at the gateway.** The chart's own CA issues the gateway's certificate.
  Kyma's Istio ingress terminates your TLS connection on the public host and opens
  a new one to the gateway, checking its certificate against that CA. The ingress
  checks no token; the gateway checks the IAS login itself. Nothing is added that
  checks tokens at the shared ingress (no `RequestAuthentication`), so other apps'
  logins are unaffected.
- **IAS login.** Issuer, client ID and audience, plus the groups claim and the
  two group names, or every user as admin.
- **The public host**, and Istio authorization policies at the ingress that
  name only this release's hosts. Their mode follows the ingress gateway: `DENY`
  rules when no app on the cluster has an `ALLOW` policy on it, `ALLOW` rules when
  one does. The wrong mode would either shut out every other app's hosts or answer
  `403 RBAC: access denied` on this one. In `DENY` mode without source addresses
  there is nothing to deny, so no policy is created.
- **The model setup moves into the driver.** The chart's provider hook cannot
  log in to a gateway that requires IAS without a client secret, so the script
  turns the hook off; the provider it registered in the try stage stays. The
  endpoint and the model become environment of every new sandbox instead.
- If the issuer is a host on the cluster's own Kyma domain (a Keycloak in the
  cluster, for example), the gateway may also reach the Istio ingress gateway,
  so it can fetch the issuer's keys.

The values file `openshell-kyma/<release>-values.yaml` is rewritten (the old one
is kept as `.previous`), and Helm upgrades the release.

## Next steps

The script prints them and saves them in `openshell-kyma/<release>-next-steps.txt`:

```bash
# 1. Register the gateway; a browser opens for the IAS login:
openshell gateway add https://openshell.<your Kyma domain> --name ods \
  --oidc-issuer https://<tenant>.accounts.ondemand.com \
  --oidc-client-id <client id> --oidc-audience <client id>
# (When the login expires: openshell gateway login ods)

# 2. Recreate your sandboxes:
openshell --gateway ods sandbox create --name first --provider ods-anthropic --from ghcr.io/st-gr/sandbox-claude:latest --detach
```

The port-forward is no longer needed. With IAS groups deciding, members of the
user group also need a membership in a workspace: an IAS group does not grant
one ([ai-openshell/openshell#4286](https://github.com/ai-openshell/openshell/issues/4286)).
An admin adds each of them ([step 8 of the IAS guide](./sap-ias-setup.md#8-log-in-and-grant-workspaces)
has the details):

```bash
openshell --gateway ods workspace member add --workspace default --subject '<their IAS user ID>' --role user
```

Each colleague then installs the CLI ([Install the CLI](./install-cli.md)) and runs
the same `gateway add` command.

## When something goes wrong

- **The upgrade times out**: look at the gateway pod's log
  (`kubectl -n <namespace> logs deploy/<release>-openshell-driver-kyma -c gateway`)
  and at [Production deployment](./production-deployment.md), which covers the
  same settings by hand.
- **The browser login fails**: compare the IAS application with steps 2 to 5 of
  [SAP IAS as identity provider](./sap-ias-setup.md), especially the redirect URI
  and the token format.
- **A user is refused**: check the user's IAS groups and their workspace
  membership.
- **The login has expired**: `openshell gateway login <release>`.
