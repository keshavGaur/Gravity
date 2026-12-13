import type { Queryable } from '../../db/pool';
import { createUpserter } from '../../db/upsert';
import type { User, UserRecord } from './users.schema';

export interface UsersRepository {
  upsertMany(records: UserRecord[], db?: Queryable): Promise<User[]>;
}

const upsert = createUpserter<UserRecord, User>({
  table: 'users',
  columns: [
    { name: 'user_id', type: 'varchar' },
    { name: 'first_name', type: 'varchar' },
    { name: 'middle_name', type: 'varchar' },
    { name: 'last_name', type: 'varchar' },
    { name: 'tenant_id', type: 'varchar' },
    { name: 'status', type: 'varchar' },
  ],
  conflictKeys: ['user_id'],
  returning: [
    'user_id',
    'first_name',
    'middle_name',
    'last_name',
    'tenant_id',
    'status',
    'created_at',
    'updated_at',
  ],
});

export function createUsersRepository(defaultDb: Queryable): UsersRepository {
  return { upsertMany: (records, db = defaultDb) => upsert(db, records) };
}
