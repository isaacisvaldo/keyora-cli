// Hosted Linux integration suite. All tokens and injected values are fixtures.
import { spawn } from 'node:child_process';
import { createServer } from 'node:https';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

function command(binary: string, args: string[], env = process.env, cwd?: string) {
  return new Promise<number | null>((resolve, reject) => {
    const child = spawn(binary, args, { cwd, env, shell: false, stdio: ['ignore', 'ignore', 'inherit'] });
    child.once('error', reject);
    child.once('close', resolve);
  });
}

async function fakeDeployment(run: (path: string) => Promise<void>) {
  const path = await mkdtemp(join(tmpdir(), 'keyora-deploy-'));
  const key = join(path, 'key.pem');
  const cert = join(path, 'ca.pem');
  const marker = 'fictitious-only';
  const token = 'a'.repeat(43);
  const id = '11111111-0000-4000-8000-000000000000';
  const result = await command('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-subj',
    '/CN=127.0.0.1',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
    '-days',
    '1',
    '-keyout',
    key,
    '-out',
    cert,
  ]);
  expect(result).toBe(0);
  const server = createServer({ key: await readFile(key), cert: await readFile(cert) }, (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization !== 'Bearer ' + token) {
      res.writeHead(401).end(JSON.stringify({ code: 'UNAUTHENTICATED' }));
    } else if (req.method === 'GET' && req.url === '/api/v1/auth/me') {
      res.end(
        JSON.stringify({ id, type: 'MACHINE', organizationId: id, sessionId: id, platformAdmin: false }),
      );
    } else if (req.method === 'POST' && req.url === '/api/v1/runtime/secrets') {
      req.resume();
      res.end(
        JSON.stringify({
          requestId: id,
          project: 'auth-service',
          environment: 'DEV',
          configurationVersion: 1,
          secrets: { DEMO_VALUE: marker },
        }),
      );
    } else res.writeHead(404).end('{}');
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const info = server.address();
    if (!info || typeof info === 'string') throw new Error('fixture listener missing');
    const apiUrl = 'https://127.0.0.1:' + info.port + '/api/v1';
    await mkdir(join(path, 'keyora'));
    await writeFile(join(path, 'access'), token);
    await writeFile(
      join(path, 'keyora.config.json'),
      JSON.stringify({
        version: 1,
        organization: 'demo-org',
        project: 'auth-service',
        environment: 'DEV',
        apiUrl,
      }),
    );
    await writeFile(
      join(path, 'keyora', 'instances.json'),
      JSON.stringify({
        version: 1,
        active: 'default',
        profiles: { default: { apiUrl, providerId: 'default', caFile: cert, deviceOrigins: [] } },
      }),
    );
    await chmod(path, 0o755);
    await run(path);
  } finally {
    server.close();
    await rm(path, { recursive: true, force: true });
  }
}

const enabled = process.env.KEYORA_TEST_DEPLOYMENT === '1';
it.runIf(enabled)(
  'Docker entrypoint obtém a configuração e conserva o exit code do processo',
  async () => {
    await fakeDeployment(async (path) => {
      const app =
        'process.exit(process.env.DEMO_VALUE==="fictitious-only"&&!process.env.KEYORA_ACCESS_TOKEN_FILE?37:1)';
      const exit = await command('docker', [
        'run',
        '--rm',
        '--network',
        'host',
        '--volume',
        `${path}:${path}:ro`,
        '--volume',
        `${path}/keyora:/home/node/.config/keyora:ro`,
        '--volume',
        `${path}/keyora.config.json:/app/keyora.config.json:ro`,
        '--env',
        `KEYORA_ACCESS_TOKEN_FILE=${path}/access`,
        'keyora-cli:integration',
        'node',
        '-e',
        app,
      ]);
      expect(exit).toBe(37);
    });
  },
  30000,
);

it.runIf(enabled)(
  'PM2 fork executa a configuração autorizada e encaminha encerramento',
  async () => {
    await fakeDeployment(async (path) => {
      const script = join(path, 'app.cjs');
      const ready = join(path, 'ready');
      const launch = 'node:fs';
      await writeFile(
        script,
        `const fs=require(${JSON.stringify(launch)}); const file=${JSON.stringify(ready)};
      if(process.env.DEMO_VALUE!=='fictitious-only'||process.env.KEYORA_ACCESS_TOKEN_FILE)process.exit(2);
      function stop(){fs.writeFileSync(file,'stopped');process.exit(0)} process.on('SIGINT',stop);process.on('SIGTERM',stop);
      fs.writeFileSync(file,'ready');setInterval(()=>{},1000);`,
      );
      const env = {
        ...process.env,
        XDG_CONFIG_HOME: path,
        PM2_HOME: join(path, 'pm2'),
        KEYORA_ACCESS_TOKEN_FILE: join(path, 'access'),
      };
      const binary = fileURLToPath(new URL('../../dist/main.js', import.meta.url));
      const pm2 = (args: string[]) => command('pm2', args, env, path);
      try {
        expect(
          await pm2([
            'start',
            binary,
            '--name',
            'keyora-fork-fixture',
            '--interpreter',
            'none',
            '--no-autorestart',
            '--kill-timeout',
            '5000',
            '--',
            'run',
            '--non-interactive',
            '--',
            process.execPath,
            script,
          ]),
        ).toBe(0);
        for (let i = 0; i < 100; i++) {
          if ((await readFile(ready, 'utf8').catch(() => '')) === 'ready') break;
          await delay(50);
        }
        expect(await readFile(ready, 'utf8')).toBe('ready');
        expect(await pm2(['stop', 'keyora-fork-fixture'])).toBe(0);
        expect(await readFile(ready, 'utf8')).toBe('stopped');
      } finally {
        await pm2(['kill']);
      }
    });
  },
  30000,
);
