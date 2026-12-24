/** @jest-environment jsdom */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ERROR_MODEL } from "consts";
import FolderSettingsDialog from "renderer/components/FolderSettingsDialog";
import type { PropsWithChildren } from "react";

const mockGetModels = jest.fn();
const mockUpdateFolder = jest.fn();
const mockUpdateChat = jest.fn();
const mockEditStage = jest.fn();
const mockSetOpen = jest.fn();

const temperature = { min: 0, max: 2, default: 1 };
const providers = [
  { name: "A", isReady: true, temperature, schema: ["key"] },
  { name: "B", isReady: true, temperature, schema: ["key"] },
];
const modelA = {
  id: "a1",
  name: "a1",
  label: "Model A1",
  isReady: true,
  isDefault: true,
};
const modelB1 = {
  id: "b1",
  name: "b1",
  label: "Model B1",
  isReady: true,
  isDefault: true,
};
const modelB2 = {
  id: "b2",
  name: "b2",
  label: "Model B2",
  isReady: true,
  isDefault: false,
};

const chatState = {
  chat: { id: "chat-1" },
  chats: [],
  folder: {
    id: "folder-1",
    name: "Folder 1",
    provider: "A",
    model: "a1",
    systemMessage: "sys",
    temperature: 1,
  },
  updateFolder: (...args: unknown[]) => mockUpdateFolder(...args),
  updateChat: (...args: unknown[]) => mockUpdateChat(...args),
  editStage: (...args: unknown[]) => mockEditStage(...args),
};

const providerStore = {
  getDefaultProvider: () => providers[0],
  getAvailableProvider: (name: string) =>
    providers.find((p) => p.name === name) || providers[0],
  getAvailableProviders: () => providers,
  getModels: (...args: unknown[]) => mockGetModels(...args),
};

jest.mock("stores/useProviderStore", () => () => providerStore);
jest.mock("stores/useChatStore", () => (selector?: (s: unknown) => unknown) =>
  selector ? selector(chatState) : chatState,
);
jest.mock("stores/useAuthStore", () => (selector?: (s: unknown) => unknown) =>
  selector ? selector({ session: null }) : { session: null },
);
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (s: string) => s }),
}));
jest.mock("mousetrap", () => ({ bind: jest.fn(), unbind: jest.fn() }));
jest.mock("renderer/components/ToolStatusIndicator", () => () => null);

jest.mock("@fluentui/react-components", () => {
  const React = require("react");
  const SelectContext = React.createContext((_value?: string) => {});
  const container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Dialog: ({ children, open }: PropsWithChildren & { open?: boolean }) =>
      open ? <div>{children}</div> : null,
    DialogSurface: container,
    DialogBody: container,
    DialogContent: container,
    DialogActions: container,
    DialogTrigger: ({ children }: PropsWithChildren) => <>{children}</>,
    DialogTitle: ({ children }: PropsWithChildren) => <h2>{children}</h2>,
    Field: container,
    Button: ({
      children,
      onClick,
      disabled,
    }: PropsWithChildren & {
      onClick?: () => void;
      disabled?: boolean;
    }) => (
      <button type="button" onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    Dropdown: ({
      children,
      value,
      placeholder,
      onOptionSelect,
    }: PropsWithChildren & {
      value?: string;
      placeholder?: string;
      onOptionSelect?: (
        ev: unknown,
        data: { optionValue?: string },
      ) => void;
    }) => (
      <SelectContext.Provider
        value={(optionValue?: string) => onOptionSelect?.({}, { optionValue })}
      >
        <div>
          <output data-testid={`${placeholder}-value`}>{value}</output>
          {children}
        </div>
      </SelectContext.Provider>
    ),
    Option: ({
      text,
      value,
      disabled,
    }: {
      text?: string;
      value?: string;
      disabled?: boolean;
    }) => {
      const select = React.useContext(SelectContext);
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={() => select(value)}
        >
          {text}
        </button>
      );
    },
    Textarea: ({
      value,
      onChange,
    }: {
      value?: string;
      onChange?: (ev: unknown) => void;
    }) => (
      <textarea
        aria-label="system-message"
        value={value}
        onChange={onChange}
      />
    ),
    SpinButton: () => <input aria-label="temperature" />,
  };
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function saveButton() {
  return screen.getByRole("button", {
    name: "Common.Save",
  }) as HTMLButtonElement;
}

function modelValue() {
  return screen.getByTestId("Select a model-value").textContent;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdateFolder.mockResolvedValue(undefined);
  mockUpdateChat.mockResolvedValue(undefined);
  mockEditStage.mockResolvedValue(undefined);
});

