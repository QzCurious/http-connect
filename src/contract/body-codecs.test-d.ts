import { path } from "./path";
import { expectTypeOf, test } from "vitest";
import { z } from "zod";
import { endpoint, request, type FormDataObject, type URLSearchParamsObject } from "../public";

const empty = { status: 204 } as const;

test("supports every encoder and native/project data, independent of media type", () => {
  request({
    encodeAs: "json",
    body: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  });
  request({
    encodeAs: "json",
    body: z.object({
      optional: z.string().optional(),
      nested: z.array(z.undefined().or(z.string())),
    }),
  });
  request({ encodeAs: "json", body: z.object({}) });
  type Recursive = { value: string; children?: Recursive[] };
  interface RecursiveInterface {
    value: string;
    children?: RecursiveInterface[];
  }
  request({ encodeAs: "json", body: z.custom<RecursiveInterface>() });
  request({ encodeAs: "json", body: z.custom<Recursive>() });
  request({
    encodeAs: "form-data",
    body: z.custom<FormDataObject>(),
  });
  request({
    encodeAs: "form-urlencoded",
    body: z.custom<URLSearchParamsObject>(),
  });
  request({
    encodeAs: "binary",
    body: z.union([z.instanceof(Blob), z.instanceof(ArrayBuffer), z.instanceof(Uint8Array)]),
  });
  request({
    encodeAs: "stream",
    body: z.custom<ReadableStream<Uint8Array>>(),
  });
});

test("uses native assignability for permissive body schemas", () => {
  request({ encodeAs: "json", body: z.any() });
  request({ encodeAs: "json", body: z.custom<{}>() });
  request({ encodeAs: "json", body: z.object({ value: z.any() }) });
  request({ encodeAs: "text", body: z.any() });
  request({ encodeAs: "stream", body: z.custom<ReadableStream<any>>() });
});

test("rejects body outputs incompatible with the encoder", () => {
  request({
    encodeAs: "json",
    // @ts-expect-error - `unknown` output leaves JSON compatibility unproven
    body: z.unknown(),
  });
  request({
    encodeAs: "json",
    // @ts-expect-error - `object` permits functions and other non-JSON values
    body: z.custom<object>(),
  });
  request({
    encodeAs: "json",
    // @ts-expect-error - an optional schema can output top-level `undefined`, which `json` rejects
    body: z.string().optional(),
  });
  request({
    encodeAs: "json",
    // @ts-expect-error - `json` rejects raw `bigint` schema output
    body: z.bigint(),
  });
  request({
    encodeAs: "json",
    // @ts-expect-error - `Date` output needs conversion to a JSON-compatible value
    body: z.date(),
  });
  request({
    encodeAs: "json",
    // @ts-expect-error - `json` rejects function-valued properties in schema output
    body: z.custom<{ callback: () => string }>(),
  });
  request({
    encodeAs: "text",
    // @ts-expect-error - `text` requires string output from every union member
    body: z.union([z.string(), z.number()]),
  });
  request({
    encodeAs: "text",
    // @ts-expect-error - an optional schema can output `undefined`, which `text` rejects
    body: z.string().optional(),
  });
  request({
    encodeAs: "binary",
    // @ts-expect-error - `binary` requires `Blob`, `ArrayBuffer`, or `Uint8Array` output
    body: z.instanceof(DataView),
  });
  request({
    encodeAs: "json" as "json" | "binary",
    // @ts-expect-error - `binary` is a possible encoder and rejects string output
    body: z.string(),
  });
  request({ encodeAs: "json", body: z.bigint().transform(String) });
  request({
    encodeAs: "json",
    body: z.date().transform((value) => value.toISOString()),
  });
  request({
    encodeAs: "json",
    // @ts-expect-error - `json` rejects top-level `undefined` output
    body: z.undefined(),
  });
});

test("requires paired declarations, with no extension keys or callbacks", () => {
  request({
    // @ts-expect-error - `contentType` is an unknown Request Shape field
    contentType: "text/plain",
  });
  request({
    // @ts-expect-error - `xml` is outside the built-in `encodeAs` key set
    encodeAs: "xml",
    body: z.string(),
  });
  request({
    // @ts-expect-error - `encodeAs` requires a built-in Request Encoder key
    encodeAs: () => "text",
    body: z.string(),
  });
  // @ts-expect-error - `encodeAs` requires a `body` schema
  request({ encodeAs: "text" });
});

test("reserves Content-Type only for form-data", () => {
  request({
    encodeAs: "form-data",
    // @ts-expect-error - `form-data` generates `Content-Type` with its multipart boundary
    headers: z.object({ "CoNtEnT-TyPe": z.string() }),
    body: z.object({ title: z.string() }),
  });
  request({ headers: z.object({ "Content-Type": z.string() }) });
  request({
    encodeAs: "text",
    headers: z.object({ "CONTENT-TYPE": z.string() }),
    body: z.string(),
  });
});

test("checks nested recursive outputs without hiding unsafe subtypes", () => {
  type UnsafeTree = { child?: UnsafeTree & { unsupported: bigint } };
  request({
    encodeAs: "json",
    // @ts-expect-error - `bigint` in the recursive subtype makes the JSON output invalid
    body: z.custom<UnsafeTree>(),
  });
  type UncertainTree = { child?: UncertainTree & { value: any } };
  request({
    encodeAs: "json",
    body: z.custom<UncertainTree>(),
  });
});

test("rejects reserved headers in every schema output alternative", () => {
  const headers = z.union([
    z.object({ ordinary: z.string() }),
    z.object({ "CONTENT-TYPE": z.string() }),
  ]);
  request({
    encodeAs: "form-data",
    body: z.object({ title: z.string() }),
    // @ts-expect-error - every header schema union member must omit `Content-Type` for `form-data`
    headers,
  });
});

test("preserves header input and output inference", () => {
  const shape = endpoint({
    method: "POST",
    path: path("/"),
    request: {
      encodeAs: "text",
      headers: z.object({
        "Content-Type": z.literal("application/xml").default("application/xml"),
      }),
      body: z.string(),
    },
    response: empty,
  }).request;
  expectTypeOf<z.input<typeof shape.headers>>().toEqualTypeOf<{
    "Content-Type"?: "application/xml" | undefined;
  }>();
  expectTypeOf<z.output<typeof shape.headers>>().toEqualTypeOf<{
    "Content-Type": "application/xml";
  }>();
  endpoint({
    method: "POST",
    path: path("/"),
    request: {
      encodeAs: "text",
      body: z.string(),
      // @ts-expect-error - `contentType` is an unknown Request Shape field even with a valid body
      contentType: "text/plain",
    },
    response: empty,
  });
});
