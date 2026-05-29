"use client";

import { io, Socket } from "socket.io-client";

const WS_URL = process.env.NEXT_PUBLIC_WS_URL || "http://localhost:4000";

let cachedSocket: Socket | null = null;

export function getSocket(): Socket {
  if (cachedSocket && cachedSocket.connected) return cachedSocket;
  if (cachedSocket) {
    cachedSocket.connect();
    return cachedSocket;
  }
  cachedSocket = io(WS_URL, {
    transports: ["websocket", "polling"],
    autoConnect: true,
  });
  return cachedSocket;
}

export function disconnectSocket() {
  if (cachedSocket) {
    cachedSocket.disconnect();
    cachedSocket = null;
  }
}
