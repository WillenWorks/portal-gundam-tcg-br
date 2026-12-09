// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { captureSsrSnapshot, getSsrSnapshot, resetSsrSnapshot } from "./ssrSnapshot";

afterEach(() => resetSsrSnapshot());

function page(html: string): Document {
  const doc = document.implementation.createHTMLDocument("x");
  doc.body.innerHTML = html;
  return doc;
}

describe("ssrSnapshot", () => {
  it("guarda o conteúdo do servidor e devolve só para o mesmo endereço", () => {
    captureSsrSnapshot(page('<div id="root"><main data-ssr><h1>Torneio X</h1></main></div>'), "/torneios/x");
    expect(getSsrSnapshot("/torneios/x")).toBe("<h1>Torneio X</h1>");
    expect(getSsrSnapshot("/torneios/y")).toBeNull();
  });

  it("ignora o texto genérico do index.html (sem data-ssr)", () => {
    captureSsrSnapshot(page('<div id="root"><main><p>genérico</p></main></div>'), "/torneios/x");
    expect(getSsrSnapshot("/torneios/x")).toBeNull();
  });
});
