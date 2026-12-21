---
video: 01-try-it
title: Try it in 15 minutes
subtitle: OpenShell on your Kyma cluster, with Claude Code in a sandbox
kicker: OpenShell on Kyma
voice: marin
next: Review before you deploy
sections:
  - 1 | What you get | A coding agent that can only reach what you allow | slide
  - 2 | What you need | A cluster, four tools and a key | slide
  - 3 | Get the script | Download it and check it | cast download
  - 4 | Answer the questions | One script, a few answers, one review screen | cast setup
  - 5 | Create a sandbox | Reach the gateway from your machine | cast connect
  - 6 | Ask Claude Code | It answers on your own models | cast claude
  - 7 | What gets refused | The network is closed by default | cast policy
  - 8 | Clean up | Two commands, and it is gone | cast cleanup
---

## Spoken script

[1] OpenShell runs coding agents in sandboxes. This project brings it to SAP BTP Kyma.

[1 "Claude Code in a sandbox"] At the end of this video, Claude Code runs in a sandbox on your own cluster.

[1 "Your own models"] It uses the Claude models of your SAP AI Core service key, or an Anthropic API key.

[1 "The key stays outside"] The key itself never enters the sandbox.

[1 "Only you can reach it"] This first installation is for you alone. There is no public address and no login.

[2] You need four things.

[2 "A Kyma cluster"] A Kyma cluster where you are an administrator.

[2 "kubectl, helm and python3"] Three common command line tools.

[2 "The openshell CLI"] The OpenShell command line tool, in the release the chart deploys. The documentation has the download.

[2 "A service key file"] And a key file. Here it is an SAP AI Core service key with at least one running Claude deployment.

[3] The setup script is a single file from the project's latest release.

[3 "shasum -a 256 -c"] Check it against its published checksum before you run it.

[4 "python3 openshell-kyma-setup.pyz"] Now run it. Every command the script runs is printed first.

[4 "Use the cluster of kube context"] It asks whether this is the right cluster. The default is no, and no changes nothing.

[4 "Helm release name"] Pick a namespace and a release name. This demo gets its own, so it stays apart from everything else on the cluster.

[4 "SAP AI Core service key file"] Then name the service key file.

[4 "Models (the first is the default)"] The script lists the Claude deployments it finds with that key. The first one you pick becomes the default model.

[4 "Review:"] Before anything happens, you see every answer again.

[4 "This will:"] Below them is the list of changes it is about to make. Press Enter to go ahead.

[4 "helm upgrade --install demo"] Helm installs the chart and waits until everything is ready. If your cluster lacks the sandbox controller, the script installs that too. This cluster already has it.

[4 "Next steps"] At the end, the script prints your next steps, ready to copy.

[5 "port-forward"] First, forward the gateway to your machine, and leave that running.

[5 "openshell gateway add"] Then register it with the command line tool.

[5 "sandbox create"] Now create a sandbox. The provider holds your key, and the image brings Claude Code. The first start pulls that image, which can take a minute. The video skips most of that.

[5 "sandbox connect first"] Connect, and you are inside.

[6 "claude"] Start Claude Code. It asks once whether you trust the folder.

[6 "In two sentences"] Then ask it something.

[6 "Kubernetes"] The answer comes from your own deployment in SAP AI Core. The sandbox only holds a placeholder for the key. The real one is added outside the sandbox.

[7 "curl"] What else can the sandbox reach? Try any website.

[7 "example.com"] The connection is refused. Nobody allowed that address.

[7 "github.com"] GitHub is refused as well. You open the network one address at a time, with a policy.

[7 "you@laptop"] Press Control D to leave. The sandbox keeps running, and you can connect again later. Don't type exit there. That would end its shell for good.

[8 "helm"] To remove it all, uninstall the release first.

[8 "kubectl delete namespace"] Then delete the namespace. It takes the sandbox, its files and your key with it.

## Slide 1
- Claude Code in a sandbox on your cluster
- Your own models, from SAP AI Core or Anthropic
- The key stays outside the sandbox
- Only you can reach it

## Slide 2
- A Kyma cluster, as cluster admin
- kubectl, helm and python3
- The openshell CLI
- A service key file for SAP AI Core

## Recap and next
That is the whole path: one script, a few answers, and Claude Code at work in a closed sandbox. The next video shows how to review every file before anything is installed. All the links are in the description.

## Pronunciation
Kyma = Keema
Claude = Clawd
OpenShell = Open Shell
kubectl = kube control
