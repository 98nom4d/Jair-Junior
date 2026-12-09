# Painel administrativo

## Acesso

O painel está em `/admin/` e apresenta um formulário de senha. O Worker verifica um cookie HttpOnly assinado e uma sessão vigente no D1 em cada requisição administrativa. A senha e o token não são guardados no armazenamento do navegador. Configure os segredos `ADMIN_PASSWORD` e `SESSION_SECRET`; consulte [autenticação administrativa](./admin-authentication.md).

## Uso

- **Visão geral** apresenta totais publicados, rascunhos e projetos recentes, carregados da API.
- **Projetos** permite filtrar/buscar, editar, publicar/despublicar e salvar a ordem numérica.
- **Novo projeto / Editar** contém categoria, URLs, ordem, status, tecnologias e campos de título, tipo e descrição em espanhol, português e inglês. Campos não são preenchidos com conteúdo inventado.
- **Pré-visualizar** mostra o conteúdo do idioma selecionado antes de publicar.
- **Imagens** permite upload e seleção da capa. Um projeto precisa ser salvo antes de aceitar imagens. A seleção de capa é persistida ao salvar o projeto.
- **Excluir** pede confirmação. A API ainda impede a exclusão do projeto enquanto existirem imagens associadas; remova as imagens primeiro.

Se R2 não estiver configurado/ativo, o upload mostrará erro de indisponibilidade sem afirmar sucesso. As miniaturas de rascunhos passam por `/api/admin/images/:id/content`, que exige sessão; a rota pública `/media/...` continua retornando 404 para rascunhos.

## Limites atuais

Validações de status, traduções, slug, URLs, tecnologia, upload e permissões continuam no Worker. A prévia usa conteúdo do formulário e não substitui a renderização final do site público. A ativação remota de R2 continua pendente de autorização específica para checkout/assinatura e criação do bucket.
