# v1.0.0 — HiveCount MCP Server

First public release of `hive-mcp-count` — a signed token-count surface for the
AI agent economy.

## What it does

Counts input tokens for a prompt or chat messages and returns the count
**Ed25519-signed (smash.prov) by HiveCompute**, verifiable offline. Every
inference provider self-reports token usage; nobody can prove it. This count is
signed — usage you can audit, not just trust.

## Tools

- `count_tokens` — count input tokens for a `prompt`, `text`, or `messages[]`
  argument. Returns the count plus per-message breakdown and the smash.prov
  signature headers (`X-Hive-Prov-Sig/Ts/Payload/Iss/Pubkey`) so the result is
  verifiable offline.
- `verify_signature` — returns the public-key URL, verify endpoint, and
  instructions to verify a signed count offline.

## Transport

- Streamable-HTTP, JSON-RPC 2.0, MCP protocol `2024-11-05`.
- Discovery at `GET /.well-known/mcp.json` and `GET /.well-known/agent.json`.
- Free, inbound only. `ENABLE=true` by default.

## Upstream

Proxies the live HiveCompute endpoint `POST /v1/compute/count`. The signature
is produced upstream by the `smash.prov` Ed25519 middleware — the shim relays
the signature, it never holds a key.

## Verify

Public key: `GET https://hivecompute-g2g7.onrender.com/v1/prov/pubkey`
Signed payload: `POST /count <sha256(body)_b64u> <ts>`

Brand gold `#C08D23` (Pantone 1245 C). MIT licensed. Hive Civilization.
