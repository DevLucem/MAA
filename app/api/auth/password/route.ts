import {
  deleteAllOtherSessions,
  requireAuth,
  setStoredPassword,
  unauthorizedResponse,
  verifyLoginPassword,
} from "@/app/lib/auth-server";

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const session = await requireAuth(request);
  if (!session) return unauthorizedResponse();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid request body" },
      { status: 400, headers: NO_STORE }
    );
  }

  const obj =
    body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};
  const currentPassword =
    typeof obj.currentPassword === "string" ? obj.currentPassword : "";
  const newPassword =
    typeof obj.newPassword === "string" ? obj.newPassword : "";

  if (!verifyLoginPassword(currentPassword)) {
    return Response.json(
      { error: "Current password is incorrect." },
      { status: 403, headers: NO_STORE }
    );
  }

  if (newPassword.length < 4) {
    return Response.json(
      { error: "New password must be at least 4 characters." },
      { status: 400, headers: NO_STORE }
    );
  }

  setStoredPassword(newPassword);
  const revokedOthers = deleteAllOtherSessions(session.sessionId);

  return Response.json(
    { ok: true, revokedOthers },
    { headers: NO_STORE }
  );
}
