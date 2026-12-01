import type { RequestEncoders, RequiredRequestEncoders } from "../contract/request";
import type { ResponseDecoders, RequiredResponseDecoders } from "../contract/response";
import type { EndpointContract } from "../contract/endpoint";
import { shallowMergeDefined } from "../internal";
import { createFetcher, type CompatibleEndpoint, type Fetch } from "./fetcher";

export type TransportConfig = {
  baseUrl: string;
  fetch?: Fetch;
  encoders?: Partial<RequestEncoders>;
  decoders?: Partial<ResponseDecoders>;
};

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
  Defaults extends Pick<TransportConfig, "encoders" | "decoders"> = {},
> = CodecField<
  "encoders",
  CodecOverrides<RequiredRequestEncoders<E["request"]>, Defaults["encoders"]>
> &
  CodecField<
    "decoders",
    CodecOverrides<RequiredResponseDecoders<E["response"]>, Defaults["decoders"]>
  >;

type FetcherConfig<Overrides> = {} extends Overrides
  ? [config?: Pick<TransportConfig, "fetch"> & Overrides]
  : [config: Pick<TransportConfig, "fetch"> & Overrides];

export function createTransport<const Config extends TransportConfig>(config: Config) {
  return {
    createFetcher<const Endpoint extends EndpointContract>(
      endpoint: CompatibleEndpoint<Endpoint>,
      ...[fetcherConfig]: FetcherConfig<EndpointCodecOverrides<Endpoint, Config>>
    ) {
      const overrides: Pick<TransportConfig, "fetch" | "encoders" | "decoders"> | undefined =
        fetcherConfig;
      return createFetcher<Endpoint>(endpoint, {
        baseUrl: config.baseUrl,
        fetch: overrides?.fetch ?? config.fetch ?? globalThis.fetch,
        encoders: shallowMergeDefined(
          config.encoders,
          overrides?.encoders,
        ) as RequiredRequestEncoders<Endpoint["request"]>,
        decoders: shallowMergeDefined(
          config.decoders,
          overrides?.decoders,
        ) as RequiredResponseDecoders<Endpoint["response"]>,
      });
    },
  };
}
