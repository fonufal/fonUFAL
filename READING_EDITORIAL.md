# LENDO / READING — fluxo editorial
Fonte única: public/miguel/reading/books.json. As páginas PT/EN são estáticas e usam o mesmo JSON.
- Ao informar uma leitura atual, identificar obra e autor, verificar metadados em fontes bibliográficas/editoriais, criar um id estável ou atualizar a obra existente. Não presumir a data de início nem a edição lida.
- Impressões intermediárias: editar apenas o texto ditado pelo leitor, preservando sentido e voz; traduzir para inglês; acrescentar notas datadas e, se informada, posição de leitura. Não publicar perguntas, interpretações produzidas pelo assistente ou conversas privadas. Não atribuir nota intermediária automaticamente.
- Avaliação final: revisar o relato do leitor e traduzir; sugerir classificação 0–10 coerente com o relato e confirmar a nota antes de publicar se não houver autorização clara para atribuí-la. Quando o leitor autorizar classificação automática, publicar a nota sugerida. Atualizar o mesmo registro, preservar notas e histórico Git. Registrar conclusão apenas quando informada; não duplicar obras.
- Validar JSON, conteúdo PT/EN, status, datas, links e leitura do commit; conferir publicação GitHub Pages quando possível. Não afirmar publicação confirmada sem verificação.
- Não armazenar transcrições integrais de livros ou fotos de páginas.

- Capas: registrar `cover.src` de fonte editorial ou bibliográfica associada à edição identificada, `cover.alt` em PT/EN e, quando disponível, ISBN e URL alternativa da mesma edição. Não presumir que a edição ilustrada seja necessariamente a lida. Usar proporções originais e omitir a imagem se não carregar.

- Priorizar capas frontais planas, sem fundo, moldura, publicidade ou perspectiva 3D. Consultar Skoob para edições brasileiras e Open Library Covers API pelo ISBN para outras edições, verificando visualmente a imagem antes de publicar. Evitar fallback não verificado.

- Capas: para evitar bloqueios de hotlink, definir `cover.local` como `covers/<id>.jpg` e `cover.src` como URL direta da capa JPEG verificada. O postbuild baixa e valida o JPEG, dimensões e tamanho, grava-o dentro de `dist/miguel/reading/` e interrompe a implantação caso a capa não possa ser obtida. O navegador prioriza a cópia local em ambas as línguas.
