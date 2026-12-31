import { pool } from './database';
import { FIXED_DRUG_IMAGES } from '../../db/fixedDrugImages';

let schemaEnsured = false;
let ensurePromise: Promise<void> | null = null;

const IMAGE_MIGRATION_NAME = 'fixed_drug_images_v1';

/**
 * Idempotently ensures additive columns/tables exist on MySQL and applies
 * one-time verified drug image URL fixes (tracked in schema_migrations so
 * subsequent staff edits are never overwritten).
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

      // 2. Ensure `bundles`, `bundle_items`, and `schema_migrations` tables exist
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

      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`schema_migrations\` (
          \`name\` varchar(128) NOT NULL,
          \`applied_at\` timestamp DEFAULT (now()),
          PRIMARY KEY (\`name\`)
        )
      `);

      // 3. One-time verified drug image URL update (never overwrites later edits)
      if (FIXED_DRUG_IMAGES.length > 0) {
        const [rows]: any = await pool.query(
          `SELECT \`name\` FROM \`schema_migrations\` WHERE \`name\` = ? LIMIT 1`,
          [IMAGE_MIGRATION_NAME]
        );
        if (!rows || rows.length === 0) {
          const CHUNK_SIZE = 100;
          for (let i = 0; i < FIXED_DRUG_IMAGES.length; i += CHUNK_SIZE) {
            const chunk = FIXED_DRUG_IMAGES.slice(i, i + CHUNK_SIZE);
            const cases = chunk.map(() => 'WHEN ? THEN ?').join(' ');
            const placeholders = chunk.map(() => '?').join(', ');
            const params: any[] = [];
            for (const item of chunk) {
              params.push(item.id, item.imageUrl);
            }
            for (const item of chunk) {
              params.push(item.id);
            }
            await pool.query(
              `UPDATE \`drugs\` SET \`image_url\` = CASE \`id\` ${cases} END, \`updated_at\` = NOW() WHERE \`id\` IN (${placeholders})`,
              params
            );
          }
          await pool.query(
            `INSERT IGNORE INTO \`schema_migrations\` (\`name\`) VALUES (?)`,
            [IMAGE_MIGRATION_NAME]
          );
          console.log(`Applied one-time migration ${IMAGE_MIGRATION_NAME} (${FIXED_DRUG_IMAGES.length} drugs updated).`);
        }
      }

      schemaEnsured = true;
    } catch (err) {
      console.error('Schema upgrade check warning:', err);
    } finally {
      ensurePromise = null;
    }
  })();

  return ensurePromise;
}
