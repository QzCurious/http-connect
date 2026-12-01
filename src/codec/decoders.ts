import type { ResponseDecoders } from "../contract/response";

export const decoders = {
  json: (response) => response.json() as Promise<unknown>,
  text: (response) => response.text(),
  blob: (response) => response.blob(),
  arrayBuffer: (response) => response.arrayBuffer(),
  bytes: async (response) => new Uint8Array(await response.arrayBuffer()),
  formData: (response) => response.formData(),
} satisfies ResponseDecoders;
