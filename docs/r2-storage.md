# Integração de imagens com Cloudflare R2

## Arquitetura

O Worker acessa um bucket R2 privado pela binding `IMAGES`. Não há URL pública R2, `r2.dev`, credenciais S3 no Worker ou no frontend. A tabela existente `project_images` guarda somente `project_id`, chave, texto alternativo e ordem; nenhum binário/Base64 é gravado no D1. Não foi necessária migration: o schema `0001` já contém os metadados usados pela integração.

Cada objeto recebe uma chave gerada pelo Worker:

```text
projects/<slug-do-projeto>/<uuid-v4>.<extensão-validada>
```

O nome enviado pelo usuário não participa da chave. O endpoint `GET|HEAD /media/projects/:slug/:uuid.:ext` valida o formato, consulta a chave registrada com prepared statement e exige que o projeto esteja publicado antes de ler o objeto. A rota entrega MIME validado, `nosniff` e cache de uma hora. Chaves desconhecidas, malformadas, órfãs ou de projetos em rascunho retornam `404`.

## Upload e exclusão

`POST /api/admin/projects/:id/images` exige sessão administrativa assinada e mesma origem. Envie `multipart/form-data` com:

- `file`: imagem JPG/JPEG, PNG, WebP ou AVIF;
- `alt_text`: opcional, até 300 caracteres;
- `display_order`: opcional, de 0 a 100000;
- `cover`: opcional, `true` ou `false`.

O Worker limita o corpo enquanto lê o stream (incluindo requests sem `Content-Length`), limita cada arquivo e exige extensão, MIME declarado e assinatura/container compatíveis. O nome precisa ser simples e não pode incluir caminhos. Limite padrão: 5 MiB. `R2_MAX_IMAGE_BYTES` permite configurar de 1 byte a 10 MiB; valores fora desse intervalo bloqueiam upload com erro de configuração. O limite é intencionalmente baixo para limitar a memória usada ao analisar multipart.

O fluxo grava primeiro no R2 e registra no D1. Se a gravação no D1 falhar, o Worker tenta remover o objeto. Se a compensação também falhar, responde `503 image_compensation_failed` para reconciliação. Erros de R2 retornam `503` sem fingir sucesso.

`DELETE /api/admin/images/:id` remove o objeto e, em seguida, atualiza os metadados do D1. A exclusão da capa exige JSON `{ "confirm_cover_removal": true }` (limpa `cover_image`) ou `{ "replacement_image_id": <id> }` para outra imagem do mesmo projeto. Se R2 remover o objeto mas D1 falhar, retorna `503 image_delete_partial_failure`; repetir a exclusão reconcilia a metadata, pois delete R2 é idempotente.

## Configuração local

`wrangler.jsonc` declara a binding `IMAGES` para o bucket `jair-junior-portfolio-images`. Sem a opção `remote: true`, Wrangler usa R2 local para desenvolvimento/testes. Não execute comandos com `--remote` neste fluxo.

Para personalizar o limite, defina `R2_MAX_IMAGE_BYTES` como variável de ambiente do Worker; localmente, use `.dev.vars` (por exemplo, `R2_MAX_IMAGE_BYTES=5242880`). É um limite de configuração, não credencial. Se ausente, o Worker usa 5 MiB.

```powershell
node_modules\.bin\wrangler.cmd d1 migrations apply jair-junior-portfolio --local
node_modules\.bin\wrangler.cmd dev --local --ip 127.0.0.1 --port 8787
# em outro terminal
npm.cmd run test:local-d1
npm.cmd run test:worker
```

## Ativação remota e custos

A ativação remota está pendente. A documentação de início do R2 diz que, para uma conta sem assinatura R2, é necessário concluir checkout para adicionar a assinatura antes de criar buckets. A documentação de ativação via CLI também exige perfil de cobrança existente e método de pagamento. Isso pode permitir cobrança de uso acima do free tier. **Nenhum checkout, método de pagamento, assinatura, bucket, faturamento ou recurso remoto foi criado.**

Limites gratuitos mensais publicados para a classe Standard: 10 GB-month de armazenamento, 1 milhão de operações Classe A e 10 milhões de operações Classe B; egress para internet não é cobrado. A franquia não se aplica a Infrequent Access. Uso acima da franquia é faturável. O changelog da Cloudflare informa que, para novas assinaturas a partir de 1º de janeiro de 2027, o armazenamento Standard acima da franquia passa a US$ 0,0185/GB-month; tarifas de operação e egress permanecem inalteradas. O consumo é compartilhado no nível de conta, então estes limites não são garantidos como disponíveis para este projeto.

Depois de aprovação expressa para ativação remota, ainda será necessário concluir o checkout/assinatura no painel, criar o bucket privado, confirmar a binding `IMAGES` no Worker e validar o fluxo remoto. Não habilitar `r2.dev` nem custom domain público do bucket.
