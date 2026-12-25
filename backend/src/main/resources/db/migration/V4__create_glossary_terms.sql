-- Fixed Japanese/Vietnamese translations of names and terms, used in both directions.
CREATE TABLE glossary_terms (
    id          UUID PRIMARY KEY,
    japanese    VARCHAR(100) NOT NULL UNIQUE,
    vietnamese  VARCHAR(100) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL
);
