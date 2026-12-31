import { pool } from './database';

let schemaEnsured = false;
let ensurePromise: Promise<void> | null = null;

/**
 * Idempotently ensures additive columns/tables exist on MySQL without
 * breaking existing deployments that haven't run a manual migration yet.
 */
export async function ensureSchemaUpgrades(): Promise<void> {
  if (schemaEnsured) return;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      const dbName = process.env.DB_DATABASE;

      // 1. Ensure `description` and `usage_warnings` columns exist on `drugs`
      if (dbName) {
        const [cols]: any = await pool.query(
          `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'drugs'`,
          [dbName]
        );
        const existingCols = new Set((cols || []).map((c: any) => c.COLUMN_NAME));

        if (!existingCols.has('description')) {
          await pool.query(`ALTER TABLE \`drugs\` ADD COLUMN \`description\` text NULL`);
        }
        if (!existingCols.has('usage_warnings')) {
          await pool.query(`ALTER TABLE \`drugs\` ADD COLUMN \`usage_warnings\` text NULL`);
        }
      }

      // 2. Ensure `bundles` and `bundle_items` tables exist
      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`bundles\` (
          \`id\` serial AUTO_INCREMENT NOT NULL,
          \`name\` varchar(255) NOT NULL,
          \`description\` text,
          \`price\` decimal(10,2) NOT NULL,
          \`image_url\` varchar(2048),
          \`is_active\` boolean DEFAULT true,
          \`is_featured\` boolean DEFAULT false,
          \`created_at\` timestamp DEFAULT (now()),
          \`updated_at\` timestamp DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
          CONSTRAINT \`bundles_id\` PRIMARY KEY(\`id\`)
        )
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`bundle_items\` (
          \`id\` serial AUTO_INCREMENT NOT NULL,
          \`bundle_id\` int NOT NULL,
          \`drug_id\` int NOT NULL,
          \`quantity\` int NOT NULL DEFAULT 1,
          CONSTRAINT \`bundle_items_id\` PRIMARY KEY(\`id\`)
        )
      `);

      schemaEnsured = true;
    } catch (err) {
      console.error('Schema upgrade check warning:', err);
      // Do not block app startup if permissions restrict DDL
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}
