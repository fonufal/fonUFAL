# Aviso — Calendário v2

Nesta branch, siga [o protocolo de homologação v2](HOMOLOGACAO-V2.md). As instruções históricas do TEMPO abaixo descrevem a versão anterior e não autorizam seu uso em produção nem intervenção institucional.

# TEMPO — versão autenticada (v0.2, pré-produção)
 
O piloto em public/tempo continua independente. Esta aplicação é servida pelo Worker em sua própria origem HTTPS, não pelo GitHub Pages. Não há dados pessoais, segredos ou credenciais no repositório. Não usar com bolsistas até concluir os testes de aceitação.

## Instalação (administrador de infraestrutura / DOT)
1. Na branch tempo-production, entrar em tempo-production/. Usar Node.js 22+ e Wrangler 4. Executar node --check worker.mjs, node --check assets/app.mjs e node --test worker.test.mjs.
2. Na conta Cloudflare institucional, verificar se já existe um banco isolado chamado tempo-fonufal. Caso não exista, criar com npx wrangler@4 d1 create tempo-fonufal. Substituir o database_id em wrangler.toml pelo UUID retornado. Não reutilizar bancos de outros projetos.
3. Definir a origem HTTPS do Worker (sem barra final) em APP_ORIGIN, na configuração. Usar um endereço workers.dev ou subdomínio institucional verificado. Em Google Cloud Console, configurar credencial OAuth do tipo aplicativo web, consentimento apropriado e URI de redirecionamento exatamente APP_ORIGIN/auth/callback. Permitir apenas os usuários autorizados no período de teste. Google OAuth não precisa de acesso a Gmail, Drive ou Calendar.
4. Configurar por prompt seguro, sem registrar valores em arquivos ou logs: npx wrangler@4 secret put GOOGLE_CLIENT_ID; npx wrangler@4 secret put GOOGLE_CLIENT_SECRET; npx wrangler@4 secret put ADMIN_EMAILS. O último contém os e-mails efetivamente confirmados da coordenação, separados por vírgulas. Não inferir a identidade administrativa.
5. Aplicar a migração: npx wrangler@4 d1 migrations apply tempo-fonufal --remote. Publicar: npx wrangler@4 deploy. Confirmar origem e redirecionamento.
6. Entrar com a conta de coordenação, criar o projeto e semestre de teste e autorizar duas contas Google de teste controladas. Não cadastrar bolsistas ainda.

## Aceitação obrigatória
- Navegação anônima: login disponível; /api/me e /api/plan retornam 401.
- OAuth: e-mail não autorizado rejeitado; contas de teste autorizadas; logout revoga a sessão.
- Conta A: alterar nome, salvar 19,5h em rascunho; servidor rejeita submissão inferior a 20h. Submeter 20h e confirmar persistência em outro navegador autenticado.
- Conta B: verificar que A não aparece. Manipular query scope/email e tentar GET/PUT em recursos administrativos; confirmar 403/404 e ausência de dados alheios.
- Coordenação: homologar, conferir mapa e exportação. A altera a grade, submete; a versão anterior permanece vigente até nova homologação. Devolver para ajustes e verificar histórico.
- Simular alteração concorrente em duas abas: a segunda gravação de versão obsoleta deve receber 409.
- Encerrar semestre; edição proibida no servidor. Revogar B; sessão deixa de funcionar, histórico permanece disponível para coordenação.
- Testar seleção por toque, mouse e teclado, mobile e desktop; confirmar cookies Secure/HttpOnly/SameSite e ausência de dados no localStorage.
- Configurar política de retenção e backups D1, responsáveis e procedimento de restauração antes de produção. Conferir LGPD institucional. Sem coleta de dados particulares de agenda.
- Só após aprovação dos testes, colocar o link autenticado na página institucional (não substituir o piloto antes dessa confirmação).

## Regras
A coordenação tem acesso global aos projetos; o bolsista somente aos próprios vínculos/grades. Cada célula representa 30 min, com validação no servidor. Rascunhos podem ter menos de 20h; submissão não. Alterações de grade preservam a versão homologada vigente. A API utiliza versão otimista para impedir sobrescrita concorrente. O banco registra histórico por gatilhos SQL. O painel exibe as pendências, mas notificações automáticas por e-mail ainda não estão ligadas. Histórico exibido limitado aos 200 registros individuais ou 500 administrativos mais recentes por semestre; banco preserva os demais. Política de retenção, autenticação integrada e testes reais ainda pendentes.

