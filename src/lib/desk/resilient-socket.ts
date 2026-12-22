// Browser-only connection lifecycle; one socket and at most one reconnect timer per provider.
export const SOCKET_IDLE_MS = 20_000;
export const VALID_EXCHANGE_EVENT_IDLE_MS = 10_000;
export function reconnectDelay(attempt: number, random = Math.random()): number {
  const cap = Math.min(30_000, 1000 * 2 ** Math.min(5, Math.max(0, attempt)));
  return Math.min(30_000, Math.round(cap * (0.8 + 0.4 * random)));
}

export function startResilientSocket(options: {
  url: string;
  subscribe: (socket: WebSocket) => void;
  onMessage: (message: MessageEvent) => void | boolean;
  watchValidExchangeEvents?: boolean;
  onConnection: (connected: boolean, reconnect: boolean) => void;
  now?: () => number;
  create?: (url: string) => WebSocket;
}): () => void {
  const now = options.now ?? Date.now;
  const create = options.create ?? ((url) => new WebSocket(url));
  let stopped = false;
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let lastActivity = now();
  let lastValidEvent = lastActivity;
  let opened = false;
  const clear = (ws: WebSocket) => {
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try { ws.close(); } catch { /* Already closed. */ }
  };
  const reconnect = (ws: WebSocket | null) => {
    if (stopped || socket !== ws || retry !== null) return;
    socket = null;
    if (ws) clear(ws);
    options.onConnection(false, true);
    retry = setTimeout(() => { retry = null; connect(); }, reconnectDelay(attempt++));
  };
  const connect = () => {
    if (stopped) return;
    let ws: WebSocket;
    try { ws = create(options.url); } catch { reconnect(null); return; }
    socket = ws;
    opened = false;
    lastActivity = now();
    lastValidEvent = lastActivity;
    ws.onopen = () => {
      if (stopped || socket !== ws) return;
      opened = true;
      lastActivity = now();
      lastValidEvent = lastActivity;
      try {
        options.subscribe(ws);
        options.onConnection(true, false);
      } catch { reconnect(ws); }
    };
    ws.onmessage = (message) => {
      if (stopped || socket !== ws) return;
      lastActivity = now();
      const accepted = options.onMessage(message);
      if (!options.watchValidExchangeEvents || accepted === true) {
        lastValidEvent = lastActivity;
        attempt = 0;
      }
    };
    ws.onclose = () => reconnect(ws);
    ws.onerror = () => reconnect(ws);
  };
  connect();
  // Also covers sockets stuck CONNECTING, or half-open connections that never
  // emit a close/error. Heartbeats keep an idle but responsive connection alive.
  const watchdog = setInterval(() => {
    if (socket && (now() - lastActivity > SOCKET_IDLE_MS ||
      (opened && options.watchValidExchangeEvents && now() - lastValidEvent >= VALID_EXCHANGE_EVENT_IDLE_MS))) reconnect(socket);
  }, 1000);
  return () => {
    stopped = true;
    clearInterval(watchdog);
    if (retry !== null) clearTimeout(retry);
    if (socket) clear(socket);
    retry = null;
    socket = null;
  };
}
