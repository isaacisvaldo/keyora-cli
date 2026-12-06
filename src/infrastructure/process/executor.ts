import { spawn, type ChildProcess } from 'node:child_process';
import { access } from 'node:fs/promises';
import { constants } from 'node:os';
import { dirname, join, win32 } from 'node:path';
import { CliError } from '../../errors/errors.js';
import type { RuntimeExecutor } from '../../interfaces/ports.js';
import { clearValues } from '../../core/security/environment.js';

async function executable(command: string, args: string[]) {
  if (process.platform !== 'win32') return { command, args };
  const type = win32.basename(command).toLowerCase();
  if (/^(?:npm|npx)(?:\.cmd)?$/.test(type) && !/[\\/]/.test(command)) {
    const script = type.startsWith('npm') ? 'npm-cli.js' : 'npx-cli.js';
    const candidates = [
      join(dirname(process.execPath), 'node_modules', 'npm', 'bin', script),
      ...(process.env.APPDATA
        ? [join(process.env.APPDATA, 'npm', 'node_modules', 'npm', 'bin', script)]
        : []),
    ];
    for (const candidate of candidates) {
      try {
        await access(candidate);
        return { command: process.execPath, args: [candidate, ...args] };
      } catch {
        /* Continue to the next Node installation path. */
      }
    }
    throw new CliError(
      'missingExecutable',
      'Instalação Node.js/npm não encontrada. Use node.exe com o script JavaScript.',
    );
  }
  if (/\.(?:bat|cmd|ps1)$/i.test(type)) {
    throw new CliError(
      'platform',
      'No Windows, escolha um executável nativo ou invoque o interpretador explicitamente.',
    );
  }
  return { command, args };
}

function valid(command: string, args: string[]) {
  if (!command || command.startsWith('-') || [command, ...args].some((value) => value.includes('\0'))) {
    throw new CliError('input', 'Indique um executável e argumentos válidos após --.');
  }
}

function spawnError(error: NodeJS.ErrnoException) {
  return ['ENOENT'].includes(error.code ?? '')
    ? new CliError('missingExecutable', 'Executável não encontrado.')
    : new CliError(
        'executable',
        'Não foi possível executar o processo. Verifique a instalação e permissões.',
      );
}

export class SpawnExecutor implements RuntimeExecutor {
  constructor(private readonly graceMs = 8000) {}
  async execute(
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    options: { nonInteractive?: boolean } = {},
  ) {
    try {
      valid(command, args);
      const invocation = await executable(command, args);
      const windows = process.platform === 'win32';
      const detached = !windows && (options.nonInteractive || !process.stdin.isTTY);
      let child: ChildProcess;
      try {
        child = spawn(invocation.command, invocation.args, {
          env,
          shell: false,
          detached,
          windowsHide: true,
          stdio: [options.nonInteractive ? 'ignore' : 'inherit', 'inherit', 'inherit'],
        });
      } catch (error) {
        throw spawnError(error as NodeJS.ErrnoException);
      }
      clearValues(env);
      return await new Promise<number>((resolve, reject) => {
        const supported: NodeJS.Signals[] = windows
          ? ['SIGINT', 'SIGTERM', 'SIGBREAK']
          : ['SIGINT', 'SIGTERM', 'SIGHUP'];
        const handlers = new Map<NodeJS.Signals, () => void>();
        let timer: NodeJS.Timeout | undefined;
        function send(signal: NodeJS.Signals) {
          try {
            if (detached && child.pid) process.kill(-child.pid, signal);
            else child.kill(signal === 'SIGBREAK' ? 'SIGTERM' : signal);
          } catch {
            /* The process ended before delivery. */
          }
        }
        for (const signal of supported) {
          const handler = () => {
            if (timer) {
              send('SIGKILL');
              return;
            }
            send(signal);
            timer = setTimeout(() => send('SIGKILL'), this.graceMs);
            timer.unref();
          };
          handlers.set(signal, handler);
          process.on(signal, handler);
        }
        function release() {
          if (timer) clearTimeout(timer);
          for (const [signal, handler] of handlers) process.off(signal, handler);
        }
        child.once('error', (error: NodeJS.ErrnoException) => {
          release();
          reject(spawnError(error));
        });
        child.once('close', (code, signal) => {
          release();
          const number = signal && constants.signals[signal];
          resolve(code ?? (number ? 128 + number : 1));
        });
      });
    } finally {
      clearValues(env);
    }
  }
}
