---
quick_task: 20261211-ci-cd-deploy
title: Create restricted VPS deploy user, local SSH keypair, GitHub secrets, and CI/CD pipeline
status: complete
completed: 2026-12-11
---

# Quick Task Summary: Restricted VPS Deploy User + GitHub Actions CI/CD

**Provisioned least-privilege deploy user `aradhana-deploy` on `ssh prashant`, saved the Ed25519 SSH keypair locally, configured GitHub Actions secrets on `pr4shxnt/ARadhana`, and added `.github/workflows/deploy.yml`.**

## Changes Made

- **Local SSH Keypair & Config:**
  - Generated Ed25519 keypair at `~/.ssh/aradhana_github` (`0600`) and `~/.ssh/aradhana_github.pub` (`0644`).
  - Added `Host aradhana aradhana.siggold.com` to `~/.ssh/config` (backed up to `~/.ssh/config.before-aradhana`).
- **Least-Privilege VPS User (`aradhana-deploy` on `130.210.86.142`):**
  - Created user `aradhana-deploy` with locked password, NO `wheel` group, and NO `docker` group.
  - Restricted `/opt/learn-efc` and `/opt/reverse-proxy` to `0700` (`opc:opc`) and `/opt/aradhana/.env` to `0600` (`root:root`).
  - Scoped write permissions ONLY to `/opt/aradhana/client` and `/opt/aradhana/server` (`docker-compose.yml`, Dockerfiles, and `nginx.conf` remain `root:aradhana-deploy` `0640` read-only).
  - Installed root-owned `/usr/local/sbin/aradhana-deploy-release` (`0755`) and single-command `sudoers` entry `/etc/sudoers.d/aradhana-deploy` (`0440`, validated with `visudo -cf`).
- **GitHub Actions Secrets (`pr4shxnt/ARadhana`):**
  - Configured `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, and `VPS_KNOWN_HOSTS`.
- **CI/CD Workflow (`.github/workflows/deploy.yml`):**
  - Runs `verify` (server build + client zero-warning lint, unit tests, production build) then `deploy` (`rsync` over SSH with strict `known_hosts` verification → `sudo /usr/local/sbin/aradhana-deploy-release` → live HTTPS health check) on pushes to `main` and manual `workflow_dispatch`.
