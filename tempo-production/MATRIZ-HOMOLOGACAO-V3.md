# Matriz de rastreabilidade — Calendário, 14/12/2026

Aprovação visual: imagem enviada pela coordenação em 14/12/2026, 18h46, com cabeçalho logotipo + Calendário, fundo branco, apresentação destacada e três listas sem cartões. Implementação na branch calendario-v2. Não representa autorização de implantação ou de abertura de cadastro.

| Decisão | Implementação / verificação exigida |
|---|---|
| Identidade minimalista | SVG oficial preservado; Inter; corpo 16px; listas abertas, divisórias discretas, destaque e único botão principal; sem imitar fontes do site. Capturas Chromium/WebKit. |
| Navegação | Todos os destinos autorizados: Agenda, Sala, Reuniões, Pesquisa, Empréstimos, Planejamento, Gestão; perfil e saída. Mobile barra inferior + Mais; subseções e teclado. |
| Agenda | Próxima apresentação efetivamente registrada, não a próxima reunião vazia. Detalhes focam a reunião. Calendário completo recolhível, filtros e eventos externos preservados. Datas locais. |
| Reuniões | Terças, uma apresentação ativa por data; transação e histórico, remarcação/cancelamento, RSVP, consentimento para material público; agenda e Meet previamente homologados sem alteração de integração. |
| Sala | Previsão diária/semanal nominal deduplicada, gráfico, matriz, exceções, frequência declarada e correção. Não criar reserva de sala nem equiparar previsão a presença efetiva. |
| Planejamento | IC mínimo 40 blocos de 30min por bolsa; multi-projeto não duplica obrigação; presencial/remota/flexível; grade recorrente por semestre; rascunho, aprovação/revisão, histórico e versão vigente. Grade desktop; dia/intervalos e visão semanal mobile. |
| Pesquisa | Atividades, orientações, reservas de equipamentos internos, qualificações, bloqueios, disponibilidade e escopo de projeto preservados. |
| Empréstimos | Apenas membros agenda_members ou coordenação responsável; catálogo de 59 tipos, conferência física antes de aprovação; livros por título livre; datas, justificativa para equipamentos, termo versionado obrigatório, conflitos e histórico. |
| Gestão | Revisão de planejamentos, projetos, integrantes e permissões, empréstimos exclusivos do coordenador. Relatórios/CSV e acervo preservados. Resumo de empréstimos na Agenda sem justificativas/e-mails; não expor terceiros. |
| Segurança | Cadastro fechado; modo de homologação, tokens revogados, sem convites ao grupo; destinatário definitivo fonufal@googlegroups.com; Meet existente; não tocar produção nem Google Groups. |
| Usabilidade | Contraste, teclado, navegação e toque, sem narração ou nova exigência de audição do VoiceOver. Não declarar conformidade integral de acessibilidade. |

A validação funcional local anterior não substitui os novos testes após as mudanças. A migração 0014 é aditiva e ainda não foi aplicada ao Worker existente. Termo é minuta e catálogo físico exige conferência. Testar solicitação e decisão, bloqueio de sobreposição, acesso de não membro e isolamento do resumo, assim como as regressões das páginas antigas. Evidências automatizadas e revisão das capturas são necessárias antes de transferência ao DOT. Não usar dados reais em ensaios. 
