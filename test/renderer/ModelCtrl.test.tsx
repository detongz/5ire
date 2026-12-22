/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ERROR_MODEL } from "consts";
import type { IChat, IChatContext } from "intellichat/types";
import type { PropsWithChildren } from "react";
import ModelCtrl from "renderer/pages/chat/Editor/Toolbar/ModelCtrl";

const mockGetModels = jest.fn();
const mockEditStage = jest.fn();
const mockNotifyError = jest.fn();
const providers = ["A", "B"].map((name) => ({ name, isReady: true }));
const committed = { name: "a", isReady: true };
const replacement = { name: "b", isReady: true, isDefault: true };
const failure = { name: ERROR_MODEL, isReady: false };

jest.mock("stores/useProviderStore", () => () => ({
  getAvailableProviders: () => providers,
  getModels: mockGetModels,
}));
jest.mock("stores/useChatStore", () => () => mockEditStage);
jest.mock("hooks/useToast", () => () => ({ notifyError: mockNotifyError }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: String }) }));
jest.mock("renderer/logging", () => ({ captureException: jest.fn() }));
jest.mock("renderer/components/Spinner", () => () => null);
jest.mock("renderer/components/ToolStatusIndicator", () => () => null);
jest.mock("@fluentui/react-icons", () => ({ ChevronDownRegular: () => null }));
jest.mock("@fluentui/react-components", () => {
  const container = ({ children }: PropsWithChildren) => children;
  return {
    Menu: container,
    MenuPopover: container,
    MenuList: container,
    MenuTrigger: container,
    MenuItem: "button",
    Button: ({ children }: PropsWithChildren) => <button type="button">{children}</button>,
  };
});

function renderToolbar() {
  const chat = { id: "chat", provider: "A", model: "a" } as IChat;
  const ctx = {
    getProvider: () => providers[0],
    getModel: () => committed,
  } as unknown as IChatContext;
  render(<ModelCtrl chat={chat} ctx={ctx} />);
}

beforeEach(() => {
  jest.clearAllMocks();
});

test("shows a discovery error instead of an empty list for the current provider", async () => {
  mockGetModels.mockResolvedValue([failure]);
  renderToolbar();
  await screen.findByText("Provider.Model.FetchModelsFailed");
  expect(screen.queryByText("Common.NoModels")).toBeNull();
  expect(screen.queryByText(ERROR_MODEL)).toBeNull();
  expect(mockEditStage).not.toHaveBeenCalled();
});

test("distinguishes a successful empty response from a fetch error", async () => {
  mockGetModels.mockResolvedValue([]);
  renderToolbar();
  await screen.findByRole("button", { name: "a" });
  expect(screen.getByText("Common.NoModels")).toBeTruthy();
  expect(mockNotifyError).not.toHaveBeenCalled();
  expect(mockEditStage).not.toHaveBeenCalled();
});

test("reports a failed switch and keeps the committed model even if it disappeared", async () => {
  mockGetModels.mockResolvedValue([committed]);
  renderToolbar();
  await screen.findByText("a", { selector: "span" });
  mockGetModels.mockImplementation(async ({ name }) => (name === "B" ? [failure] : [replacement]));
  fireEvent.click(screen.getByText("B"));
  await screen.findByText("b", { selector: "span" });
  expect(screen.getByText("A", { selector: "button" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "a" })).toBeTruthy();
  expect(mockNotifyError).toHaveBeenCalledWith("B: Provider.Model.FetchModelsFailed");
  expect(mockEditStage).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText("b", { selector: "span" }));
  await waitFor(() => expect(mockEditStage).toHaveBeenCalledWith("chat", { provider: "A", model: "b" }));
});

test("commits the new default on a successful provider switch", async () => {
  mockGetModels.mockImplementation(async ({ name }) => (name === "B" ? [replacement] : [committed]));
  renderToolbar();
  await screen.findByText("a", { selector: "span" });
  fireEvent.click(screen.getByText("B"));
  await screen.findByRole("button", { name: "b" });
  expect(mockEditStage).toHaveBeenCalledTimes(1);
  expect(mockEditStage).toHaveBeenCalledWith("chat", { provider: "B", model: "b" });
  expect(mockNotifyError).not.toHaveBeenCalled();
});
