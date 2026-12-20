# Aztex

Report-focused TeXlyre fork, AGPL-3.0-or-later. Upstream notices and LICENSE remain intact.

The production entry is `src/components/lab/CloudEntry.tsx`; the default backend is `cloud/src/peer/index.ts`. Reports, assets and Yjs recovery checkpoints travel directly between the browser and the user's private GitHub repository. Yjs editing uses authenticated WebRTC peer connections, with Cloudflare only handling OAuth, signaling, permission checks and push notifications. There is no report or user database in the default deployment.

Read [architecture and ownership](docs/VOCALDIVE_ARCHITECTURE.md) for flows, limits, privacy and test scope. Earlier centralized backend files remain for reference and regression testing; they are not the deployment entry.

## Build

Node 24.13.1+, Corepack/pnpm. `pnpm install --frozen-lockfile`, then `node scripts/build-vocaldive.mjs`. Build output is `dist/`, base `/AzTex/`, with `source.zip` containing corresponding modified source. Do not deploy with `VITE_LAB_OFFLINE=1`. The synthetic GitHub override is accepted only in Vite development mode and is eliminated from production builds.

## Development tests

`pnpm exec jest tests/services/PeerRepository.test.ts --runInBand` checks direct Git backup and review behavior. `cloud/` has pinned npm dependencies and Worker integration tests. `scripts/peer-browser-fixture.mjs` runs synthetic loopback-only data for different-origin browser QA; install `cloud/` dev dependencies first. Never use its fake authentication for deployment.

## Template and AI

The superconductivity report template uses placeholder authors/group/date. The original red-covered cover photo is retained and image metadata removed; two identifying group-label photos are replaced. Fonts include their licenses. The original user report is not changed.

The optional `local-ai/` helper uses the official Codex CLI with the user's ChatGPT login, requires a temporary pairing token, and returns proposals for review. It rejects API-key accounts. Other personal-provider paths and device limits are documented in local-ai/README.md and docs/PROGRESS.md.
