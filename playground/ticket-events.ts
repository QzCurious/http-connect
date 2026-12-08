import { z } from "zod";
import { createTransport, decoders, endpoint, path } from "../src/public";

export const watchTicket = endpoint({
  method: "GET",
  path: path("/tickets/:ticketId/events", z.object({ ticketId: z.string() })),
  request: { headers: z.object({ accept: z.literal("text/event-stream") }) },
  response: [
    {
      status: 200,
      decodeAs: "sse",
      item: z.discriminatedUnion("event", [
        z.object({
          event: z.literal("ticket.status"),
          id: z.string().min(1),
          data: z
            .string()
            .transform((text, ctx): unknown => {
              try {
                return JSON.parse(text);
              } catch {
                ctx.addIssue({ code: "custom", message: "Expected JSON in SSE data" });
                return z.NEVER;
              }
            })
            .pipe(z.object({ status: z.enum(["open", "assigned", "resolved"]) })),
        }),
        z.object({ event: z.literal("ticket.note"), id: z.string().min(1), data: z.string() }),
      ]),
    },
    { status: 404, decodeAs: "json", body: z.object({ message: z.string() }) },
  ],
});

const transport = createTransport({ prefix: "https://support.example.com", decoders });
const watch = transport.createFetcher(watchTicket);

export async function printTicketUpdates(ticketId: string, signal: AbortSignal) {
  const result = await watch(
    { params: { ticketId }, headers: { accept: "text/event-stream" } },
    { signal },
  );
  if (result.status === 404) throw new Error(result.body.message);

  for await (const update of result.body) {
    if (update.event === "ticket.status") console.log(update.id, update.data.status);
    else console.log(update.id, update.data);
  }
}
