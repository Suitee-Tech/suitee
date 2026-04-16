import { useEffect, useRef, useState, useCallback } from "react";
import { getPortalAccessToken } from "../services/portal-api";
import { getWsUrl } from "../services/api";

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

    const baseWsUrl = getWsUrl();
    const wsUrl = `${baseWsUrl}?token=${token}`;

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
        const dataStr = typeof event.data === "string" ? event.data : "";
        const chunks = dataStr.split("\n").map((s) => s.trim()).filter(Boolean);
        for (const chunk of chunks) {
          const msg: WSMessage = JSON.parse(chunk);
          messageHandlers.current.forEach((handler) => handler(msg));
        }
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
      if (msg.type === "notification" || msg.type === "inapp_notification") {
        const payload = msg.payload && typeof msg.payload === "object"
          ? { ...msg.payload, message: (msg.payload as any).message ?? (msg.payload as any).content ?? "" }
          : msg.payload;
        callback(payload);
      }
    };
    messageHandlers.current.add(handler);
    return () => {
      messageHandlers.current.delete(handler);
    };
  }, []);

  const onMessage = useCallback((callback: (type: string, payload: any) => void) => {
    const handler = (msg: WSMessage) => {
      callback(msg.type, msg.payload);
    };
    messageHandlers.current.add(handler);
    return () => {
      messageHandlers.current.delete(handler);
    };
  }, []);

  return { isConnected, onNotification, onMessage };
}
