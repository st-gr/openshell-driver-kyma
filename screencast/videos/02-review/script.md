---
video: 02-review
title: Review before you deploy
subtitle: Read every file first, then install exactly that
kicker: OpenShell on Kyma
voice: marin
next: Open it to your team
sections:
  - 1 | Why review first | For clusters where someone has to approve a change | slide
  - 2 | Render instead of install | The same questions, no change to the cluster | cast render
  - 3 | Read the files | One file per kind of object, and a README | cast look
  - 4 | Install what you reviewed | The same answers, this time for real | cast install
---

## Spoken script

[1] On many clusters, somebody has to approve a change before it goes in.

[1 "See every file"] The setup script can write everything it would install into a folder, as plain files.

[1 "Nothing changes"] That changes nothing in the cluster, and no secret value ends up in the files.

[2 "--render"] Run the script with the render option and a folder name.

[2 "Use the cluster of kube context"] It asks the same questions as an installation. It only reads from the cluster, and lists your models.

[2 "Nothing in the cluster changes"] The review screen says what will happen: one values file, one folder, and nothing in the cluster.

[2 "Rendered 13 files"] A few seconds later, the files are there.

[3 "ls openshell-kyma/render"] There is one file for each kind of object, numbered in the order Helm renders them.

[3 "Rendered for review"] The read me names the chart, the values file, and the secrets that must exist first. It also warns you not to apply this folder directly. Helm has to run some steps in order, and it keeps generated keys between upgrades.

[3 "key-encryption-key: REDACTED"] Every secret value is replaced, so you can share the folder with a reviewer.

[3 "rules:"] A reviewer usually starts here: the rights the driver gets across the whole cluster.

[4 "python3 openshell-kyma-setup.pyz"] Once the review is approved, run the script again without the option, and give the same answers.

[4 "Next:"] This time the last answer is install now.

[4 "helm upgrade --install demo"] The script creates the secrets and installs the same chart with the same values.

[4 "get pods"] And there it is, exactly as reviewed.

## Slide 1
- See every file before it is installed
- Nothing changes in the cluster
- Secret values are left out

## Recap and next
Render first, read the files, then install the same answers. That works for this first installation, and again when you open it to your team. The links are in the description.

## Pronunciation
Kyma = Keema
Claude = Clawd
OpenShell = Open Shell
kubectl = kube control
