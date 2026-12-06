# Segurança do Keyora CLI

Envie falhas em privado pelo canal de segurança do repositório. Inclua versão, plataforma e uma reprodução com dados fictícios. Remova credenciais, tokens, dumps e valores das variáveis antes de partilhar.

O perfil confiável é configurado no sistema do utilizador. O ficheiro do repositório indica a instância esperada e o cliente bloqueia divergências e redireccionamentos. TLS valida o certificado e o hostname. O gestor do sistema guarda a sessão humana com uma chave derivada do URL, issuer e provider. O CLI usa armazenamento em memória para credenciais de workload. Os pedidos de autenticação e de segredos não têm telemetria de conteúdo.

O processo filho recebe apenas os valores necessários para a execução e pode lê-los com as APIs normais do sistema. Um developer que controla a máquina, o código executado ou o processo pode inspeccionar essas variáveis. A aplicação chamada pode também exibi-las em logs, escrevê-las em ficheiros, criar dumps ou passá-las a subprocessos. Limite o acesso às credenciais no backend e reveja a aplicação e o ambiente de execução.

O CLI limpa referências e buffers próprios quando possível. Strings do JavaScript e cópias mantidas pelo runtime, pelas bibliotecas HTTP ou pelo sistema operativo têm ciclo de vida próprio. Se houver comprometimento, revogue a sessão e a machine identity no backend, consulte a auditoria e rode as credenciais externas afectadas.
