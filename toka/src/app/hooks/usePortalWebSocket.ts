import { useEffect, useRef, useState, useCallback } from "react";
import { getPortalAccessToken } from "../services/portal-api";
import { toast } from "sonner";

interface WSMessage {
  type: string;
  payload: any;
}

export function usePortalWebSocket() {
  const [isConnected, setIsConnected] = useState(false);
  const ws = useRef<WebSocket | null>(null);
  const reconnectTimeout = useRef<NodeJS.Timeout | null>(null);
  const messageHandlers = useRef<Set<(msg: WSMessage) => void>>(new Set());

  const connect = useCallback(() => {
    if (ws.current?.readyState === WebSocket.OPEN) return;

    const token = getPortalAccessToken();
    if (!token) return;

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = import.meta.env.VITE_API_URL?.replace(/^http(s)?:\/\//, "") || window.location.host;
    const wsUrl = `${protocol}//${host}/api/v1/ws?token=${token}`;

    const socket = new WebSocket(wsUrl);

    socket.onopen = () => {
      setIsConnected(true);
      if (reconnectTimeout.current) {
        clearTimeout(reconnectTimeout.current);
        reconnectTimeout.current = null;
      }
    };

    socket.onmessage = (event) => {
      try {
        const msg: WSMessage = JSON.parse(event.data);
        messageHandlers.current.forEach((handler) => handler(msg));
      } catch (err) {
        console.error("Failed to parse WS message:", err);
      }
    };

    socket.onclose = () => {
      setIsConnected(false);
      ws.current = null;
      reconnectTimeout.current = setTimeout(connect, 3000);
    };

    socket.onerror = () => {
      socket.close();
    };

    ws.current = socket;
  }, []);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
      if (ws.current) {
        ws.current.close();
        ws.current = null;
      }
    };
  }, [connect]);

  const onNotification = useCallback((callback: (notification: any) => void) => {
    const handler = (msg: WSMessage) => {
      if (msg.type === "notification") {
        callback(msg.payload);
      }
    };
    messageHandlers.current.add(handler);
    return () => {
      messageHandlers.current.delete(handler);
    };
  }, []);

  return { isConnected, onNotification };
}
