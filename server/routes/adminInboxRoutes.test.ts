import { describe, expect, it } from "vitest";
import { readAdminInbox } from "./adminInboxRoutes.ts";

describe("readAdminInbox", () => {
  it("soma as filas e trata fila com erro como zero", async () => {
    const inbox = await readAdminInbox({} as never, [
      { key: "a", label: "A", href: "/admin/a", count: async () => 3 },
      { key: "b", label: "B", href: "/admin/b", count: async () => { throw new Error("tabela ainda não existe"); } },
      { key: "c", label: "C", href: "/admin/c", count: async () => 2 },
    ]);
    expect(inbox.total).toBe(5);
    expect(inbox.items.map((i) => i.count)).toEqual([3, 0, 2]);
  });
});
