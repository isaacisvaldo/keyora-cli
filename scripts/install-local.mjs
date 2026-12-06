import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const npm = process.env.npm_execpath;
if (!npm) throw new Error('Execute npm run install:global a partir do projecto Keyora CLI.');
const cwd = fileURLToPath(new URL('..', import.meta.url));
const path = mkdtempSync(join(tmpdir(), 'keyora-cli-package-'));
function run(args) {
  const result = spawnSync(process.execPath, [npm, ...args], { cwd, stdio: 'inherit', shell: false });
  if (result.status !== 0) throw new Error('A operação npm não foi concluída.');
}
try {
  run(['pack', '--pack-destination', path]);
  const archive = readdirSync(path).find((name) => name.endsWith('.tgz'));
  if (!archive) throw new Error('O pacote Keyora não foi gerado.');
  run(['install', '--global', join(path, archive)]);
} finally {
  rmSync(path, { recursive: true, force: true });
}
