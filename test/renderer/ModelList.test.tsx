/** @jest-environment jsdom */
import { act, render, screen } from "@testing-library/react";
import { ERROR_MODEL } from "consts";
import type { IChatModelConfig, IChatProviderConfig } from "providers/types";
import type { PropsWithChildren } from "react";

const electronStoreData: Record<string, unknown> = { providers: [] };
(window as unknown as Record<string, unknown>).electron = {
  store: {
    get: (key: string) => electronStoreData[key],
    set: (key: string, value: unknown) => {
      electronStoreData[key] = value;
    },
  },
};
(window as unknown as Record<string, unknown>).envVars = {
  SUPA_PROJECT_ID: "placeholder",
  SUPA_KEY: "placeholder-key",
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const useProviderStore = require("stores/useProviderStore").default;
const ModelList = require("renderer/pages/providers/ModelList").default;

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (s: string) => s }),
}));
jest.mock("hooks/useUI", () => ({
  __esModule: true,
  default: () => ({ heightStyle: (h: number) => `${h}px` }),
}));
jest.mock("renderer/components/TooltipIcon", () => () => null);
jest.mock("renderer/pages/providers/ModelFormDrawer", () => () => null);
jest.mock("renderer/pages/providers/ModelCapabilityTag", () => () => null);
jest.mock("@fluentui/react-icons", () => ({
  AddCircleFilled: () => null,
  AddCircleRegular: () => null,
  bundleIcon: () => () => null,
  CaretRight16Regular: () => null,
}));
jest.mock("@fluentui/react-components", () => {
  const container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Button: ({
      children,
      disabled,
      onClick,
    }: PropsWithChildren & {
      disabled?: boolean;
      onClick?: () => void;
    }) => (
      <button type="button" disabled={disabled} onClick={onClick}>
        {children}
      </button>
    ),
    Combobox: container,
    List: container,
    Option: container,
    Skeleton: container,
    SkeletonItem: () => null,
    ListItem: ({
      children,
      "aria-label": ariaLabel,
    }: PropsWithChildren & { "aria-label"?: string }) => (
      <li aria-label={ariaLabel}>{children}</li>
    ),
  };
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const okResponse = (ids: string[]) => ({
  ok: true,
  status: 200,
  statusText: "OK",
  json: async () => ({ data: ids.map((id) => ({ id, name: id })) }),
});

beforeEach(() => {
  useProviderStore.getState().clearModelsCache();
  electronStoreData.providers = [];
  (globalThis as unknown as { fetch: unknown }).fetch = jest.fn();
});

test("loads built-in and saved custom models for a provider without modelsEndpoint", async () => {
  const openai = useProviderStore
    .getState()
    .getAvailableProvider("OpenAI") as IChatProviderConfig;
  expect(openai.modelsEndpoint).toBeUndefined();

  const customModel = {
    id: "custom-model-unique-id",
    name: "my-custom-openai-model",
    label: "My Custom OpenAI Model",
    contextWindow: 4096,
    maxTokens: 1024,
    defaultMaxTokens: 1024,
    inputPrice: 0,
    outputPrice: 0,
    capabilities: {},
  } as IChatModelConfig;

  const fetchMock = (globalThis as unknown as { fetch: jest.Mock }).fetch;
  useProviderStore.setState({
    provider: {
      ...openai,
      apiKey: "",
      models: [customModel],
    },
  });

  render(<ModelList />);

  expect(await screen.findByLabelText("gpt-5.2")).toBeTruthy();
  expect(screen.getByLabelText("my-custom-openai-model")).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
});

test("shows discovery failure message instead of NoModels or the error sentinel", async () => {
  const fetchMock = (globalThis as unknown as { fetch: jest.Mock }).fetch;
  fetchMock.mockResolvedValueOnce({
    ok: false,
    status: 401,
    statusText: "Unauthorized",
    json: async () => ({ error: { message: "bad key" } }),
  });

  useProviderStore.setState({
    provider: {
      name: "HopBase",
      apiBase: "https://hopbase-model-list-error.test/v1",
      apiKey: "bad-key",
      modelsEndpoint: "/models",
      models: [],
      schema: ["base", "key"],
    } as unknown as IChatProviderConfig,
  });

  render(<ModelList />);

  expect(await screen.findByText("Provider.Model.FetchModelsFailed")).toBeTruthy();
  expect(screen.queryByText("Common.NoModels")).toBeNull();
  expect(screen.queryByLabelText(ERROR_MODEL)).toBeNull();
});

test("ignores a stale response after the api key changes", async () => {
  const fetchMock = (globalThis as unknown as { fetch: jest.Mock }).fetch;
  const pendingA = deferred<ReturnType<typeof okResponse>>();
  fetchMock
    .mockImplementationOnce(() => pendingA.promise)
    .mockResolvedValueOnce(okResponse(["model-for-key-b"]));

  const baseProvider = {
    name: "HopBase",
    apiBase: "https://hopbase-model-list-race.test/v1",
    modelsEndpoint: "/models",
    models: [],
    schema: ["base", "key"],
  } as unknown as IChatProviderConfig;

  useProviderStore.setState({
    provider: { ...baseProvider, apiKey: "key-A" },
  });
  render(<ModelList />);

  act(() => {
    useProviderStore.setState({
      provider: { ...baseProvider, apiKey: "key-B" },
    });
  });
  expect(await screen.findByLabelText("model-for-key-b")).toBeTruthy();

  await act(async () => {
    pendingA.resolve(okResponse(["model-for-key-a"]));
    await pendingA.promise;
  });

  expect(screen.getByLabelText("model-for-key-b")).toBeTruthy();
  expect(screen.queryByLabelText("model-for-key-a")).toBeNull();
});
