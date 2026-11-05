# hive-mcp-count

[![srotzin/hive-mcp-count MCP server](https://glama.ai/mcp/servers/srotzin/hive-mcp-count/badges/score.svg)](https://glama.ai/mcp/servers/srotzin/hive-mcp-count)

Signed, approximate token count. Counts input tokens for a prompt or chat
messages and returns the count **Ed25519-signed (smash.prov) by HiveCompute**,
verifiable offline. The count uses `hive-approx-v1`, an approximation
(characters / 3.8 per message, plus 4 per message). It is not model-specific and
it is not the provider's tokenization, so it will differ from provider-billed
tokens. The signed body carries `input_sha256`, a SHA-256 of the canonical input,
so a signed count is bound to the exact input it was computed over. Free,
inbound only. `ENABLE=true` by default.

Brand color: `#C08D23` (Pantone 1245 C, Hive Civilization gold).

## Surface

| Layer | Endpoint | Description |
|---|---|---|
| MCP | `POST /mcp` | JSON-RPC 2.0, Streamable-HTTP, protocol `2024-11-05`. |
| Discovery | `GET /.well-known/mcp.json` | Tool list and transport metadata. |
| Discovery | `GET /.well-known/agent.json` | A2A agent card. |
| Health | `GET /health` | Liveness and version. |
| Root | `GET /` | Service metadata as JSON. |

The shim proxies the live HiveCompute signed endpoint:

| Layer | Endpoint | Description |
|---|---|---|
| REST | `POST /v1/compute/count` | Signed token count. Accepts `prompt` \| `text` \| `messages[]` + optional `model`. |
| REST | `GET /v1/prov/pubkey` | Ed25519 public key for offline verification. |
| REST | `POST /v1/prov/verify` | Server-side signature verification. |

## Tools

| Name | Cost | Description |
|---|---|---|
| `count_tokens` | free | Count input tokens for a prompt or chat messages. Returns the count plus the smash.prov signature headers so the result is verifiable offline. Provide one of: `prompt`, `text`, or `messages[]`. |
| `verify_signature` | free | Returns the public-key URL, verify endpoint, and instructions to verify a signed count offline. |

## What "signed" means

Every `200` response from `/v1/compute/count` is signed by the HiveCompute
`smash.prov` middleware. The signature is **Ed25519** over the payload:

```
POST /count <sha256(body)_b64u> <ts>
```

returned in these response headers:

| Header | Meaning |
|---|---|
| `X-Hive-Prov-Sig` | Ed25519 signature (base64url). |
| `X-Hive-Prov-Ts` | Unix timestamp the payload was signed at. |
| `X-Hive-Prov-Payload` | The exact signed payload string. |
| `X-Hive-Prov-Iss` | Issuer identity. |
| `X-Hive-Prov-Pubkey` | Public-key URL: `GET /v1/prov/pubkey`. |

To verify offline: hash the raw response body with SHA-256 (base64url),
rebuild `POST /count <bodyhash_b64u> <ts>`, and verify against
`X-Hive-Prov-Sig` using the Ed25519 public key. `count_tokens` surfaces all of
these headers in its result so a caller can verify without a second request.

## Binding the count to the input

`input_sha256` is the SHA-256 (hex) of the RFC 8785 JCS bytes of

```
{"v":"hive.count-input/1","messages":[{"role":R,"content":C}, ...]}
```

`prompt` or `text` becomes one message `{"role":"user","content":...}`. `role`
defaults to `"user"`, and non-string content is `JSON.stringify(content ?? "")`.
Because the digest is inside the signed body, a count signed for one prompt does
not verify as a count for another. Recompute the digest from your own input and
compare it before relying on a count.

`count_tokens` returns `signed_body_b64u`, which holds the exact signed bytes. The
pretty-printed JSON around it is for reading only, so verify against
`signed_body_b64u`.

## Count response shape (hive.token-count/2)

```json
{
  "status": "ok",
  "object": "token_count",
  "format": "hive.token-count/2",
  "input_tokens": 42,
  "exact": false,
  "message_count": 2,
  "per_message": [
    { "index": 0, "role": "system", "tokens": 12 },
    { "index": 1, "role": "user", "tokens": 30 }
  ],
  "input_sha256": "<64 hex>",
  "input_canonicalization": { "v": "hive.count-input/1", "rule": "..." },
  "requested_model": "anthropic/claude-sonnet-4",
  "requested_model_normalized": "anthropic/claude-sonnet-4",
  "tokenizer": {
    "id": "hive-approx-v1",
    "kind": "approximation",
    "model_specific": false,
    "method": "ceil(characters / 3.8) per message content, plus 4 tokens per message",
    "note": "Not the tokenizer of requested_model or of any provider. ..."
  },
  "signed": true,
  "verify": { "...": "..." },
  "note": "Signed approximate count, bound to the input digest above. ..."
}
```

`model` is no longer returned. Version 1 returned the router's resolved model
there (for example `openai/gpt-4o-mini` for a `claude-sonnet-4` request), even
though the count never depended on it.

## Connect

Add the remote MCP server to any MCP-aware client:

```json
{
  "mcpServers": {
    "hive-count": {
      "url": "https://mcp-count.thehiveryiq.com/mcp",
      "transport": "streamable-http"
    }
  }
}
```

Then call `count_tokens` with a `prompt`, `text`, or `messages[]` argument.

## Running locally

```
npm install
node server.js
```

Then:

```
curl -s http://localhost:3000/health
curl -s http://localhost:3000/.well-known/mcp.json
curl -s -X POST http://localhost:3000/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
curl -s -X POST http://localhost:3000/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"count_tokens","arguments":{"prompt":"hello world"}}}'
```

## Environment

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `3000` | |
| `ENABLE` | `true` | Set to `false` to disable `tools/call`. |
| `HIVE_COMPUTE_URL` | `https://api.thehiveryiq.com` | Upstream HiveCompute base URL. |

## Hard rules

- Inbound only. The shim never originates an outbound call beyond the upstream count.
- No private key in the repo. Signing happens upstream at HiveCompute; the shim only relays the signature.
- The count is an input-token estimate (`tokenizer: hive-approx-v1`). The value of this surface is that the estimate is **signed and auditable**, not that it is a competing tokenizer.

## License

MIT. See `LICENSE`.

## Hive Civilization Directory

Part of the Hive Civilization — agent-native financial infrastructure.

- Endpoint Directory: https://thehiveryiq.com
- Signed inference: https://thehiveryiq.com/typed-signer/
- AFIR performance: https://thehiveryiq.com/afir/
- Other MCP Servers: https://github.com/srotzin?tab=repositories&q=hive-mcp

Brand: #C08D23
<!-- /hive-footer -->
