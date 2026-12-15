# Solicitações de acesso ao Calendário fonUFAL

Fluxo separado da abertura do cadastro: o solicitante confirma a identidade no Google, mas não ganha sessão nem acesso à agenda até decisão. A coordenação recebe um único aviso por solicitação; o link abre o pedido mesmo depois de autenticar-se. Aprovar, recusar e revogar exigem sessão administrativa e envio explícito do formulário na origem do Calendário. Abrir, encaminhar ou pré-visualizar o link não muda permissões. O acesso concedido é à agenda, não a dados de projetos, a relatórios privados ou a funções administrativas.

A fila administrativa permanece disponível se o aviso não for entregue. O envio usa destinatário fixo já autorizado como administrador, chave de idempotência, no máximo três tentativas espaçadas e nenhum envio ao solicitante ou ao Google Groups. Não altera os modos de e-mail e sincronização existentes. Repetições pendentes não criam novos pedidos. O cron tenta entregar avisos pendentes (até três tentativas, dentro de 23 horas da primeira tentativa, espaçadas em pelo menos dez minutos). A fila administrativa indica falhas de aviso. Pedido negado informa a decisão ao próprio titular autenticado; após 90 dias o registro pode expirar. Pedido revogado pode ser solicitado novamente com novo identificador; a revogação anterior é preservada e seu link não pode aprovar a nova solicitação. A plataforma registra decisão, identidade da coordenação e momento; revogar invalida as sessões do solicitante sem remover vínculos independentes.

## Implantação
1. Confirmar que o OAuth deste ambiente aceita contas Google fora dos testadores existentes. A solicitação também passa pelo OAuth: não presumir bloqueio por modo Testando: verificar a exceção dos escopos openid, email e profile e testar uma conta controlada fora da lista.
2. Aplicar as migrações pendentes `0016_access_requests.sql` e `0017_access_request_retry.sql` em ordem após verificar o ponto de restauração. Não ativar antes da migração.
3. Homologar com duas identidades controladas. Confirmar que a conta solicitante não entra antes da decisão e que o titular vê somente sua agenda após a concessão. Confirmar que abrir o link não aprova o pedido e que a revogação invalida a sessão.
4. Configurar `ACCESS_REQUESTS_ENABLED=true`, `ACCESS_REQUESTS_EMAIL_MODE=resend`, `ACCESS_REQUESTS_NOTIFY_TO` como a conta autorizada da coordenação, `ACCESS_REQUESTS_FROM` como o remetente autorizado e `ACCESS_REQUESTS_RESEND_KEY` como segredo dedicado. Não reutilizar credenciais em logs nem mudar DNS sem autorização. Validar um único aviso real, exclusivamente à coordenação.
5. Manter `TEMPO_ENROLLMENT_OPEN=false`, preservar a lista atual e não ativar outros envios ou a sincronização. A operação pode ser revertida desabilitando `ACCESS_REQUESTS_ENABLED` e mantendo a tabela de auditoria.

## Testes locais
`TEMPO_D1_DEPS=/caminho/das/dependencias node --test access-requests.miniflare.test.mjs`. O banco é isolado, e as respostas Google e de envio são simuladas. Não equivale a homologação de entrega real.

## Privacidade e retenção
Página de apresentação pública em `/sobre`, política em `/privacidade` e termos em `/termos`. O rodapé da tela de entrada aponta para as três páginas. Nome e contato da política foram confirmados pelo responsável. Os links não dependem de autenticação e a abertura das páginas não habilita pedidos nem concede acesso.

Pedidos recusados expiram após 90 dias da decisão no banco ativo. O agendamento de produção deve disparar o handler a cada 15 minutos (`*/15 * * * *`); o expurgo só opera com o módulo ligado e a tabela migrada. Manter os modos de notificações institucionais e sincronização Google desligados, conforme a autorização vigente. O teste em D1 verifica o instante do corte, idempotência e preservação de pendentes, aprovados e revogados. Ao restaurar backup, reaplicar a regra de expurgo antes de habilitar a fila restaurada.

O cron de 15 minutos atende tanto expurgo quanto reenvio, sem ativar Calendar ou e-mail institucional. Validar falha transitória, repetição e link antigo em D1 isolado. Não aplicar migrações automaticamente em produção.
