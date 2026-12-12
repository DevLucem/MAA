import { requireAuth, unauthorizedResponse } from "@/app/lib/auth-server";
import { saveServerStore } from "@/app/lib/server-store";
import type {
  DomainVersions,
  WorkspaceDomain,
} from "@/app/lib/workspace-store-types";

function parseDomainVersions(raw: unknown): Partial<DomainVersions> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: Partial<DomainVersions> = {};
  for (const key of ["docs", "finance", "todos", "assets", "agent"] as const) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      out[key] = Math.floor(val);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseDirtyDomains(raw: unknown): WorkspaceDomain[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: WorkspaceDomain[] = [];
  for (const item of raw) {
    if (
      item === "docs" ||
      item === "finance" ||
      item === "todos" ||
      item === "assets" ||
      item === "agent"
    ) {
      out.push(item);
    }
  }
  return out.length > 0 ? out : undefined;
}

export async function POST(request: Request) {
  if (!(await requireAuth(request))) return unauthorizedResponse();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Invalid JSON request body" },
      {
        status: 400,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json(
      { error: "Expected workspace state JSON object" },
      {
        status: 400,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const obj = body as Record<string, unknown>;
  const baseVersion =
    typeof obj.baseVersion === "number" && Number.isFinite(obj.baseVersion)
      ? Math.floor(obj.baseVersion)
      : undefined;
  const baseDomainVersions = parseDomainVersions(obj.baseDomainVersions);
  const dirtyDomains = parseDirtyDomains(obj.dirtyDomains);
  const clientId =
    typeof obj.clientId === "string" && obj.clientId.trim()
      ? obj.clientId.trim()
      : undefined;
  const force = obj.force === true;

  try {
    const result = await saveServerStore(obj, {
      baseVersion,
      baseDomainVersions,
      dirtyDomains,
      clientId,
      force,
    });

    return Response.json(
      {
        ok: true,
        merged: result.merged,
        version: result.state.version,
        domainVersions: result.state.domainVersions,
        updatedAt: result.state.updatedAt,
        changedDomains: result.changedDomains,
        ...(result.merged ? { state: result.state } : {}),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save workspace state";
    return Response.json(
      { error: message },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
