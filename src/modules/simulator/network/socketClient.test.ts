import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (...args: unknown[]) => void;

class FakeSocket {
  handlers = new Map<string, Handler>();
  managerHandlers = new Map<string, Handler>();
  connectCalls = 0;
  active = true;
  io = { on: (event: string, h: Handler) => this.managerHandlers.set(event, h) };
  on(event: string, h: Handler) {
    this.handlers.set(event, h);
    return this;
  }
  connected = false;
  sent: Array<{ event: string; payload: unknown }> = [];
  emit(event: string, payload: unknown) {
    this.sent.push({ event, payload });
  }
  connect() {
    this.connectCalls += 1;
  }
  disconnect() {}
  fire(event: string, ...args: unknown[]) {
    this.handlers.get(event)?.(...args);
  }
}

let lastSocket: FakeSocket;
vi.mock("socket.io-client", () => ({
  io: () => {
    lastSocket = new FakeSocket();
    return lastSocket;
  },
}));
vi.mock("@/lib/api", () => ({ API_BASE_URL: "http://localhost", getStoredAuth: () => ({ token: null }) }));

describe("simulatorSocket — queda iniciada pelo servidor", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("'io server disconnect' não re-tenta sozinho no socket.io: o cliente reconecta com backoff", async () => {
    const { simulatorSocket } = await import("./socketClient");
    simulatorSocket.connect();
    const socket = lastSocket;
    socket.fire("disconnect", "io server disconnect");
    expect(simulatorSocket.getStatus()).toBe("reconnecting");
    expect(socket.connectCalls).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(socket.connectCalls).toBe(1);
    simulatorSocket.disconnect();
  });

  it("queda por transporte (o socket.io já re-tenta) não chama connect de novo", async () => {
    const { simulatorSocket } = await import("./socketClient");
    simulatorSocket.connect();
    const socket = lastSocket;
    socket.fire("disconnect", "transport close");
    vi.advanceTimersByTime(1000);
    expect(socket.connectCalls).toBe(0);
    simulatorSocket.disconnect();
  });

  it("desconectar de propósito cancela a reconexão agendada", async () => {
    const { simulatorSocket } = await import("./socketClient");
    simulatorSocket.connect();
    const socket = lastSocket;
    socket.fire("disconnect", "io server disconnect");
    simulatorSocket.disconnect();
    vi.advanceTimersByTime(1000);
    expect(socket.connectCalls).toBe(0);
  });
});

describe("simulatorSocket — numeração das jogadas", () => {
  const passar = { kind: "finishTurn" } as never;

  afterEach(() => vi.useRealTimers());

  it("página recarregada no meio da partida numera depois da última jogada que o servidor aplicou", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T12:00:00Z") });
    vi.resetModules(); // módulo novo = página recarregada
    const { simulatorSocket } = await import("./socketClient");
    const { ActionDeduper } = await import("../server/socketBridge");
    const servidor = new ActionDeduper();

    simulatorSocket.connect();
    lastSocket.connected = true;
    for (let i = 0; i < 32; i += 1) servidor.markApplied("m1", "A", simulatorSocket.sendAction("m1", passar));
    simulatorSocket.disconnect();

    vi.setSystemTime(new Date("2027-01-01T12:00:05Z"));
    vi.resetModules();
    const { simulatorSocket: recarregada } = await import("./socketClient");
    recarregada.connect();
    lastSocket.connected = true;
    // antes mesmo de chegar a 1ª visão pelo socket (o tabuleiro já aparece pela carga REST)
    expect(servidor.shouldApply("m1", "A", recarregada.sendAction("m1", passar))).toBe(true);
    recarregada.disconnect();
  });

  it("acompanha o número do servidor quando outra aba ou aparelho jogou na frente", async () => {
    const { simulatorSocket } = await import("./socketClient");
    simulatorSocket.connect();
    lastSocket.connected = true;
    const last = Date.now() + 3_600_000; // relógio do outro aparelho adiantado
    lastSocket.fire("match:view_update", { view: {}, lastActionSeq: last });
    expect(simulatorSocket.sendAction("m1", passar)).toBe(last + 1);
    // número menor nunca volta a contagem
    lastSocket.fire("match:view_update", { view: {}, lastActionSeq: 3 });
    expect(simulatorSocket.sendAction("m1", passar)).toBe(last + 2);
    simulatorSocket.disconnect();
  });
});
