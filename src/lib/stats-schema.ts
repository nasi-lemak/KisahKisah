/**
 * Per-title counters (logs, ratings, reviews), kept current by triggers so lists can
 * sort by popularity or rating without re-counting every log. Rebuilt on boot.
 */
export const FILM_STATS_SCHEMA = `
CREATE TABLE IF NOT EXISTS film_stats (
  film_id INTEGER PRIMARY KEY,
  log_count INTEGER NOT NULL DEFAULT 0,
  rating_sum REAL NOT NULL DEFAULT 0,
  rating_n INTEGER NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS film_stats_logs ON film_stats(log_count DESC);

CREATE TRIGGER IF NOT EXISTS film_stats_log_ai AFTER INSERT ON logs BEGIN
  INSERT INTO film_stats (film_id) VALUES (new.film_id) ON CONFLICT DO NOTHING;
  UPDATE film_stats SET log_count = log_count + 1, rating_sum = rating_sum + COALESCE(new.rating, 0), rating_n = rating_n + (new.rating IS NOT NULL)
  WHERE film_id = new.film_id;
END;
CREATE TRIGGER IF NOT EXISTS film_stats_log_ad AFTER DELETE ON logs BEGIN
  UPDATE film_stats SET log_count = log_count - 1, rating_sum = rating_sum - COALESCE(old.rating, 0), rating_n = rating_n - (old.rating IS NOT NULL)
  WHERE film_id = old.film_id;
END;
CREATE TRIGGER IF NOT EXISTS film_stats_log_au AFTER UPDATE OF rating, film_id ON logs BEGIN
  UPDATE film_stats SET log_count = log_count - 1, rating_sum = rating_sum - COALESCE(old.rating, 0), rating_n = rating_n - (old.rating IS NOT NULL)
  WHERE film_id = old.film_id;
  INSERT INTO film_stats (film_id) VALUES (new.film_id) ON CONFLICT DO NOTHING;
  UPDATE film_stats SET log_count = log_count + 1, rating_sum = rating_sum + COALESCE(new.rating, 0), rating_n = rating_n + (new.rating IS NOT NULL)
  WHERE film_id = new.film_id;
END;
CREATE TRIGGER IF NOT EXISTS film_stats_review_ai AFTER INSERT ON reviews BEGIN
  INSERT INTO film_stats (film_id) VALUES (new.film_id) ON CONFLICT DO NOTHING;
  UPDATE film_stats SET review_count = review_count + 1 WHERE film_id = new.film_id;
END;
CREATE TRIGGER IF NOT EXISTS film_stats_review_ad AFTER DELETE ON reviews BEGIN
  UPDATE film_stats SET review_count = review_count - 1 WHERE film_id = old.film_id;
END;
`;

export const REBUILD_FILM_STATS = `
DELETE FROM film_stats;
INSERT INTO film_stats (film_id, log_count, rating_sum, rating_n)
  SELECT film_id, COUNT(*), COALESCE(SUM(rating), 0), COUNT(rating) FROM logs GROUP BY film_id;
INSERT INTO film_stats (film_id, review_count)
  SELECT film_id, COUNT(*) FROM reviews WHERE true GROUP BY film_id
  ON CONFLICT(film_id) DO UPDATE SET review_count = excluded.review_count;
`;
