import * as dotenv from "dotenv";

dotenv.config();

export const envConfig = {
  port: parseInt(process.env.PORT ?? "", 10) || 3001,
};
