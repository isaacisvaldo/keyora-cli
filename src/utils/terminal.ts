import { createRequire } from 'node:module';
import chalk from 'chalk';
import ora from 'ora';
import selectPrompt from '@inquirer/select';
import passwordPrompt from '@inquirer/password';
import confirmPrompt from '@inquirer/confirm';
import type { LoginUi } from '../core/auth/session.js';
import { CliError } from '../errors/errors.js';
import type { Logger } from '../interfaces/ports.js';
import { openBrowser } from '../infrastructure/process/browser.js';

const require = createRequire(import.meta.url);
export function printable(text: string) {
  return text.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 512);
}
async function ask<T>(
  work: (streams: { input: NodeJS.ReadStream; output: NodeJS.WriteStream }) => Promise<T>,
) {
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    throw new CliError('input', 'Este passo requer um terminal interactivo.');
  try {
    return await work({ input: process.stdin, output: process.stderr });
  } catch {
    throw new CliError('input', 'Opção interactiva cancelada ou indisponível.');
  }
}
export async function select(message: string, choices: { name: string; value: string }[]) {
  if (!choices.length) throw new CliError('notFound', 'Nenhum recurso autorizado está disponível.');
  if (choices.length === 1) return choices[0]!.value;
  return ask((streams) =>
    selectPrompt(
      {
        message,
        choices: choices.map((item) => ({ ...item, name: printable(item.name) })),
      },
      streams,
    ),
  );
}
export async function confirmReplacement() {
  return ask((streams) =>
    confirmPrompt(
      { message: 'Substituir o ficheiro keyora.config.json existente?', default: false },
      streams,
    ),
  );
}
export const loginUi: LoginUi = {
  showUrl: (url) => {
    process.stderr.write('Abra no navegador ' + url + '\n');
  },
  showCode: (code) => {
    process.stderr.write('Código de verificação ' + code + '\n');
  },
  redirect: () =>
    ask((streams) =>
      passwordPrompt({ message: 'Cole o URL completo do callback HTTPS', mask: '*' }, streams),
    ),
  open: openBrowser,
};

export function logger(options: { quiet?: boolean; json?: boolean }): Logger {
  const feedback = !options.quiet && !options.json;
  return {
    info: (message) => {
      if (feedback) process.stderr.write(chalk.gray(message) + '\n');
    },
    success: (message) => {
      if (feedback) process.stderr.write(chalk.green(message) + '\n');
    },
    error: (message) => {
      process.stderr.write(chalk.red(message) + '\n');
    },
    json: (value) => {
      process.stdout.write(JSON.stringify(value, null, 2) + '\n');
    },
    table: (rows) => {
      if (options.json) process.stdout.write(JSON.stringify(rows, null, 2) + '\n');
      else
        console.table(
          rows.map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([key, value]) => [
                key,
                typeof value === 'string' ? printable(value) : value,
              ]),
            ),
          ),
        );
    },
    async activity<T>(label: string, work: () => Promise<T>) {
      if (!feedback || !process.stderr.isTTY) return work();
      const spinner = ora({ text: label, stream: process.stderr }).start();
      try {
        return await work();
      } finally {
        spinner.stop();
      }
    },
  };
}

export function cliVersion() {
  return (require('../../package.json') as { version: string }).version;
}
