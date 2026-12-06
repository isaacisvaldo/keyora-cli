import { createRequire } from 'node:module';
import { CliError } from '../../errors/errors.js';
import type { CredentialStore } from '../../interfaces/ports.js';
import { storedSession, type StoredSession } from '../../schemas/api.js';
import { jsonParse } from '../../utils/files.js';

interface NativeEntry {
  getPassword(): Promise<string | null | undefined>;
  setPassword(value: string): Promise<void>;
  deleteCredential(): Promise<boolean>;
}
type NativeConstructor = new (
  service: string,
  account: string,
  options?: { linux: { store: string } },
) => NativeEntry;
const require = createRequire(import.meta.url);

export class SystemCredentials implements CredentialStore {
  private entry(key: string) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new CliError('vault', 'Identificador de credencial inválido.');
    const { AsyncEntry } = require('@napi-rs/keyring') as { AsyncEntry: NativeConstructor };
    return new AsyncEntry(
      'Keyora CLI v1',
      key,
      process.platform === 'linux' ? { linux: { store: 'secret-service' } } : undefined,
    );
  }

  private async call<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch {
      throw new CliError('vault', 'Gestor de credenciais do sistema indisponível ou bloqueado.');
    }
  }

  async available() {
    try {
      await this.entry('0'.repeat(64)).getPassword();
      return true;
    } catch {
      return false;
    }
  }

  async get(key: string) {
    const raw = await this.call(() => this.entry(key).getPassword());
    if (!raw) return undefined;
    const parsed = storedSession.safeParse(jsonParse(raw, 'vault'));
    if (!parsed.success) throw new CliError('vault', 'A sessão guardada não tem um formato válido.');
    return parsed.data;
  }

  async put(key: string, session: StoredSession) {
    await this.call(async () => {
      const entry = this.entry(key);
      const serialized = JSON.stringify(session);
      await entry.setPassword(serialized);
      if ((await entry.getPassword()) !== serialized) throw new Error('Credential was not stored');
    });
  }

  async remove(key: string) {
    await this.call(async () => {
      const entry = this.entry(key);
      if ((await entry.getPassword()) === null) return;
      await entry.deleteCredential();
      if (await entry.getPassword()) throw new Error('Credential was not deleted');
    });
  }
}
