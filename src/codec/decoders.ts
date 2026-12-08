import { EventSourceParserStream } from "eventsource-parser/stream";
import type { ResponseDecoders, ServerSentEvent } from "../contract/response";

export const decoders = {
  json: (response) => response.json() as Promise<unknown>,
  text: (response) => response.text(),
  blob: (response) => response.blob(),
  arrayBuffer: (response) => response.arrayBuffer(),
  bytes: async (response) => new Uint8Array(await response.arrayBuffer()),
  formData: (response) => response.formData(),
  sse(response): ReadableStream<ServerSentEvent> {
    if (!response.body) throw new TypeError("Expected an SSE response body");
    return response.body
      .pipeThrough(new TextDecoderStream())
      .pipeThrough(new EventSourceParserStream())
      .pipeThrough(
        new TransformStream({
          transform({ event, data, id }, controller) {
            controller.enqueue({
              event: event || "message",
              data,
              ...(id === undefined ? {} : { id }),
            });
          },
        }),
      );
  },
} satisfies ResponseDecoders;
