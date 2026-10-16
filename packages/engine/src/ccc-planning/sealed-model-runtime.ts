import {
  createModels,
  createProvider,
  InMemoryCredentialStore,
  type Api,
  type Model,
  type SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import { ModelRegistry, type ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { CustomProvider } from "@fusion/core";
import { buildCustomProviderModels, CCC_LOOPBACK_NO_AUTH_REQUIRED_API_KEY } from "../custom-provider-registry.js";
import { CCC_TERMINAL_ROUTE_RECEIPT_API, streamCccTerminalRouteReceipt } from "../ccc-route-receipt-adapter.js";
import { assertCccProviderPinned, cccProviderPinEntrySha256 } from "./provider-pins.js";

type PublicModelRuntime = Pick<ModelRuntime, keyof ModelRuntime>;

/**
 * FNXC:CccSealedBootstrap 2026-10-16-10:50:
 * Pi 0.81.1 ModelRuntime.create checks ambient auth for every builtin provider even with an empty credential store.
 * Start its public model collection empty instead. This one exact keyless pin has no catalog fetch, host auth,
 * credential mutation, configuration reload, or provider registration. Keep the collection itself as the SDK
 * adapter: its native streams dynamically call getAuth, preserving Fusion's routing-header and receipt wrappers.
 */
export function createCccSealedModelRegistry(provider: CustomProvider, providerId: string, modelId: string) {
  assertCccProviderPinned({ providers: [provider], providerId: provider.id, modelId, settingsEntrySha256: cccProviderPinEntrySha256(provider) });
  const refuse = (): never => { throw new Error("CCC_SEALED_MODEL_RUNTIME_MUTATION_REFUSED"); };
  const models = createModels({
    credentials: new InMemoryCredentialStore(),
    authContext: { env: async () => undefined, fileExists: async () => false },
  });
  const headers = provider.headers ? Object.freeze({ ...provider.headers }) : undefined;
  const model: Model<Api> = Object.freeze({
    ...buildCustomProviderModels(provider, "openai-completions")[0]!,
    provider: providerId,
    api: CCC_TERMINAL_ROUTE_RECEIPT_API,
    baseUrl: provider.baseUrl,
  });
  const stream = (selected: Model<Api>, context: Parameters<typeof streamCccTerminalRouteReceipt>[1], options?: SimpleStreamOptions) => {
    if (selected.provider !== providerId || selected.id !== modelId || selected.api !== model.api || selected.baseUrl !== model.baseUrl) {
      throw new Error("CCC_SEALED_MODEL_RUNTIME_ROUTE_REFUSED");
    }
    return streamCccTerminalRouteReceipt(selected, context, {
      ...options,
      apiKey: CCC_LOOPBACK_NO_AUTH_REQUIRED_API_KEY,
      env: undefined,
    });
  };
  models.setProvider(createProvider({
    id: providerId,
    name: provider.name,
    baseUrl: provider.baseUrl,
    headers,
    models: [model],
    auth: { apiKey: {
      name: "sealed keyless loopback",
      login: async () => refuse(),
      resolve: async () => ({ auth: { apiKey: CCC_LOOPBACK_NO_AUTH_REQUIRED_API_KEY, headers }, source: "sealed keyless loopback" }),
    } },
    api: { stream, streamSimple: stream },
  }));

  const resolveAuth = models.getAuth.bind(models);
  function getAuth(providerId: string): ReturnType<ModelRuntime["getAuth"]>;
  function getAuth(model: Model<Api>): ReturnType<ModelRuntime["getAuth"]>;
  function getAuth(selected: string | Model<Api>) {
    // Caller API-key/environment overrides never expand this sealed route's auth authority.
    return typeof selected === "string" ? resolveAuth(selected) : resolveAuth(selected);
  }
  const compatibility = {
    getAuth,
    getAvailableSnapshot: () => models.getModels(),
    hasConfiguredAuth: (id: string) => id === providerId,
    isUsingOAuth: () => false,
    getError: () => undefined,
    getCompatibilityRequestConfig: () => ({ authHeader: false }),
    getProviderAuthStatus: (id: string) => ({ configured: id === providerId }),
    getRegisteredProviderIds: () => [providerId],
    getRegisteredProviderConfig: () => undefined,
    getRegisteredNativeProvider: (id: string) => models.getProvider(id),
    listCredentials: async () => [],
    setRuntimeApiKey: async () => refuse(),
    removeRuntimeApiKey: async () => refuse(),
    login: async () => refuse(),
    logout: async () => refuse(),
    reloadConfig: async () => refuse(),
    refresh: async () => refuse(),
    registerNativeProvider: refuse,
    registerProvider: refuse,
    unregisterProvider: refuse,
    setProvider: refuse,
    deleteProvider: refuse,
    clearProviders: refuse,
  };
  const publicRuntime = Object.assign(models, compatibility) satisfies PublicModelRuntime;
  // Pi's SDK requires the nominal class (including private fields); every public method is checked above.
  const modelRuntime = publicRuntime as unknown as ModelRuntime;
  return Object.assign(new ModelRegistry(modelRuntime), { modelRuntime });
}
