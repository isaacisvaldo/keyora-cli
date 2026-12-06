import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { CliError } from '../errors/errors.js';

export function missingFile(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

export async function smallFile(path: string, limit: number, options: { symlinks?: boolean } = {}) {
  if (!options.symlinks && (await lstat(path)).isSymbolicLink()) {
    throw new CliError('input', 'Esperava um ficheiro regular.');
  }
  // Use non-blocking and no-follow on POSIX to reject device files and links replaced during the read.
  const flags =
    process.platform === 'win32'
      ? 'r'
      : constants.O_RDONLY | constants.O_NONBLOCK | (options.symlinks ? 0 : constants.O_NOFOLLOW);
  const file = await open(path, flags);
  const buffer = Buffer.alloc(limit + 1);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit)
      throw new CliError('input', 'Ficheiro inválido ou demasiado grande.');
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > limit) throw new CliError('input', 'Ficheiro demasiado grande.');
    return buffer.toString('utf8', 0, size);
  } finally {
    buffer.fill(0);
    await file.close();
  }
}

export function jsonParse(value: string, kind: 'input' | 'response' | 'vault') {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw new CliError(kind, 'Documento JSON inválido.');
  }
}
