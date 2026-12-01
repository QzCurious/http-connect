import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { ResponseDecoders, ResponseDecodersOption, ResponseShape } from "../contract/response";
import type { ElementOrSelf, Prettify, StandardObjectSchema } from "../internal";

type ResponseShapes = ResponseShape | readonly ResponseShape[];

/** Takes ownership of an unread response and discards its body after matching. */
export async function matchResponse<const Shapes extends ResponseShapes>(
  options: { shapes: Shapes; response: Response } & ResponseDecodersOption<Shapes>,
): Promise<RuntimeResult<Shapes>> {
  const { shapes, response } = options;
  type Shape = ElementOrSelf<Shapes>;
  const responseShapes = ("status" in shapes ? [shapes] : shapes) as readonly Shape[];

  try {
    for (const shape of responseShapes) {
      const result = await validateResponse<Shape>({ ...options, shape, response });
      if (result !== undefined) return result as RuntimeResult<Shapes>;
    }

    throw new UnknownResponseError(response.status);
  } finally {
    discardResponseBody(response);
  }
}

export type RuntimeResult<Shapes extends ResponseShapes = ResponseShapes> = ResponseResult<
  ElementOrSelf<Shapes>
>;

/** The observed HTTP response matched none of the declared Response Shapes. */
export class UnknownResponseError extends Error {
  constructor(readonly status: number) {
    super(`No declared response shape matched the response with status ${status}.`);
    this.name = "UnknownResponseError";
  }
}

type ResponseResult<Shape> = Shape extends { status: number }
  ? Prettify<
      { status: Shape["status"] } & (Shape extends { headers: StandardObjectSchema }
        ? { headers: StandardSchemaV1.InferOutput<Shape["headers"]> }
        : {}) &
        (Shape extends { body: StandardSchemaV1 }
          ? { body: StandardSchemaV1.InferOutput<Shape["body"]> }
          : {})
    >
  : never;

export async function validateResponse<const Shape extends ResponseShape>(
  options: { shape: Shape; response: Response } & ResponseDecodersOption<Shape>,
) {
  const { shape, response } = options;
  if (shape.status !== response.status) return undefined;

  let validatedHeaders: unknown = undefined;

  if (shape.headers) {
    const headerResult = await shape.headers["~standard"].validate(
      createCaseInsensitiveHeaders(response.headers),
    );

    if (headerResult.issues) {
      return undefined;
    }

    validatedHeaders = headerResult.value;
  }

  let validatedBody: unknown = undefined;

  if (shape.body) {
    const { decoders = {} } = options as {
      decoders?: Partial<ResponseDecoders>;
    };
    const decode = decoders[shape.decodeAs];
    if (!decode) return undefined;

    let decoded: unknown;
    let candidate: Response | undefined;
    try {
      candidate = response.clone();
      decoded = await decode(candidate);
    } catch {
      return undefined;
    } finally {
      if (candidate) discardResponseBody(candidate);
    }

    const bodyResult = await shape.body["~standard"].validate(decoded);

    if (bodyResult.issues) {
      return undefined;
    }

    validatedBody = bodyResult.value;
  }

  return {
    status: shape.status,
    ...(validatedHeaders !== undefined ? { headers: validatedHeaders } : {}),
    ...(shape.body !== undefined ? { body: validatedBody } : {}),
  };
}

function createCaseInsensitiveHeaders(headers: Headers): Record<string, string> {
  return new Proxy<Record<string, string>>({} as Record<string, string>, {
    get(_, property) {
      if (typeof property !== "string") {
        return undefined;
      }

      return headers.get(property) ?? undefined;
    },
    has(_, property) {
      return typeof property === "string" && headers.has(property);
    },
    ownKeys() {
      return [...headers.keys()];
    },
    getOwnPropertyDescriptor(_, property) {
      if (typeof property !== "string") {
        return undefined;
      }

      const value = headers.get(property);
      if (value === null) {
        return undefined;
      }

      return {
        configurable: true,
        enumerable: true,
        value,
      };
    },
  });
}

function discardResponseBody(response: Response) {
  if (response.body && !response.body.locked) {
    void response.body.cancel().catch(() => {});
  }
}
