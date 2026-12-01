import { encoders } from "../codec/encoders";
import { decoders } from "../codec/decoders";
import { expectTypeOf, test } from "vitest";
import { z } from "zod";
import { path, endpoint } from "../public";
import { createTransport } from "./transport";

const transport = createTransport({ baseUrl: "https://example.com", fetch, encoders, decoders });

// @ts-expect-error A transport requires baseUrl.
createTransport({ fetch });

test("types the fetch override against the assembled request", () => {
  createTransport({
    baseUrl: "https://example.com",
    fetch: async (request, init) => {
      expectTypeOf(init).toEqualTypeOf<RequestInit | undefined>();
      expectTypeOf(request).toEqualTypeOf<Request>();
      return new Response();
    },
  });
  createTransport({
    baseUrl: "https://example.com",
    // @ts-expect-error - fetch must return a promise.
    fetch: () => new Response(),
  });
});

test("requires only codecs the transport cannot guarantee", () => {
  const contract = endpoint({
    method: "POST",
    path: path("/"),
    request: { encodeAs: "json", body: z.string() },
    response: [
      { status: 200, decodeAs: "text", body: z.string() },
      { status: 400, decodeAs: "json", body: z.string() },
    ],
  });
  const config = { baseUrl: "https://example.com", fetch };
  const transport = createTransport({
    ...config,
    encoders: { json: encoders.json },
    decoders: { json: decoders.json },
  });
  // @ts-expect-error - the text response needs a decoder
  transport.createFetcher(contract);
  transport.createFetcher(contract, {
    // @ts-expect-error - json is available, text is missing
    decoders: { json: decoders.json },
  });
  transport.createFetcher(contract, {
    fetch: async (request) => {
      expectTypeOf(request).toEqualTypeOf<Request>();
      return new Response();
    },
    decoders: { text: (response) => response.text() },
  });
  // @ts-expect-error - overriding fetch still requires the missing text decoder
  transport.createFetcher(contract, { fetch });
  const partial: Partial<typeof encoders> = encoders;
  // @ts-expect-error - optional codec properties cannot establish availability
  createTransport({ ...config, encoders: partial, decoders }).createFetcher(contract);
  // @ts-expect-error - response codecs cannot satisfy the json request
  createTransport(config).createFetcher(contract, {
    decoders,
  });
  createTransport(config).createFetcher(
    endpoint({ method: "GET", path: path("/"), request: {}, response: { status: 204 } }),
  );
});

test("a form-urlencoded body encoder cannot satisfy a query schema", () => {
  const transport = createTransport({
    baseUrl: "https://example.com",
    fetch,
    encoders: { "form-urlencoded": encoders["form-urlencoded"] },
  });
  const contract = endpoint({
    method: "GET",
    path: path("/"),
    request: { query: z.object({ tag: z.string() }) },
    response: { status: 204 },
  });
  // @ts-expect-error - this endpoint requires encoders.query
  transport.createFetcher(contract);
});

test("requires decoders guaranteed by only one transport alternative", () => {
  const contract = endpoint({
    method: "GET",
    path: path("/"),
    request: {},
    response: [
      { status: 200, decodeAs: "json", body: z.string() },
      { status: 404, decodeAs: "text", body: z.string() },
    ],
  });
  function bind(availableDecoders: Pick<typeof decoders, "json"> | typeof decoders) {
    const transport = createTransport({
      baseUrl: "https://example.com",
      fetch,
      decoders: availableDecoders,
    });
    // @ts-expect-error - both alternatives provide json, only one provides text
    transport.createFetcher(contract);
    transport.createFetcher(contract, { decoders: { text: decoders.text } });
  }
});

test("limits fetcher overrides to the endpoint's codec keys", () => {
  const contract = endpoint({
    method: "GET",
    path: path("/notes"),
    request: { query: z.object({ page: z.number() }) },
    response: [
      { status: 200, decodeAs: "json", body: z.array(z.string()) },
      { status: 404, decodeAs: "json", body: z.string() },
    ],
  });
  transport.createFetcher(contract, {
    encoders: {
      query: encoders.query,
      // @ts-expect-error - the request has no text body
      text: encoders.text,
    },
    decoders: {
      json: (response) => response.json(),
      // @ts-expect-error - neither response declares a text body
      text: decoders.text,
    },
  });
  createTransport({ baseUrl: "https://example.com", fetch }).createFetcher(contract, {
    encoders: { query: encoders.query },
    decoders: {
      json: decoders.json,
      // @ts-expect-error - missing defaults do not widen the allowed overrides
      text: decoders.text,
    },
  });
});
