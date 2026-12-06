import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { childEnvironment } from '../../core/security/environment.js';
import { secureUrl } from '../../core/security/urls.js';

export async function openBrowser(value: string) {
  const url = secureUrl(value);
  const program =
    process.platform === 'win32'
      ? join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe')
      : process.platform === 'darwin'
        ? '/usr/bin/open'
        : 'xdg-open';
  await new Promise<void>((resolve, reject) => {
    const child = spawn(program, [url.href], {
      shell: false,
      stdio: 'ignore',
      windowsHide: true,
      env: childEnvironment(process.env, {}, {}),
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
