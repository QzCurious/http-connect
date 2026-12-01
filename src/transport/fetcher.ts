import type { EndpointContract } from "../contract/endpoint";
import type { RequestEncodersOption, RequestEncoders } from "../contract/request";
import type { ResponseDecodersOption, RequiredResponseDecoders } from "../contract/response";
import type { Invalid, KeysOfUnion } from "../internal";
import type { CallInput } from "./call-input";
import { prepareRequest, type PreparedRequest, type PreparedRequestFor } from "./prepare-request";
import { matchResponse, type RuntimeResult } from "./validate-response";

export type Fetch = (request: Request, init?: RequestInit) => Promise<Response>;

export type FetchOptions = Omit<RequestInit, "method" | "headers" | "body" | "duplex">;

type FetchCompatibleShape =
  | { method: Exclude<EndpointContract["method"], "GET" | "HEAD"> }
  | { request: Extract<EndpointContract["request"], { body?: never }> };

export type CompatibleEndpoint<E extends EndpointContract> = E &
  ([E] extends [FetchCompatibleShape]
    ? {}
    : { request: Invalid<"Error: Fetch cannot send GET or HEAD requests with a body."> });

export type Fetcher<Endpoint extends EndpointContract> = {
  (
    ...args: KeysOfUnion<CallInput<Endpoint>> extends never
      ? [options?: FetchOptions]
      : [input: CallInput<Endpoint>, options?: FetchOptions]
  ): Promise<RuntimeResult<Endpoint["response"]>>;
  prepare(
    ...args: KeysOfUnion<CallInput<Endpoint>> extends never ? [] : [input: CallInput<Endpoint>]
  ): Promise<PreparedRequestFor<Endpoint>>;
  execute(
    prepared: PreparedRequestFor<Endpoint>,
    options?: FetchOptions,
  ): Promise<RuntimeResult<Endpoint["response"]>>;
};

export function createFetcher<const Endpoint extends EndpointContract>(
  endpoint: CompatibleEndpoint<Endpoint>,
  config: { prefix: string; fetch: Fetch } & RequestEncodersOption<Endpoint["request"]> &
    ResponseDecodersOption<Endpoint["response"]>,
): Fetcher<Endpoint> {
  const { prefix, fetch } = config;
  const { encoders = {}, decoders = {} as RequiredResponseDecoders<Endpoint["response"]> } =
    config as {
      encoders?: Partial<RequestEncoders>;
      decoders?: RequiredResponseDecoders<Endpoint["response"]>;
    };

  const urlPrefix = prefix.replace(/\/+$/, "");
  const shape = endpoint.request;
  const hasCallInput =
    endpoint.path.params !== undefined ||
    shape.query !== undefined ||
    shape.headers !== undefined ||
    shape.body !== undefined;

  function prepare(input?: CallInput<Endpoint>) {
    return prepareRequest(endpoint, input);
  }

  async function fetcher(...rawArgs: unknown[]): Promise<RuntimeResult<Endpoint["response"]>> {
    const callInput = hasCallInput ? (rawArgs[0] as CallInput<Endpoint> | undefined) : undefined;
    const options = (hasCallInput ? rawArgs[1] : rawArgs[0]) as FetchOptions | undefined;

    return execute(await prepare(callInput), options);
  }

  async function execute(
    preparedRequest: PreparedRequest,
    options?: FetchOptions,
  ): Promise<RuntimeResult<Endpoint["response"]>> {
    const url = new URL(urlPrefix + preparedRequest.resolvedPath);
    if (preparedRequest.query !== undefined && encoders.query) {
      url.search = encoders.query(preparedRequest.query).toString();
    }

    const headers = normalizeHeaders(preparedRequest);

    const encoder = preparedRequest.encodeAs && encoders[preparedRequest.encodeAs];
    const body = await encoder?.(preparedRequest.body as never);

    const init: RequestInit & { duplex?: "half" } = {
      ...options,
      method: preparedRequest.method,
      headers,
      body,
    };
    if (body instanceof ReadableStream) init.duplex = "half";

    const response = await fetch(new Request(url, init));

    return matchResponse<Endpoint["response"]>({ shapes: endpoint.response, response, decoders });
  }

  return Object.assign(fetcher, { prepare, execute }) as Fetcher<Endpoint>;
}

function normalizeHeaders(preparedRequest: PreparedRequest): Headers {
  const headers = new Headers(preparedRequest.headers);
  if (preparedRequest.encodeAs === "form-data" && headers.has("content-type")) {
    console.warn("Ignoring supplied Content-Type because Fetch generates the form-data boundary.");
    headers.delete("content-type");
  }
  if (preparedRequest.encodeAs === "json" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  return headers;
}
