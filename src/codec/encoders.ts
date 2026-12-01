import type { RequestEncoders } from "../contract/request";
import { toFormData } from "./form-data";
import { toURLSearchParams } from "./search-params";

export const encoders = {
  query: (value) => toURLSearchParams(value),
  json: (value) => JSON.stringify(value),
  text: (value) => value,
  "form-data": (value) => toFormData(value),
  "form-urlencoded": (value) => toURLSearchParams(value),
  binary: (value) => (value instanceof Uint8Array ? Uint8Array.from(value).buffer : value),
  stream: (value) => value,
} satisfies RequestEncoders;
