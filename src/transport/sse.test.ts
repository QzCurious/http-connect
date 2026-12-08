import { expect, expectTypeOf, test, vi } from "vitest";
import { z } from "zod";
import {
  createTransport,
  decoders,
  endpoint,
  matchResponse,
  path,
  response,
  SseItemValidationError,
} from "../public";

const item = z.discriminatedUnion("event", [
  z.object({
    event: z.literal("ticket.status"),
    id: z.string(),
    data: z.string().transform(Number),
  }),
  z.object({ event: z.literal("message"), id: z.string().optional(), data: z.string() }),
]);
const feed = response({ status: 200, decodeAs: "sse", item });
const headers = { "content-type": "text/event-stream; charset=utf-8" };

test("starts before the first byte and validates named and default events across byte boundaries", async () => {
  let writer!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      writer = controller;
    },
  });
  const fetcher = createTransport({
    prefix: "https://example.test",
    fetch: async () => new Response(body, { headers }),
    decoders,
  }).createFetcher(endpoint({ method: "GET", path: path("/events"), request: {}, response: feed }));
  const result = await fetcher();
  expectTypeOf(result.body).toEqualTypeOf<
    ReadableStream<
      | { event: "ticket.status"; id: string; data: number }
      | { event: "message"; id?: string | undefined; data: string }
    >
  >();
  const reader = result.body.getReader();
  const wire =
    ": heartbeat\r\n\r\nid: 42\r\nevent: ticket.status\r\ndata: 17\r\n\r\nretry: 2000\n\ndata: café\ndata: β\n\nid:\ndata:\n\ndata: unfinished";
  for (const byte of new TextEncoder().encode(wire)) writer.enqueue(Uint8Array.of(byte));
  expect((await reader.read()).value).toEqual({ event: "ticket.status", id: "42", data: 17 });
  expect((await reader.read()).value).toStrictEqual({ event: "message", data: "café\nβ" });
  expect((await reader.read()).value).toEqual({ event: "message", id: "", data: "" });
  writer.close();
  expect((await reader.read()).done).toBe(true);
});

test("reports an invalid event while reading and cancels the source", async () => {
  const cancel = vi.fn();
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("event: unknown\ndata: a\n\n"));
    },
    cancel,
  });
  const result = await matchResponse({
    shapes: feed,
    response: new Response(body, { headers }),
    decoders,
  });
  await expect(result.body.getReader().read()).rejects.toBeInstanceOf(SseItemValidationError);
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
});

test("canceling an idle feed releases the HTTP body", async () => {
  const cancel = vi.fn();
  const raw = new Response(new ReadableStream({ cancel }), { headers });
  const result = await matchResponse({ shapes: feed, response: raw, decoders });
  await result.body.cancel("closed ticket");
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
});

test("a different media type can match the next response with the same status", async () => {
  const fallback = response({
    status: 200,
    decodeAs: "json",
    body: z.object({ ready: z.boolean() }),
  });
  const result = await matchResponse({
    shapes: [feed, fallback],
    response: Response.json({ ready: true }),
    decoders,
  });
  expect(result).toEqual({ status: 200, body: { ready: true } });
});

test("a failing SSE decoder leaves an unread body for the next declared shape", async () => {
  const fallback = response({ status: 200, decodeAs: "text", body: z.string() });
  const result = await matchResponse({
    shapes: [feed, fallback],
    response: new Response("data: example\n\n", { headers }),
    decoders: {
      ...decoders,
      async sse(candidate) {
        await candidate.text();
        throw new Error("Cannot decode this stream");
      },
    },
  });
  expect(result.body).toBe("data: example\n\n");
});
