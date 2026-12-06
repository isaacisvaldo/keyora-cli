import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { lstat, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { CliError } from '../../errors/errors.js';
import type { ConfigLoader, InstanceRegistry } from '../../interfaces/ports.js';
import {
  profileName,
  projectConfig,
  registry,
  type Profile,
  type ProjectConfig,
  type RegistryData,
} from '../../schemas/config.js';
import { jsonParse, missingFile, smallFile } from '../../utils/files.js';

const require = createRequire(import.meta.url);
const properLockfile = require('proper-lockfile') as {
  lock(path: string, options: object): Promise<() => Promise<void>>;
};

export function configDirectory() {
  const primary =
    process.platform === 'win32'
      ? (process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'))
      : process.platform === 'darwin'
        ? join(homedir(), 'Library', 'Application Support')
        : (process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'));
  if (!isAbsolute(primary))
    throw new CliError('input', 'O directório de configuração do utilizador deve ser absoluto.');
  return join(primary, 'keyora');
}

export interface Lock {
  with<T>(key: string, work: () => Promise<T>): Promise<T>;
}

export class FileLock implements Lock {
  constructor(private readonly directory: string) {}
  async with<T>(key: string, work: () => Promise<T>) {
    let release: () => Promise<void>;
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      release = await properLockfile.lock(join(this.directory, key), {
        realpath: false,
        stale: 180000,
        retries: { retries: 20, minTimeout: 100, maxTimeout: 500 },
        onCompromised: () => {
          /* A compromised owner must fail on release. */
        },
      });
    } catch {
      throw new CliError(
        'input',
        'Outra operação Keyora está em curso ou o directório do utilizador está indisponível.',
      );
    }
    let result: T;
    try {
      result = await work();
    } catch (error) {
      await release().catch(() => undefined);
      throw error;
    }
    try {
      await release();
    } catch {
      throw new CliError('input', 'O bloqueio local da Keyora foi perdido. Repita a operação.');
    }
    return result;
  }
}

async function writeAtomic(path: string, data: object) {
  const temporary = path + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  try {
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

export class UserRegistry implements InstanceRegistry {
  private readonly path: string;
  constructor(
    directory: string,
    private readonly lock: Lock = new FileLock(directory),
  ) {
    this.path = join(directory, 'instances.json');
  }

  async list(): Promise<RegistryData> {
    let raw: string;
    try {
      raw = await smallFile(this.path, 128 * 1024);
    } catch (error) {
      if (missingFile(error)) return { version: 1, profiles: {} };
      throw new CliError('input', 'O registo de instâncias do utilizador não está acessível.');
    }
    const parsed = registry.safeParse(jsonParse(raw, 'input'));
    if (!parsed.success || (parsed.data.active && !Object.hasOwn(parsed.data.profiles, parsed.data.active))) {
      throw new CliError('input', 'O registo de instâncias do utilizador é inválido.');
    }
    return parsed.data;
  }

  async resolve(name?: string, project?: ProjectConfig) {
    const all = await this.list();
    const selected = profileName.safeParse(name ?? all.active);
    const instance =
      selected.success && Object.hasOwn(all.profiles, selected.data)
        ? all.profiles[selected.data]
        : undefined;
    if (!selected.success || !instance) {
      throw new CliError(
        'input',
        'Configure uma instância confiável com keyora config set-server ou seleccione --profile.',
      );
    }
    if (project && project.apiUrl !== instance.apiUrl) {
      throw new CliError(
        'policy',
        'O URL do projecto é diferente do perfil activo. Seleccione o perfil correspondente explicitamente.',
      );
    }
    return { name: selected.data, profile: instance };
  }

  async update(name: string, profile: Profile) {
    await this.lock.with('registry', async () => {
      const all = await this.list();
      all.profiles[name] = profile;
      all.active ??= name;
      await writeAtomic(this.path, all);
    });
  }

  async use(name: string) {
    await this.lock.with('registry', async () => {
      const all = await this.list();
      if (!Object.hasOwn(all.profiles, name)) throw new CliError('input', 'Perfil desconhecido.');
      all.active = name;
      await writeAtomic(this.path, all);
    });
  }
}

export class ProjectFile implements ConfigLoader {
  async read(directory: string) {
    let current = resolve(directory);
    for (;;) {
      const path = join(current, 'keyora.config.json');
      try {
        const parsed = projectConfig.safeParse(jsonParse(await smallFile(path, 128 * 1024), 'input'));
        if (!parsed.success)
          throw new CliError('input', 'keyora.config.json tem campos ou valores inválidos.');
        return { path, config: parsed.data };
      } catch (error) {
        if (!missingFile(error)) {
          if (error instanceof CliError) throw error;
          throw new CliError('input', 'Não foi possível ler keyora.config.json.');
        }
      }
      const next = dirname(current);
      if (next === current) return undefined;
      current = next;
    }
  }

  async write(directory: string, config: ProjectConfig, confirm: () => Promise<boolean>) {
    const path = join(directory, 'keyora.config.json');
    const before = await lstat(path).catch((error) => {
      if (!missingFile(error))
        throw new CliError('input', 'Não foi possível verificar a configuração existente.');
      return undefined;
    });
    if (!before) {
      try {
        await writeFile(path, JSON.stringify(config, null, 2) + '\n', { mode: 0o644, flag: 'wx' });
      } catch {
        throw new CliError('input', 'Não foi possível criar keyora.config.json.');
      }
    } else {
      if (!before.isFile() || before.isSymbolicLink())
        throw new CliError('input', 'A configuração existente deve ser um ficheiro regular.');
      if (!(await confirm())) throw new CliError('input', 'Substituição cancelada.');
      const after = await lstat(path).catch(() => undefined);
      if (!after || after.ino !== before.ino || after.mtimeMs !== before.mtimeMs || after.isSymbolicLink()) {
        throw new CliError('input', 'A configuração foi alterada durante a confirmação.');
      }
      try {
        await writeAtomic(path, config);
      } catch {
        throw new CliError('input', 'Não foi possível substituir keyora.config.json.');
      }
    }
    return path;
  }
}
