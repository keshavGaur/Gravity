import {
  buildUpsertSql,
  createUpserter,
  dedupeByKeys,
  type UpsertSpec,
} from '../../../src/db/upsert';
import { fakeQueryable } from '../helpers';

interface Row {
  a: string;
  b: string;
  c: number | null;
}

const spec: UpsertSpec<Row> = {
  table: 't',
  columns: [
    { name: 'a', type: 'varchar' },
    { name: 'b', type: 'varchar' },
    { name: 'c', type: 'numeric' },
  ],
  conflictKeys: ['a', 'b'],
  returning: ['a', 'b', 'c'],
};

describe('buildUpsertSql', () => {
  it('builds a single UNNEST upsert statement', () => {
    expect(buildUpsertSql(spec)).toBe(
      [
        'INSERT INTO t (a, b, c)',
        'SELECT * FROM UNNEST($1::varchar[], $2::varchar[], $3::numeric[])',
        'ON CONFLICT (a, b) DO UPDATE SET c = EXCLUDED.c, updated_at = now()',
        'RETURNING a, b, c',
      ].join('\n'),
    );
  });
});

describe('dedupeByKeys', () => {
  it('keeps the last row per key', () => {
    const rows = [
      { a: '1', b: 'x', c: 1 },
      { a: '1', b: 'y', c: 2 },
      { a: '1', b: 'x', c: 3 },
    ];
    expect(dedupeByKeys(rows, ['a', 'b'])).toEqual([
      { a: '1', b: 'x', c: 3 },
      { a: '1', b: 'y', c: 2 },
    ]);
  });
});

describe('createUpserter', () => {
  it('sends one array per column and returns rows', async () => {
    const db = fakeQueryable([{ a: '1', b: 'x', c: 5 }]);
    const upsert = createUpserter<Row, Row>(spec);
    const rows = await upsert(db, [
      { a: '1', b: 'x', c: 4 },
      { a: '1', b: 'x', c: 5 },
    ]);
    expect(rows).toEqual([{ a: '1', b: 'x', c: 5 }]);
    expect(db.query).toHaveBeenCalledWith(buildUpsertSql(spec), [['1'], ['x'], [5]]);
  });

  it('skips the query for an empty list', async () => {
    const db = fakeQueryable();
    expect(await createUpserter<Row, Row>(spec)(db, [])).toEqual([]);
    expect(db.query).not.toHaveBeenCalled();
  });
});
