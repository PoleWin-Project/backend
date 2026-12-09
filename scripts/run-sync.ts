import 'dotenv/config';
import { SyncService } from '@/modules/predictions/sync.service.js';
import { sequelize } from '@/db/sequelize.js';
import { initModels } from '@/db/models/initModels.js';

async function run() {
  try {
    initModels(sequelize);
    const service = new SyncService();
    const result = await service.syncSeason(2026);
    console.log('Sync Result:', result);
    process.exit(0);
  } catch (e) {
    console.error('Sync Failed:', e);
    process.exit(1);
  }
}

run();
