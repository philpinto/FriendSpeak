import { AccessToken } from "livekit-server-sdk";
import { env } from "../lib/env.js";

export async function createLiveKitToken(params: {
  identity: string;
  name: string;
  roomName: string;
}) {
  const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: params.identity,
    name: params.name,
    ttl: "6h"
  });

  token.addGrant({
    room: params.roomName,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true
  });

  return token.toJwt();
}
