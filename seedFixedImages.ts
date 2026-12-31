import 'dotenv/config';
import { pool } from './src/config/database';
import { FIXED_DRUG_IMAGES } from './db/fixedDrugImages';

async function seedFixedImages() {
  console.log(`Loaded ${FIXED_DRUG_IMAGES.length} verified drug image updates.`);

  const CHUNK_SIZE = 100;
  let updatedRows = 0;

  try {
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

      const [result]: any = await pool.query(
        `UPDATE \`drugs\` SET \`image_url\` = CASE \`id\` ${cases} END, \`updated_at\` = NOW() WHERE \`id\` IN (${placeholders})`,
        params
      );
      updatedRows += Number(result?.affectedRows || 0);
      console.log(`Processed ${Math.min(i + CHUNK_SIZE, FIXED_DRUG_IMAGES.length)}/${FIXED_DRUG_IMAGES.length}`);
    }

    console.log(`Done! Updated ${updatedRows} drug image URLs in database.`);
  } finally {
    await pool.end();
  }
}

seedFixedImages().catch((err) => {
  console.error('Failed to seed fixed drug images:', err);
  process.exit(1);
});
