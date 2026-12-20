import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { worldChatDesktopQaConfig } from './worldChatDesktopQa.mjs';

let config;
try {
  config = worldChatDesktopQaConfig(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (config) console.log('World Chat desktop menu enabled for the isolated QA Preview.');
const buildScript = fileURLToPath(new URL('./buildQaPreview.mjs', import.meta.url));
const result = spawnSync(process.execPath, [buildScript], {
  env: config ? { ...process.env, ...config } : process.env,
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
