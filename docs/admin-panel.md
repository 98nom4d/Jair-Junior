# Painel administrativo

## Acesso

O painel está em `/admin/`. Ele não tem login ou cadastro próprios. A aplicação Cloudflare Access e o Worker verificam a sessão e a identidade em cada requisição administrativa; o painel não guarda JWT, senha ou credenciais no navegador. Até a configuração Access estar concluída, o Worker mantém a área fechada.

## Uso

- **Visão geral** apresenta totais publicados, rascunhos e projetos recentes, carregados da API.
- **Projetos** permite filtrar/buscar, editar, publicar/despublicar e salvar a ordem numérica.
- **Novo projeto / Editar** contém categoria, URLs, ordem, status, tecnologias e campos de título, tipo e descrição em espanhol, português e inglês. Campos não são preenchidos com conteúdo inventado.
- **Pré-visualizar** mostra o conteúdo do idioma selecionado antes de publicar.
- **Imagens** permite upload e seleção da capa. Um projeto precisa ser salvo antes de aceitar imagens. A seleção de capa é persistida ao salvar o projeto.
- **Excluir** pede confirmação. A API ainda impede a exclusão do projeto enquanto existirem imagens associadas; remova as imagens primeiro.

Se R2 não estiver configurado/ativo, o upload mostrará erro de indisponibilidade sem afirmar sucesso. As miniaturas de rascunhos passam por `/api/admin/images/:id/content`, que exige Access; a rota pública `/media/...` continua retornando 404 para rascunhos.

## Limites atuais

O painel é a interface do contrato de API existente. Validações de status, traduções, slug, URLs, tecnologia, upload e permissões continuam no Worker. A prévia usa conteúdo do formulário e não substitui a renderização final do site público. A ativação remota de R2 continua pendente de autorização específica para checkout/assinatura e criação do bucket.
