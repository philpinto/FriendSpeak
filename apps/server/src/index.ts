import { buildServer } from "./app.js";
import { env } from "./lib/env.js";

const server = await buildServer();

try {
  await server.listen({ host: "0.0.0.0", port: env.SERVER_PORT });
  server.log.info(`GarageNet server listening on ${env.SERVER_PORT}`);
} catch (error) {
  server.log.error(error);
  process.exit(1);
}
