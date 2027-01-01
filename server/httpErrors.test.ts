import { describe, expect, it, vi } from "vitest";
import type { Response } from "express";

const capture = vi.hoisted(() => vi.fn());
vi.mock("./errorMonitoring.ts", () => ({ captureServerError: capture }));
import { sendServerError } from "./httpErrors.ts";

describe("sendServerError", () => {
  it("devolve só a frase pública e registra o erro real", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = { req: { method: "POST", path: "/api/users/x/follow" }, status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() } as unknown as Response;
    const error = new Error("Invalid `prisma.userFollow.create()` invocation: relation \"UserFollow\" does not exist");
    sendServerError(res, error, "Erro ao seguir piloto.");
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: "Erro ao seguir piloto." });
    expect(capture).toHaveBeenCalledWith(error, "POST /api/users/x/follow");
    log.mockRestore();
  });
});
