# Revisão gráfica e de navegação (dezembro de 2026)

Solicitação da coordenação: preservar somente o logotipo como elemento de identidade obrigatório; melhorar legibilidade e simplicidade em desktop e mobile. Não criar áudio, textos especiais de VoiceOver nem exigir nova audição para a homologação desta revisão; preservar HTML semântico, rótulos existentes e foco de teclado.

Auditoria de capturas anteriores (842b6a4, WebKit 390px e Chromium desktop): títulos Newsreader grandes com contraste de peso excessivo em relação ao corpo; textos auxiliares de 10–13px; menus reduzidos para cinco ou seis itens em uma linha; indicadores do gráfico muito pequenos pela escala do SVG; excesso de linhas divisórias e pouco contraste hierárquico; formulários e relatórios sem distinção clara de superfícies. 

Alterações: Inter/sans-serif, corpo 16px e textos auxiliares de 14–15px; títulos 28–38px e hierarquia consistente; superfícies claras neutras, bordas sutis, azul sóbrio, espaçamento, cartões informacionais e controles de 44px onde a geometria permite. Menu desktop horizontal com espaço; mobile grade de três colunas com rótulos legíveis e sem rolagem horizontal. Rótulos do gráfico maiores e menos densos; contraste de níveis de ocupação ajustado. Aba Empréstimos e gestão administrativa. Manter funcionalidades anteriores e comportamento nativo de teclado e acessibilidade, sem narração nem novos textos destinados exclusivamente a VoiceOver.

A implantação vigente não foi alterada. Gate: CI da nova revisão, inspeção das capturas, teste dos formulários e aprovação visual da coordenação. Não encaminhar implantação ao DOT nesta etapa.
