# openshell-driver-kyma Makefile
#
# All Rust work happens inside the `openshell-driver-kyma-dev:latest`
# container, mounted read-write at /workspace with a named Docker volume
# at /workspace/target so cargo's incremental cache survives between runs.
# Linux/macOS hosts work directly; Windows hosts must use Git Bash or WSL2.

# bash, not /bin/sh: Debian/Ubuntu's /bin/sh is dash, which rejects -o pipefail.
SHELL := /bin/bash
.SHELLFLAGS := -eu -o pipefail -c

IMAGE_NAME ?= openshell-driver-kyma
IMAGE_TAG ?= dev
DEV_IMAGE ?= openshell-driver-kyma-dev:latest
HELM_CHART ?= deploy/helm/openshell-driver-kyma

DOCKER_RUN := MSYS_NO_PATHCONV=1 docker run --rm \
    -v "$(CURDIR):/workspace" \
    -v "openshell-cargo-cache:/workspace/target" \
    -v "openshell-cargo-registry:/usr/local/cargo/registry" \
    -v "openshell-cargo-git:/usr/local/cargo/git" \
    -w /workspace

DOCKER_RUN_INTERACTIVE := MSYS_NO_PATHCONV=1 docker run --rm -it \
    -v "$(CURDIR):/workspace" \
    -v "openshell-cargo-cache:/workspace/target" \
    -v "openshell-cargo-registry:/usr/local/cargo/registry" \
    -v "openshell-cargo-git:/usr/local/cargo/git" \
    -w /workspace

.PHONY: help
help:
	@echo "Common targets:"
	@echo "  dev-image            build the dev toolchain image"
	@echo "  dev-shell            interactive shell in the dev image"
	@echo "  dev-shell-with-kube  shell with \$$HOME/.kube mounted read-only"
	@echo ""
	@echo "  fmt                  cargo fmt --all"
	@echo "  fmt-check            cargo fmt --all --check"
	@echo "  clippy               cargo clippy with warnings as errors"
	@echo "  build                cargo build --release --workspace"
	@echo "  test                 fmt-check + clippy + cargo test --workspace"
	@echo "  coverage             cargo llvm-cov over the workspace"
	@echo "  upstream-args-check  verify the mirrored option surface matches upstream"
	@echo "  upstream-bump        move to a new upstream tag: make upstream-bump TAG=vX.Y.Z"
	@echo ""
	@echo "  image                build the production container ($(IMAGE_NAME):$(IMAGE_TAG))"
	@echo "  helm-lint            helm lint $(HELM_CHART)"
	@echo "  helm-template        helm template ..."
	@echo "  clean                cargo clean + remove dist/"

# ---------------------------------------------------------------------------
# Dev container
# ---------------------------------------------------------------------------

.PHONY: dev-image
dev-image:
	docker build -f deploy/Dockerfile.dev -t $(DEV_IMAGE) .

.PHONY: dev-shell
dev-shell:
	$(DOCKER_RUN_INTERACTIVE) $(DEV_IMAGE) bash

.PHONY: dev-shell-with-kube
dev-shell-with-kube:
	$(DOCKER_RUN_INTERACTIVE) -v "$(HOME)/.kube:/root/.kube:ro" $(DEV_IMAGE) bash

# ---------------------------------------------------------------------------
# Build / test (run inside the dev container)
# ---------------------------------------------------------------------------

# The mirrored upstream option surface must match upstream at the pinned tag.
# Runs on the host (needs network), not in the container.
.PHONY: upstream-args-check
upstream-args-check:
	./scripts/check-upstream-args.sh

