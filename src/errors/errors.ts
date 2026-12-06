export const exitCodes = {
  input: 2,
  authentication: 20,
  forbidden: 21,
  notFound: 22,
  transport: 23,
  response: 24,
  vault: 25,
  policy: 26,
  rate: 27,
  platform: 28,
  executable: 126,
  missingExecutable: 127,
} as const;

type Kind = keyof typeof exitCodes;
export class CliError extends Error {
  readonly exitCode: number;
  constructor(
    readonly kind: Kind,
    message: string,
  ) {
    super(message);
    this.exitCode = exitCodes[kind];
  }
}

export class HttpError extends CliError {
  constructor(
    readonly status: number,
    readonly apiCode?: string,
  ) {
    const errors: Partial<Record<number, [Kind, string]>> = {
      401: ['authentication', 'Sessão expirada ou credencial recusada.'],
      403: ['forbidden', 'A Keyora recusou o acesso solicitado.'],
      404: ['notFound', 'O recurso solicitado não está disponível nesta instância.'],
      429: ['rate', 'Limite de pedidos atingido. Tente novamente mais tarde.'],
      501: ['platform', 'Esta instância não disponibiliza o fluxo solicitado.'],
    };
    const [kind, message] =
      errors[status] ??
      (status >= 500
        ? ['transport', 'A API Keyora está indisponível.']
        : ['response', 'A API Keyora recusou o pedido.']);
    super(kind, message);
  }
}
