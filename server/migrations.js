// Schema migrations. Append new entries; never edit old ones.
// The database's PRAGMA user_version records how many have run.
export const MIGRATIONS = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);

  CREATE TABLE experiments (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'planned',
    date TEXT NOT NULL DEFAULT '',
    details_md TEXT NOT NULL DEFAULT '',
    results_md TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE papers (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    venue TEXT NOT NULL DEFAULT '',
    year TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'toread',
    tags TEXT NOT NULL DEFAULT '',
    summary_md TEXT NOT NULL DEFAULT '',
    method_md TEXT NOT NULL DEFAULT '',
    results_md TEXT NOT NULL DEFAULT '',
    limits_md TEXT NOT NULL DEFAULT '',
    thoughts_md TEXT NOT NULL DEFAULT '',
    quotes_md TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE findings (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    body_md TEXT NOT NULL DEFAULT '',
    experiment_id INTEGER REFERENCES experiments(id) ON DELETE SET NULL,
    tags TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE ideas (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    date TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE links (
    id INTEGER PRIMARY KEY,
    owner_type TEXT NOT NULL CHECK (owner_type IN ('experiment', 'paper', 'finding')),
    owner_id INTEGER NOT NULL,
    url TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX links_owner ON links(owner_type, owner_id, position);

  CREATE TABLE images (
    id INTEGER PRIMARY KEY,
    file_name TEXT NOT NULL UNIQUE,
    original_name TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    width INTEGER,
    height INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE concepts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'concept' CHECK (type IN ('concept', 'paper', 'finding')),
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE concept_links (
    id INTEGER PRIMARY KEY,
    from_id INTEGER NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    label TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE concept_refs (
    concept_id INTEGER NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    ref_type TEXT NOT NULL CHECK (ref_type IN ('experiment', 'paper', 'finding')),
    ref_id INTEGER NOT NULL,
    PRIMARY KEY (concept_id, ref_type, ref_id)
  );

  -- Full-text search over everything. kind = experiment | paper | finding | idea (| note, added later).
  CREATE VIRTUAL TABLE search_fts USING fts5(
    kind UNINDEXED, ref_id UNINDEXED, title, tags, body,
    tokenize = 'unicode61 remove_diacritics 2'
  );
  `,
  // 2: optional custom size for concept boxes (NULL = size to fit the name).
  `
  ALTER TABLE concepts ADD COLUMN w REAL;
  ALTER TABLE concepts ADD COLUMN h REAL;
  `,
  // 3: optional colour for concept boxes (NULL = colour by type).
  `
  ALTER TABLE concepts ADD COLUMN color TEXT;
  `,
  // 4: paper notes become a user-editable list of sections (JSON: [{id, title, body}]).
  //    The old fixed *_md columns are copied over and then left unused.
  `
  ALTER TABLE papers ADD COLUMN sections TEXT NOT NULL DEFAULT '[]';
  UPDATE papers SET sections = json_array(
    json_object('id', 'summary', 'title', 'Summary', 'body', summary_md),
    json_object('id', 'method', 'title', 'Method', 'body', method_md),
    json_object('id', 'results', 'title', 'Key results', 'body', results_md),
    json_object('id', 'limits', 'title', 'Limitations / open gaps', 'body', limits_md),
    json_object('id', 'thoughts', 'title', 'My thoughts', 'body', thoughts_md),
    json_object('id', 'quotes', 'title', 'Quotes & references', 'body', quotes_md)
  );
  `,
  // 5: a free-text (Markdown) description for each concept, shown on the map when selected.
  `
  ALTER TABLE concepts ADD COLUMN body TEXT NOT NULL DEFAULT '';
  `,
  // 6: a standalone collection of saved links (the Links page), grouped by category.
  `
  CREATE TABLE bookmarks (
    id INTEGER PRIMARY KEY,
    url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 7: concept cards (the Concepts page): short write-ups of things learned, shown as a card grid.
  `
  CREATE TABLE concept_cards (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    body_md TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 8: notes become many pages (the Notes page). The old single scratchpad (settings.notes) becomes the first note.
  `
  CREATE TABLE notes (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    body_md TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  INSERT INTO notes(title, body_md)
    SELECT 'Scratchpad', json_extract(value, '$') FROM settings
    WHERE key = 'notes' AND json_valid(value) AND json_type(value) = 'text' AND trim(json_extract(value, '$')) <> '';
  DELETE FROM search_fts WHERE kind = 'note';
  INSERT INTO search_fts(kind, ref_id, title, tags, body) SELECT 'note', id, title, '', body_md FROM notes;
  `,
  // 9: an early literature-review schema, replaced by 10 before release (dropped there).
  `SELECT 1;`,
  // 10: literature review sheets: a spreadsheet per topic. Rows are papers, columns are your own labels.
  //     columns = JSON [{id, name, width}]; cells = JSON {columnId: text}.
  `
  DROP TABLE IF EXISTS lit_sparks;
  DROP TABLE IF EXISTS lit_entries;
  DROP TABLE IF EXISTS lit_reviews;
  DELETE FROM search_fts WHERE kind = 'lit_review';
  CREATE TABLE lit_sheets (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    columns TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE lit_rows (
    id INTEGER PRIMARY KEY,
    sheet_id INTEGER NOT NULL REFERENCES lit_sheets(id) ON DELETE CASCADE,
    paper TEXT NOT NULL DEFAULT '',
    cells TEXT NOT NULL DEFAULT '{}',
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX lit_rows_sheet ON lit_rows(sheet_id, position);
  `,
  // 11: a to-do list. done_at is set when a task is ticked off; due is an optional YYYY-MM-DD.
  `
  CREATE TABLE todos (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL DEFAULT '',
    due TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    done_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 12: a research-hours log (since removed — see 13).
  `
  CREATE TABLE hour_logs (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    minutes INTEGER NOT NULL,
    worked_on TEXT NOT NULL DEFAULT '',
    learned TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX hour_logs_date ON hour_logs(date, id);
  CREATE TABLE hour_milestones (
    hours INTEGER PRIMARY KEY,
    reflection TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 13: the Hours feature was removed; drop its tables and search entries.
  `
  DROP TABLE IF EXISTS hour_logs;
  DROP TABLE IF EXISTS hour_milestones;
  DELETE FROM search_fts WHERE kind = 'hour_log';
  `,
];
