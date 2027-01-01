import type { Response } from "express";
import { captureServerError } from "./errorMonitoring.ts";

/**
 * Falha inesperada numa rota com try/catch próprio: responde a frase pública e registra o erro (log + Sentry), como o
 * handler final do Express. A mensagem interna (Prisma, rede, caminho de arquivo) nunca vai para o cliente.
 */
export function sendServerError(res: Response, error: unknown, publicMessage: string): Response {
  const route = res.req ? `${res.req.method} ${res.req.path}` : undefined;
  console.error(`[api] ${route ?? "rota"}: ${publicMessage}`, error);
  captureServerError(error, route);
  return res.status(500).json({ error: publicMessage });
}
