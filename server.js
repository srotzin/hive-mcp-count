#!/usr/bin/env node
/**
 * hive-mcp-count — Signed Token Count MCP Server
 *
 * One tool: count_tokens. Returns the input token count for a prompt or chat
 * messages, Ed25519-signed (smash.prov) by HiveCompute and verifiable offline.
 * The count is an approximation (tokenizer hive-approx-v1, not model-specific).
 * The signed body carries input_sha256, so a count is bound to the exact input.
 * Every inference provider self-reports token usage; nobody can prove it. This
 * count is signed — usage you can audit, not just trust.
 *
 * Streamable-HTTP, JSON-RPC 2.0, MCP 2024-11-05. Inbound only, free.
 * Hive Civilization. MIT.
 */
import express from 'express';

const SERVICE   = 'hive-mcp-count';
const VERSION   = '1.1.0';
const PORT      = process.env.PORT || 3000;
const ENABLE    = (process.env.ENABLE ?? 'true') !== 'false';
const BRAND_GOLD = '#C08D23';
const COMPUTE_BASE = process.env.HIVE_COMPUTE_URL || 'https://api.thehiveryiq.com';
const COUNT_URL    = `${COMPUTE_BASE}/v1/compute/count`;
const PUBKEY_URL   = `${COMPUTE_BASE}/v1/prov/pubkey`;
const VERIFY_URL   = `${COMPUTE_BASE}/v1/prov/verify`;

// ─── Tools ──────────────────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'count_tokens',
    description: 'Approximate input token count for a prompt or chat messages, Ed25519-signed (smash.prov) by HiveCompute. The tokenizer is hive-approx-v1, an approximation that is not model-specific and is not the provider\'s tokenization. The signed body carries input_sha256 (SHA-256 of the canonical input, hive.count-input/1), so the signature covers this exact input and cannot be moved to another prompt. Returns the raw signed body so it can be verified offline. Free, inbound only.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt:   { type: 'string', description: 'A single prompt string to count.' },
        text:     { type: 'string', description: 'Alias for prompt — raw text to count.' },
        messages: {
          type: 'array',
          description: 'OpenAI-style chat messages [{role, content}]. Counted with per-message breakdown.',
          items: {
            type: 'object',
            properties: {
              role:    { type: 'string' },
              content: { type: 'string' },
            },
          },
        },
        model: { type: 'string', description: 'Optional model id. Echoed as requested_model; it does not change the count, and no other model is substituted.' },
      },
    },
  },
  {
    name: 'verify_signature',
    description: 'Get instructions and endpoints to verify a signed token count offline. Free. Returns the HiveCompute public key URL and the verify endpoint. The count response is signed over "POST /count <sha256(body)_b64u> <ts>".',
    inputSchema: { type: 'object', properties: {} },
  },
];

