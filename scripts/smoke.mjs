const baseUrl = (process.env.SMOKE_BASE_URL ?? process.argv[2] ?? 'http://127.0.0.1:4173').replace(
  /\/+$/,
  ''
);
const expectedSha = process.env.SMOKE_EXPECT_SHA?.trim() || '';
const maxAttempts = Math.max(1, Number(process.env.SMOKE_ATTEMPTS ?? 6) || 6);
const retryDelayMs = Math.max(500, Number(process.env.SMOKE_RETRY_DELAY_MS ?? 4000) || 4000);

async function runOnce() {
  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/api/health`);
  if (!healthRes.ok) {
    throw new Error(`/api/health failed with HTTP ${healthRes.status}`);
  }
  const healthJson = await healthRes.json();
  if (!healthJson || healthJson.ok !== true) {
    throw new Error(`/api/health returned unexpected payload: ${JSON.stringify(healthJson)}`);
  }
  if (expectedSha && healthJson.gitSha !== expectedSha) {
    throw new Error(
      `/api/health returned gitSha=${healthJson.gitSha ?? 'missing'}, expected ${expectedSha}`
    );
  }
  console.log(
    `[smoke] PASS GET /api/health (aiProvider=${healthJson.aiProvider ?? 'unknown'}, gitSha=${healthJson.gitSha ?? 'unknown'})`
  );

  // 2. SPA HTML check
  const homeRes = await fetch(`${baseUrl}/`, { headers: { Accept: 'text/html' } });
  if (!homeRes.ok) {
    throw new Error(`GET / failed with HTTP ${homeRes.status}`);
  }
  const homeHtml = await homeRes.text();
  if (!homeHtml.includes('<div id="root">')) {
    throw new Error('GET / did not contain <div id="root">');
  }
  console.log('[smoke] PASS GET / (SPA root present)');

  // 3. Items feed JSON check
  const itemsRes = await fetch(`${baseUrl}/api/items`);
  if (!itemsRes.ok) {
    throw new Error(`GET /api/items failed with HTTP ${itemsRes.status}`);
  }
  const itemsJson = await itemsRes.json();
  if (!itemsJson || !Array.isArray(itemsJson.items)) {
    throw new Error(`GET /api/items returned invalid shape: ${JSON.stringify(itemsJson)}`);
  }
  console.log(`[smoke] PASS GET /api/items (count=${itemsJson.items.length})`);

  // 4. OpenGraph tag injection on /items/:id
  if (itemsJson.items.length > 0 && itemsJson.items[0]?.id) {
    const itemId = encodeURIComponent(itemsJson.items[0].id);
    const ogRes = await fetch(`${baseUrl}/items/${itemId}`, {
      headers: { Accept: 'text/html' },
    });
    if (!ogRes.ok) {
      throw new Error(`GET /items/${itemId} failed with HTTP ${ogRes.status}`);
    }
    const ogHtml = await ogRes.text();
    if (!ogHtml.includes('property="og:title"')) {
      throw new Error(`GET /items/${itemId} missing property="og:title"`);
    }
    console.log(`[smoke] PASS GET /items/${itemId} (OpenGraph tags injected)`);
  } else {
    console.log('[smoke] SKIP /items/:id OG check (no items returned)');
  }

  // 5. Decentralized node discovery manifest check
  const nodeRes = await fetch(`${baseUrl}/.well-known/barterverse-node.json`);
  if (!nodeRes.ok) {
    throw new Error(`GET /.well-known/barterverse-node.json failed with HTTP ${nodeRes.status}`);
  }
  const nodeJson = await nodeRes.json();
  if (!nodeJson || nodeJson.protocolVersion !== 'barterverse/0.1') {
    throw new Error(
      `GET /.well-known/barterverse-node.json returned unexpected payload: ${JSON.stringify(nodeJson)}`
    );
  }
  console.log(`[smoke] PASS GET /.well-known/barterverse-node.json (${nodeJson.nodeId})`);
}

async function run() {
  /** @type {unknown} */
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await runOnce();
      return;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt < maxAttempts) {
        console.log(
          `[smoke] Attempt ${attempt}/${maxAttempts} failed (${msg}); retrying in ${retryDelayMs}ms...`
        );
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  }
  throw lastError;
}

run().catch((err) => {
  console.error('[smoke] FAIL:', err instanceof Error ? err.message : err);
  process.exit(1);
});
