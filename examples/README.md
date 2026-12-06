# Exemplos

Depois de criar `keyora.config.json` no directório do projecto, execute os exemplos com uma sessão válida.

```sh
keyora run -- node examples/node/server.js
keyora run -- python examples/python/app.py
keyora run -- java examples/java/Application.java
keyora run -- go run examples/go/main.go
keyora run -- dotnet Application.dll
keyora run -- php artisan serve
```

Configure um segredo fictício chamado `DEMO_VALUE` para comprovar a injecção. Cada exemplo reporta apenas se a variável está disponível.
