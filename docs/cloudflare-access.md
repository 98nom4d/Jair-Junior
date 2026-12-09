# Proteção administrativa com Cloudflare Access

Este procedimento prepara uma futura configuração; nenhum aplicativo Access foi criado nem alterado nesta etapa. O Worker continua bloqueando todas as rotas administrativas enquanto as três variáveis Access estiverem vazias ou incompletas.

## Aplicação e destinos

Crie uma única aplicação **Self-hosted** em **Zero Trust > Access controls > Applications > Create new application**. Use o hostname real do Worker depois que ele existir (por exemplo, `<worker>.<subconta>.workers.dev`). Não use proteção no nível do Worker nem em todo o hostname: isso também exigiria autenticação na página pública.

Na aplicação, adicione destinos com os caminhos abaixo. O caminho sem `*` e o caminho com `/*` são ambos necessários, pois o curinga não inclui o caminho pai:

- `https://<worker-host>/admin`
- `https://<worker-host>/admin/*`
- `https://<worker-host>/api/admin`
- `https://<worker-host>/api/admin/*`

Configure uma política **Allow** com a regra **Include > Emails > is > `<EMAIL_ADMIN_EXATO>`**. Não use domínio de e-mail, `Everyone`, regra de bypass, nem outra política Allow. Access nega por padrão quem não corresponde a uma política Allow. Se o provedor de identidade solicitar, habilite um IdP que valide exatamente o e-mail permitido; não cadastre uma senha no portfólio.

Mantenha os quatro caminhos dentro de uma única aplicação: assim todos usam o mesmo `ACCESS_AUD` que o Worker compara. Após a criação, confira que o hostname público e os caminhos correspondem aos do Worker implantado. Para um domínio próprio futuro, adicione os destinos correspondentes à mesma aplicação e mantenha o mesmo audience.

## Variáveis do Worker

Configure em **Workers & Pages > jair-junior-portfolio > Settings > Variables and Secrets** (os nomes do menu podem variar) ou em `.dev.vars` somente para simulações locais:

| Variável | Como obter | Valor esperado |
| --- | --- | --- |
| `ACCESS_TEAM_DOMAIN` | Zero Trust > Settings mostra o team domain. | URL completa, por exemplo `https://<team-name>.cloudflareaccess.com` |
| `ACCESS_AUD` | Zero Trust > Access controls > Applications > editar a aplicação > Additional settings > Application Audience (AUD) Tag. | O AUD daquela única aplicação Access |
| `ADMIN_EMAIL` | Defina manualmente o endereço exato que foi incluído na regra Allow. | Mesmo endereço autorizado, sem espaços; comparação do Worker ignora maiúsculas/minúsculas |

Esses valores são configuração do servidor. Não coloque token, AUD, domínio do team, segredo, nem cabeçalho `Cf-Access-Jwt-Assertion` no HTML ou no JavaScript cliente. Não comite `.dev.vars`.

## Verificações no Worker

Todas as requisições para `/admin`, `/admin/*`, `/api/admin` e `/api/admin/*` passam pela verificação JWT no Worker, inclusive se alguém chamar a API diretamente sem abrir o painel. A proteção de borda do Access é uma camada adicional; ela não substitui esta verificação.

O Worker exige o cabeçalho `Cf-Access-Jwt-Assertion`, JWT RS256 e `kid` conhecido no JWKS do team. Verifica assinatura com a chave pública obtida de `ACCESS_TEAM_DOMAIN/cdn-cgi/access/certs`, `iss` igual ao issuer configurado, `aud` contendo exatamente o `ACCESS_AUD`, `exp` inteiro e futuro, `nbf`/`iat` quando presentes, e `email` igual ao `ADMIN_EMAIL`. Token ausente/malformado/inválido/expirado recebe `401`; identidade diferente recebe `403`; Access não configurado recebe `503`; falha ao buscar/verificar chaves recebe `503` (fail closed).

Mutação da API também exige `Origin` idêntica à origem da requisição, JSON e método permitido. Não há CORS habilitado; `OPTIONS` não recebe preflight permissivo. A listagem administrativa GET só retorna dados a quem passou pelo JWT. Não envie cabeçalhos de autorização a outro domínio.

## Testes locais

Os testes de Worker criam uma chave RSA descartável apenas em memória, servem um JWKS simulado e assinam tokens de teste. Eles não acessam credenciais nem a conta Cloudflare:

```powershell
npm run test:worker
```

Os casos cobrem identidade permitida, e-mail diferente, assinatura inválida, issuer/audience incorretos, token expirado, token ausente/malformado, acesso direto à API, mutação cross-origin, métodos sem suporte e ausência de CORS. O teste de integração D1 requer o servidor Worker local e as migrations locais já aplicadas:

```powershell
node_modules\.bin\wrangler.cmd d1 migrations apply jair-junior-portfolio --local
node_modules\.bin\wrangler.cmd dev --local --ip 127.0.0.1 --port 8787
# em outro terminal
npm run test:local-d1
```

Sem valores Access locais, `/admin/*` e `/api/admin/*` devem permanecer fechados. A simulação unitária assina tokens de teste deliberadamente; ela não simula o fluxo de login do Cloudflare Access.

## Testes remotos após implantação autorizada

Somente depois de um deploy e da criação da aplicação Access autorizados separadamente:

1. Abra `/admin/` sem sessão: Access deve redirecionar ao login. Chame `/api/admin/projects` diretamente sem sessão: Access deve negar ou exigir login.
2. Entre com `<EMAIL_ADMIN_EXATO>`: `/admin/` deve abrir e o GET da API deve responder `200`.
3. Tente entrar com outro endereço: Access deve negar. Se a requisição chegar ao Worker, o JWT assinado com outro e-mail também deve receber `403`.
4. Repita chamadas diretas sem token, com token alterado ou expirado: o Worker deve responder `401` sem consultar dados administrativos.
5. Teste um POST same-origin e depois outro com `Origin` diferente ou ausente: apenas o primeiro pode passar pelas verificações de origem e validação de payload.
6. Teste `OPTIONS` e um método não suportado: não deve haver CORS permissivo nem operação administrativa.

O teste remoto depende de hostname já roteado para o Worker e Access configurado. Não foi realizado nesta etapa para respeitar a restrição de não criar recursos remotos nem publicar.