## Homologação fechada
- Mantenha `TEMPO_ENROLLMENT_OPEN = "false"` até decisão explícita da coordenação. Sem a opção exatamente `"true"`, somente contas de coordenação e contas de teste nominadas podem entrar. Cada conta de teste continua precisando de vínculo no D1. Remover um e-mail da lista desativa seu acesso mesmo que ainda tenha sessão.
- Use `TEMPO_TEST_EMAILS` como secret contendo somente dois e-mails de teste controlados, sem bolsistas reais. Pode ficar ausente enquanto a coordenação ainda não tiver confirmado as contas.
- A origem HTTPS declarada em `APP_ORIGIN` é a única aceita. As prévias e os logs de observabilidade ficam desativados por padrão. Não escreva e-mails institucionais de teste, tokens, segredos, exportações ou dados pessoais neste repositório.
- Os testes de unidade e o ensaio SQLite não substituem as verificações de Google OAuth, D1, notificações e restauração em produção.

## Notificações: fila interna, desativada por padrão

A migração 0002 cria uma fila transacional para submissão, mudança de grade já homologada, homologação e pedido de ajustes. O gatilho do D1 registra a versão com chave única dentro da mesma transação do plano. Submeter novamente sem mudar uma grade já submetida não duplica a notificação. Não há endpoint de e-mail, agendamento, provedor instalado ou armazenamento do corpo da mensagem. Nenhum e-mail sai com a migração ou com o deploy.

**Estados de operação.** O produtor fica desligado pela configuração D1 (tempo_notification_settings.enabled=0 na migração) e o modo do consumidor é off. A fila não coleta dados enquanto desligada. Para testar exclusivamente em um D1 local ou de homologação com contas sintéticas, habilite o produtor nesse banco e execute node --test notification-outbox.test.mjs. O modo dry-run do módulo devolve apenas contagens, não altera a fila e não chama transporte. Os testes também usam um transporte em memória que nunca chama serviços de e-mail. Para voltar ao estado desligado, desative o produtor e qualquer invocador futuro. Não remova a tabela ou seu histórico para desligar envios.

**Ativação posterior.** Depois da homologação explícita, escolha um envio institucional autorizado e confirme uma caixa da coordenação já incluída em ADMIN_EMAILS. Implemente um invocador interno que injete o transporte e passe o modo, origem, lista de testes e estado de cadastro; não exponha a função ao navegador. O transporte precisa aceitar AbortSignal (30 s), usar a chave de idempotência de cada mensagem por no mínimo 24 h, devolver sucesso somente com aceitação confirmada e nunca registrar o destinatário ou token nos logs. O fluxo verifica vínculos antes de enviar; em homologação, só processa eventos de contas de teste. Se um retorno for incerto, a fila libera retry com a mesma chave, até seis tentativas e no máximo 24 h de idade do evento; um envio já aceito não pode ser recolhido. Não habilite live até validar com destinatário de teste e verificar fuga por ambiente alternativo, reenvio e revogação em D1 real. A fila armazena e-mails já existentes no D1; defina prazo de retenção e acesso aos registros terminais antes de habilitá-la.

Abertura de período, prazo próximo e planejamento ausente continuam pendentes: não há prazo nem fuso cadastrado na versão atual. Não simule esses eventos com relógio ou cron arbitrários. Este pacote não envia convites.

## Reproduzir a homologação automatizada
Em uma cópia isolada, use Node 22.13 ou superior. Execute `node --test worker.test.mjs worker.integrated.test.mjs notification-outbox.test.mjs`. Para a verificação adicional do D1 emulado, instale `miniflare@5.20261208.1` sem salvar no projeto e inclua `worker.miniflare-fixture.test.mjs` no comando. A suíte usa identidades sintéticas, duas sessões independentes, OAuth interceptado pelo próprio teste e uma caixa de saída fictícia. Ela não conecta ao D1 remoto, não usa dados pessoais e não envia e-mails. Valide separadamente login e cookies com duas contas Google institucionais de teste em navegadores reais.
