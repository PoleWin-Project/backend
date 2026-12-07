import { SyncService } from "../modules/predictions/sync.service";
import { sequelize } from "../db/sequelize";
import { initModels } from "../db/models";

async function main() {
    await sequelize.authenticate();
    initModels(sequelize);
    console.log("Connected to DB, syncing...");

    const service = new SyncService();
    const currentYear = new Date().getFullYear();
    const result = await service.syncSeason(currentYear);
    
    console.log(`Sync completed for year ${currentYear}:`, result);
    process.exit(0);
}
main().catch(console.error);
