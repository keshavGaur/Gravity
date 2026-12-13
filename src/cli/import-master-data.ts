import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';
import { createPool } from '../db/pool';
import { importMasterData } from '../scripts/importMasterData';

async function main(): Promise<void> {
  const databaseUrl = z.string().url().parse(process.env.DATABASE_URL);
  const dirIndex = process.argv.indexOf('--dir');
  if (dirIndex === -1 || !process.argv[dirIndex + 1]) {
    throw new Error(
      'Usage: npm run import:master -- --dir <folder with tenants/skus/users/tenant_sku files>',
    );
  }
  const dir = path.resolve(process.argv[dirIndex + 1]);

  const pool = createPool({ connectionString: databaseUrl, max: 1 });
  try {
    const summary = await importMasterData(pool, dir);
    let hasRejections = false;
    for (const [entity, result] of Object.entries(summary)) {
      const source = result.file ?? 'no file found, skipped';
      console.log(
        `${entity}: loaded ${result.loaded}, rejected ${result.rejected.length} (${source})`,
      );
      for (const rejected of result.rejected) {
        hasRejections = true;
        const issues = rejected.issues
          .map((issue) => `${issue.field}: ${issue.message}`)
          .join('; ');
        console.log(`  row ${rejected.row}: ${issues}`);
      }
    }
    process.exitCode = hasRejections ? 2 : 0;
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
