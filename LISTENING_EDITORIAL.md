# OUVINDO / LISTENING — protocolo editorial

Fonte canônica: `public/miguel/listening/reviews.json`, branch `main` do repositório fonufal/fonUFAL. Histórico de audição (Plex/Cloudflare) independente das avaliações manuais. Não alterar Worker, D1, webhooks ou histórico para publicar uma avaliação. A sincronização de notas com Plex usa fila privada independente.

## Ao receber impressões e avaliações do proprietário

- Identificar se a avaliação é de faixa ou álbum, o título, o artista, o álbum e o ano da edição quando disponível; usar histórico do Plex e fontes confiáveis se houver dúvida. Não confundir faixa com álbum. Não inventar identificadores, datas, anos ou dados ausentes.
- Revisar todo texto ditado, mantendo conteúdo, voz autoral, intensidade dos juízos e língua de origem. Corrigir fluidez, redundância e propriedade estilística; não acrescentar opinião ou fatos que não foram expressos. Preparar tradução fiel PT/EN para a página bilíngue.
- Sugerir uma nota em escala 0,5–5, em passos de 0,5, fundamentada nos comentários do proprietário. A nota interna é inteira de 1 a 10 (dividida por dois na interface). Não usar notas de críticos/público como nota do proprietário. Se ele informar nota explícita, preservá-la. Apresentar texto e nota sugerida para aprovação antes de publicar; pedido de publicação de avaliação já aprovada dispensa nova aprovação.
- Após autorização de publicação, recuperar a versão atual do JSON, localizar avaliação existente por tipo/artista/álbum/ano e título da faixa (quando aplicável), atualizar o registro correspondente preservando seu id; não apagar avaliações de outros álbuns. Se edições homônimas forem ambíguas, confirmar. Se não houver nota, rating pode ser null; se houver só nota, reviewPt e reviewEn são vazios. Nenhum registro fictício.
- Usar reviewedOn como a data de avaliação, não como data de audição. Usar ano null quando desconhecido. IDs estáveis em slug, únicos; não incluir credenciais, dados privados ou URLs locais. Campo cover opcional, exclusivamente caminho validado /cover/ seguido do hash SHA-256 de 64 caracteres hexadecimais retornado pelo Worker.
- Publicar em main com a conexão GitHub fonufal, validar JSON e conferir deploy GitHub Pages. Relatar status efetivo e fornecer o link. Após aprovação e quando houver nota e pedido de sincronização, seguir o protocolo PLEX_RATINGS.md no repositório privado fonufal/cinema-arquivo-privado. Criar solicitação privada separada e verificar recibo; não afirmar gravação no Plex sem confirmação. Nunca enviar a resenha textual ao Plex nem alterar metadados discográficos.

## Esquema

```json
{"version":1,"reviews":[{"id":"exemplo","artist":"Artista","album":"Álbum","year":null,"rating":8,"reviewPt":"Texto em português aprovado.","reviewEn":"Approved English translation.","reviewedOn":"2026-11-28"}]}
```

O exemplo é apenas ilustrativo, nunca publicar como conteúdo. A interface mostra cinco círculos (mesma escala de VENDO), avaliação junto ao álbum quando encontrada e catálogo independente de avaliações. O histórico sem nota permanece sem nota. A ausência do ano nos registros antigos permite correspondência apenas quando não houver ambiguidade entre avaliações.

## Versão 2 — faixas e álbuns
`version: 2`; cada avaliação inclui `kind: "album"` ou `kind: "track"`. Para faixa, incluir `track` com o título exato e manter `album` com o título do álbum. Registros v1 são tratados como álbum. Uma avaliação de faixa nunca se torna nota de álbum, nem vice-versa. Usar a mesma escala e regras de aprovação. A nota é pessoal, não agregada.

## Apresentação na página OUVINDO / LISTENING

- Em reprodução, última reprodução, álbuns recentes e histórico: somente notas quando houver correspondência, sem repetição da resenha textual.
- Em Minhas avaliações / My reviews: sem descrição redundante da escala; capa, metadados e nota, seguidos de resenha com prévia de até três linhas, expansível por Ler mais / Read more. O texto usa toda a largura e preserva parágrafos e ênfase tipográfica; notas sem resenha não exibem botão.

## Ordenação e paginação (12/12/2026)
- `reviews.json` mantém a sequência de aprovação/publicação em ordem inversa: insira cada nova avaliação no início de `reviews`. Em uma reavaliação com nova data de aprovação, mova o registro atualizado para o início, preservando o ID; correções editoriais sem nova avaliação preservam data e posição. Não inventar horários para avaliações antigas. `reviewedOn` permanece uma data de calendário, sem horário.
- Ambas as interfaces ordenam por `reviewedOn` decrescente, preservando a ordem do JSON em caso de empate (sem desempate alfabético).
- Minhas avaliações / My reviews mostra no máximo três avaliações recentes (álbuns ou faixas), com link permanente para o acervo completo no idioma da página. Nenhuma avaliação é excluída da fonte canônica ou da correspondência de notas no histórico ao sair da vitrine.
- Avaliações / Reviews mostra todos os tipos por padrão, com busca e filtros por tipo/nota; os resultados filtrados são paginados em blocos não cumulativos de 20 registros (Anterior/Próxima). Alterar um filtro retorna à primeira página. A paginação dos artistas e o histórico de audição permanecem independentes.

## Favoritos automáticos (12/12/2026)
- A página Favoritos / Favorites reúne a seleção publicada do Plex com os álbuns de `reviews.json` cuja nota pessoal seja 9 ou 10 (4,5 ou 5 na interface). Aplica-se às avaliações anteriores e futuras automaticamente, sem alterar o snapshot Plex. Avaliações de faixa não promovem o álbum. Não duplicar a mesma edição; preservar edições distintas e favoritos Plex preexistentes. Se uma nota pessoal cair abaixo de 4,5, o álbum sai da seleção automática, salvo se continuar favorito no Plex. O envio de notas ou favoritos ao servidor Plex segue seu protocolo próprio e não é implicado por esta regra.