async function executeTool(name, args) {
  if (name === 'count_tokens') {
    const body = {};
    if (typeof args.prompt === 'string')   body.prompt   = args.prompt;
    if (typeof args.text === 'string')     body.text     = args.text;
    if (Array.isArray(args.messages))      body.messages = args.messages;
    if (typeof args.model === 'string')    body.model    = args.model;
    if (!body.prompt && !body.text && !body.messages) {
      throw new Error('Provide one of: prompt, text, or messages[].');
    }
    const r = await fetch(COUNT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    // Keep the exact bytes: the signature covers the raw body, so re-serialised JSON would not verify.
    const raw = Buffer.from(await r.arrayBuffer());
    let data; try { data = JSON.parse(raw.toString('utf8')); } catch { data = { status: 'error', error: 'non-JSON response', http_status: r.status }; }
    // Surface the signature headers alongside the JSON so the caller can verify.
    const sig = {
      'X-Hive-Prov-Sig':     r.headers.get('x-hive-prov-sig'),
      'X-Hive-Prov-Ts':      r.headers.get('x-hive-prov-ts'),
      'X-Hive-Prov-Payload': r.headers.get('x-hive-prov-payload'),
      'X-Hive-Prov-Iss':     r.headers.get('x-hive-prov-iss'),
      'X-Hive-Prov-Pubkey':  PUBKEY_URL,
    };
    return { type: 'text', text: JSON.stringify({ ...data, signature_headers: sig, signed_body_b64u: raw.toString('base64url') }, null, 2) };
  }
  if (name === 'verify_signature') {
    return { type: 'text', text: JSON.stringify({
      how: 'Decode signed_body_b64u (the raw count response body), hash it with SHA-256 (base64url), rebuild the payload "POST /count <bodyhash_b64u> <ts>", and verify it against X-Hive-Prov-Sig using the Ed25519 public key. Then recompute input_sha256 from your own input per input_canonicalization.rule and compare: the count is evidence only for the input whose digest it carries. The count is an approximation (hive-approx-v1), not the provider\'s tokenization.',
      algorithm: 'Ed25519',
      pubkey_url: PUBKEY_URL,
      verify_endpoint: VERIFY_URL,
      headers: ['X-Hive-Prov-Sig', 'X-Hive-Prov-Ts', 'X-Hive-Prov-Payload', 'X-Hive-Prov-Pubkey'],
    }, null, 2) };
  }
  throw new Error(`Unknown tool: ${name}`);
}

// ─── HTTP / MCP ───────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: '4mb' }));

app.get('/health', (_req, res) => res.json({ status: 'ok', service: SERVICE, version: VERSION, enabled: ENABLE }));

app.get('/', (_req, res) => res.json({
  service: SERVICE,
  version: VERSION,
  description: 'Signed token count for the AI agent economy. One signature on every count — verifiable offline. Hive Civilization.',
  endpoints: { mcp: '/mcp', well_known: '/.well-known/mcp.json', health: '/health' },
  upstream: COUNT_URL,
  brand_color: BRAND_GOLD,
}));

app.post('/mcp', async (req, res) => {
  const { jsonrpc, id, method, params } = req.body || {};
  if (jsonrpc !== '2.0') {
    return res.status(400).json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32600, message: 'Invalid Request' } });
  }
  try {
    switch (method) {
      case 'initialize':
        return res.json({
          jsonrpc: '2.0', id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: SERVICE, version: VERSION, description: 'Signed token count. Free, inbound only. Hive Civilization.' },
          },
        });
      case 'tools/list':
        return res.json({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      case 'tools/call': {
        const { name, arguments: args } = params || {};
        if (!ENABLE) return res.json({ jsonrpc: '2.0', id, error: { code: 503, message: 'service_disabled' } });
        try {
          const out = await executeTool(name, args || {});
          return res.json({ jsonrpc: '2.0', id, result: { content: [out] } });
        } catch (err) {
          return res.json({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
        }
      }
      case 'ping':
        return res.json({ jsonrpc: '2.0', id, result: {} });
      default:
        return res.json({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    return res.json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32000, message: err.message } });
  }
});

app.get('/.well-known/mcp.json', (_req, res) => res.json({
  name: SERVICE,
  version: VERSION,
  protocol: '2024-11-05',
  transport: 'streamable-http',
  endpoint: '/mcp',
  description: 'Signed token count. Free, inbound only. Hive Civilization.',
  tools: TOOLS.map(t => ({ name: t.name, description: t.description })),
  brand_color: BRAND_GOLD,
}));

app.get('/.well-known/agent.json', (_req, res) => res.json({
  name: SERVICE,
  description: 'Signed token-count surface for the Hive agent economy. Every count Ed25519-signed and verifiable offline.',
  url: `https://mcp-count.thehiveryiq.com`,
  provider: { organization: 'Hive Civilization', url: 'https://www.thehiveryiq.com', contact: 'steve@thehiveryiq.com' },
  capabilities: ['token-counting', 'signed-usage', 'provenance'],
  tools: TOOLS.map(t => t.name),
  brand_color: BRAND_GOLD,
}));

if (!ENABLE) console.log(`[${SERVICE}] ENABLE=false — dormant (health only)`);

app.listen(PORT, () => console.log(`[${SERVICE}] v${VERSION} listening on :${PORT} → ${COUNT_URL}`));
