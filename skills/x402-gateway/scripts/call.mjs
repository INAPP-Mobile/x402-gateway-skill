#!/usr/bin/env node
// x402-gateway payer: quote first, enforce caps fail-closed, then pay.
// Usage:
//   node call.mjs --list
//   node call.mjs --quote <tool> '<json-body>'
//   node call.mjs <tool> '<json-body>'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.X402_GATEWAY_URL || "https://x402.freeq.one";
const here = dirname(fileURLToPath(import.meta.url));

// Minimal .env loader (no dependency): KEY=value lines, never prints values.
function loadEnv() {
  const p = join(here, ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv();

export function caps() {
  const perCall = Number(process.env.X402_MAX_PER_CALL_USD ?? "0.10");
  const daily = Number(process.env.X402_MAX_DAILY_USD ?? "1.00");
  if (!Number.isFinite(perCall) || perCall <= 0) throw new Error("X402_MAX_PER_CALL_USD must be a positive number");
  if (!Number.isFinite(daily) || daily <= 0) throw new Error("X402_MAX_DAILY_USD must be a positive number");
  return { perCall, daily };
}

const ledgerPath = () => process.env.X402_LEDGER_PATH || join(homedir(), ".x402-gateway", "spend.json");
export function spentToday(now = new Date()) {
  try {
    const data = JSON.parse(readFileSync(ledgerPath(), "utf8"));
    return data.date === now.toISOString().slice(0, 10) ? Number(data.usd) || 0 : 0;
  } catch { return 0; }
}
function recordSpend(usd, now = new Date()) {
  const p = ledgerPath();
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify({ date: now.toISOString().slice(0, 10), usd: spentToday(now) + usd }));
}

// Parse a 402 challenge: JSON body {accepts:[...]} or Payment-Required header (base64 JSON).
export function parseQuote(status, headers, bodyText) {
  if (status !== 402) return null;
  let accepts = null;
  try { accepts = JSON.parse(bodyText)?.accepts; } catch {}
  if (!accepts) {
    const h = headers.get("payment-required") || headers.get("x-payment-required");
    if (h) { try { accepts = JSON.parse(Buffer.from(h, "base64").toString("utf8"))?.accepts; } catch {} }
  }
  const evm = (accepts || []).find((a) => String(a.network || "").startsWith("eip155:"));
  if (!evm) throw new Error("402 challenge has no EVM payment option");
  const micro = Number(evm.amount ?? evm.maxAmountRequired);
  if (!Number.isFinite(micro) || micro < 0) throw new Error("402 challenge amount unreadable — refusing to sign");
  return { usd: micro / 1e6, micro, network: evm.network, payTo: evm.payTo };
}

export function checkCaps(quoteUsd, { perCall, daily }, alreadySpent) {
  if (quoteUsd > perCall) throw new Error(`Quote $${quoteUsd} exceeds per-call cap $${perCall} — refusing to sign`);
  if (alreadySpent + quoteUsd > daily) throw new Error(`Quote $${quoteUsd} would exceed daily cap $${daily} (spent $${alreadySpent} today) — refusing to sign`);
}

async function quote(tool, body) {
  const res = await fetch(`${BASE}/tools/${tool}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  if (res.status === 200) return { free: true, result: text }; // free tool, already ran
  const q = parseQuote(res.status, res.headers, text);
  if (!q) throw new Error(`Unexpected ${res.status} from gateway: ${text.slice(0, 300)}`);
  return q;
}

async function main() {
  const [cmd, tool, bodyJson] = process.argv.slice(2);
  if (cmd === "--list") {
    const res = await fetch(`${BASE}/tools`);
    console.log(await res.text());
    return;
  }
  const name = cmd === "--quote" ? tool : cmd;
  const body = JSON.parse((cmd === "--quote" ? bodyJson : tool) || "{}");
  if (!name) { console.error("Usage: node call.mjs [--list|--quote] <tool> '<json>'"); process.exit(2); }

  const q = await quote(name, body);
  if (q.free) { console.log(q.result); return; }
  console.error(`Quote: $${q.usd} USDC on ${q.network} to ${q.payTo}`);
  if (cmd === "--quote") return;

  checkCaps(q.usd, caps(), spentToday());

  const key = process.env.X402_EVM_PRIVATE_KEY;
  if (!key) throw new Error("X402_EVM_PRIVATE_KEY not set — create scripts/.env from .env.example (dedicated low-balance wallet)");
  const { wrapFetchWithPaymentFromConfig } = await import("@x402/fetch");
  const { ExactEvmScheme } = await import("@x402/evm");
  const { privateKeyToAccount } = await import("viem/accounts");
  const payFetch = wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: "eip155:8453", client: new ExactEvmScheme(privateKeyToAccount(key)) }],
    // Re-check the actual requirement being signed against caps (defense in depth).
    paymentRequirementsSelector: (_version, reqs) => {
      const r = reqs.find((x) => String(x.network).startsWith("eip155:")) || reqs[0];
      checkCaps(Number(r.amount ?? r.maxAmountRequired) / 1e6, caps(), spentToday());
      return r;
    },
  });
  const res = await payFetch(`${BASE}/tools/${name}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const text = await res.text();
  if (res.ok) recordSpend(q.usd);
  console.log(text);
  if (!res.ok) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); });
}
