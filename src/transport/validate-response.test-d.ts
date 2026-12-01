import { expectTypeOf, test } from "vitest";
import { z } from "zod";
import { decoders, matchResponse, validateResponse, path, endpoint } from "../public";
import type { RuntimeResult } from "./validate-response";

test("defined fields follow schema output and exact status", () => {
  const contract = endpoint({
    method: "GET",
    path: path("/example"),
    request: {},
    response: [
      {
        status: 200,
        decodeAs: "json",
        body: z.object({ id: z.string() }),
        headers: z.object({ trace: z.string().optional() }),
      },
      {
        status: 201,
        decodeAs: "json",
        body: z.string().optional().default("fallback"),
      },
      {
        status: 202,
        decodeAs: "json",
        body: z.string().transform((value) => value || undefined),
      },
      { status: 204 },
      { status: 205, decodeAs: "json", body: z.undefined() },
      { status: 206, decodeAs: "json", body: z.never() },
      { status: 207, decodeAs: "json", body: z.unknown() },
      {
        status: 404,
        decodeAs: "json",
        body: z.string().nullable(),
      },
    ],
  });
  type Defined = RuntimeResult<typeof contract.response>;
  const response = new Response();
  expectTypeOf(
    matchResponse({ shapes: contract.response, response, decoders: { json: decoders.json } }),
  ).toEqualTypeOf<Promise<Defined>>();
  // @ts-expect-error A response with a body requires the decoder map.
  matchResponse({ shapes: contract.response, response });
  // @ts-expect-error This contract requires a JSON decoder.
  matchResponse({ shapes: contract.response, response, decoders: {} });
  expectTypeOf<Extract<Defined, { status: 200 }>>().toEqualTypeOf<{
    status: 200;
    body: { id: string };
    headers: { trace?: string | undefined };
  }>();
  expectTypeOf<Extract<Defined, { status: 201 }>>().toEqualTypeOf<{
    status: 201;
    body: string;
  }>();
  expectTypeOf<Extract<Defined, { status: 202 }>>().toEqualTypeOf<{
    status: 202;
    body: string | undefined;
  }>();
  expectTypeOf<Extract<Defined, { status: 204 }>>().toEqualTypeOf<{
    status: 204;
  }>();
  expectTypeOf<Extract<Defined, { status: 205 }>>().toEqualTypeOf<{
    status: 205;
    body: undefined;
  }>();
  expectTypeOf<Extract<Defined, { status: 206 }>>().toEqualTypeOf<{
    status: 206;
    body: never;
  }>();
  expectTypeOf<Extract<Defined, { status: 207 }>>().toEqualTypeOf<{
    status: 207;
    body: unknown;
  }>();
  expectTypeOf<Extract<Defined, { status: 404 }>["body"]>().toEqualTypeOf<string | null>();
  expectTypeOf<Extract<RuntimeResult<typeof contract.response>, Error>>().toEqualTypeOf<never>();
});

test("same-status alternatives retain correlated headers and bodies", () => {
  const contract = endpoint({
    method: "GET",
    path: path("/"),
    request: {},
    response: [
      {
        status: 200,
        headers: z.object({ mode: z.literal("first") }),
        decodeAs: "json",
        body: z.object({ first: z.string() }),
      },
      {
        status: 200,
        headers: z.object({ mode: z.literal("second") }),
        decodeAs: "text",
        body: z.string(),
      },
    ],
  });
  expectTypeOf<RuntimeResult<typeof contract.response>>().toEqualTypeOf<
    | {
        status: 200;
        headers: { mode: "first" };
        body: { first: string };
      }
    | {
        status: 200;
        headers: { mode: "second" };
        body: string;
      }
  >();
});

test("omits the decoder option for bodyless responses", () => {
  const response = new Response(null, { status: 204 });
  expectTypeOf(matchResponse({ shapes: { status: 204 }, response })).toEqualTypeOf<
    Promise<{ status: 204 }>
  >();
  // @ts-expect-error - this shape has no decoder option.
  matchResponse({ shapes: { status: 204 }, response, decoders });
});

test("validates a single shape with its declared decoder", () => {
  const response = new Response();
  const shape = { status: 200, decodeAs: "text", body: z.string() } as const;
  validateResponse({ shape, response, decoders: { text: decoders.text } });
  // @ts-expect-error - the text decoder is required.
  validateResponse({ shape, response });
  // @ts-expect-error - a JSON decoder cannot satisfy a text response.
  validateResponse({ shape, response, decoders: { json: decoders.json } });
  // @ts-expect-error - a bodyless shape has no decoder option.
  validateResponse({ shape: { status: 204 }, response, decoders });
});
