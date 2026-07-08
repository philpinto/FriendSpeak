import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import sensible from "@fastify/sensible";
import Fastify from "fastify";
import { env } from "./lib/env.js";
import { serverVersion } from "./lib/version.js";
import { adminRoutes } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";
import { channelRoutes } from "./routes/channels.js";
import { dmRoutes } from "./routes/dms.js";
import { liveKitRoutes } from "./routes/livekit.js";
import { serverRoutes } from "./routes/server.js";
import { userRoutes } from "./routes/users.js";
import { registerRealtime } from "./websocket/realtime.js";

export async function buildServer() {
  const app = Fastify({ logger: true });

  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"]
  });
  await app.register(cookie);
  await app.register(sensible);
  await app.register(jwt, {
    secret: env.JWT_SECRET
  });

  app.get("/health", async () => ({ ok: true, service: "camp-server", version: serverVersion }));
  app.get("/version", async () => ({ service: "camp-server", version: serverVersion }));

  await app.register(adminRoutes);
  await app.register(authRoutes);
  await app.register(serverRoutes);
  await app.register(channelRoutes);
  await app.register(userRoutes);
  await app.register(dmRoutes);
  await app.register(liveKitRoutes);

  registerRealtime(app);

  return app;
}
