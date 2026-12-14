-- A unidade física identificada é única em todo o catálogo, inclusive registros inativos.
-- Em caso de duplicidade preexistente, a migração falha: não excluir, renomear
-- nem fundir registros automaticamente. Conferir o patrimônio e o histórico.
CREATE UNIQUE INDEX loan_items_physical_unit_unique ON loan_items(lower(trim(unit)))
 WHERE lower(trim(unit))<>'unidade a conferir' AND trim(unit)<>'';
-- A identificação histórica de uma unidade também é respeitada caso haja
-- registros antigos em aberto que não correspondam ao catálogo atual.
CREATE TRIGGER loan_physical_conflict BEFORE UPDATE OF status ON loans
 WHEN OLD.status<>NEW.status AND NEW.kind='equipment' AND NEW.status IN('approved','collected')
 BEGIN
 SELECT CASE WHEN lower(trim(NEW.confirmed_unit)) IN ('','unidade a conferir') THEN RAISE(ABORT,'loan_unverified') END;
 SELECT CASE WHEN EXISTS(
 SELECT 1 FROM loans l WHERE l.id<>NEW.id AND l.kind='equipment'
 AND lower(trim(l.confirmed_unit))=lower(trim(NEW.confirmed_unit))
 AND l.status IN('approved','collected')
 AND ((l.pickup<=NEW.due AND l.due>=NEW.pickup) OR (NEW.status='collected' AND l.status='collected') OR (l.status='collected' AND l.due<date('now','-3 hours')))
 ) THEN RAISE(ABORT,'loan_conflict') END;
END;
