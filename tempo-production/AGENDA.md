# TEMPO — agenda do fonUFAL

Branch de desenvolvimento: tempo-agenda. A versão homologada não é modificada.

## Funções

- Agenda coletiva e filtro por período/tipo; reuniões de terça-feira com limite de duração, inscrição, edição, retirada, abertura/encerramento/cancelamento pela coordenação.
- Atividades científicas, seminários de leitura, prazos, recursos e reservas sem sobreposição, orientações em horários disponibilizados, pautas de orientação privadas.
- Acervo de apresentações, sínteses e decisões, exportação CSV; mapa agregado de grades homologadas (contagens inferiores a 3 não exibidas).
- Acesso exclusivo à agenda para integrantes sem obrigação de 20h, sujeito ao bloqueio geral e à lista de homologação.
- Identidade gráfica oficial do fonUFAL, paleta e fontes do site; vista por dia no celular; ações fixas na grade, revisão por cartões.

## Integração com calendário e site

O site atual, em src/utils/calendar.ts, lê o ICS público do Google Calendar gpeffufal@gmail.com e seleciona eventos com prefixo fonUFAL:. A página inicial apresenta três atividades próximas e o workflow website-deploy.yml reconstrói o site diariamente às 09:00 UTC e a cada publicação da main. Não é necessário alterar a main nem criar segunda agenda pública. A atualização do site é periódica, não instantânea.

Os eventos das terças são produzidos a partir de inscrições explicitamente autorizadas para publicação; um evento por reunião, ID determinístico, revisão e ETag, convite fixo a fonufal@googlegroups.com. Grades, perfis, reservas, orientações e registros internos não são publicados. O calendário é público: nome, título, resumo, material e localização devem ser adequados à divulgação. Não publicar links privados ou conteúdo sigiloso. A sala Meet deve ser gerenciada pela conta pessoal indicada pela coordenação; manter controle de admissão e revisar eventual expiração do código. Não gerar Meet a cada evento.

## Homologação e implantação

1. Aplicar 0004 e 0005 em D1 separado, com identidades fictícias. Executar testes de Node e de Chromium/WebKit da branch. Não habilitar cadastro geral nem e-mails.
2. Criar configuração de teste com TEMPO_AGENDA_ENABLED=true e TEMPO_CALENDAR_MODE=off. Usar somente contas autorizadas. Confirmar interface a 320/390/430 px e em Safari/Android físicos; validar teclado, toque, scroll, edição de grade e fluxos de agenda.
3. Autorizar a integração Google com conta do grupo (calendário de escrita gpeffufal@gmail.com), cliente OAuth separado do login dos integrantes, escopo calendar.events, credenciais TEMPO_CALENDAR_CLIENT_ID, TEMPO_CALENDAR_CLIENT_SECRET e TEMPO_CALENDAR_REFRESH_TOKEN apenas em secrets. Não solicitar acesso aos calendários pessoais dos usuários. Confirmar vida útil do refresh token e autorização do calendário; não reutilizar OAuth de identidade. Configurar TEMPO_MEET_URL com link de sala existente/validada pela conta pessoal. Não usar o Google institucional nem modificar DNS.
4. Testar em calendário/conta descartável sem convidados reais antes de ativar a integração: nesta revisão o calendário e convidado reais são fixos, portanto usar mock ou uma cópia isolada do módulo com destino fictício. Confirmar idempotência, conflitos, cancelamentos, atualização de pauta, fuso horário America/Maceio, ausência de dados privados e leitura do ICS. A sincronização é desligada por padrão e requer cron de Worker, por exemplo a cada 15 min, além de TEMPO_CALENDAR_MODE=live. Nunca ativar cron de notificações Resend por consequência desta alteração.
5. A sincronização não sobrescreve eventos existentes de outra origem; detecta sobreposição e sinaliza conflito. Revisar agenda existente antes de criar a série. Para reuniões já cadastradas fora do TEMPO, é necessário um procedimento de adoção explicitamente homologado; não duplicar eventos.
6. Revisar aviso de privacidade/termos para incluir a publicação voluntária de apresentações, Google Calendar, fontes e acesso coletivo; manter documentação no Drive pessoal, sem credenciais nem dados pessoais na branch. Publicar somente após validação e autorização.

## Reserva exclusiva (Calendário v2)
Uma apresentação ativa por terça-feira, independentemente da duração. A confirmação grava a reserva imediatamente; a reunião continua visível. Cancelar libera a vaga, exceto quando a coordenação encerrou as inscrições. Reagendar é atômico: a nova data deve estar disponível, caso contrário a original permanece reservada. A migração 0009 preserva registros históricos e bloqueia a implantação se detectar reservas futuras concorrentes já existentes; resolver essas ocorrências com a coordenação sem excluir automaticamente registros. Os eventos do Google são atualizados pela fila de sincronização; a disponibilidade no Calendário é definida pelo D1, não pelo sucesso da integração externa.

## Homologação Google v2
O modo test, com cadastro fechado, usa exclusivamente calendário secundário de teste e não envia convites. A ativação live da v2 exige CALENDAR_SYNC_APPROVED=true. Siga HOMOLOGACAO-V2.md; as instruções anteriores sobre cópia modificada do módulo estão superadas.
