import { connection } from "next/server";
import { requireAuth, unauthorizedResponse } from "@/app/lib/auth-server";
import {
  readServerStoreMeta,
  subscribeToStoreChanges,
} from "@/app/lib/server-store";

const HEARTBEAT_MS = 25_000;

export async function GET(request: Request) {
  await connection();
  if (!(await requireAuth(request))) return unauthorizedResponse();

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;

      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
          cleanup?.();
        }
      };

      const sendEvent = (eventName: string, payload: unknown) => {
        safeEnqueue(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      const unsubscribe = subscribeToStoreChanges((event) => {
        sendEvent("change", event);
      });

      const heartbeat = setInterval(() => {
        safeEnqueue(": ping\n\n");
      }, HEARTBEAT_MS);

      const handleAbort = () => {
        if (closed) return;
        closed = true;
        cleanup?.();
        try {
          controller.close();
        } catch {
          // Stream may already be closed
        }
      };

      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        request.signal.removeEventListener("abort", handleAbort);
      };

      request.signal.addEventListener("abort", handleAbort);

      try {
        const current = await readServerStoreMeta();
        sendEvent("hello", {
          version: current.version,
          domainVersions: current.domainVersions,
          updatedAt: current.updatedAt,
        });
      } catch {
        // Client will retry automatically via EventSource
      }
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
