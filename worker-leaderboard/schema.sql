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
