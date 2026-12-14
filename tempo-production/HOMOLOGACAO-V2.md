# Calendário fonUFAL — protocolo de implantação e homologação v2

Estado: NÃO LIBERADO PARA PRODUÇÃO. Desenvolvimento congelado para correções e homologação. Código funcional de referência: be2d1600495d538ea10368a1548c317955a56cf3. A aprovação de backend não autoriza implantação definitiva.

## Gate 1 — código e interface
- Consultar GitHub Actions 49339550597 (e 49338583083 para a revisão anterior). Exigir conclusão success na revisão de código efetivamente implantada.
- Arquivar logs, capturas desktop/mobile, accessibility.json. Inspecionar telas efetivas, não apenas ausência de overflow. Corrigir falhas antes de publicar.
- Verificar todas as violações axe e itens incomplete manualmente. Validar WCAG 2.2 AA por teclado, ampliação, leitores de tela, contraste, erros, foco, toque e teclado virtual. Testes automatizados não certificam WCAG.
- Conferir Newsreader, Inter, JetBrains Mono em rede real, português brasileiro, fuso America/Maceio, 24h. Revisar títulos e mensagens; sem textos promocionais. Testar 320/390/430/1280 px e Mac/iPhone/Android quando disponíveis.
- Não acrescentar funcionalidades durante o gate.

## Gate 2 — isolamento e restauração
- Usar somente infraestrutura Cloudflare já autorizada pelo proprietário, sem intervenção da UFAL, DNS, aquisição, novos custos ou troca de permissões. A conta pessoal é a referência administrativa; preservar configuração da produção.
- Provisionar um Worker de homologação com origem e D1 distintos da produção. Não reutilizar UUID, sessões, secrets ou cron de produção. No Google OAuth usar apenas as contas controladas e autorizadas, com redirect URI exato da origem de homologação.
- Exportar backup do banco vigente sem expor dados ou credenciais. Guardar no Drive privado; restaurar numa instância isolada de acesso restrito. Não usar dados privados restaurados para sincronização Google; para testes externos, usar outro banco exclusivamente fictício.
- Conferir a tabela de migrações D1 e executar somente as pendentes, em ordem 0001–0013. Não reaplicar ALTER TABLE já executado. A migração 0009 falha se houver reservas futuras concorrentes; parar, registrar e pedir decisão de conciliação, sem excluir registros. Conferir contagens, integridade referencial, grades, histórico, sessões, perfis e bolsas antes/depois.
- Configurar TEMPO_AGENDA_ENABLED=true e CALENDAR_V2_ENABLED=true apenas em homologação, TEMPO_ENROLLMENT_OPEN=false, TEMPO_EMAIL_MODE=off, TEMPO_CALENDAR_MODE=off, CALENDAR_SYNC_APPROVED=false. Não habilitar Resend nem seu produtor. Verificar restauração em outra instância; manter plano de retorno à versão e ao banco anteriores.
- Testar acesso anônimo 401, acesso não autorizado, duas identidades, revogação em sessão aberta, perfis IC/pós/pesquisador/colaborador, 20h por bolsa e sobreposição, homologação e manutenção da versão vigente, concorrência de versões, delegações por projeto/recurso/reunião e rejeição de acessos indevidos, reserva exclusiva de terça, cancelamento, remarcação atômica, histórico, frequência, exportação, relatórios e restrições de projeto. Usar dados fictícios e não registrar senhas/tokens.

## Gate 3 — Google e site, em ambiente isolado
- O modo test exige CALENDAR_V2_ENABLED=true, TEMPO_ENROLLMENT_OPEN=false e TEMPO_TEST_CALENDAR_ID de calendário secundário dedicado (sufixo @group.calendar.google.com). Criar calendário privado de homologação, sob a conta do grupo, sem compartilhamento público. Verificar ID e propriedade antes de configurar. Não usar o calendário principal, um calendário secundário de trabalho nem IDs de terceiros.
- Configurar OAuth Calendar separado do login, com escopo mínimo calendar.events e refresh token em secrets; validar autorização e renovação, sem expor credenciais. Configurar TEMPO_MEET_URL com sala existente, validada pela conta pessoal. Não criar uma sala por reunião.
- Configurar TEMPO_CALENDAR_MODE=test e CALENDAR_SYNC_APPROVED=false. Ativar exclusivamente o agendamento do sincronizador no Worker isolado. O código força visibilidade private, remove convidados e localização, usa sendUpdates=none e prefixo [Homologação], não permite requests fora do calendário selecionado. Portanto a fase não envia e-mail, não alimenta o site e não valida entrega de convites reais.
- Executar ensaios criação/atualização/retirada de evento, duplicidade, conflito externo, importação de evento de teste apropriado, restrições, UTC/local e falha temporária. Validar convites e Meet apenas em ensaio separado autorizado, com destinatário controlado pelo proprietário e calendário de teste; não convidar o grupo nem publicar link de Meet. Não modificar o calendário real. Conservar provas sem segredos e limpar eventos fictícios após conclusão.
- Verificar leitura do ICS existente e prefixo fonUFAL: no site (rebuild diário 09:00 UTC / 06:00 Maceió). Não alterar main nem forçar publicação. Confirmar que eventos internos e material não autorizado nunca saem para o calendário público. Antes de futura ativação, reconciliar eventos já existentes sem sobrescrevê-los ou duplicá-los.

## Gate 4 — aceite e produção
- Entregar URL de homologação e evidências ao coordenador. Solicitar aprovação específica do design, operação externa e abertura aos integrantes. Não considerar o simples êxito de testes como aprovação estética.
- Somente após aprovação expressa, definir plano de implantação e backup/restauração; revisar termos, privacidade, retenção, responsáveis e acesso. A publicação real exige CALENDAR_SYNC_APPROVED=true em modo live, calendário do grupo e convite fixo do grupo. Nenhuma ativação de live ou abertura está autorizada por este protocolo. Não remover a instância antiga até verificação de regressão e aprovação.
- Registrar cada etapa, SHA, IDs dos runs, versão do Worker/D1, resultados, bloqueios e rollback no Drive pessoal privado. Não armazenar registros reais no GitHub.
