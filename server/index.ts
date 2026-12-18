import path from "path";
import { readAccessConfig } from "./access";
import { createAlerts } from "./access/alerts";
import { createApp } from "./app";
import { envConfig } from "./config/env";
import { db } from "./models/db";
import { logger } from "./utils/logger";
import { startVisitWorker } from "./visits";
import { readVisitsConfig } from "./visits/config";
import { createSlackNotifier } from "./visits/notify";
import { createStore } from "./visits/store";

const log = (message: string) => logger.info(message);

logger.info("-------------------------------------------------------");
logger.info("WELCOME TO THE KLIEGMAN DESIGN APP");
logger.info("-------------------------------------------------------");

const visits = readVisitsConfig();
const store = createStore(db.sequelize);
const clientBuild = path.join(__dirname, "../../client/build");
const ALERT_WINDOW_MINUTES = 30;
const alertChannel = process.env.SECURITY_SLACK_CHANNEL_ID || visits.slack?.channel;
const alertNotifier = visits.slack && alertChannel ? createSlackNotifier(visits.slack.token, alertChannel) : null;
const alerts = alertNotifier ? createAlerts((text) => alertNotifier.post(text)) : undefined;
if (alerts) {
  setInterval(
    () => alerts.flush(ALERT_WINDOW_MINUTES).catch(() => log("access: security alert failed to send")),
    ALERT_WINDOW_MINUTES * 60_000,
  ).unref();
}

const app = createApp({ access: readAccessConfig(process.env, log), visits, store, clientBuild, log, alerts });

logger.info(`Serving ${clientBuild}`);
startVisitWorker(store, visits, log);

app.listen(envConfig.port, () => logger.info(`Server is running on ${envConfig.port}`));
