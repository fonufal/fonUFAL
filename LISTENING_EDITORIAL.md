# OUVINDO / LISTENING — protocolo editorial

Fonte canônica: `public/miguel/listening/reviews.json`, branch `main` do repositório fonufal/fonUFAL. Histórico de audição (Plex/Cloudflare) independente das avaliações manuais. Não alterar Worker, D1, webhooks ou histórico para publicar uma avaliação.

## Ao receber impressões e avaliações do proprietário

- Identificar o álbum, artista e ano da edição quando disponível; usar histórico do Plex e fontes confiáveis se houver dúvida. Não confundir faixa com álbum. Não inventar identificadores, datas, anos ou dados ausentes.
- Revisar todo texto ditado, mantendo conteúdo, voz autoral, intensidade dos juízos e língua de origem. Corrigir fluidez, redundância e propriedade estilística; não acrescentar opinião ou fatos que não foram expressos. Preparar tradução fiel PT/EN para a página bilíngue.
- Sugerir uma nota em escala 0,5–5, em passos de 0,5, fundamentada nos comentários do proprietário. A nota interna é inteira de 1 a 10 (dividida por dois na interface). Não usar notas de críticos/público como nota do proprietário. Se ele informar nota explícita, preservá-la. Apresentar texto e nota sugerida para aprovação antes de publicar; pedido de publicação de avaliação já aprovada dispensa nova aprovação.
- Após autorização de publicação, recuperar a versão atual do JSON, localizar avaliação existente por artista/título/ano, atualizar o registro correspondente preservando seu id; não apagar avaliações de outros álbuns. Se edições homônimas forem ambíguas, confirmar. Se não houver nota, rating pode ser null; se houver só nota, reviewPt e reviewEn são vazios. Nenhum registro fictício.
- Usar reviewedOn como a data de avaliação, não como data de audição. Usar ano null quando desconhecido. IDs estáveis em slug, únicos; não incluir credenciais, dados privados ou URLs locais. Campo cover opcional, exclusivamente caminho validado /cover/ seguido do hash SHA-256 de 64 caracteres hexadecimais retornado pelo Worker.
- Publicar em main com a conexão GitHub fonufal, validar JSON e conferir deploy GitHub Pages. Relatar status efetivo e fornecer o link. Não afirmar que a avaliação foi registrada no Plex: este fluxo publica apenas no site pessoal.

## Esquema

```json
{"version":1,"reviews":[{"id":"exemplo","artist":"Artista","album":"Álbum","year":null,"rating":8,"reviewPt":"Texto em português aprovado.","reviewEn":"Approved English translation.","reviewedOn":"2026-11-28"}]}
```

O exemplo é apenas ilustrativo, nunca publicar como conteúdo. A interface mostra cinco círculos (mesma escala de VENDO), avaliação junto ao álbum quando encontrada e catálogo independente de avaliações. O histórico sem nota permanece sem nota. A ausência do ano nos registros antigos permite correspondência apenas quando não houver ambiguidade entre avaliações.
