import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { ResponseDecoders, ResponseDecodersOption, ResponseShape } from "../contract/response";
import type { ElementOrSelf, Prettify, StandardObjectSchema } from "../internal";

type ResponseShapes = ResponseShape | readonly ResponseShape[];

/** Takes ownership of an unread response and transfers a matched SSE body to the caller. */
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
          : Shape extends { item: infer Item extends StandardSchemaV1 }
            ? { body: ReadableStream<StandardSchemaV1.InferOutput<Item>> }
            : {})
    >
  : never;

/** A complete SSE event failed its endpoint's item schema during consumption. */
export class SseItemValidationError extends Error {
  constructor(readonly issues: readonly StandardSchemaV1.Issue[]) {
    super("Invalid SSE item");
    this.name = "SseItemValidationError";
  }
}

export async function validateResponse<const Shape extends ResponseShape>(
  options: { shape: Shape; response: Response } & ResponseDecodersOption<Shape>,
): Promise<ResponseResult<Shape> | undefined> {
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
  const { decoders = {} } = options as { decoders?: Partial<ResponseDecoders> };

  if (shape.decodeAs === "sse") {
    const mediaType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (mediaType !== "text/event-stream" || !response.body || !decoders.sse) return undefined;
    const schema = shape.item;
    let candidate: Response | undefined;
    try {
      candidate = response.clone();
      const events = await decoders.sse(candidate);
      validatedBody = events.pipeThrough(
        new TransformStream({
          async transform(event, controller) {
            const result = await schema["~standard"].validate(event);
            if (result.issues) throw new SseItemValidationError(result.issues);
            controller.enqueue(result.value);
          },
        }),
      );
      // Release the unused tee branch before the caller starts reading a live feed.
      discardResponseBody(response);
    } catch {
      if (candidate) discardResponseBody(candidate);
      return undefined;
    }
  } else if (shape.body) {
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
    ...(shape.decodeAs !== undefined ? { body: validatedBody } : {}),
  } as ResponseResult<Shape>;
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
