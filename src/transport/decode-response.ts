import type { Codecs, RequiredDecoders } from "../codec/codecs";
import type { EndpointContract } from "../contract/endpoint";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { DefinedField, Prettify } from "../internal";
import { discardResponseBody, validateResponse } from "./validate-response";

/** Takes ownership of an unread response and discards its body after matching. */
export async function decodeResponse<const Endpoint extends EndpointContract>({
  endpoint,
  response,
  decoders = {},
}: { endpoint: Endpoint; response: Response } & Pick<Codecs, "decoders"> &
  NoInfer<RequiredDecoders<Endpoint>>): Promise<RuntimeResult<Endpoint>> {
  const responseShapes = "status" in endpoint.response ? [endpoint.response] : endpoint.response;

  try {
    for (const shape of responseShapes) {
      const result = await validateResponse({ shape, response, decoders });
      if (result !== undefined) return result as RuntimeResult<Endpoint>;
    }

    throw new UnknownResponseError(response.status);
  } finally {
    discardResponseBody(response);
  }
}

export type RuntimeResult<Endpoint extends EndpointContract = EndpointContract> = ResponseResult<
  Endpoint["response"]
>;

/** The observed HTTP response matched none of the declared Response Shapes. */
export class UnknownResponseError extends Error {
  constructor(readonly status: number) {
    super(`No declared response shape matched the response with status ${status}.`);
    this.name = "UnknownResponseError";
  }
}

type ResponseField<Shape, Name extends "headers" | "body"> =
  Shape extends Record<Name, StandardSchemaV1>
    ? DefinedField<Name, StandardSchemaV1.InferOutput<Shape[Name]>>
    : {};

type ResponseResult<
  Declaration extends EndpointContract["response"],
  Shape = Declaration extends readonly (infer Item)[] ? Item : Declaration,
> = Shape extends { status: number }
  ? Prettify<
      { status: Shape["status"] } & ResponseField<Shape, "headers"> & ResponseField<Shape, "body">
    >
  : never;
