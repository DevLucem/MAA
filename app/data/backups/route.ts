import { connection } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/app/lib/auth-server";
import {
  createManualServerBackup,
  deleteServerBackup,
  getMaxBackupsSetting,
  importServerBackup,
  listServerBackups,
  readServerBackupRaw,
  restoreServerBackup,
  setMaxBackupsSetting,
} from "@/app/lib/server-store";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  await connection();
  if (!(await requireAuth(request))) return unauthorizedResponse();
  const url = new URL(request.url);
  const downloadId = url.searchParams.get("download");

  if (downloadId) {
    try {
      const raw = await readServerBackupRaw(downloadId);
      return new Response(raw, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${downloadId}"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to download backup";
      const status =
        message === "Invalid backup identifier"
          ? 400
          : message === "Backup file not found"
            ? 404
            : 500;
      return Response.json(
        { error: message },
        { status, headers: NO_STORE_HEADERS }
      );
    }
  }

  try {
    const [backups, maxBackups] = await Promise.all([
      listServerBackups(),
      getMaxBackupsSetting(),
    ]);
    return Response.json(
      { backups, maxBackups },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to list backups";
    return Response.json(
      { error: message },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  if (!(await requireAuth(request))) return unauthorizedResponse();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON request body" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json(
      { error: "Expected JSON object" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const obj = body as Record<string, unknown>;
  const action = obj.action;

  try {
    if (action === "create") {
      const backups = await createManualServerBackup();
      return Response.json(
        { ok: true, backups },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (action === "import") {
      const { id, backups } = await importServerBackup(obj.payload);
      return Response.json(
        { ok: true, id, backups },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (action === "config") {
      const max =
        typeof obj.maxBackups === "number"
          ? obj.maxBackups
          : Number(obj.maxBackups);
      if (!Number.isFinite(max)) {
        return Response.json(
          { error: "maxBackups must be a valid number" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const result = await setMaxBackupsSetting(max);
      return Response.json(
        { ok: true, maxBackups: result.maxBackups, backups: result.backups },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (action === "restore") {
      const id = typeof obj.id === "string" ? obj.id : "";
      if (!id) {
        return Response.json(
          { error: "Backup id is required" },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const state = await restoreServerBackup(id);
      const backups = await listServerBackups();
      return Response.json(
        { ok: true, state, backups },
        { headers: NO_STORE_HEADERS }
      );
    }

    return Response.json(
      {
        error:
          'Unsupported action. Expected "create", "import", "config", or "restore".',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Backup action failed";
    const status =
      message === "Invalid backup identifier" ||
      message === "Invalid backup JSON file"
        ? 400
        : message === "Backup file not found"
          ? 404
          : 500;
    return Response.json(
      { error: message },
      { status, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(request: Request) {
  if (!(await requireAuth(request))) return unauthorizedResponse();
  const url = new URL(request.url);
  let id = url.searchParams.get("id") ?? "";

  if (!id) {
    try {
      const body = (await request.json()) as { id?: unknown };
      if (typeof body?.id === "string") {
        id = body.id;
      }
    } catch {
      // Ignore empty/non-JSON body
    }
  }

  if (!id) {
    return Response.json(
      { error: "Backup id is required" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    await deleteServerBackup(id);
    const backups = await listServerBackups();
    return Response.json(
      { ok: true, backups },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to delete backup";
    const status = message === "Invalid backup identifier" ? 400 : 500;
    return Response.json(
      { error: message },
      { status, headers: NO_STORE_HEADERS }
    );
  }
}
