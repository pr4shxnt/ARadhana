---
quick_task: 20261211-ci-cd-deploy
title: Create restricted VPS deploy user, local SSH keypair, GitHub secrets, and CI/CD pipeline
date: 2026-12-11
status: executing
---

# Quick Plan: Restricted VPS Deploy User + GitHub Actions CI/CD

## Goal

1. Save a dedicated Ed25519 SSH keypair on this local device (`~/.ssh/aradhana_github` and `~/.ssh/aradhana_github.pub`) and configure `~/.ssh/config` (`Host aradhana`).
2. Create a least-privilege Linux user `aradhana-deploy` on `ssh prashant` (`130.210.86.142`) with write access ONLY to `/opt/aradhana/client` and `/opt/aradhana/server`, zero access to `/home/opc`, `/opt/learn-efc`, `/opt/reverse-proxy`, `/opt/aradhana/.env`, or the `docker` group, plus a single locked-down root-owned deploy script `/usr/local/sbin/aradhana-deploy-release` via `sudoers`.
3. Configure GitHub Actions repository secrets (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`) on `pr4shxnt/ARadhana`.
4. Add `.github/workflows/deploy.yml` to verify builds/lint/unit tests and deploy automatically on push to `main` (and `workflow_dispatch`).
