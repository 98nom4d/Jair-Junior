# Autenticação administrativa

O painel usa a senha configurada como segredo `ADMIN_PASSWORD` (mínimo de 12 caracteres) e sessões assinadas pelo Worker com HMAC-SHA-256 usando `SESSION_SECRET`. Nenhum valor padrão é fornecido. As sessões expiram em oito horas e usam cookie `__Host-admin_session` com `HttpOnly`, `Secure`, `SameSite=Strict` e `Path=/`. O token é validado no Worker em cada chamada administrativa e sua sessão pode ser revogada no D1 pelo logout.

O Worker armazena apenas HMACs opacos dos identificadores das sessões e da origem usada para limitação de login. Senhas, tokens de sessão e endereços IP não são armazenados em texto aberto. O limite é de cinco senhas incorretas por origem em uma janela de quinze minutos. Na Cloudflare, `CF-Connecting-IP` é preenchido pela borda; desenvolvimento local usa a origem `unknown` caso esse cabeçalho não seja definido.

## Configuração local

Crie um `.dev.vars` ignorado pelo Git, com valores escolhidos pelo administrador:

```dotenv
ADMIN_PASSWORD="<senha forte escolhida pelo administrador>"
SESSION_SECRET="<valor aleatório de pelo menos 32 bytes>"
```

Gere o segredo localmente:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Use a saída como `SESSION_SECRET`. Não coloque valores reais em arquivos rastreados, HTML ou JavaScript. Depois aplique as migrations D1 localmente e inicie `wrangler dev --local`.

## Configuração posterior no Worker remoto

Configure ambos como Worker Secrets, não como `vars`:

```powershell
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
```

Wrangler solicita cada valor de forma interativa. Publique somente após a configuração dos dois segredos e a aplicação da migration `0003_admin_sessions.sql` no banco pretendido. A configuração desses segredos e qualquer publicação são operações remotas; não foram executadas nesta alteração.

## Endpoints

- `POST /api/auth/login` recebe `{ "password": "..." }`, valida `Origin`, aplica o limite de tentativas e emite o cookie seguro.
- `GET /api/auth/session` informa `{ "authenticated": true|false }` sem expor o token.
- `POST /api/auth/logout` valida `Origin`, revoga a sessão no D1 e limpa o cookie.
- Todas as rotas `/api/admin` e `/api/admin/*` exigem assinatura e sessão D1 válidas. A página `/admin/` e seus assets entregam somente a estrutura do login; chamadas diretas sem sessão recebem `401`.

Esquemas inválidos ou ausentes geram `503 auth_not_configured`; credencial errada gera `401`; limite atingido gera `429` com `Retry-After`. A API administrativa falha fechada. O browser envia cookies same-origin automaticamente, e o painel não grava senha nem sessão em armazenamento web.

## Testes

`npm run test:worker` executa testes locais de senha correta/incorreta, configuração ausente, validade/expiração/alteração de sessão, logout, acesso direto à API, limitação de tentativas, Origin, rotas públicas e CRUD. `npm run test:local-d1` valida migrations e endpoints com o Worker local em execução sem autenticação configurada; nesse modo o login permanece indisponível e a API administrativa permanece fechada.

Não há autenticação Cloudflare Access obrigatória no Worker. Se existir uma aplicação Access antiga protegendo o hostname no painel, ela precisa ser removida ou ajustada manualmente para permitir acesso público ao site e à tela de login.
