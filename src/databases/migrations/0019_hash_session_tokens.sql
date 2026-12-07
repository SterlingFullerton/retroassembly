-- Session tokens are stored as SHA-256 digests, not the tokens themselves, so a database file that leaks yields
-- credentials that sign in to nothing. SQLite has no SHA-256 and the server registers no functions, so the tokens
-- already stored cannot be converted; every existing session is ended instead, and each user signs in once after the
-- upgrade. The rows are removed, not marked deleted, because the plaintext tokens in them are exactly what this
-- migration is about not leaving behind
DELETE FROM `sessions`;