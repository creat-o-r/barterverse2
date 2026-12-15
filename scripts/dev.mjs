import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

const api = spawn(npxCmd, ['tsx', 'watch', 'src/adapters/local.ts'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT ?? '3000', NODE_ENV: 'development' },
});

const web = spawn(npxCmd, ['vite', '--port', '5173'], {
  stdio: 'inherit',
  env: { ...process.env },
});

function shutdown(code = 0) {
  api.kill();
  web.kill();
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
api.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});
web.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});
