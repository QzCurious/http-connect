import type { Codecs } from "../codec/codecs";
import type { EndpointContract } from "../contract/endpoint";
import { shallowMergeDefined, type Invalid } from "../internal";
import { createFetcher, type RequiredCodecs, type RequiredEncoders } from "./fetcher";
import type { RequiredDecoders } from "./validate-response";

export type TransportConfig = {
  baseUrl: string;
  fetch?: (request: Request, init?: RequestInit) => Promise<Response>;
  codecs?: Codecs;
};

type FetchCompatibleShape =
  | { method: Exclude<EndpointContract["method"], "GET" | "HEAD"> }
  | { request: Extract<EndpointContract["request"], { body?: never }> };

type CompatibleEndpoint<E extends EndpointContract> = E &
  ([E] extends [FetchCompatibleShape]
    ? {}
    : { request: Invalid<"Error: Fetch cannot send GET or HEAD requests with a body."> });

// A registration covers a key only if every possible registration provides it.
type CodecOverrides<Needed, Available> = Partial<Needed> & {
  [K in keyof Needed as [Available] extends [Pick<Needed, K>] ? never : K]: Needed[K];
};

// Omit empty groups and require a group only when it has required members.
type CodecField<Name extends string, Value> = keyof Value extends never
  ? {}
  : {} extends Value
    ? { [K in Name]?: Value }
    : { [K in Name]: Value };

/** Endpoint-specific overrides, with registrations missing from defaults required. */
export type EndpointCodecOverrides<
  E extends EndpointContract,
  Defaults extends Codecs = {},
> = CodecField<"encoders", CodecOverrides<RequiredEncoders<E>, Defaults["encoders"]>> &
  CodecField<"decoders", CodecOverrides<RequiredDecoders<E>, Defaults["decoders"]>>;

type FetchOverride = Pick<TransportConfig, "fetch">;

type FetcherConfig<Overrides> = keyof Overrides extends never
  ? [config?: FetchOverride]
  : {} extends Overrides
    ? [config?: FetchOverride & { codecs?: Overrides }]
    : [config: FetchOverride & { codecs: Overrides }];

export function createTransport<const Config extends TransportConfig>(config: Config) {
  type Defaults = Config extends { codecs: infer C extends Codecs } ? C : {};

  return {
    createFetcher<const Endpoint extends EndpointContract>(
      endpoint: CompatibleEndpoint<Endpoint>,
      ...[fetcherConfig]: FetcherConfig<EndpointCodecOverrides<NoInfer<Endpoint>, Defaults>>
    ) {
      const overrides: Pick<TransportConfig, "fetch" | "codecs"> | undefined = fetcherConfig;
      return createFetcher<Endpoint>(endpoint, {
        baseUrl: config.baseUrl,
        fetch: overrides?.fetch ?? config.fetch ?? globalThis.fetch,
        codecs: {
          encoders: shallowMergeDefined(config.codecs?.encoders, overrides?.codecs?.encoders),
          decoders: shallowMergeDefined(config.codecs?.decoders, overrides?.codecs?.decoders),
        } as Codecs & RequiredCodecs<Endpoint>,
      });
    },
  };
}
