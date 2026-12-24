// Takes the finished store out of a Docker image into ./app:  node scripts/get-app.mjs [image]
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
const image = process.argv[2] ?? 'evershop-vn-saas:local';
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const id = docker('create', image);
try {
  rmSync('app', { recursive: true, force: true });
  docker('cp', `${id}:/app`, './app');
} finally {
  docker('rm', id);
}
console.log(`${image} -> ./app`);
