import type { JsonValue } from "../internal";
import { toFormData, type FormDataObject } from "./form-data";
import { toURLSearchParams, type URLSearchParamsObject } from "./search-params";

export type RequestEncoderInputMap = {
  json: JsonValue;
  text: string;
  "form-data": FormDataObject;
  "form-urlencoded": URLSearchParamsObject;
  binary: Blob | ArrayBuffer | Uint8Array;
  stream: ReadableStream<Uint8Array>;
};

type RequestEncoderOutputMap = {
  json: string;
  text: string;
  "form-data": FormData;
  "form-urlencoded": URLSearchParams;
  binary: Blob | ArrayBuffer;
  stream: ReadableStream<Uint8Array>;
};

export type ResponseDecoderOutputMap = {
  json: unknown;
  text: string;
  blob: Blob;
  arrayBuffer: ArrayBuffer;
  bytes: Uint8Array;
  formData: FormData;
};

type MaybePromise<T> = T | Promise<T>;

export type Encoders = { query: (query: URLSearchParamsObject) => URLSearchParams } & {
  [K in keyof RequestEncoderInputMap]: (
    value: RequestEncoderInputMap[K],
  ) => MaybePromise<RequestEncoderOutputMap[K]>;
};
export type Decoders = {
  [K in keyof ResponseDecoderOutputMap]: (
    response: Response,
  ) => MaybePromise<ResponseDecoderOutputMap[K]>;
};

export type Codecs = {
  encoders?: Partial<Encoders>;
  decoders?: Partial<Decoders>;
};

export const codecs = {
  encoders: {
    query: (value) => toURLSearchParams(value),
    json: (value) => JSON.stringify(value),
    text: (value) => value,
    "form-data": (value) => toFormData(value),
    "form-urlencoded": (value) => toURLSearchParams(value),
    binary: (value) => (value instanceof Uint8Array ? Uint8Array.from(value).buffer : value),
    stream: (value) => value,
  },
  decoders: {
    json: (response) => response.json() as Promise<unknown>,
    text: (response) => response.text(),
    blob: (response) => response.blob(),
    arrayBuffer: (response) => response.arrayBuffer(),
    bytes: async (response) => new Uint8Array(await response.arrayBuffer()),
    formData: (response) => response.formData(),
  },
} satisfies { encoders: Encoders; decoders: Decoders };
