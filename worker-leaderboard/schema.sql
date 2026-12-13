-- Her satır: bir oyuncunun bir moddaki toplamı. Kişisel veri yok: takma ad, rastgele kimliğin özeti (hash), puan, seri, zaman.
CREATE TABLE IF NOT EXISTS scores (
  mode TEXT NOT NULL,
  pid TEXT NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  best INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY (mode, pid)
);
CREATE INDEX IF NOT EXISTS scores_rank ON scores (mode, score DESC, updated ASC);

-- Tur geçmişi: anonim. Hangi şarkı, hangi modda, bilindi mi, kaçıncı ipucunda. Oyuncu kimliği YOK.
CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  t INTEGER NOT NULL,
  mode TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  won INTEGER NOT NULL,
  step INTEGER NOT NULL,
  qtype TEXT NOT NULL,
  diff TEXT NOT NULL,
  lists TEXT NOT NULL DEFAULT ''
);
-- Eski kurulum için (bir kez): ALTER TABLE rounds ADD COLUMN lists TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS rounds_t ON rounds (t DESC);
