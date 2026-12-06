import { CliError } from '../../errors/errors.js';

export function secureUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CliError('input', 'URL HTTPS inválido.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !url.hostname) {
    throw new CliError('input', 'A Keyora exige um URL HTTPS sem credenciais ou fragmentos.');
  }
  return url;
}

export function apiUrl(value: string): string {
  const url = secureUrl(value);
  const path = url.pathname.replace(/\/+$/, '');
  if (url.search || (path !== '' && path !== '/api/v1')) {
    throw new CliError('input', 'Use o endereço da instância ou o caminho /api/v1.');
  }
  return url.origin + '/api/v1';
}

export function issuerUrl(value: string): string {
  const url = secureUrl(value);
  if (url.search) throw new CliError('input', 'O issuer HTTPS não deve incluir parâmetros.');
  return url.origin + (url.pathname === '/' && !value.endsWith('/') ? '' : url.pathname);
}
