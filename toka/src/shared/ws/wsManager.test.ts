import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wsManager } from "./wsManager";

const apiMock = vi.hoisted(() => ({
  token: "admin-jwt-token" as string | null,
  wsUrl: "wss://api.suitee.com.br/api/v1/ws",
}));

vi.mock("../services/api", () => ({
  getAccessToken: () => apiMock.token,
  getWsUrl: () => apiMock.wsUrl,
}));

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readonly url: string;
  readonly protocols?: string | string[];
  readyState = MockWebSocket.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readonly close = vi.fn(() => {
    this.readyState = MockWebSocket.CLOSED;
  });

  constructor(url: string | URL, protocols?: string | string[]) {
    this.url = String(url);
    this.protocols = protocols;
    MockWebSocket.instances.push(this);
  }
}

describe("wsManager", () => {
  beforeEach(() => {
    apiMock.token = "admin-jwt-token";
    MockWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket);
  });

  afterEach(() => {
    wsManager.disconnect();
    vi.unstubAllGlobals();
  });

  it("authenticates via Sec-WebSocket-Protocol without query token", () => {
    wsManager.ensureConnected();

    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toBe("wss://api.suitee.com.br/api/v1/ws");
    expect(MockWebSocket.instances[0].protocols).toEqual(["Bearer.admin-jwt-token"]);
  });

  it("does not open a socket for whitespace-only tokens", () => {
    apiMock.token = "   ";
    wsManager.ensureConnected();

    expect(MockWebSocket.instances).toHaveLength(0);
  });
});
