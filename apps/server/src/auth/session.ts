import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

const cookieName = "access_token";
const maxAgeSeconds = 60 * 60 * 24 * 7;

export interface AccessTokenPayload {
  sub: string;
  username: string;
}

export function signAccessToken(app: FastifyInstance, user: { id: string; username: string }) {
  return app.jwt.sign(
    {
      sub: user.id,
      username: user.username
    },
    {
      expiresIn: "7d"
    }
  );
}

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(cookieName, { path: "/" });
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  const authorization = request.headers.authorization;
  const bearerToken = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : undefined;
  const token = bearerToken ?? request.cookies[cookieName];

  if (!token) {
    throw request.server.httpErrors.unauthorized("Missing authentication token");
  }

  try {
    const payload = request.server.jwt.verify<AccessTokenPayload>(token);
    request.authUser = {
      id: payload.sub,
      username: payload.username
    };
  } catch {
    throw request.server.httpErrors.unauthorized("Invalid authentication token");
  }
}

export function requireAuth(request: FastifyRequest) {
  if (!request.authUser) {
    throw request.server.httpErrors.unauthorized("Missing authenticated user");
  }

  return request.authUser;
}
