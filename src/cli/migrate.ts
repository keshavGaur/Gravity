import 'dotenv/config';
import { z } from 'zod';
import { createPool } from '../db/pool';
import { runMigrations } from '../db/migrator';

async function main(): Promise<void> {
  const databaseUrl = z.string().url().parse(process.env.DATABASE_URL);
  const down = process.argv.includes('--down');
  const stepsArg = process.argv.find((arg) => arg.startsWith('--steps='));
  const steps = stepsArg ? Number(stepsArg.split('=')[1]) : 1;

  const pool = createPool({ connectionString: databaseUrl, max: 1 });
  try {
    const changed = await runMigrations(pool, { direction: down ? 'down' : 'up', steps });
    const verb = down ? 'Rolled back' : 'Applied';
    console.log(changed.length ? `${verb}: ${changed.join(', ')}` : 'Nothing to do');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
