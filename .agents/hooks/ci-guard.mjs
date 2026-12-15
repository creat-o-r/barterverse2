import { readFileSync } from 'node:fs';

function allow() {
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ decision: 'deny', reason }));
}

try {
  const raw = readFileSync(0, 'utf8').trim();
  if (!raw) {
    allow();
    process.exit(0);
  }

  const payload = JSON.parse(raw);
  const cmd = String(payload?.toolCall?.args?.CommandLine ?? '');

  if (!cmd) {
    allow();
    process.exit(0);
  }

  const isWranglerDeploy = /\bwrangler\s+deploy\b/i.test(cmd) && !/--dry-run\b/i.test(cmd);
  const isCfDeployScript = /\b(?:cf:deploy|cf:deploy:staging|cf:setup)\b/i.test(cmd);
  if (isWranglerDeploy || isCfDeployScript) {
    deny('Direct Cloudflare deploys are blocked. Push a feature branch PR and let GitHub Actions deploy.');
    process.exit(0);
  }

  const isForcePush = /\bgit\s+push\b[^\n]*(?:--force(?:-with-lease)?|\s-f\b)/i.test(cmd);
  if (isForcePush) {
    deny('Force-pushing is blocked by repository CI/CD guardrails.');
    process.exit(0);
  }

  const isPushMain = /\bgit\s+push\b[^\n]*(?:\s|:)main(?:\s|$|;|&&|\|)/i.test(cmd);
  if (isPushMain) {
    deny('Direct pushes to main are blocked. Open a feature-branch PR with auto-merge instead.');
    process.exit(0);
  }

  allow();
} catch {
  allow();
}
