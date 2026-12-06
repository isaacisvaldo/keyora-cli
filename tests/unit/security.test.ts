import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { childEnvironment } from '../../src/core/security/environment.js';
import { apiUrl } from '../../src/core/security/urls.js';
import { ProjectFile, UserRegistry } from '../../src/core/config/config.js';
import { credentialKey } from '../../src/core/auth/session.js';
import { profile } from '../../src/schemas/config.js';
import { runtimeResponse } from '../../src/schemas/api.js';

const dirs: string[] = [];
async function temp() {
  const dir = await mkdtemp(join(tmpdir(), 'keyora-test-'));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});
const id = 'aaaaaaaa-0000-4000-8000-000000000000';

describe('instâncias confiáveis', () => {
  it('bloqueia HTTP, credenciais e caminhos arbitrários', () => {
    expect(apiUrl('https://keyora.example.invalid/')).toBe('https://keyora.example.invalid/api/v1');
    for (const value of [
      'http://localhost:3000',
      'https://a@host.invalid',
      'https://host.invalid/other',
      'https://host.invalid/api/v1?x=1',
    ]) {
      expect(() => apiUrl(value)).toThrow();
    }
  });

  it('recusa um servidor definido pelo repositório e vincula a credencial ao issuer', async () => {
    const dir = await temp();
    const registry = new UserRegistry(dir);
    const trusted = profile.parse({
      apiUrl: 'https://safe.example.invalid/api/v1',
      issuer: 'https://id.example.invalid',
    });
    await registry.update('dev', trusted);
    expect((await registry.resolve()).name).toBe('dev');
    const repo = {
      version: 1 as const,
      organization: 'org-a',
      project: 'project-a',
      environment: 'DEV',
      apiUrl: 'https://unknown.example.invalid/api/v1',
    };
    await expect(registry.resolve(undefined, repo)).rejects.toMatchObject({ kind: 'policy' });
    expect(credentialKey(trusted)).not.toBe(
      credentialKey({ ...trusted, issuer: 'https://another.example.invalid' }),
    );
    expect(credentialKey(trusted)).not.toBe(
      credentialKey({ ...trusted, apiUrl: 'https://another.example.invalid/api/v1' }),
    );
    expect(await readFile(join(dir, 'instances.json'), 'utf8')).not.toContain('refreshToken');
  });

  it('valida o ficheiro e preserva o anterior sem confirmação', async () => {
    const dir = await temp();
    const installer = new ProjectFile();
    const config = {
      version: 1 as const,
      organization: 'org-a',
      project: 'project-a',
      environment: 'DEV',
      apiUrl: 'https://safe.example.invalid/api/v1',
    };
    await installer.write(dir, config, async () => {
      throw new Error('unexpected confirmation');
    });
    await expect(installer.write(dir, { ...config, environment: 'PRD' }, async () => false)).rejects.toThrow(
      'cancelada',
    );
    expect((await installer.read(dir))?.config).toEqual(config);
    await writeFile(join(dir, 'keyora.config.json'), JSON.stringify({ ...config, token: 'fictitious-only' }));
    await expect(installer.read(dir)).rejects.toThrow('inválidos');
  });
});

describe('ambiente autorizado', () => {
  it('usa precedência da API e filtra credenciais internas sem alterar o processo pai', () => {
    const host = {
      PATH: '/bin',
      PORT: '8000',
      KEYORA_ACCESS_TOKEN: 'fixture-auth',
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'fixture-oidc',
    };
    const env = childEnvironment(
      host,
      { PORT: '8080', APP_MODE: 'test' },
      { PORT: '3000', MULTI: 'a\nb' },
      'linux',
    );
    expect(env).toEqual({ PATH: '/bin', PORT: '3000', APP_MODE: 'test', MULTI: 'a\nb' });
    expect(host.KEYORA_ACCESS_TOKEN).toBe('fixture-auth');
  });

  it('bloqueia opções de carregamento e diferenças de maiúsculas do Windows', () => {
    for (const name of [
      'NODE_OPTIONS',
      'lD_PreLoaD',
      'DYLD_INSERT_LIBRARIES',
      'Keyora_access_token',
      'Path',
      'npm_config_script_shell',
    ]) {
      expect(() => childEnvironment({}, {}, { [name]: 'fictitious-only' })).toThrow('reservado');
    }
    expect(childEnvironment({ App: 'OLD' }, { APP: 'MID' }, { app: 'NEW' }, 'win32')).toEqual({ app: 'NEW' });
    expect(() => childEnvironment({}, {}, { APP: '1', app: '2' }, 'win32')).toThrow('conflito');
  });

  it('valida os valores e preserves prototype-like names safely', () => {
    const request = { requestId: id, project: 'project-a', environment: 'DEV', configurationVersion: 1 };
    const item = runtimeResponse.parse({
      ...request,
      secrets: JSON.parse('{"__proto__":"fixture","A":"x"}'),
    });
    expect(Object.getPrototypeOf(item.secrets)).toBeNull();
    expect(item.secrets['__proto__']).toBe('fixture');
    expect(runtimeResponse.safeParse({ ...request, secrets: { A: 'a\0b' } }).success).toBe(false);
    expect(runtimeResponse.safeParse({ ...request, secrets: { A: { value: 'x' } } }).success).toBe(false);
    expect(runtimeResponse.safeParse({ ...request, secrets: { A: 'ok' }, dek: 'unrequested' }).success).toBe(
      false,
    );
  });
});
