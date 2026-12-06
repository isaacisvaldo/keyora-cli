# Comandos

| Comando | Utilização |
| --- | --- |
| `keyora login` | Inicia PKCE. Use `--device` para Device Authorization e `--no-browser` para abrir o URL manualmente. |
| `keyora logout` | Revoga a sessão guardada do perfil e remove a respectiva entrada do gestor seguro. |
| `keyora whoami` | Mostra o identificador, tipo e sessão da identidade actual. |
| `keyora init` | Selecciona o perfil, organização, projecto e ambiente autorizados e cria `keyora.config.json`. `--yes` confirma a substituição de um ficheiro existente. |
| `keyora projects --organization demo-org` | Lista metadados dos projectos autorizados. |
| `keyora environments --project auth-service` | Lista ambientes autorizados e a versão da configuração. |
| `keyora run -- npm run start:dev` | Obtém a configuração autorizada e executa o processo indicado após `--`. As opções `--organization`, `--project` e `--env` prevalecem sobre o ficheiro do projecto. |
| `keyora status --json` | Mostra a identidade, sessão, instância, organização, projecto, ambiente, conectividade e versão disponível por metadados. |
| `keyora doctor` | Verifica versões, sistema operativo, configuração, validade TLS, API, sessão, permissões e armazenamento seguro. |
| `keyora config set-server https://secrets.example.invalid` | Regista explicitamente uma instância. Use `--issuer`, `--provider`, `--callback`, `--ca`, `--workload-issuer` e `--workload-audience` quando aplicável. |
| `keyora config list` e `keyora config use production` | Lista os perfis e escolhe o activo. Para criar um perfil nomeado, passe `--profile production` a `config set-server`. |
| `keyora version` e `keyora help run` | Mostram a versão e a ajuda contextual. |

Use `--profile <name>` para seleccionar outra instância registada. `--quiet` suprime o progresso. `--json` apresenta apenas metadados e desactiva indicadores de progresso. O `stdout` e o `stderr` da aplicação continuam a ser encaminhados directamente. O modo `--non-interactive` usa uma fonte de credencial temporária explícita e fecha o `stdin` da aplicação.

## Configuração versionável do projecto

```json
{
  "version": 1,
  "organization": "demo-org",
  "project": "auth-service",
  "environment": "DEV",
  "apiUrl": "https://secrets.example.invalid/api/v1",
  "variables": {
    "APP_COLOR": "blue"
  }
}
```

A instância é sempre escolhida pelo perfil do utilizador. O URL do ficheiro tem de coincidir com o URL já registado. A API aplica as permissões efectivas em cada pedido.

A precedência, da menor para a maior, é ambiente do processo pai, `variables` do projecto, e variáveis autorizadas da API. A política bloqueia nomes reservados de inicialização e carregamento, incluindo `PATH`, `NODE_OPTIONS`, `LD_PRELOAD`, `DYLD_INSERT_LIBRARIES` e `KEYORA_*` nas camadas do projecto e da API. Os nomes são comparados sem distinção de capitalização nas verificações de segurança. Duas chaves que se distinguem apenas pela capitalização na mesma camada são recusadas no Windows. As credenciais do CLI e os tokens de CI reconhecidos são removidos da herança. Variáveis preexistentes do sistema como `PATH` continuam disponíveis.

A configuração é obtida no arranque de cada execução. Uma mudança posterior fica disponível no próximo arranque. Um supervisor futuro poderá consultar a versão no endpoint de ambientes e aplicar reinícios explícitos com debounce. A versão apresentada por `status` representa o estado do ambiente na API.

## Códigos de saída

| Código | Significado |
| --- | --- |
| 0 | Sucesso |
| 1–255 | O processo iniciado conserva o seu código de saída |
| 2 | Argumento, configuração ou diagnóstico inválido |
| 20 | Sessão ausente, expirada ou recusada |
| 21 | Acesso recusado |
| 22 | Recurso indisponível |
| 23 | Erro de rede, TLS, timeout ou dependência API |
| 24 | Resposta incompatível com o contrato |
| 25 | Gestor seguro indisponível |
| 26 | Violação de uma regra de segurança |
| 27 | Limite de pedidos |
| 28 | Operação indisponível nesta plataforma |
| 126/127 | Executável inacessível ou inexistente |
| 128 + sinal | O processo terminou por sinal POSIX |

Até o processo arrancar, os códigos reportam falhas do CLI. Pedidos de leitura e de configuração runtime têm tentativas limitadas. O refresh, logout e troca de credenciais usam uma tentativa por chamada. Transacções de autenticação podem ter sido consumidas mesmo quando a resposta se perdeu.
