import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWebSocket } from "./useWebSocket";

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

describe("useWebSocket", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("passes the trimmed JWT via Sec-WebSocket-Protocol without query string", () => {
    const { unmount } = renderHook(() =>
      useWebSocket("wss://api.suitee.com.br/api/v1/ws", "  hook-jwt  "),
    );

    expect(MockWebSocket.instances).toHaveLength(1);
    expect(MockWebSocket.instances[0].url).toBe("wss://api.suitee.com.br/api/v1/ws");
    expect(MockWebSocket.instances[0].protocols).toEqual(["Bearer.hook-jwt"]);
    unmount();
  });

  it("does not connect when token is blank", () => {
    const { unmount } = renderHook(() =>
      useWebSocket("wss://api.suitee.com.br/api/v1/ws", "   "),
    );

    expect(MockWebSocket.instances).toHaveLength(0);
    unmount();
  });
});
