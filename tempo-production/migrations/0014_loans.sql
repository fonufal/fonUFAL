-- Catálogo inicial: Inventário do Laboratório de Fonética.md, 09/10/2026. IDs internos, não tombamentos.
CREATE TABLE loan_items (
 id TEXT PRIMARY KEY, category TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)), UNIQUE(name,unit)
);
CREATE TABLE loan_terms (version TEXT PRIMARY KEY, body TEXT NOT NULL);
INSERT INTO loan_terms VALUES ('2026-12-v1','Os empréstimos destinam-se a integrantes autorizados do fonUFAL e dependem da confirmação da coordenação e da disponibilidade do item. O pedido não autoriza a retirada.

Na retirada, o integrante e a coordenação conferem a identificação, o estado e os acessórios do equipamento ou exemplar. Utilize o material somente para a finalidade informada e segundo as orientações de manuseio.

O integrante compromete-se a conservar o material, não o repassar a terceiros sem autorização, comunicar imediatamente dano, perda ou defeito e devolver o item e seus acessórios na data combinada. Solicite eventual prorrogação previamente à coordenação.

No caso de equipamentos com armazenamento, preserve os dados de terceiros e siga as orientações de segurança e proteção de dados da pesquisa. Não apague arquivos alheios nem altere configurações sem autorização.

Em caso de avaria, perda ou atraso, a coordenação registrará a ocorrência e avaliará as providências cabíveis segundo as normas institucionais aplicáveis. Este termo não estabelece cobrança automática nem substitui procedimentos patrimoniais da UFAL.

O Calendário registra a identidade autenticada, o item, as datas, a justificativa quando exigida, a versão e a data do aceite, e as decisões da coordenação. Os dados ficam restritos ao solicitante e à coordenação responsável, para gestão e acompanhamento do empréstimo.');
CREATE TRIGGER loan_terms_no_update BEFORE UPDATE ON loan_terms BEGIN SELECT RAISE(ABORT,'immutable_terms'); END;
CREATE TRIGGER loan_terms_no_delete BEFORE DELETE ON loan_terms BEGIN SELECT RAISE(ABORT,'immutable_terms'); END;
CREATE TABLE loans (
 id TEXT PRIMARY KEY, borrower TEXT NOT NULL, borrower_name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN('equipment','book')), item_id TEXT REFERENCES loan_items(id), title TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '',
 pickup TEXT NOT NULL, due TEXT NOT NULL CHECK(due>=pickup), reason TEXT NOT NULL DEFAULT '',
 terms_version TEXT NOT NULL REFERENCES loan_terms(version), accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN('requested','approved','collected','returned','rejected','cancelled')),
 actor TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, confirmed_unit TEXT NOT NULL DEFAULT '', collected_at TEXT, returned_at TEXT,
 CHECK((kind='equipment' AND item_id IS NOT NULL AND length(reason)>0) OR (kind='book' AND item_id IS NULL))
);
CREATE INDEX loan_item_period ON loans(item_id,status,pickup,due);
CREATE INDEX loan_borrower ON loans(borrower,created_at);
CREATE TABLE loan_history(id INTEGER PRIMARY KEY AUTOINCREMENT,loan_id TEXT NOT NULL REFERENCES loans(id),actor TEXT NOT NULL,status TEXT NOT NULL,note TEXT NOT NULL,at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TRIGGER loan_history_insert AFTER INSERT ON loans BEGIN INSERT INTO loan_history(loan_id,actor,status,note) VALUES(NEW.id,NEW.actor,NEW.status,NEW.note); END;
CREATE TRIGGER loan_history_update AFTER UPDATE ON loans WHEN OLD.status<>NEW.status BEGIN INSERT INTO loan_history(loan_id,actor,status,note) VALUES(NEW.id,NEW.actor,NEW.status,NEW.note); END;
CREATE TRIGGER loan_history_immutable_update BEFORE UPDATE ON loan_history BEGIN SELECT RAISE(ABORT,'immutable_history'); END;
CREATE TRIGGER loan_history_immutable_delete BEFORE DELETE ON loan_history BEGIN SELECT RAISE(ABORT,'immutable_history'); END;
CREATE TRIGGER loan_no_delete BEFORE DELETE ON loans BEGIN SELECT RAISE(ABORT,'immutable_loan'); END;
CREATE TRIGGER loan_terms_snapshot BEFORE UPDATE ON loans WHEN OLD.id<>NEW.id OR OLD.borrower<>NEW.borrower OR OLD.borrower_name<>NEW.borrower_name OR OLD.kind<>NEW.kind OR OLD.item_id IS NOT NEW.item_id OR OLD.title<>NEW.title OR OLD.unit<>NEW.unit OR OLD.pickup<>NEW.pickup OR OLD.due<>NEW.due OR OLD.reason<>NEW.reason OR OLD.terms_version<>NEW.terms_version OR OLD.accepted_at<>NEW.accepted_at OR OLD.created_at<>NEW.created_at BEGIN SELECT RAISE(ABORT,'immutable_loan'); END;
CREATE TRIGGER loan_transition BEFORE UPDATE OF status ON loans WHEN OLD.status<>NEW.status BEGIN
 SELECT CASE WHEN NOT ((OLD.status='requested' AND NEW.status IN('approved','rejected','cancelled')) OR (OLD.status='approved' AND NEW.status IN('collected','cancelled')) OR (OLD.status='collected' AND NEW.status='returned')) THEN RAISE(ABORT,'loan_transition') END;
 SELECT CASE WHEN NEW.kind='equipment' AND NEW.status='approved' AND (NEW.confirmed_unit='' OR NEW.confirmed_unit='Unidade a conferir' OR NEW.confirmed_unit IS NOT (SELECT unit FROM loan_items WHERE id=NEW.item_id)) THEN RAISE(ABORT,'loan_unverified') END;
 SELECT CASE WHEN NEW.kind='equipment' AND NEW.status IN('approved','collected') AND NOT EXISTS(SELECT 1 FROM loan_items WHERE id=NEW.item_id AND enabled=1) THEN RAISE(ABORT,'loan_disabled') END;
 SELECT CASE WHEN NEW.kind='equipment' AND NEW.status IN('approved','collected') AND EXISTS(
  SELECT 1 FROM loans l WHERE l.id<>NEW.id AND l.item_id=NEW.item_id AND l.status IN('approved','collected') AND
   ((l.pickup<=NEW.due AND l.due>=NEW.pickup) OR (NEW.status='collected' AND l.status='collected') OR (l.status='collected' AND l.due<date('now','-3 hours')))
 ) THEN RAISE(ABORT,'loan_conflict') END;
END;
CREATE TRIGGER loan_insert_requested BEFORE INSERT ON loans WHEN NEW.status<>'requested' BEGIN SELECT RAISE(ABORT,'loan_transition'); END;
INSERT INTO loan_items(id,category,name,unit,note,enabled) VALUES
('lf-001','Imagem','Filmadora Sony NXCAM (linha HXR; modelo a conferir)','Unidade a conferir','Identificação fotográfica aproximada; registros repetidos.',1),
('lf-002','Imagem','Filmadora Panasonic SDR-SW20','Unidade a conferir','Dois registros fotográficos; quantidade física a conferir.',1),
('lf-003','Imagem','Lente Sony','Unidade a conferir','Modelo a conferir.',1),
('lf-004','Imagem','Filmadora Sony Handycam HDR-PJ10','Unidade a conferir','Registros fotográficos repetidos; quantidade a conferir.',1),
('lf-005','Imagem','Bolsa de câmera Lowepro','Unidade a conferir','',1),
('lf-006','Imagem','Lente Sigma 70–200 mm F2.8 DG DN OS Sports','Unidade a conferir','Somente caixa fotografada; conferir conteúdo antes de habilitar.',0),
('lf-007','Imagem','Lente Sigma 28–105 mm F2.8 DG DN OS Sports','Unidade a conferir','Somente caixa fotografada; conferir conteúdo antes de habilitar.',0),
('lf-008','Imagem','Blackmagic Design Cinema Camera 6K FF','Unidade a conferir','Inventário declara 3 unidades; individualizar após conferência.',1),
('lf-009','Áudio','Gravador Akai 4000DS Mk II','Unidade a conferir','Equipamento analógico; operação e retirada a conferir.',0),
('lf-010','Áudio','Interface Sound Devices USBPre 2','Unidade a conferir','',1),
('lf-011','Áudio','Interface Sound Devices USBPre','Unidade a conferir','',1),
('lf-012','Áudio','Gravador Marantz PMD661','Unidade a conferir','',1),
('lf-013','Áudio','Gravador Tascam DR-40','Unidade a conferir','',1),
('lf-014','Áudio','Kit de microfones de lapela DPA','Unidade a conferir','Inventário registra duas caixas vazias, não microfones.',0),
('lf-015','Áudio','Amplificador Aphex HeadPod 4','Unidade a conferir','',1),
('lf-016','Áudio','Câmera de segurança Amcrest ProHD IP3M-941B','Unidade a conferir','Uso de segurança; não disponível por padrão.',0),
('lf-017','Áudio','Protetor de vento para microfone (deadcat)','Unidade a conferir','',1),
('lf-018','Áudio','Microfone de mão dinâmico sem fio','Unidade a conferir','Inventário declara 2 unidades; conferir modelo.',1),
('lf-019','Áudio','Microfone Audio-Technica ATR1200','Unidade a conferir','',1),
('lf-020','Áudio','Monitor ativo M-Audio BX8 D2','Unidade a conferir','Inventário declara 2 unidades; retirada a confirmar.',0),
('lf-021','Áudio','Blackmagic ATEM Microphone Converter','Unidade a conferir','Retirada a confirmar.',0),
('lf-022','Áudio','Sistema de lapela sem fio Sennheiser AVX','Unidade a conferir','Inventário declara 4 unidades; quantidade atual e condição a conferir.',1),
('lf-023','Áudio','Headset Nady HM-10','Unidade a conferir','',1),
('lf-024','Suportes','Tripé para áudio/vídeo','Unidade a conferir','Dois registros; individualização a conferir.',1),
('lf-025','Suportes','Cabeça Manfrotto MVH502AH Pro Video Head','Unidade a conferir','',1),
('lf-026','Suportes','Tripé E-Image AT7402A / GH03','Unidade a conferir','Inventário declara 4 unidades; individualizar após conferência.',1),
('lf-027','Acessórios','Cartões MicroSD','Unidade a conferir','Inventário declara 2; verificar dados e capacidade antes de liberar.',0),
('lf-028','Acessórios','Cartões SD e adaptadores MicroSD','Unidade a conferir','Inventário declara 4; verificar dados antes de liberar.',0),
('lf-029','Acessórios','Carretel de fita magnética','Unidade a conferir','Material de acervo; não disponível por padrão.',0),
('lf-030','Acessórios','Grampos 26/6','Unidade a conferir','Consumível, não empréstimo.',0),
('lf-031','Acessórios','Leitor Cielo ZIP','Unidade a conferir','Inventário declara 2; não destinado a empréstimo por padrão.',0),
('lf-032','Acessórios','Ar-condicionado Agratto LIV Inverter','Unidade a conferir','Equipamento fixo.',0),
('lf-033','Acessórios','Alicate descascador Klein Tools','Unidade a conferir','',1),
('lf-034','Acessórios','Power bank','Unidade a conferir','',1),
('lf-035','Acessórios','Carregador de pilhas','Unidade a conferir','Inventário declara 2 unidades.',1),
('lf-036','Acessórios','HD externo WD Elements Portable','Unidade a conferir','Conferir dados e autorização antes de liberar.',0),
('lf-037','Acessórios','Controle remoto Epson 154720001','Unidade a conferir','',1),
('lf-038','Acessórios','Adaptadores de tomada','Unidade a conferir','Inventário declara 5 unidades.',1),
('lf-039','Acessórios','Pontas descartáveis Etymotic ER1-14A','Unidade a conferir','Consumível; não empréstimo.',0),
('lf-040','Transporte','Maleta rígida Platt Cases','Unidade a conferir','',1),
('lf-041','Transporte','Mochila porta-notebook Soft Case','Unidade a conferir','',1),
('lf-042','Transporte','Caixas organizadoras','Unidade a conferir','Inventário declara 2 unidades.',1),
('lf-043','Informática','Apple Magic Mouse','Unidade a conferir','Inventário declara 3 unidades.',1),
('lf-044','Informática','Apple Wireless Keyboard','Unidade a conferir','Inventário declara 4 unidades.',1),
('lf-045','Cabos e fontes','Adaptador USB OTG Micro-USB/USB-A','Unidade a conferir','',1),
('lf-046','Cabos e fontes','Extensão elétrica NBR 14136','Unidade a conferir','',1),
('lf-047','Cabos e fontes','Cabo USB-A/Mini-USB','Unidade a conferir','Inventário declara 2 unidades.',1),
('lf-048','Cabos e fontes','Cabo P2 estéreo/RCA','Unidade a conferir','',1),
('lf-049','Cabos e fontes','Fonte Tascam PS-P520E','Unidade a conferir','',1),
('lf-050','Cabos e fontes','Adaptador AC/DC 080885-11','Unidade a conferir','',1),
('lf-051','Cabos e fontes','Cabo AV Mini-USB/RCA','Unidade a conferir','',1),
('lf-052','Cabos e fontes','Cabo IEC C7','Unidade a conferir','',1),
('lf-053','Cabos e fontes','Cabo NEMA 5-15P/IEC C13','Unidade a conferir','',1),
('lf-054','Cabos e fontes','Cabo USB/DC P4','Unidade a conferir','',1),
('lf-055','Cabos e fontes','Cabo VGA','Unidade a conferir','',1),
('lf-056','Cabos e fontes','Fonte AC/DC 24 V 2 A','Unidade a conferir','',1),
('lf-057','Cabos e fontes','Cabo IEC C7 com adaptador internacional','Unidade a conferir','',1),
('lf-058','Cabos e fontes','Cabo Ethernet RJ-45','Unidade a conferir','',1),
('lf-059','Imagem','Blackmagic ATEM Television Studio HD8 ISO','Unidade a conferir','Mesa de produção; retirada a conferir.',0);

CREATE TRIGGER loan_catalog_busy BEFORE UPDATE ON loan_items WHEN (OLD.name<>NEW.name OR OLD.unit<>NEW.unit OR OLD.enabled<>NEW.enabled) AND EXISTS(SELECT 1 FROM loans WHERE item_id=OLD.id AND status IN('approved','collected')) BEGIN SELECT RAISE(ABORT,'loan_catalog_busy'); END;
CREATE TRIGGER loan_unit_snapshot BEFORE UPDATE ON loans WHEN OLD.confirmed_unit<>NEW.confirmed_unit AND NOT(OLD.status='requested' AND NEW.status='approved') BEGIN SELECT RAISE(ABORT,'immutable_loan'); END;
