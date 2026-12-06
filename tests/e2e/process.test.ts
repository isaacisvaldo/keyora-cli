import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { it, expect } from 'vitest';
import { Response } from 'undici';
import { SpawnExecutor } from '../../src/infrastructure/process/executor.js';
import { ApiClient } from '../../src/infrastructure/http/client.js';
import { runApplication } from '../../src/core/runtime/runtime.js';

const dist = fileURLToPath(new URL('../../dist/main.js', import.meta.url));
const executorPath = new URL('../../dist/infrastructure/process/executor.js', import.meta.url).href;
const uuid = 'aaaaaaaa-0000-4000-8000-000000000000';

it('executa o binário, preserva argumentos literais e devolve o código real sem expor credenciais', async () => {
  const api = new ApiClient('https://keyora.example.invalid', {
    fetch: async () =>
      Response.json({
        requestId: uuid,
        project: 'test-app',
        environment: 'DEV',
        configurationVersion: 2,
        secrets: { APP_VALUE: 'fictitious-only', MULTI: 'x\ny' },
      }),
  });
  const executable = new SpawnExecutor();
  const arg = 'literal ; & | $(command) %PATH% !test!';
  const result = await runApplication({
    api,
    executor: executable,
    authenticate: async () => ({
      accessToken: 'a'.repeat(43),
      identity: { id: uuid, sessionId: uuid, platformAdmin: false, type: 'USER' },
    }),
    request: { organization: 'demo-org', project: 'test-app', environment: 'DEV' },
    command: process.execPath,
    args: [
      '-e',
      'const ok=process.env.APP_VALUE==="fictitious-only"&&process.env.MULTI==="x\\ny"&&!process.env.KEYORA_ACCESS_TOKEN&&process.argv[1]===process.argv[2];process.exit(ok?37:2)',
      arg,
      arg,
    ],
    inherited: { ...process.env, KEYORA_ACCESS_TOKEN: 'fixture-only' },
    nonInteractive: true,
  });
  expect(result).toBe(37);
  await expect(
    executable.execute('keyora-ci-executable-does-not-exist', [], {}, { nonInteractive: true }),
  ).rejects.toMatchObject({ exitCode: 127 });
});

it('expõe help e versão pelo entrypoint distribuível', async () => {
  const proc = spawn(process.execPath, [dist, 'help', 'run'], { stdio: ['ignore', 'ignore', 'inherit'] });
  const code = await new Promise<number | null>((resolve, reject) => {
    proc.once('error', reject);
    proc.once('close', resolve);
  });
  expect(code).toBe(0);
  expect((await stat(dist)).isFile()).toBe(true);
});

it.skipIf(process.platform === 'win32')(
  'encaminha SIGTERM para o processo filho e propaga o seu código',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'keyora-signal-'));
    const ready = join(dir, 'ready');
    const childCode = `const fs=require('node:fs');process.on('SIGTERM',()=>{fs.writeFileSync(process.argv[1],'terminated');process.exit(37)});fs.writeFileSync(process.argv[1],'ready');setInterval(()=>{},1000);`;
    const code = `import {SpawnExecutor} from ${JSON.stringify(executorPath)};
    process.exitCode=await new SpawnExecutor(1000).execute(process.execPath,['-e',${JSON.stringify(childCode)},${JSON.stringify(ready)}],{...process.env},{nonInteractive:true});`;
    const proc = spawn(process.execPath, ['--input-type=module', '-e', code], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const exit = new Promise<number | null>((resolve, reject) => {
      proc.once('error', reject);
      proc.once('close', resolve);
    });
    try {
      for (let i = 0; i < 80; i++) {
        if ((await readFile(ready, 'utf8').catch(() => '')) === 'ready') break;
        await wait(25);
      }
      expect(await readFile(ready, 'utf8')).toBe('ready');
      proc.kill('SIGTERM');
      expect(await exit).toBe(37);
      expect(await readFile(ready, 'utf8')).toBe('terminated');
    } finally {
      if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
      await rm(dir, { recursive: true, force: true });
    }
  },
  8000,
);

it.runIf(process.platform === 'win32')('executa npm no Windows sem interpretar shims cmd', async () => {
  expect(
    await new SpawnExecutor().execute('npm', ['--version'], { ...process.env }, { nonInteractive: true }),
  ).toBe(0);
});

it.runIf(process.platform === 'linux')(
  'o comando empacotável bloqueia projectos que tentam trocar o servidor',
  async () => {
    const { writeFile } = await import('node:fs/promises');
    const dir = await mkdtemp(join(tmpdir(), 'keyora-commands-'));
    const env = {
      ...process.env,
      XDG_CONFIG_HOME: join(dir, 'profiles'),
      KEYORA_ACCESS_TOKEN: 't'.repeat(43),
    };
    const execute = (args: string[]) =>
      new Promise<number | null>((resolve, reject) => {
        const proc = spawn(process.execPath, [dist, ...args], { cwd: dir, env, stdio: 'ignore' });
        proc.once('close', resolve);
        proc.once('error', reject);
      });
    try {
      expect(
        await execute(['config', 'set-server', 'https://trusted.example.invalid', '--profile', 'dev']),
      ).toBe(0);
      expect(await execute(['config', 'use', 'dev'])).toBe(0);
      await writeFile(
        join(dir, 'keyora.config.json'),
        JSON.stringify({
          version: 1,
          apiUrl: 'https://untrusted.example.invalid/api/v1',
          organization: 'demo-org',
          project: 'auth-service',
          environment: 'DEV',
        }),
      );
      expect(
        await execute(['run', '--non-interactive', '--', process.execPath, '-e', 'process.exit(0)']),
      ).toBe(26);
      expect(await execute(['run', process.execPath, '-e', 'process.exit(0)'])).toBe(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
