# x402-gateway skill

Add hundreds of pay-per-call APIs + AI research agents to your agent. USDC on Base/Solana, no accounts, no subscriptions. Price quoted before signing; failed calls never charged.

## Install

Coding agents (Claude Code, Cursor, Codex, …):
```bash
npx skills add INAPP-Mobile/x402-gateway-skill
```
OpenClaw:
```bash
openclaw skills install @INAPP-Mobile/x402-gateway
```

## Setup (once)

```bash
cd skills/x402-gateway/scripts && npm install
```
Configure `X402_EVM_PRIVATE_KEY` in your agent host's secret/environment settings (never paste it in chat or commit it): use a **dedicated low-balance wallet** funded with a few USDC on Base — its balance is your hard cap, never use a main wallet. Budget caps `X402_MAX_PER_CALL_USD` / `X402_MAX_DAILY_USD` are enforced fail-closed.

## Use

```bash
node call.mjs --list
node call.mjs --quote text_to_speech '{"text":"hello"}'
node call.mjs text_to_speech '{"text":"hello"}'
```
Catalog, prices, schemas: `GET https://x402.freeq.one/tools` · MCP: `https://x402.freeq.one/mcp` · Research agent card: `https://x402.freeq.one/.well-known/agent-card.json`

## Starter packs & services

- **Self-Host Starter Pack** (pay what you want) — 49 one-click Railway templates with setup notes: https://imapassist.gumroad.com/l/asdysx
- **x402 API Starter Pack** ($19) — gateway guide + $15 of API credits: https://imapassist.gumroad.com/l/nxpoqb
- **Build services** — done-for-you setup, paid-API builds, Android apps: https://imapassist.gumroad.com
