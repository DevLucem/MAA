import { connection } from "next/server";
import {
  deleteAllOtherSessions,
  deleteAuthSession,
  listAuthSessions,
  requireAuth,
  unauthorizedResponse,
} from "@/app/lib/auth-server";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  await connection();
  const session = await requireAuth(request);
  if (!session) return unauthorizedResponse();

  const sessions = listAuthSessions(session.sessionId);
  return Response.json({ sessions }, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const session = await requireAuth(request);
  if (!session) return unauthorizedResponse();

  const url = new URL(request.url);
  const targetId = url.searchParams.get("id");
  if (targetId && targetId !== session.sessionId) {
    deleteAuthSession(targetId);
    return Response.json({ ok: true, revoked: 1 }, { headers: NO_STORE });
  }

  const revoked = deleteAllOtherSessions(session.sessionId);
  return Response.json({ ok: true, revoked }, { headers: NO_STORE });
}
