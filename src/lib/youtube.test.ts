import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { YOUTUBE_EMBED_ORIGIN, toYoutubeEmbed } from "./youtube.ts";

describe("vídeo do YouTube no artigo", () => {
  it("monta o endereço do player a partir do link", () => {
    const player = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ";
    expect(toYoutubeEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s")).toBe(player);
    expect(toYoutubeEmbed("https://youtu.be/dQw4w9WgXcQ?si=abc")).toBe(player);
    expect(toYoutubeEmbed("https://www.youtube.com/@canal")).toBeNull();
  });

  it("a política de segurança do nginx deixa o player abrir", () => {
    const conf = readFileSync(new URL("../../deploy/nginx/anaheimhub.com.conf", import.meta.url), "utf8");
    const frameSrc = conf.match(/set \$anaheimhub_csp "[^"]*?frame-src ([^;"]+);/)?.[1].split(" ") ?? [];
    expect(frameSrc).toContain(YOUTUBE_EMBED_ORIGIN);
  });
});
