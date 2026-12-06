import { spawn } from 'node:child_process';
import { createServer } from 'node:https';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ApiClient } from '../../src/infrastructure/http/client.js';

it.runIf(process.env.KEYORA_TEST_NETWORK === '1')(
  'recusa TLS inválido e aceita a CA PEM explícita num socket real',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'keyora-tls-'));
    const key = join(dir, 'key.pem');
    const cert = join(dir, 'ca.pem');
    const generate = spawn(
      'openssl',
      [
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
      ],
      { stdio: 'ignore' },
    );
    const code = await new Promise<number | null>((resolve, reject) => {
      generate.once('error', reject);
      generate.once('close', resolve);
    });
    expect(code).toBe(0);
    const server = createServer({ key: await readFile(key), cert: await readFile(cert) }, (req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ status: req.url === '/api/v1/health/live' ? 'live' : 'unexpected' }));
    });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      const bound = server.address();
      if (!bound || typeof bound === 'string') throw new Error('test listener not available');
      const address = 'https://127.0.0.1:' + bound.port;
      const untrusted = await ApiClient.connect(address);
      const trusted = await ApiClient.connect(address, cert);
      try {
        await expect(untrusted.live()).rejects.toThrow('validação TLS falhou');
        await expect(trusted.live()).resolves.toBeUndefined();
      } finally {
        await Promise.all([untrusted.close(), trusted.close()]);
      }
    } finally {
      server.close();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
