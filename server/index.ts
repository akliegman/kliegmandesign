import path from "path";
import { readAccessConfig } from "./access";
import { createApp } from "./app";
import { envConfig } from "./config/env";
import { db } from "./models/db";
import { logger } from "./utils/logger";
import { startVisitWorker } from "./visits";
import { readVisitsConfig } from "./visits/config";
import { createStore } from "./visits/store";

const log = (message: string) => logger.info(message);

logger.info("-------------------------------------------------------");
logger.info("WELCOME TO THE KLIEGMAN DESIGN APP");
logger.info("-------------------------------------------------------");

const visits = readVisitsConfig();
const store = createStore(db.sequelize);
const clientBuild = path.join(__dirname, "../../client/build");
const app = createApp({ access: readAccessConfig(process.env, log), visits, store, clientBuild, log });

logger.info(`Serving ${clientBuild}`);
startVisitWorker(store, visits, log);

app.listen(envConfig.port, () => logger.info(`Server is running on ${envConfig.port}`));