test("ignores stale discovery responses after switching providers quickly", async () => {
  const a = deferred<typeof modelA[]>();
  const b = deferred<typeof modelB1[]>();
  mockGetModels.mockImplementation(({ name }: { name: string }) =>
    name === "A" ? a.promise : b.promise,
  );
  render(<FolderSettingsDialog open={true} setOpen={mockSetOpen} />);

  await waitFor(() =>
    expect(mockGetModels).toHaveBeenCalledWith(
      expect.objectContaining({ name: "A" }),
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "B" }));
  await waitFor(() =>
    expect(mockGetModels).toHaveBeenCalledWith(
      expect.objectContaining({ name: "B" }),
    ),
  );

  await act(async () => {
    b.resolve([modelB1]);
    await b.promise;
  });
  await screen.findByRole("button", { name: "Model B1" });
  await waitFor(() => expect(modelValue()).toBe("Model B1"));
  await waitFor(() => expect(saveButton().disabled).toBe(false));

  await act(async () => {
    a.resolve([modelA]);
    await a.promise;
  });

  expect(screen.queryByRole("button", { name: "Model A1" })).toBeNull();
  expect(modelValue()).toBe("Model B1");

  fireEvent.click(saveButton());
  await waitFor(() =>
    expect(mockUpdateFolder).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "B", model: "b1" }),
    ),
  );
});

test.each([
  [
    "only the error sentinel",
    [{ id: ERROR_MODEL, name: ERROR_MODEL, label: "Invalid Model", isReady: false }],
  ],
  ["an empty list", []],
])(
  "clears stale model and keeps Save disabled when discovery returns %s",
  async (_label, result) => {
    mockGetModels.mockImplementation(async ({ name }: { name: string }) =>
      name === "A" ? [modelA] : result,
    );
    render(<FolderSettingsDialog open={true} setOpen={mockSetOpen} />);

    await screen.findByRole("button", { name: "Model A1" });
    await waitFor(() => expect(saveButton().disabled).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: "B" }));

    await waitFor(() => {
      expect(modelValue()).toBe("");
      expect(saveButton().disabled).toBe(true);
    });
    expect(screen.queryByText(ERROR_MODEL)).toBeNull();

    fireEvent.change(screen.getByLabelText("system-message"), {
      target: { value: "changed system message" },
    });
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(saveButton());
    expect(mockUpdateFolder).not.toHaveBeenCalled();
  },
);

test("saves the current provider and user-selected model", async () => {
  mockGetModels.mockImplementation(async ({ name }: { name: string }) =>
    name === "A" ? [modelA] : [modelB1, modelB2],
  );
  render(<FolderSettingsDialog open={true} setOpen={mockSetOpen} />);

  await screen.findByRole("button", { name: "Model A1" });
  fireEvent.click(screen.getByRole("button", { name: "B" }));
  await screen.findByRole("button", { name: "Model B2" });
  await waitFor(() => expect(saveButton().disabled).toBe(false));

  fireEvent.click(screen.getByRole("button", { name: "Model B2" }));
  await waitFor(() => expect(modelValue()).toBe("Model B2"));

  fireEvent.click(saveButton());
  await waitFor(() =>
    expect(mockUpdateFolder).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "B", model: "b2" }),
    ),
  );
});
