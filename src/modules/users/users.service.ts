import type { UsersRepository } from './users.repository';
import type { User, UserBody } from './users.schema';

export interface UsersService {
  upsert(userId: string, body: UserBody): Promise<User>;
}

export function createUsersService(repository: UsersRepository): UsersService {
  return {
    async upsert(userId, body) {
      const [user] = await repository.upsertMany([{ ...body, user_id: userId }]);
      return user;
    },
  };
}
