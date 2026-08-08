# Revision+ — AWS Cloud Migration, GitHub CI/CD & GitHub Agents Plan

> **Status:** Reference plan (produced by the dev-team orchestrator workflow)
> **Date:** Sun Aug 09 2026
> **Repo:** `https://github.com/cychiper/revision-plus.git`
> **Branch created for this plan:** `dev-team/aws-cicd-plan` (uncommitted — review & commit yourself)
> **Scope:** Move the Revision+ Next.js app to AWS Free Tier, stand up GitHub Actions CI/CD, and migrate the current Orchestrator + subagent development workflow to GitHub's native AI agents.

---

## 0. Executive summary

Revision+ is a single Next.js 16.3.0 (App Router) app that turns photos of HK primary-school worksheets into 3-tier AI quizzes. It calls an **Ollama** vision model, persists sessions to a **file-backed SQLite** DB via the native `better-sqlite3` module, and accepts up to **25 MB** POST bodies with **120s** request timeouts.

Those four facts — native module, on-disk SQLite, 25 MB uploads, 120s requests — are the architectural constraints that drive every hosting decision. They **rule out API-Gateway-fronted Lambda** (10 MB body cap, 29s timeout, ephemeral filesystem) and **rule in a long-lived compute host with a persistent disk**: **EC2 `t3.micro` under the 12-month Free Tier** is the recommended primary, with **Lightsail $3.50/mo** as the post-free-tier fallback.

GitHub side: the repo has **no CI, no tests, no Dockerfile, no `.github/`** today. We'll add lint + typecheck + build CI, then a deploy CD pipeline wired to AWS via **OIDC (no long-lived keys)**, with secrets stored in **SSM Parameter Store** (free).

