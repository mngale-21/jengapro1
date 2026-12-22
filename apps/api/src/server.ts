import { app } from "./app.ts";
import { preview } from "./env.ts";

import { startMailWorker } from "./mail.ts";
const portText = process.env.PORT ?? "4000";
const port = Number(portText);
if (!/^\d+$/.test(portText) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer from 1 to 65535.");
}

const host = preview && process.env.RENDER === "true" ? "0.0.0.0" : "127.0.0.1";
app.listen(port, host, (error) => {
  if (error) {
    console.error(`Could not start the API on ${host}:${port}.`, error.message);
    process.exitCode = 1;
    return;
  }
  startMailWorker();
  console.log(`JengaPro API listening at http://${host}:${port}`);
});
