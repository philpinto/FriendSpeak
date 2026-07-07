import type { Server as SocketServer } from "socket.io";
import type { PartyStore } from "../websocket/party-store.js";
import type { PresenceStore } from "../websocket/presence-store.js";

declare module "fastify" {
  interface FastifyRequest {
    authUser?: {
      id: string;
      username: string;
    };
  }

  interface FastifyInstance {
    io: SocketServer;
    presence: PresenceStore;
    parties: PartyStore;
  }
}
