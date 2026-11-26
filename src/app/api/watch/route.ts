import { localOnly } from "@/server/felix-dir";
import { subscribe } from "@/server/watch";

export const dynamic = "force-dynamic";

/** Server-sent events: one `data: <panel>` line whenever a watched Felix file changes. */
export async function GET(req: Request) {
  const no = localOnly(req);
  if (no) return no;
  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(ctl) {
      const send = (s: string) => {
        try {
          ctl.enqueue(enc.encode(s));
        } catch {
          stop();
        }
      };
      const unsub = subscribe((topic) => send(`data: ${topic}\n\n`));
      const ping = setInterval(() => send(": keep-alive\n\n"), 25_000); // keeps the connection open; reads no files
      stop = () => {
        unsub();
        clearInterval(ping);
      };
      req.signal.addEventListener("abort", stop);
      send(": connected\n\n");
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" } });
}
