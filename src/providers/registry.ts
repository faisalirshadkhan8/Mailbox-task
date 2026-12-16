import type { ProviderName } from "@/domain/types";
import { GoogleMockProvider } from "./googleProvider";
import { MicrosoftMockProvider } from "./microsoftProvider";
import type { MockProviderOptions } from "./mockProvider";
import type { MailboxProvider } from "./types";

export type ProviderRegistry = Record<ProviderName, MailboxProvider>;

export function createProviderRegistry(options: MockProviderOptions): ProviderRegistry {
  return {
    GOOGLE: new GoogleMockProvider(options),
    MICROSOFT: new MicrosoftMockProvider(options),
  };
}