# Move the driver to a new upstream release: make upstream-bump TAG=v0.1.4
# Rewrites the tag on the three openshell-* git dependencies, refreshes
# Cargo.lock, then prints any option-surface diff to mirror into
# crates/openshell-driver-kyma/src/upstream_args.rs, and any change to the rest
# of upstream's main.rs to mirror into src/main.rs and re-acknowledge.
.PHONY: upstream-bump
upstream-bump:
	@test -n "$(TAG)" || { echo "usage: make upstream-bump TAG=vX.Y.Z" >&2; exit 2; }
	sed -i.bak -E 's#^(openshell-[a-z-]+ = \{ git = "https://github.com/ai-openshell/openshell", tag = ")[^"]+(")#\1$(TAG)\2#' Cargo.toml
	rm -f Cargo.toml.bak
	@test "$$(grep -E '^openshell-[a-z-]+ = \{ git = "https://github.com/ai-openshell/openshell", tag = "' Cargo.toml | grep -cF 'tag = "$(TAG)"')" = 3 \
		|| { echo "error: upstream-bump: Cargo.toml does not pin all three openshell-* dependencies to $(TAG) after the rewrite; check its formatting (git diff Cargo.toml)" >&2; exit 1; }
	$(DOCKER_RUN) $(DEV_IMAGE) cargo update -p openshell-driver-kubernetes
	@echo "note: check-upstream-args.sh also hashes the rest of upstream's main.rs. If it reports"
	@echo "      UPSTREAM_MAIN_DRIFT, review the diff it prints, mirror it into"
	@echo "      crates/openshell-driver-kyma/src/main.rs, and only then re-acknowledge the hash"
	@echo "      by putting the line it prints into scripts/upstream-main-rs.sha256."
	./scripts/check-upstream-args.sh

.PHONY: fmt
fmt:
	$(DOCKER_RUN) $(DEV_IMAGE) cargo fmt --all

.PHONY: fmt-check
fmt-check:
	$(DOCKER_RUN) $(DEV_IMAGE) cargo fmt --all -- --check

.PHONY: clippy
clippy:
	$(DOCKER_RUN) $(DEV_IMAGE) cargo clippy --workspace --all-targets -- -D warnings

.PHONY: build
build:
	$(DOCKER_RUN) $(DEV_IMAGE) cargo build --release --workspace

.PHONY: test
test: fmt-check clippy
	$(DOCKER_RUN) $(DEV_IMAGE) cargo test --workspace --lib --tests

.PHONY: coverage
coverage:
	$(DOCKER_RUN) $(DEV_IMAGE) cargo llvm-cov --workspace --html --output-dir coverage

.PHONY: dev-test
dev-test: test

.PHONY: dev-build
dev-build: build

# ---------------------------------------------------------------------------
# Container image (production)
# ---------------------------------------------------------------------------

.PHONY: image
image:
	docker build -f deploy/Dockerfile -t $(IMAGE_NAME):$(IMAGE_TAG) .

.PHONY: image-help
image-help: image
	docker run --rm $(IMAGE_NAME):$(IMAGE_TAG) --help

# ---------------------------------------------------------------------------
# Helm chart
# ---------------------------------------------------------------------------

.PHONY: helm-lint
helm-lint:
	$(DOCKER_RUN) $(DEV_IMAGE) helm lint $(HELM_CHART)

.PHONY: helm-template
helm-template:
	$(DOCKER_RUN) $(DEV_IMAGE) helm template $(HELM_CHART)

# ---------------------------------------------------------------------------
# Misc
# ---------------------------------------------------------------------------

.PHONY: clean
clean:
	$(DOCKER_RUN) $(DEV_IMAGE) cargo clean
	rm -rf dist coverage

# ---------------------------------------------------------------------------
# Self-hosted runner (Kyma-hosted GitHub Actions runner)
# ---------------------------------------------------------------------------
# Extracted to https://github.com/st-gr/gha-runner-kyma on 2026-05-28.
# That repo carries its own Makefile with `runner-deploy`, `runner-add-repo`,
# `runner-create-secret`, and friends. It has no dependency on the
# OpenShell driver and is independently useful for any in-cluster LLM
# proxy on Kyma.
