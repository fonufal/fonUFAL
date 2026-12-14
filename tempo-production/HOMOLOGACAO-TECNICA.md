# TEMPO — homologação técnica

Registro de 14 de dezembro de 2026. O TEMPO é publicado separadamente do site institucional, em um Cloudflare Worker. Esta documentação não altera o GitHub Pages.

## Versão publicada e verificações

- Versão do Worker: `c7f24c99-e232-4d1f-bd90-623e345bc0c9`. A correção de largura no CSS foi verificada nos arquivos servidos: em emulação de tela de 390 px, a página voltou a ocupar 390 px; a tabela mais larga usa rolagem interna.
- Com os arquivos publicados e uma API simulada, a execução do Chromium confirmou toque, arraste, seleção pelo teclado, salvamento e reabertura do rascunho, limite de submissão, devolução com nota, ressubmissão, homologação, consulta da grade vigente e exportação CSV.
- No ambiente real, o login Google com conta pessoal foi testado no papel não administrativo. Um rascunho voltou a aparecer depois de sair e entrar novamente. Sem sessão, as rotas privadas recusaram acesso.
- A restauração da cópia de segurança foi testada em banco isolado. Não se restaurou a base de produção.

Os testes simulados de interface não substituem as verificações de autenticação nem os testes de persistência e permissões no ambiente real.

## Operação

- Subdiretório do Worker: `tempo-production/`. Configuração e instruções operacionais: [README](README.md). O código e as migrações versionadas permanecem nesta branch.
- Mantenha a configuração da implantação, o acesso por vínculo e as credenciais nos serviços responsáveis. Não registre contas de teste, chaves, exportações ou dados individuais no GitHub.
- Valide a configuração em ambiente isolado, confira a recuperação do backup e confirme a versão publicada antes de anunciar uma atualização. Use apenas dados fictícios para ensaios e não habilite notificações reais durante o teste.
