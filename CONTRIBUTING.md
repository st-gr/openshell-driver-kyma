# Contributing

Thanks for your interest! This project keeps a small, predictable
developer experience: all Rust work runs inside a container, every commit
must be DCO-signed, and PRs go green before they merge.

## Developer Certificate of Origin (DCO)

Every commit must carry a `Signed-off-by:` line matching the commit
author. Add one with `git commit -s`.

If you forgot to sign:

```bash
git commit --amend -s          # for the most recent commit
git rebase -i --signoff <base> # for older commits in the branch
```

## Local workflow

Rust 1.95.0 lives inside the dev container, not on your host. Bootstrap
the image once, then iterate from any host that has Docker.

```bash
make dev-image
make test                      # cargo fmt --check + clippy + tests
make build                     # cargo build --release
make image                     # production container
make helm-lint
```

For interactive work:

```bash
make dev-shell                 # cargo, kubectl, helm, markdownlint
make dev-shell-with-kube       # also mounts $HOME/.kube read-only
```

The `target/` directory is mounted as a named Docker volume
(`openshell-cargo-cache`) so incremental builds survive between runs.

### Leak gate

Before committing anything under `docs/`, `screencast/`, `setup/`,
`deploy/helm/`, `README.md` or `CHANGELOG.md`, run:

```bash
python3 scripts/check-leaks.py
```

A finding reads `path:line: rule` (for example `docs/a.md:3: cluster-id`); the
gate never prints the value it found. Fix it at its source, using the
documented placeholders (`c-0000000`, `<cluster-id>`, `my-tenant`), never by
allowlisting it. The screencast redaction maps (`redact.local.json`,
`redact.extra.local.json`) hold real values, stay local and are gitignored.
CI runs the same gate as the `leak gate` job.

### Documentation site

The pages in `docs/` are also a VitePress site. It needs Node.js 22.12 or newer:

```bash
cd docs
npm ci
npm run dev                    # live preview at http://localhost:5173/openshell-driver-kyma/
npm run check                  # before a PR: tests, links, titles, setup-script flags, build
```

`npm run check` is what the `Documentation site` workflow runs. The leak gate
covers `docs/` as well; run it too.

Diagrams are Mermaid sources in `docs/diagrams/<name>.mmd`. Pages and the README
show the rendered `<name>-light.svg` and `<name>-dark.svg`, which are committed.
After changing a source, run `npm run diagrams` (it drives your installed
Chrome; set `CHROME_PATH` if it is elsewhere) and commit the source with both
SVGs. `npm run check` fails when an SVG is missing or older than its source, or
when a page holds a Mermaid block.

The home page's terminal plays `screencast/videos/hero/casts/hero.cast`, recorded
against a real cluster by the toolkit in `screencast/` (`npm test` there). The
commands, and the teardown afterwards, are at the top of
`screencast/videos/hero/casts.mjs`. A take installs release `demo` in namespace
`openshell-demo`, so remove it before the next one. `redact-map.mjs` writes
the redaction map from your kube context and service key; the recorder refuses
to write a cast that still holds a mapped value, a key, a cluster host or an
address. Run the leak gate with that map present before you push.

## Branch + PR conventions

- Branches: `feat/<short-name>`, `fix/<short-name>`, `chore/<short-name>`,
  `docs/<short-name>`, `ci/<short-name>`, `test/<short-name>`.
- Commits: [Conventional
  Commits](https://www.conventionalcommits.org/) subject lines (e.g.
  `feat(provisioner): ...`). The body should explain *why*, not just *what*.
- PR checklist:
  1. `make test` passes locally (or in CI).
  2. `make clippy` (`cargo clippy ... -D warnings`) is clean.
  3. Any plan deviation is documented in the commit body.

## Reporting security issues

See [SECURITY.md](SECURITY.md). Do not open public issues for security
problems.