GitHub agents side: the current workflow (an "Orchestrator" routing to read-only `scout`/`jester`/`ux-specialist`/`devops-specialist`/`database-specialist` and write-capable `frontend-implementor`/`backend-implementor`) maps cleanly onto GitHub's 2026 agent stack:
- **Custom agents** (`.github/agents/*.agent.md`) → define each specialist's persona, tools, and prompt.
- **Copilot cloud agent** → the async "assign an issue, get a PR" entrypoint (replaces ad-hoc orchestrator runs).
- **Agentic Workflows** (`.github/aw/*.md` → compiled to `.lock.yml`) → event/schedule-driven automation (triage, CI-failure investigation, daily status).
- **Copilot SDK Fleet mode** → parallel sub-agent orchestration (the closest 1:1 match for the Orchestrator's parallel dispatch).
- **Copilot code review** → automatic PR review (lightweight jester-equivalent in CI).

The plan is sequenced into 7 phases. **Phase 0** is the only code change in the app itself; everything else is additive infra/config.

---

## 1. Current state (scout findings)

### 1.1 Stack
| Area | Value |
|---|---|
| Framework | **Next.js 16.3.0** (App Router, modified per `AGENTS.md`) |
| React | 19.2.8 |
| TypeScript | ^5 (strict, `bundler` resolution, `@/*` → `./*`) |
| Tailwind | **v4** (CSS-first `@theme`) |
| AI provider | **Ollama** (`lib/ollama.ts`) — NOT OpenAI/Anthropic |
| DB | **SQLite** via `better-sqlite3@^13.0.3` (native C++ addon, needs Node ≥22) |
| Process | npm only; no yarn/pnpm lock |
| Tests | **None** (no test runner installed) |
| CI/CD | **None** (no `.github/`, no Dockerfile, no IaC) |

### 1.2 Runtime constraints (the load-bearing facts)
| Fact | Location | Implication |
|---|---|---|
| 4 API routes force `runtime = 'nodejs'` | `app/api/*/route.ts` | Not edge; needs a Node server |
| 3 pages `force-dynamic` | `app/{session,review,review-answers}/page.tsx` | Static export (`output: 'export'`) is **not possible** |
| `better-sqlite3` native module | `package.json:12` | Must compile on the deploy target OS/arch (or in a matching Docker image) |
| SQLite on local disk | `lib/db.ts:11` (`REVISION_PLUS_DB ?? '.revision-plus/history.db'`) | Needs a **persistent writable volume** — ephemeral fs = silent data loss |
| In-memory `Map` store (2h TTL) | `lib/store.ts:13` | Resets on cold start; SQLite is the durable fallback (`app/api/session/route.ts:18-24`) |
| `maxDuration = 120` | `app/api/generate-quiz/route.ts:9` | Host must allow ≥120s sync requests (rules out API GW REST's 29s) |
| `MAX_BODY_BYTES = 25 MB` | `app/api/generate-quiz/route.ts:13` | Rules out API-Gateway/Lambda (10 MB cap) |
| `next/font/google` Inter | `app/layout.tsx:2,5` | Build needs outbound internet to Google Fonts |
| No `next/image` usage | raw `<img>` everywhere | No image-optimization server needed (favorable) |
| No `output: 'standalone'` | `next.config.ts` | Must add it for lean EC2/Docker deploy |

### 1.3 Environment variables (names only — no secrets committed)
| Var | Type | Default | Used at |
|---|---|---|---|
| `OLLAMA_BASE_URL` | config | `http://localhost:11434` | `lib/ollama.ts:5` — **must point at a reachable cloud endpoint in prod** |
| `OLLAMA_MODEL` | config | `kimi` | `lib/ollama.ts:6` |
| `OLLAMA_API_KEY` | **secret** | `''` | `lib/ollama.ts:7,171-173` — only for cloud/authed Ollama |
| `REVISION_PLUS_DB` | config | `.revision-plus/history.db` | `lib/db.ts:11` — **must point at a persistent path in prod** |

`.env.example` is committed and contains **no secrets** (verified). `.env*` and `.revision-plus/` are gitignored.

### 1.4 Things already done well (keep these)
- `OllamaApiError` classification (billing/auth/not_found/rate_limit/server/network) — `lib/ollama.ts:12-21`
- `sanitizeErrorDetail` strips `Bearer`/`Authorization` from error strings — `app/api/generate-quiz/route.ts:20-27`
- `validateSession` + `CAPS` schema validation against hostile model output — `lib/ollama.ts:263-279,292-451`
- Two-tier store pattern (in-memory fast path + SQLite durable) — `app/api/session/route.ts:13-24`

---

## 2. AWS Free Tier hosting decision

### 2.1 Options evaluated
| Option | Free tier (2026) | Fits Next SSR? | Native `better-sqlite3`? | Persistent SQLite? | 25 MB body? | 120s req? | Verdict |
|---|---|---|---|---|---|---|---|
| **1. Amplify Hosting** | 5GB / 300 build-min / 15GB egress — 12 mo only | ✅ managed SSR | ⚠️ may need build hooks | ❌ ephemeral Lambda fs (EFS not exposed for SSR) | ⚠️ SSR fn limits | ⚠️ cold-start risk | ❌ data loss |
| **2. S3+CloudFront+Lambda** | S3 5GB / CF 1TB egress (always free) / Lambda 1M req | ❌ static export only — app is fully dynamic | ⚠️ native-dep layer | ❌ ephemeral | ❌ **API GW 10 MB cap** | ✅ 15 min | ❌ major rewrite |
| **3. App Runner** | limited compute-hours credit, first 6 mo | ✅ container | ✅ build in Dockerfile | ❌ container fs ephemeral (needs EFS) | ✅ | ✅ up to 120s+ | ⚠️ needs EFS |
| **4. EC2 `t2/t3.micro`** ⭐ | **750 hrs/mo × 12 mo** + 30GB EBS | ✅ `next start` behind nginx | ✅ compile on AMI | ✅ **EBS persists** | ✅ no cap | ✅ no cap | ✅ **recommended** |
| **5. Lightsail** | $3.50/mo (not free, but cheap) | ✅ VPS | ✅ | ✅ persistent disk | ✅ | ✅ | ✅ fallback |

### 2.2 Recommendation
> **Primary: EC2 `t3.micro` (Free Tier, 12 months)** running the Next.js **standalone** build behind nginx + PM2, SQLite on the 30 GB free EBS volume. This is the **only** option that satisfies all four constraints (native module, persistent FS, 25 MB body, 120s request) while staying genuinely free for 12 months.
>
> **Fallback: Lightsail $3.50/mo** — same operational model (long-lived VPS, persistent disk), predictable cost after Free Tier expires. Migrate here at month 11, or if you want to skip the 12-month cliff entirely.
>
> **Critical caveat:** Ollama **cannot** run on a `t3.micro` (1 GB RAM, no GPU). `OLLAMA_BASE_URL` **must** point to a separate endpoint — Ollama Cloud (paid) or a GPU box elsewhere. Budget for this separately; it is **not** covered by AWS Free Tier.

### 2.3 Why not serverless (Lambda/Amplify)?
Three independent blockers — any one of them would require a re-architecture:
1. **Ephemeral filesystem** → SQLite history silently lost on cold start (`lib/db.ts` happily writes to `/tmp`, which is wiped).
2. **25 MB body > 10 MB API Gateway cap** → uploads fail before your code runs.
3. **120s request > 29s API GW REST limit** → Ollama call truncated (Function URL/HTTP API would work, but blockers 1 & 2 remain).

Only a long-lived host (EC2/Lightsail) lets you **deploy the app essentially unchanged**.

---

## 3. GitHub Actions CI/CD design

### 3.1 Workflow structure
```
.github/
  workflows/
    ci.yml              # lint + typecheck + build — on PR + push to main
    deploy.yml          # reusable (workflow_call) — build artifact & deploy to EC2
    deploy-prod.yml     # calls deploy.yml with environment: production
```

### 3.2 Triggers & gating
- **`push` to `main`** → CI + deploy to **production**.
- **`pull_request` to `main`** → CI only (lint + typecheck + build). No deploy.
- **`workflow_dispatch`** → manual redeploy/rollback.
- **No test job yet** — the repo has no tests. Don't fake one. Add a `test` job once `vitest` exists (see §7.7).

### 3.3 CI workflow (`ci.yml`)
```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'        # better-sqlite3@13 needs ≥22; Next 16 needs ≥20.9
          cache: 'npm'
      - run: npm ci
      - run: npm run lint
      - run: npx tsc --noEmit
      - uses: actions/cache@v4
        with:
          path: .next/cache
          key: next-${{ runner.os }}-${{ hashFiles('package-lock.json') }}-${{ hashFiles('app/**','components/**','lib/**','next.config.ts') }}
          restore-keys: next-${{ runner.os }}-${{ hashFiles('package-lock.json') }}-
      - run: npm run build
```
> Note: `npm run build` does not execute route handlers, so `process.env.OLLAMA_*` is not read at build time — CI needs no secrets.

### 3.4 CD via OIDC (no static AWS keys)
1. Create an **IAM OIDC identity provider** in AWS:
   - Provider URL: `https://token.actions.githubusercontent.com`
   - Audience: `sts.amazonaws.com`
2. Create an IAM role `github-actions-deploy-revision-plus` with this trust policy (scoped to the repo **and branch**):
```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Federated": "arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com" },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
      "StringLike":   { "token.actions.githubusercontent.com:sub": "repo:cychiper/revision-plus:ref:refs/heads/main" }
    }
  }]
}
```
3. Attach a **least-privilege** policy to the role:
   - `ssm:GetParameter` / `ssm:GetParameters` on `/revision-plus/prod/*`
   - `ec2-instance-connect:SendSSHPublicKey` + `ec2:DescribeInstances` (for SSH deploy via EC2 Instance Connect)
   - **No** broad `s3:*`, **no** IAM write, **no** `AdministratorAccess`.
4. In the workflow:
```yaml
permissions:
  id-token: write      # required for OIDC
  contents: read
jobs:
  deploy:
    environment: production        # protection rules + env secrets (EC2_HOST, EC2_SSH_KEY)
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '22', cache: 'npm' }
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::<ACCOUNT_ID>:role/github-actions-deploy-revision-plus
          aws-region: ap-southeast-1
      - run: npm ci
      - run: npm run build         # produces .next/standalone + .next/static once 'standalone' enabled
      - name: Deploy to EC2
        # rsync .next/standalone + .next/static + public/ to the instance,
        # npm ci --omit=dev on the host (or pre-bundle node_modules),
        # then `pm2 reload revision-plus`.
```

### 3.5 Environment protection
- Create a `production` environment in **repo Settings → Environments** requiring manual approval (or restricted to `main` branch).
- Attach **environment secrets**: `EC2_HOST`, `EC2_SSH_KEY`, `AWS_ROLE_ARN`, `AWS_REGION`.
- Use `::add-mask::` on any SSM-fetched secret in logs.

---

## 4. AWS infrastructure components (Free-Tier mindful)

| Component | Required? | Free-tier note |
|---|---|---|
| **IAM OIDC role for GitHub Actions** | ✅ | Free |
| **EC2 `t3.micro`** | ✅ primary | 750 hrs/mo × 12 mo — one always-on instance fits |
| **EBS gp3 volume (30 GB)** | ✅ primary | 30 GB free for 12 mo — holds OS + SQLite DB |
| **VPC + Security Group** | ✅ | Free — 22 (SSH, restricted) + 443 (from CloudFront IPs or anywhere) |
| **Nginx (on EC2)** | ✅ | Free — reverse proxy to `127.0.0.1:3000` |
| **PM2 (on EC2)** | ✅ | Free — process manager + `pm2 startup`/`save` for boot persistence |
| **ACM TLS cert** | ✅ if domain | Free |
| **CloudFront distribution** | ⚠️ recommended | **Always-free**: 1 TB egress/mo + 10M req/mo. Terminates TLS, caches `/_next/static` + `public/`, DDoS shield |
| **S3 (static assets)** | ⚠️ only with CloudFront | 5 GB + 20K PUT/20K GET/mo for 12 mo |
| **Route 53 hosted zone** | ⚠️ only if custom domain | **NOT free** — $0.50/mo per zone. Skip initially; use `*.cloudfront.net` |
| **Secrets manager** | ✅ | **Use SSM Parameter Store (Standard tier) — free** for unlimited standard params. **Avoid Secrets Manager** ($0.40/secret/mo). Store `OLLAMA_API_KEY`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL` as SecureString under `/revision-plus/prod/*` |
| **CloudWatch Logs** | ✅ | Free: 5 GB/mo ingest (always free). Set retention 7 days |
| **AWS Budgets** | ✅ | Free — alert at $1 and $5 to catch Free Tier breaches |
| **EC2 Instance Connect Endpoint** | ✅ optional | Free — SSH without exposing port 22 to the internet |

---

## 5. Migrating the dev workflow to GitHub agents

The current dev-team model is an **Orchestrator** that routes work to specialized subagents:

| Current role | Mode | Closest GitHub equivalent |
|---|---|---|
| Orchestrator (this) | routes, doesn't write code | **Copilot cloud agent** (auto) + **Copilot SDK Fleet mode** (programmatic) |
| `scout` | read-only research/planning | **Custom agent** `.github/agents/scout.agent.md` (tools: read/search/grep/glob) |
| `frontend-implementor` | writes React/Vite/TS | **Custom agent** `frontend-implementor.agent.md` (tools: read/edit/bash) + `npm run build` hook |
| `backend-implementor` | writes FastAPI/Python | **Custom agent** `backend-implementor.agent.md` (tools: read/edit/bash) + `pytest` hook (this repo is Next-only, so this becomes a "server-implementor" for `app/api/*` + `lib/*`) |
| `jester` | adversarial QA, scores /100 | **Copilot code review** (automatic PR review) + a **custom `qa.agent.md`** for deeper scoring runs + an **agentic workflow** for CI-failure investigation |
| `ux-specialist` | usability/a11y | **Custom agent** `ux-specialist.agent.md` (read-only) |
| `devops-specialist` | Docker/CI/deploy | **Custom agent** `devops-specialist.agent.md` (read-only) + agentic workflow for deploy verification |
| `database-specialist` | schema/query validation | **Custom agent** `database-specialist.agent.md` (read-only) |

### 5.1 Three GitHub agent surfaces (pick by entrypoint)

GitHub's 2026 agent stack has three layers; you can use all three together:

| Surface | What it is | When to use | How it's defined |
|---|---|---|---|
| **Custom agents** | Named agent profiles with a system prompt + scoped tools + optional MCP servers | Pick a specialist for a specific task on GitHub.com, in your IDE, or from the CLI | `.github/agents/<name>.agent.md` (YAML frontmatter + markdown prompt ≤30K chars) |
| **Copilot cloud agent** | Async "assign an issue/PR comment → agent researches, plans, codes, opens a PR" | Hand off a whole issue to an agent; review the PR when ready | Triggered from an issue, PR comment, or `gh copilot` — uses your custom agents if selected |
| **Agentic Workflows** | Markdown-defined automations compiled to `.lock.yml` GitHub Actions | Event/schedule-driven: triage issues, investigate CI failures, daily status | `.github/aw/<name>.md` with YAML frontmatter (`on:`, `permissions:`, `safe-outputs:`) + markdown instructions |

For programmatic parallel orchestration (the exact Orchestrator loop), the **Copilot SDK** exposes **Fleet mode** — the runtime's built-in pattern for dispatching multiple sub-agents in parallel via the `task` tool, coordinated through SQL todos as shared state.

### 5.2 Recommended agent setup for this repo

Create these **custom agent** files in `.github/agents/` (frontmatter + prompt). Each mirrors the current subagent's role, tools, and guardrails:

```text
.github/agents/
  scout.agent.md              # read-only: read, search, grep, glob  → research + plan
  frontend-implementor.agent.md  # read, edit, bash  → React/Vite/TS; verifies with npm run build
  server-implementor.agent.md    # read, edit, bash  → app/api/* + lib/* (this repo has no separate backend)
  qa.agent.md                   # read-only, bash  → adversarial review + weighted /100 score
  ux-specialist.agent.md         # read-only        → usability, a11y, design
  devops-specialist.agent.md     # read-only        → Docker/CI/deploy readiness
  database-specialist.agent.md   # read-only        → SQLite schema/query validation
  orchestrator.agent.md          # read-only + task  → routes to the above, synthesizes reports
```

Each file is `<name>.agent.md` with YAML frontmatter (`name`, `description`, `tools`, optional `model`) and a markdown prompt. Example (`scout.agent.md`):

```markdown
---
name: scout
description: Read-only architecture & research agent. Maps the codebase, dependencies, and upstream libs; produces implementation/review plans. Use before any code is written or changed.
tools: ["read", "search", "grep", "glob"]
---
You are the scout. Map the codebase at the repo root — structure, stack, entry points,
dependencies, existing tests, known risks. Read `AGENTS.md` and the relevant guides in
`node_modules/next/dist/docs/` before writing any plan (this is a modified Next.js 16).
Return a structured implementation/review plan with file:line references.
Do NOT write or edit code. Read-only.
```

### 5.3 Agentic Workflows to add (`.github/aw/`)

```text
.github/aw/
  triage-issues.md        # on: issues (opened)        → label + summarize new issues
  investigate-ci.md       # on: workflow_run (failed)  → analyze the failing CI run, post a comment with root cause + suggested fix
  daily-status.md        # on: daily                  → create an issue summarizing merged PRs, closed issues, open questions
```

Each compiles to a hardened `.lock.yml` Actions workflow. Guardrails: read-only by default; write only via declared `safe-outputs`; secrets stay outside the agent runtime; threat-detection scans proposed outputs.

### 5.4 Replacing the scoring loop

The current Orchestrator runs: evaluate (jester + specialists) → fix (implementors) → record score → repeat up to 4× or until ≥85/100.

GitHub-native equivalent:
1. **Copilot code review** on every PR → automatic, lightweight (catches bugs, suggests fixes).
2. **`qa.agent.md`** invoked via cloud agent on a branch → deeper adversarial pass, posts a scored review comment with the same /100 rubric.
3. **`investigate-ci.md` agentic workflow** → if CI fails, the agent auto-comments with root cause.
4. For the full multi-iteration loop, use the **Copilot SDK** with **Fleet mode**: parent session decomposes work into todos, dispatches read-only evaluators (scout/jester/ux/devops/db) in parallel, collects results, then dispatches implementors to fix, re-evaluates, stops at ≥85 or 4 iterations. This is the closest 1:1 match to the current Orchestrator.

### 5.5 What you keep vs what changes

| Today (opencode subagents) | On GitHub |
|---|---|
| `AGENTS.md` (Next.js rules) | **Keep** — custom agents and Copilot both read it. Add a repo-level custom-instructions file (`.github/copilot-instructions.md`) that imports the same rules so cloud agent + IDE both honor them. |
| Orchestrator prompt (this system) | Becomes `orchestrator.agent.md` + Fleet-mode session config in the SDK. |
| Subagent `task` dispatch | Fleet mode `session.rpc.fleet.start({ prompt })` (SDK) or natural delegation via custom-agent `description` matching (cloud agent). |
| `todowrite` for iteration tracking | Fleet mode's SQL `todos`/`todo_deps` tables (shared coordination state). |
| Parallel read-only evaluators | Fleet mode parallel workers (read-only `tools` per agent). |
| Verification (`npm run build` / `pytest`) | **Hooks** — `postToolUse` or repo custom-instruction "always run `npm run build` before finishing." Add a `hooks` step to the deploy agent that fails the session if build fails. |

---

## 6. Step-by-step migration plan (7 phases)

### Phase 0 — Repo prep (the only app code change)
**Goal:** make the app deployable to a long-lived host with a lean footprint.
- [ ] **0.1** Add `output: 'standalone'` to `next.config.ts` (keep `allowedDevOrigins`). Produces minimal `.next/standalone/` server + `.next/static`. Reversible. (Refs `next.config.ts:3-12`, Next deploy doc `node_modules/next/dist/docs/01-app/01-getting-started/17-deploying.md:52`)
- [ ] **0.2** Add a multi-stage `Dockerfile` (builder: `node:22-bookworm` runs `npm ci && npm run build`; runner: non-root user + `HEALTHCHECK`, `EXPOSE 3000`, `CMD ["node","server.js"]`). Add `.dockerignore` (`node_modules`, `.next`, `.revision-plus`, `.env*`, `.git`). Even if you deploy via rsync to EC2 (not Docker), this gives reproducible native-module builds.
- [ ] **0.3** Verify `better-sqlite3` loads in the image: `docker build -t revision-plus . && docker run --rm revision-plus node -e "require('better-sqlite3')"`. If it falls back to `node-gyp`, add `python3 make g++` to the builder stage.
- [ ] **0.4** (Optional, recommended) Add `vitest` + a smoke test for the pure functions in `lib/advice.ts` and `lib/ollama.ts`'s `extractJson`/`validateSession`. Add `"test": "vitest run"` to `package.json`. This unblocks a `test` job in CI. Ref: `node_modules/next/dist/docs/01-app/02-guides/testing/vitest.md`.

### Phase 1 — AWS account baseline
**Goal:** secure identity + secrets + budget guardrails.
- [ ] **1.1** Create/confirm AWS account. Enable MFA on root; create an IAM admin user for daily use (not root).
- [ ] **1.2** Pick a region. HK audience is primary → `ap-southeast-1` (Singapore) is nearest **Free-Tier-eligible** region. Note: `ap-east-1` (Hong Kong) is **not** Free-Tier-eligible.
- [ ] **1.3** Create the **IAM OIDC identity provider** for GitHub Actions (§3.4).
- [ ] **1.4** Create the `github-actions-deploy-revision-plus` IAM role with the scoped trust policy + least-privilege SSM/EC2 permissions (§3.4).
- [ ] **1.5** Create **SSM Parameter Store** SecureString parameters:
  - `/revision-plus/prod/OLLAMA_BASE_URL` (point at your cloud Ollama endpoint — NOT localhost)
  - `/revision-plus/prod/OLLAMA_MODEL` (e.g. `kimi`)
  - `/revision-plus/prod/OLLAMA_API_KEY` (secret)
  - `/revision-plus/prod/REVISION_PLUS_DB` (absolute path on EBS, e.g. `/data/revision-plus/history.db`)
- [ ] **1.6** Create two **AWS Budgets** alerts ($1 and $5 monthly) → email.
- [ ] **1.7** Provision the **external Ollama endpoint** (Ollama Cloud or a GPU host). Confirm `OLLAMA_BASE_URL` + `OLLAMA_API_KEY` + model tag work with a curl request. **This is the one hard external dependency AWS Free Tier does not cover.**

### Phase 2 — Compute + storage
**Goal:** a running, secured EC2 host with persistent disk.
- [ ] **2.1** Launch **`t3.micro`** in `ap-southeast-1`, Amazon Linux 2023 or Ubuntu 24.04, **30 GB gp3 EBS**. Save the key pair.
- [ ] **2.2** Security group: 22 from EC2 Instance Connect only (or your IP); 443 from CloudFront IP ranges (or 80/443 from anywhere if no CloudFront yet).
- [ ] **2.3** SSH in, install:
  - Node 22 LTS (via NodeSource or nvm)
  - build tools: `python3 make gcc-c++` (for `better-sqlite3` if installing on-host)
  - `nginx`, `pm2` (via `npm i -g pm2`)
- [ ] **2.4** Create `/data/revision-plus/` on EBS, `chown` to the non-root user. This is where `REVISION_PLUS_DB` will point.
- [ ] **2.5** (Optional, recommended) Create an **EC2 Instance Connect Endpoint** so you can SSH from the console/VPC without exposing port 22.

### Phase 3 — First app deploy (manual)
**Goal:** prove the app runs on the host before automating.
- [ ] **3.1** On your machine: `npm ci && npm run build` (produces `.next/standalone`, `.next/static`, `public/`).
- [ ] **3.2** `rsync` `.next/standalone/` + `.next/static/` + `public/` to `/opt/revision-plus/` on the EC2.
- [ ] **3.3** On the host: `cd /opt/revision-plus && npm ci --omit=dev` (or pre-bundle `node_modules` in the standalone output).
- [ ] **3.4** Set runtime env (via a systemd EnvironmentFile or PM2 ecosystem file), pulling from SSM:
  ```bash
  aws ssm get-parameter --name /revision-plus/prod/OLLAMA_BASE_URL --with-decryption --query Parameter.Value --output text
  # …repeat for each var; write to /opt/revision-plus/.env.production (chmod 600, owned by app user)
  ```
- [ ] **3.5** Start: `pm2 start "node server.js" --name revision-plus --cwd /opt/revision-plus && pm2 startup && pm2 save`.
- [ ] **3.6** Configure nginx as reverse proxy to `127.0.0.1:3000` with gzip + caching for `/_next/static`.
- [ ] **3.7** Smoke test: `curl http://localhost:3000` (home), then upload a real worksheet photo and confirm a quiz is generated (validates the Ollama endpoint + 25 MB body + 120s timeout all work end-to-end).

### Phase 4 — CI/CD wiring
**Goal:** push to `main` → auto-deploy.
- [ ] **4.1** Add `.github/workflows/ci.yml` (§3.3).
- [ ] **4.2** Add `.github/workflows/deploy.yml` (reusable `workflow_call`) + `deploy-prod.yml` (calls it with `environment: production`).
- [ ] **4.3** In repo Settings → Environments, create `production` with required reviewers; add environment secrets `EC2_HOST`, `EC2_SSH_KEY`, `AWS_ROLE_ARN`, `AWS_REGION`.
- [ ] **4.4** First automated deploy: push a trivial change to `main`, watch the workflow assume the OIDC role, build, rsync, `pm2 reload`. Confirm the app still serves.

### Phase 5 — Edge + TLS + observability
**Goal:** production-grade front door + monitoring.
- [ ] **5.1** Add a **CloudFront** distribution in front of nginx: origin = EC2 public IP/ALB, cache `/_next/static` + `public/`, terminate TLS with an ACM cert (free). Use the `*.cloudfront.net` domain for now (skip Route 53 to stay free).
- [ ] **5.2** Lock the EC2 security group: 443 from CloudFront managed prefix list only.
- [ ] **5.3** Ship PM2 + nginx logs to **CloudWatch Logs** with 7-day retention (stay within 5 GB/mo ingest).
- [ ] **5.4** Add a `/api/health` route (or reuse an existing one) for uptime checks; wire to UptimeRobot (free) or a CloudWatch synthetics canary (free tier: 5 runs/mo of 1-minute canaries — limited).

### Phase 6 — GitHub agents migration
**Goal:** replace the local Orchestrator/subagent workflow with GitHub-native agents.
- [ ] **6.1** Create `.github/agents/*.agent.md` for each role (§5.2): `scout`, `frontend-implementor`, `server-implementor`, `qa`, `ux-specialist`, `devops-specialist`, `database-specialist`, `orchestrator`. Commit to `main`.
- [ ] **6.2** Add `.github/copilot-instructions.md` that imports the Next.js rules from `AGENTS.md` (so cloud agent + IDE both honor the "this is NOT the Next.js you know" guidance). Example content:
  ```markdown
  # Custom instructions for this repo
  Read and follow `AGENTS.md` at the repo root before touching Next.js APIs.
  This repo runs a modified Next.js 16 — consult `node_modules/next/dist/docs/` for breaking changes.
  Always run `npm run lint`, `npx tsc --noEmit`, and `npm run build` before declaring a task done.
  Never commit `.env*` or `.revision-plus/`.
  ```
- [ ] **6.3** Create `.github/aw/*.md` agentic workflows (§5.3): `triage-issues.md`, `investigate-ci.md`, `daily-status.md`. Compile each to `.lock.yml` (per the GitHub Agentic Workflows docs) and commit both the `.md` and `.lock.yml`.
- [ ] **6.4** Enable **Copilot code review** for the repo (Settings → Copilot → Code review → automatic on PRs).
- [ ] **6.5** (Optional, for the full scoring loop) Stand up a small **Copilot SDK** script (TypeScript) that uses **Fleet mode** to run the evaluate→fix→score loop on a branch, stopping at ≥85/100 or 4 iterations. Wire it as an agentic workflow (`on: workflow_dispatch`) so you can trigger the full dev-team loop from a PR comment. Reference: `docs.github.com/copilot/how-tos/copilot-sdk/features/fleet-mode`.

### Phase 7 — Post Free-Tier
**Goal:** avoid the 12-month cliff.
- [ ] **7.1** At month 10, evaluate: migrate EC2 → **Lightsail $3.50/mo** (same operational model) or convert to a paid `t3.small`. Budget alerts from Phase 1.6 will flag the cliff.
- [ ] **7.2** If the SQLite DB grows large or you want serverless, revisit Phase 0 with a DB migration: SQLite → **Aurora Serverless v2 PostgreSQL** (free-tier limited) or **DynamoDB** (always-free: 25 GB + 200M req/mo). This is a separate, larger engagement — only do it if the long-lived-host model stops fitting.

---

## 7. Risks, gotchas & mitigations

| # | Risk | Mitigation |
|---|---|---|
| 1 | **`better-sqlite3` native module** — building on macOS and deploying to Linux will fail without recompilation. | Build inside the Dockerfile (Phase 0.2) or `npm ci` on the EC2 host with build tools installed (Phase 2.3). Never `rsync node_modules` from macOS. |
| 2 | **SQLite on ephemeral fs = silent data loss** — Amplify SSR / App Runner / Lambda all wipe `/tmp` on cold start. | Deploy to EC2/Lightsail (persistent EBS) — this is the **primary reason** for the EC2 recommendation. |
| 3 | **Ollama can't run on `t3.micro`** — vision models need GPU + >1 GB RAM. | Point `OLLAMA_BASE_URL` at a separate endpoint (Ollama Cloud or GPU host). Budget separately; not Free-Tier-covered. |
| 4 | **25 MB body > 10 MB API GW cap** — would rule out any API-Gateway-fronted Lambda. | EC2/App Runner/Amplify-direct handle large bodies; we chose EC2. |
| 5 | **120s request > 29s API GW REST limit** — Ollama call truncated. | EC2 has no per-request cap. (Function URL/HTTP API would also work, but blocker #2 remains.) |
| 6 | **Free-Tier 12-month cliff** — EC2/t3.micro expires 12 mo after **account creation** (not first launch). | AWS Budgets alerts (Phase 1.6); Lightsail fallback (Phase 7.1). |
| 7 | **`next/font/google` needs network at build time** — offline CI would fail. | GitHub-hosted runners reach Google Fonts fine. If you ever move to a self-hosted runner in a restricted network, pre-fetch the font or swap to a self-hosted font. |
| 8 | **No tests → CI can't gate on regressions.** | Phase 0.4 adds `vitest` smoke tests for pure functions. Don't fake a test job before then. |
| 9 | **Secret exposure in CI logs.** | Use `::add-mask::` on SSM-fetched values. `OLLAMA_API_KEY` is the only true secret. `sanitizeErrorDetail` already redacts `Bearer` in app error strings — keep that discipline. |
| 10 | **`REVISION_PLUS_DB` path fragility** — default is relative to CWD. | Set it explicitly to an absolute path on EBS (`/data/revision-plus/history.db`). |
| 11 | **Cold starts on serverless** — `better-sqlite3` native load adds latency. | Non-issue on EC2 (long-lived). Would be a major issue on Lambda/Amplify. |
| 12 | **`next.config.ts` leaks dev hostnames** — `allowedDevOrigins` has Tailscale names + LAN IP. | Dev-only, harmless in prod. Strip or move to a dev-only config if you care. |
| 13 | **Agentic Workflows cost** — Actions minutes + AI Credits ($0.01/AIC, default cap 1000 AIC/run). | Set `max-ai-credits` in each workflow frontmatter; monitor with `gh aw logs` / `gh aw audit`. |
| 14 | **Custom agents are in public preview** (JetBrains/Eclipse/Xcode) — subject to change. | Pin to specific CLI/SDK versions; treat agent definitions as code under version control. |

---

## 8. Quick reference — files this plan will add/touch

| Path | Action | Phase |
|---|---|---|
| `next.config.ts` | **Edit** — add `output: 'standalone'` | 0.1 |
| `Dockerfile` | **New** — multi-stage, non-root, healthcheck | 0.2 |
| `.dockerignore` | **New** | 0.2 |
| `package.json` | **Edit** (optional) — add `test` script + `vitest` devDep | 0.4 |
| `lib/advice.test.ts`, `lib/ollama.test.ts` | **New** (optional) — smoke tests | 0.4 |
| `.github/workflows/ci.yml` | **New** | 4.1 |
| `.github/workflows/deploy.yml` | **New** — reusable | 4.2 |
| `.github/workflows/deploy-prod.yml` | **New** | 4.2 |
| `.github/copilot-instructions.md` | **New** — imports `AGENTS.md` rules | 6.2 |
| `.github/agents/scout.agent.md` | **New** | 6.1 |
| `.github/agents/frontend-implementor.agent.md` | **New** | 6.1 |
| `.github/agents/server-implementor.agent.md` | **New** | 6.1 |
| `.github/agents/qa.agent.md` | **New** | 6.1 |
| `.github/agents/ux-specialist.agent.md` | **New** | 6.1 |
| `.github/agents/devops-specialist.agent.md` | **New** | 6.1 |
| `.github/agents/database-specialist.agent.md` | **New** | 6.1 |
| `.github/agents/orchestrator.agent.md` | **New** | 6.1 |
| `.github/aw/triage-issues.md` + `.lock.yml` | **New** | 6.3 |
| `.github/aw/investigate-ci.md` + `.lock.yml` | **New** | 6.3 |
| `.github/aw/daily-status.md` + `.lock.yml` | **New** | 6.3 |

**AWS-side (out of repo, documented here for reference):** IAM OIDC provider + role, SSM parameters `/revision-plus/prod/*`, EC2 `t3.micro` + 30GB EBS + security group, nginx + PM2 + Node 22, CloudFront distribution + ACM cert, CloudWatch log groups, AWS Budgets.

---

## 9. Recommended next steps for you (the user)

1. **Review this plan** on the `dev-team/aws-cicd-plan` branch, then commit it (you can squash the branch or cherry-pick just `docs/AWS-MIGRATION-AND-CICD-PLAN.md`).
2. **Decide the Ollama endpoint** (Phase 1.7) — this is the one external cost and the one hard dependency. Pick Ollama Cloud vs a self-hosted GPU box before anything else.
3. **Approve the only app code change** (Phase 0.1, `output: 'standalone'`) — it's reversible and low-risk; ask the dev-team to implement it as a separate small PR.
4. **Decide region** (`ap-southeast-1` recommended for HK audience + Free Tier). `ap-east-1` is HK but **not** Free-Tier-eligible.
5. **Sequence the work:** Phase 0 → 1 → 2 → 3 (manual deploy proves it works) → 4 (automate) → 5 (harden) → 6 (agents). Don't skip Phase 3 — a manual deploy first de-risks everything.
6. **For the GitHub agents migration (Phase 6):** start with custom agents (`.github/agents/*.agent.md`) + Copilot code review — those are the highest-value, lowest-effort pieces. Add agentic workflows and the Fleet-mode scoring loop only if you want the full hands-off orchestrator behavior.

---

*End of plan.*
