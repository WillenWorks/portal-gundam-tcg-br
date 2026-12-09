import { describe, expect, it, vi } from "vitest";
import { VedaIndex } from "../vedaCore";

const genai = vi.hoisted(() => ({ generateContent: vi.fn(), options: [] as unknown[] }));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent: genai.generateContent };
    constructor(options: unknown) {
      genai.options.push(options);
    }
  },
}));

const claude = vi.hoisted(() => ({ parse: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    beta = { messages: { parse: claude.parse } };
  },
}));
import {
  buildSocialCardHtml,
  captionProblems,
  generateSocialContentWithGemini,
  missingAdDisclosure,
  pickCardForPost,
  publishApprovedPost,
  safeFileStem,
  sendDiscordSocialNotification,
  approveSocialPost,
  rejectSocialPost,
  buildDiscordSocialPayload,
  findAltArts,
  lastSpotlightTier,
  draftTournamentReport,
  draftDeckFeature,
  draftCardSpotlight,
  draftCardRevealReel,
  startSocialPostDraft,
  socialGenerationState,
  resetSocialGenerationState,
  draftArticlePost,
  queueArticleSocialDraft,
} from "./socialPublisherService";
import { articleStoryBadge, buildArticleStoryHtml, buildCardRevealReelHtml, buildCardStoryHtml, inlineImageAsDataUrl } from "./socialSlides";

const cardRow = {
  code: "ST01-001",
  nameEn: "Gundam",
  namePt: null,
  color: "Blue",
  cardType: "UNIT",
  ap: 3,
  hp: 4,
  cost: 3,
  level: 4,
  effectEn: "<Repair 2> (At the end of your turn...)",
  effectPt: "<Repair 2> (No final do seu turno...)",
  imageUrl: "https://example.com/st01-001.png",
};

describe("socialPublisherService", () => {
  it("pickCardForPost devolve a carta pedida com o texto em português e o nome oficial", async () => {
    const prisma = { card: { findFirst: vi.fn().mockResolvedValue(cardRow) }, socialMediaPost: { findMany: vi.fn() } } as any;
    const card = await pickCardForPost(prisma, "st01-001");
    expect(card).toMatchObject({ code: "ST01-001", name: "Gundam", color: "blue", text: "<Repair 2> (No final do seu turno...)" });
    expect(prisma.card.findFirst.mock.calls[0][0].where.code).toBe("ST01-001");
  });

  it("quebras <br> do texto da carta viram linha nova (saíam cruas na legenda); palavras-chave <...> ficam", async () => {
    const row = { ...cardRow, effectPt: "[Burst] Adicione esta carta à sua mão.<br>[When Paired] <Blocker><BR/>Fim" };
    const prisma = { card: { findFirst: vi.fn().mockResolvedValue(row) }, socialMediaPost: { findMany: vi.fn() } } as any;
    const card = await pickCardForPost(prisma, "ST01-001");
    expect(card.text).toBe("[Burst] Adicione esta carta à sua mão.\n[When Paired] <Blocker>\nFim");
  });

  it("pickCardForPost recusa código com caracteres de caminho", async () => {
    const prisma = { card: { findFirst: vi.fn() } } as any;
    await expect(pickCardForPost(prisma, "../../etc/passwd")).rejects.toThrow(/inválido/);
    expect(prisma.card.findFirst).not.toHaveBeenCalled();
  });

  it("pickCardForPost sorteia entre as cartas elegíveis e evita as dos últimos posts", async () => {
    const prisma = {
      card: { count: vi.fn().mockResolvedValue(10), findFirst: vi.fn().mockResolvedValue(cardRow) },
      socialMediaPost: { findMany: vi.fn().mockResolvedValue([{ cardCode: "GD01-001" }]) },
    } as any;
    await pickCardForPost(prisma, undefined, () => 0.75);
    const args = prisma.card.findFirst.mock.calls[0][0];
    expect(args.skip).toBe(7);
    expect(args.where.code).toEqual({ notIn: ["GD01-001"] });
    expect(args.where.isPrimaryPrint).toBe(true);
  });

  it("modelo fixo (sem chave do Gemini) usa os dados da carta, análise de uso, link direto pro database e hashtags do código/nome", async () => {
    const content = await generateSocialContentWithGemini({ code: "ST01-001", name: "Gundam", color: "blue", type: "UNIT", ap: 3, hp: 4, cost: 3, text: "efeito" }, undefined, "", "");
    expect(content.title).toContain("ST01-001");
    expect(content.fullCaption).toContain("CARTA DA SEMANA");
    expect(content.fullCaption).toContain("anaheimhub.com/cards/ST01-001");
    expect(content.fullCaption).toContain("#ST01001");
    expect(content.fullCaption).toContain("#GundamCardGame");
    expect(content.fullCaption).toContain("Unidade");
  });

  it("Gemini sobrecarregado (503) num modelo: tenta o próximo antes de cair no texto fixo", async () => {
    genai.generateContent.mockReset();
    genai.generateContent
      .mockRejectedValueOnce(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'))
      .mockResolvedValueOnce({ text: JSON.stringify({ title: "Gundam em foco", fullCaption: "Legenda do Gemini #GundamCardGame" }) });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const content = await generateSocialContentWithGemini({ code: "ST01-001", name: "Gundam", color: "blue", type: "UNIT", text: "efeito" }, undefined, "chave", "");
    warn.mockRestore();
    expect(content.fullCaption).toContain("Legenda do Gemini");
    const models = genai.generateContent.mock.calls.map(([req]) => req.model);
    expect(models).toHaveLength(2);
    expect(models[0]).not.toBe(models[1]);
  });

  it("todos os modelos do Gemini falhando: usa o texto fixo", async () => {
    genai.generateContent.mockReset();
    genai.generateContent.mockRejectedValue(new Error("503"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const content = await generateSocialContentWithGemini({ code: "ST01-001", name: "Gundam", color: "blue", type: "UNIT", text: "efeito" }, undefined, "chave", "");
    warn.mockRestore();
    expect(content.fullCaption).toContain("CARTA DA SEMANA");
  });

  it("nenhum Gemini respondendo: a legenda vem do Claude (com recusa por engano coberta pelo fallback da API)", async () => {
    genai.generateContent.mockReset();
    genai.generateContent.mockRejectedValue(new Error("503"));
    claude.parse.mockReset();
    claude.parse.mockResolvedValueOnce({
      stop_reason: "end_turn",
      parsed_output: { title: "Gundam", hook: "", strategy: "", cta: "", hashtags: ["#GundamCardGame"], fullCaption: "Legenda do Claude" },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const content = await generateSocialContentWithGemini({ code: "ST01-001", name: "Gundam", color: "blue", type: "UNIT", text: "efeito" }, undefined, "chave", "chave-claude");
    warn.mockRestore();
    expect(content.fullCaption).toBe("Legenda do Claude");
    const [request] = claude.parse.mock.calls[0];
    expect(request.model).toBe("claude-opus-5-5");
    expect(request.fallbacks).toBe("default");
  });

  it("Claude recusando ou falhando: usa o texto fixo", async () => {
    genai.generateContent.mockReset();
    genai.generateContent.mockRejectedValue(new Error("503"));
    claude.parse.mockReset();
    claude.parse.mockResolvedValueOnce({ stop_reason: "refusal", stop_details: { category: null }, parsed_output: null });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const content = await generateSocialContentWithGemini({ code: "ST01-001", name: "Gundam", color: "blue", type: "UNIT", text: "efeito" }, undefined, "chave", "chave-claude");
    warn.mockRestore();
    expect(content.fullCaption).toContain("CARTA DA SEMANA");
  });

  it("arte: palavras-chave entre < > aparecem escapadas (antes sumiam como tag HTML)", () => {
    const html = buildSocialCardHtml({ code: "ST01-001", name: 'Gundam "<b>"', color: "blue", type: "UNIT", text: "<Repair 2> teste", imageUrl: "javascript:alert(1)" });
    expect(html).toContain("&lt;Repair 2&gt; teste");
    expect(html).toContain("Gundam &quot;&lt;b&gt;&quot;");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("sem vínculo com a Bandai");
  });

  it("nome do arquivo nunca sai da pasta", () => {
    expect(safeFileStem("../../x/GD01-001")).toBe("xGD01-001");
    expect(safeFileStem("///")).toBe("carta");
  });

  it("valida limites da legenda e a identificação de publicidade", () => {
    expect(captionProblems("ok #a")).toEqual([]);
    expect(captionProblems("x".repeat(2201))[0]).toContain("2201");
    expect(captionProblems(Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" "))[0]).toContain("31 hashtags");
    expect(missingAdDisclosure("PRODUCT_AFFILIATE", "Compre já!")).toBe(true);
    expect(missingAdDisclosure("PRODUCT_AFFILIATE", "Compre já! #publi")).toBe(false);
    expect(missingAdDisclosure("CARD_SPOTLIGHT", "Carta do dia")).toBe(false);
  });

  it("Discord: sem webhook (ou com endereço que não é do Discord) não envia", async () => {
    delete process.env.DISCORD_WEBHOOK_URL;
    const post = { id: "p1", title: "T", caption: "L", imageUrl: null, type: "CARD_SPOTLIGHT" };
    expect(await sendDiscordSocialNotification(post, "https://anaheimhub.com")).toBeNull();
    process.env.DISCORD_WEBHOOK_URL = "https://exemplo.com/webhook";
    expect(await sendDiscordSocialNotification(post, "https://anaheimhub.com")).toBeNull();
    delete process.env.DISCORD_WEBHOOK_URL;
  });

  describe("publishApprovedPost", () => {
    const basePost = { id: "p1", type: "CARD_SPOTLIGHT", status: "PUBLISHING", title: "T", caption: "Legenda #GCG", imageUrl: "/uploads/social/social-GD01-001-1.jpg", scheduledFor: null };
    const makePrisma = (claimCount = 1, post: Record<string, unknown> = basePost) =>
      ({
        socialMediaPost: {
          updateMany: vi.fn().mockResolvedValue({ count: claimCount }),
          findUniqueOrThrow: vi.fn().mockResolvedValue(post),
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...post, ...data })),
        },
      }) as any;

    it("não publica post que não está aprovado (ou já está publicando)", async () => {
      const publish = vi.fn();
      await expect(publishApprovedPost(makePrisma(0), "p1", { publish })).rejects.toThrow(/não está aprovado/);
      expect(publish).not.toHaveBeenCalled();
    });

    it("se o post já estiver no status PUBLISHING, devolve o post de forma idempotente sem tentar publicar duas vezes", async () => {
      const publishingPost = { ...basePost, status: "PUBLISHING" };
      const prisma = {
        socialMediaPost: {
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          findUnique: vi.fn().mockResolvedValue(publishingPost),
          findUniqueOrThrow: vi.fn().mockResolvedValue(publishingPost),
        },
      } as any;
      const publish = vi.fn();
      const res = await publishApprovedPost(prisma, "p1", { publish });
      expect(publish).not.toHaveBeenCalled();
      expect(res.status).toBe("PUBLISHING");
    });

    it("publica com a URL pública da imagem, passa altText e marca PUBLISHED", async () => {
      const prisma = makePrisma();
      const publish = vi.fn().mockResolvedValue({ mediaId: "999", permalink: "https://www.instagram.com/p/x/" });
      const result = await publishApprovedPost(prisma, "p1", { publish, publicAppUrl: "https://anaheimhub.com/" });
      expect(publish.mock.calls[0][1].imageUrl).toBe("https://anaheimhub.com/uploads/social/social-GD01-001-1.jpg");
      expect(publish.mock.calls[0][1].altText).toContain("T");
      expect(result.status).toBe("PUBLISHED");
      expect(result.instagramPostId).toBe("999");
    });

    it("PUBLIC_APP_URL apontando para localhost (como estava na VPS) não vira o link da arte: usa o domínio público", async () => {
      vi.stubEnv("PUBLIC_APP_URL", "http://localhost:8787");
      const prisma = makePrisma();
      const publish = vi.fn().mockResolvedValue({ mediaId: "999", permalink: "https://www.instagram.com/p/x/" });
      await publishApprovedPost(prisma, "p1", { publish });
      vi.unstubAllEnvs();
      expect(publish.mock.calls[0][1].imageUrl).toBe("https://anaheimhub.com/uploads/social/social-GD01-001-1.jpg");
    });

    it("sem imagem JPEG marca FAILED com o motivo", async () => {
      const prisma = makePrisma(1, { ...basePost, imageUrl: "/uploads/social/antigo.png" });
      const publish = vi.fn();
      const result = await publishApprovedPost(prisma, "p1", { publish });
      expect(publish).not.toHaveBeenCalled();
      expect(result.status).toBe("FAILED");
      expect(result.publishError).toContain("JPEG");
    });

    it("post com várias imagens sai como carrossel, na ordem, com a URL pública e altTexts", async () => {
      const mediaUrls = ["/uploads/social/social-x-1.jpg", "/uploads/social/social-x-1-2.jpg", "/uploads/social/social-x-1-3.jpg"];
      const prisma = makePrisma(1, { ...basePost, imageUrl: mediaUrls[0], mediaUrls });
      const publish = vi.fn();
      const publishCarousel = vi.fn().mockResolvedValue({ mediaId: "777", permalink: null });
      const result = await publishApprovedPost(prisma, "p1", { publish, publishCarousel, publicAppUrl: "https://anaheimhub.com" });
      expect(publish).not.toHaveBeenCalled();
      expect(publishCarousel.mock.calls[0][1].imageUrls).toEqual(mediaUrls.map((u) => `https://anaheimhub.com${u}`));
      expect(publishCarousel.mock.calls[0][1].altTexts).toHaveLength(3);
      expect(result.status).toBe("PUBLISHED");
    });

    it("post de Reel (mediaUrls com .mp4) publica como REELS com videoUrl e coverUrl", async () => {
      const reelPost = {
        ...basePost,
        imageUrl: "/uploads/social/social-reel-ST01-001-1-cover.jpg",
        mediaUrls: ["/uploads/social/social-reel-ST01-001-1.mp4"],
        metadata: JSON.stringify({ mediaKind: "REEL" }),
      };
      const prisma = makePrisma(1, reelPost);
      const publish = vi.fn();
      const publishReel = vi.fn().mockResolvedValue({ mediaId: "888", permalink: "https://www.instagram.com/reel/abc/" });
      const result = await publishApprovedPost(prisma, "p1", { publish, publishReel, publicAppUrl: "https://anaheimhub.com" });
      expect(publish).not.toHaveBeenCalled();
      expect(publishReel.mock.calls[0][1]).toEqual({
        videoUrl: "https://anaheimhub.com/uploads/social/social-reel-ST01-001-1.mp4",
        coverUrl: "https://anaheimhub.com/uploads/social/social-reel-ST01-001-1-cover.jpg",
        caption: "Legenda #GCG",
      });
      expect(result.status).toBe("PUBLISHED");
      expect(result.instagramPostId).toBe("888");
    });

    it("post de feed com Story companheiro habilitado publica o post e o Story simultaneamente", async () => {
      const postWithStory = {
        ...basePost,
        metadata: JSON.stringify({
          storyVideoUrl: "/uploads/social/social-GD01-001-story-1.mp4",
          storyEnabled: true,
          storyTitle: "CARTA DA SEMANA",
        }),
      };
      const prisma = makePrisma(1, postWithStory);
      const publish = vi.fn().mockResolvedValue({ mediaId: "999", permalink: "https://www.instagram.com/p/x/" });
      const publishStory = vi.fn().mockResolvedValue({ mediaId: "story-555", permalink: null });
      const result = await publishApprovedPost(prisma, "p1", { publish, publishStory, publicAppUrl: "https://anaheimhub.com" });
      expect(publish).toHaveBeenCalledTimes(1);
      expect(publishStory).toHaveBeenCalledWith(prisma, {
        videoUrl: "https://anaheimhub.com/uploads/social/social-GD01-001-story-1.mp4",
      });
      expect(result.status).toBe("PUBLISHED");
      expect(JSON.parse(String(result.metadata))).toMatchObject({ storyPostId: "story-555", storyError: null });
    });

    it("resumo de spoilers: depois do companheiro, publica os outros stories em ordem; um que falha não derruba o resto", async () => {
      const post = {
        ...basePost,
        type: "SPOILER_DIGEST",
        metadata: JSON.stringify({
          storyVideoUrl: "/uploads/social/social-sp-1.mp4",
          storyEnabled: true,
          extraStoryVideoUrls: ["/uploads/social/social-sp-2.mp4", "/uploads/social/social-sp-3.mp4"],
        }),
      };
      const prisma = makePrisma(1, post);
      const publish = vi.fn().mockResolvedValue({ mediaId: "999", permalink: null });
      const publishStory = vi
        .fn()
        .mockResolvedValueOnce({ mediaId: "s1" })
        .mockRejectedValueOnce(new Error("limite de stories"))
        .mockResolvedValueOnce({ mediaId: "s3" });
      const result = await publishApprovedPost(prisma, "p1", { publish, publishStory, publicAppUrl: "https://anaheimhub.com" });
      expect(publishStory).toHaveBeenCalledTimes(3);
      expect(result.status).toBe("PUBLISHED");
      const meta = JSON.parse(String(result.metadata));
      expect(meta.storyPostId).toBe("s1");
      expect(meta.extraStoryPostIds).toEqual([null, "s3"]);
      expect(meta.extraStoryErrors[0]).toContain("limite de stories");
    });

    it("erro do Instagram marca FAILED e guarda a mensagem", async () => {
      const prisma = makePrisma();
      const publish = vi.fn().mockRejectedValue(new Error("Instagram (publicar): limite atingido"));
      const result = await publishApprovedPost(prisma, "p1", { publish });
      expect(result.status).toBe("FAILED");
      expect(result.publishError).toContain("limite atingido");
    });
  });

  describe("approveSocialPost / rejectSocialPost (painel e botões do Discord)", () => {
    const draft = { id: "p1", type: "CARD_SPOTLIGHT", status: "PENDING_APPROVAL", title: "T", caption: "Legenda #GCG", imageUrl: "/uploads/social/a.jpg", scheduledFor: null };
    const makePrisma = (post: Record<string, unknown> | null, rejectCount = 1) =>
      ({
        socialMediaPost: {
          findUnique: vi.fn().mockResolvedValue(post),
          update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...post, ...data })),
          updateMany: vi.fn().mockResolvedValue({ count: rejectCount }),
        },
      }) as any;

    it("rascunho manual aprovado com o Instagram configurado é publicado na hora", async () => {
      const publishNow = vi.fn(async () => ({ ...draft, status: "PUBLISHED" }) as any);
      const result = await approveSocialPost(makePrisma(draft), "p1", {}, { instagramReady: true, publishNow });
      expect(publishNow).toHaveBeenCalledWith("p1");
      expect(result).toMatchObject({ ok: true, post: { status: "PUBLISHED" } });
    });

    it("resumo de spoilers: aprovar publica o site (artigo e cartas) mesmo sem Instagram; descartar marca o resumo", async () => {
      const digestPost = { ...draft, type: "SPOILER_DIGEST", metadata: JSON.stringify({ spoilerDigestId: "d1" }) };
      const prisma = makePrisma(digestPost);
      prisma.spoilerDigest = { findUnique: vi.fn().mockResolvedValue({ id: "d1", status: "PUBLISHED", captures: [] }), updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
      const result = await approveSocialPost(prisma, "p1", {}, { instagramReady: false });
      expect(prisma.spoilerDigest.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "d1" } }));
      expect(result.post.status).toBe("APPROVED");
      await rejectSocialPost(prisma, "p1", "não");
      expect(prisma.spoilerDigest.updateMany).toHaveBeenCalledWith({ where: { id: "d1", status: "PENDING_APPROVAL" }, data: { status: "REJECTED" } });
    });

    it("rascunho da agenda com horário futuro só fica APROVADO (sai no horário)", async () => {
      const scheduled = { ...draft, scheduledFor: new Date(Date.now() + 3600_000) };
      const publishNow = vi.fn();
      const result = await approveSocialPost(makePrisma(scheduled), "p1", {}, { instagramReady: true, publishNow });
      expect(publishNow).not.toHaveBeenCalled();
      expect(result.post.status).toBe("APPROVED");
    });

    it("post inexistente, já publicado ou com legenda inválida não é aprovado", async () => {
      await expect(approveSocialPost(makePrisma(null), "p1")).rejects.toMatchObject({ status: 404 });
      await expect(approveSocialPost(makePrisma({ ...draft, status: "PUBLISHED" }), "p1")).rejects.toMatchObject({ status: 409 });
      await expect(approveSocialPost(makePrisma({ ...draft, caption: " " }), "p1")).rejects.toMatchObject({ status: 400 });
    });

    it("descartar marca REJECTED com o motivo; post já publicado não é descartado", async () => {
      const prisma = makePrisma({ ...draft, status: "REJECTED" });
      const post = await rejectSocialPost(prisma, "p1", "Descartado pelo Discord");
      expect(prisma.socialMediaPost.updateMany.mock.calls[0][0].data).toMatchObject({ status: "REJECTED", rejectedReason: "Descartado pelo Discord" });
      expect(post?.status).toBe("REJECTED");
      await expect(rejectSocialPost(makePrisma(draft, 0), "p1", "x")).rejects.toMatchObject({ status: 409 });
    });
  });

  describe("aviso de rascunho pelo bot do Discord", () => {
    const post = { id: "p1", title: "T", caption: "L", imageUrl: "/uploads/social/a.jpg", type: "CARD_SPOTLIGHT" };
    const bot = { appId: "1563411550826401875", publicKey: "a".repeat(64), botToken: "tok", channelId: "1563339185967075389", approverIds: new Set(["106821025269813248"]) };

    it("com bot configurado, o rascunho vai pelo bot com os botões Aprovar/Descartar", async () => {
      const fetchFn = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      expect(await sendDiscordSocialNotification(post, "https://anaheimhub.com", "draft", undefined, { bot, fetchFn })).toBe("sent");
      const [url, init] = fetchFn.mock.calls[0];
      expect(url).toContain("/channels/1563339185967075389/messages");
      const body = JSON.parse(init.body);
      expect(body.components[0].components.map((b: { custom_id: string }) => b.custom_id)).toEqual(["social:approve:p1", "social:reject:p1"]);
    });

    it("bot recusado (sem acesso ao canal): cai no webhook, sem botões — o aviso nunca se perde", async () => {
      vi.stubEnv("DISCORD_WEBHOOK_URL", "https://discord.com/api/webhooks/1/abc");
      const fetchFn = vi.fn().mockResolvedValueOnce({ ok: false, status: 403 }).mockResolvedValueOnce({ ok: true, status: 204 });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      expect(await sendDiscordSocialNotification(post, "https://anaheimhub.com", "draft", undefined, { bot, fetchFn })).toBe("sent");
      warn.mockRestore();
      vi.unstubAllEnvs();
      expect(fetchFn.mock.calls[1][0]).toBe("https://discord.com/api/webhooks/1/abc");
      expect(JSON.parse(fetchFn.mock.calls[1][1].body).components).toBeUndefined();
    });
  });

  describe("carta do dia: rodízio de raridade, artes alternativas e Reel de revelação", () => {
    it("pickCardForPost com rodízio: tenta a raridade da vez e pula a que não tem carta", async () => {
      const count = vi.fn(async ({ where }: { where: { rarity?: { in: string[] } } }) => (where.rarity?.in.includes("Uncommon") ? 0 : 5));
      const prisma = { card: { count, findFirst: vi.fn().mockResolvedValue({ ...cardRow, rarity: "Common" }) }, socialMediaPost: { findMany: vi.fn().mockResolvedValue([]) } } as any;
      const card = await pickCardForPost(prisma, undefined, () => 0, { tiers: ["U", "C", "LR", "R"] });
      expect(count.mock.calls.map(([arg]) => arg.where.rarity?.in)).toEqual([["U", "Uncommon"], ["C", "Common"]]);
      expect(prisma.card.findFirst.mock.calls[0][0].where.rarity).toEqual({ in: ["C", "Common"] });
      expect(card.rarity).toBe("Common");
    });

    it("a imagem de 1000px é a preferida para o slide", async () => {
      const prisma = { card: { findFirst: vi.fn().mockResolvedValue({ ...cardRow, imageLargeUrl: "https://example.com/big.jpg" }) } } as any;
      expect((await pickCardForPost(prisma, "ST01-001")).imageUrl).toBe("https://example.com/big.jpg");
    });

    it("última raridade: vem da metadata do último post; post antigo sem metadata olha a carta", async () => {
      const withMeta = { socialMediaPost: { findFirst: vi.fn().mockResolvedValue({ cardCode: "GD01-001", metadata: '{"rarityTier":"R"}' }) }, card: { findFirst: vi.fn() } } as any;
      expect(await lastSpotlightTier(withMeta)).toBe("R");
      expect(withMeta.socialMediaPost.findFirst.mock.calls[0][0].where.status).toEqual({ not: "REJECTED" });
      const old = { socialMediaPost: { findFirst: vi.fn().mockResolvedValue({ cardCode: "GD02-099", metadata: "{}" }) }, card: { findFirst: vi.fn().mockResolvedValue({ rarity: "Common" }) } } as any;
      expect(await lastSpotlightTier(old)).toBe("C");
      const none = { socialMediaPost: { findFirst: vi.fn().mockResolvedValue(null) } } as any;
      expect(await lastSpotlightTier(none)).toBeNull();
    });

    it("artes alternativas: outras impressões com imagem própria, sem repetir a da carta, no máximo 9", async () => {
      const prints = [
        { code: "EB01-041", nameEn: "Strike Freedom (LR+)", rarity: "LR+", imageUrl: "https://cdn/2_400w.jpg", imageLargeUrl: "https://cdn/2.jpg", set: { code: "EB01" } },
        { code: "EB01-041", nameEn: "Strike Freedom", rarity: "LR", imageUrl: "https://cdn/1.jpg", imageLargeUrl: null, set: { code: "EB01" } },
        { code: "EB01-041", nameEn: "Strike Freedom", rarity: "LR++", imageUrl: "http://inseguro/3.jpg", imageLargeUrl: null, set: null },
        ...Array.from({ length: 12 }, (_, i) => ({ code: "EB01-041", nameEn: "Strike Freedom", rarity: "P", imageUrl: `https://cdn/p${i}.jpg`, imageLargeUrl: null, set: null })),
      ];
      const prisma = { card: { findMany: vi.fn().mockResolvedValue(prints) } } as any;
      const arts = await findAltArts(prisma, { code: "EB01-041", name: "Strike Freedom", color: "blue", type: "UNIT", imageUrl: "https://cdn/1.jpg", cardModelId: "m1" });
      expect(prisma.card.findMany.mock.calls[0][0].where).toMatchObject({ cardModelId: "m1", isPrimaryPrint: false });
      expect(arts[0]).toEqual({ code: "EB01-041", name: "Strike Freedom", rarity: "LR+", setCode: "EB01", imageUrl: "https://cdn/2.jpg" });
      expect(arts.some((a) => a.imageUrl === "https://cdn/1.jpg" || a.imageUrl.startsWith("http:"))).toBe(false);
      expect(arts).toHaveLength(9);
      expect(await findAltArts(prisma, { code: "X", name: "X", color: "blue", type: "UNIT" })).toEqual([]);
    });

    it("arte da carta mostra a raridade no selo e chama para arrastar quando há arte alternativa", () => {
      const html = buildSocialCardHtml({ code: "EB01-041", name: "Strike Freedom", color: "blue", type: "UNIT", rarity: "Legend Rare", altArtCount: 1 }, "1/2");
      expect(html).toContain("CARTA DA SEMANA • LR");
      expect(html).toContain("Arraste para ver a arte alternativa");
      expect(html).toContain("1/2");

      const spoilerHtml = buildSocialCardHtml({ code: "GD07-001", name: "Gundam Double X", color: "white", type: "UNIT", rarity: "LR", isSpoiler: true });
      expect(spoilerHtml).toContain("SPOILER DA SEMANA • LR");
    });

    it("pickCardForPost prioriza as cartas mais usadas nos últimos torneios filtradas pela raridade da vez e sem repetir", async () => {
      const tournamentCards = [
        { ...cardRow, code: "GD01-010", nameEn: "Gundam Exia", rarity: "Legend Rare" },
        { ...cardRow, code: "GD02-001", nameEn: "Zeta Gundam", rarity: "Rare" },
      ];
      const prisma = {
        card: {
          findMany: vi.fn().mockResolvedValue(tournamentCards),
          count: vi.fn(),
          findFirst: vi.fn(),
        },
        socialMediaPost: { findMany: vi.fn().mockResolvedValue([{ cardCode: "GD01-001" }]) },
      } as any;
      const tournamentRank = [
        { code: "GD01-001", decks: 20, totalDecks: 40, tournaments: 8, wins: 5, topDecks: 15, avgCopies: 4, archetypes: ["Blue / White"] },
        { code: "GD01-010", decks: 14, totalDecks: 40, tournaments: 6, wins: 3, topDecks: 9, avgCopies: 4, archetypes: ["Blue / Green Celestial"] },
        { code: "GD02-001", decks: 10, totalDecks: 40, tournaments: 5, wins: 1, topDecks: 6, avgCopies: 4, archetypes: ["Red / White"] },
      ];
      const card = await pickCardForPost(prisma, undefined, () => 0, {
        tiers: ["LR", "R", "U", "C"],
        tournamentRank,
      });
      expect(card.code).toBe("GD01-010");
      expect(card.tournamentUsage).toMatchObject({ decks: 14, wins: 3, archetypes: ["Blue / Green Celestial"] });
      expect(prisma.card.count).not.toHaveBeenCalled();
    });

    it("draftCardSpotlight prepara o carrossel, o Story companheiro (9:16) sem caixa de análise abaixo e o modo Spoiler da Semana", async () => {
      const prisma = {
        socialMediaPost: {
          findFirst: vi.fn().mockResolvedValue(null),
          findMany: vi.fn().mockResolvedValue([]),
        },
        card: {
          findFirst: vi.fn().mockResolvedValue({ ...cardRow, code: "GD07-001", nameEn: "Gundam Double X", rarity: "Legend Rare" }),
          findMany: vi.fn().mockResolvedValue([]),
        },
      } as any;
      const draft = await draftCardSpotlight(prisma, { cardCode: "GD07-001", spoiler: true, apiKeyGemini: "" });
      expect(draft.cardCode).toBe("GD07-001");
      expect(draft.content.title).toContain("Spoiler da Semana");
      expect(draft.content.fullCaption).toContain("SPOILER DA SEMANA");
      expect(draft.content.fullCaption).toContain("anaheimhub.com/cards/GD07-001");
      expect(draft.content.fullCaption).toContain("#GD07001");
      expect(draft.storyCard).toMatchObject({
        code: "GD07-001",
        isSpoiler: true,
        storyTitle: "SPOILER DA SEMANA",
        cardUrl: "anaheimhub.com/cards/GD07-001",
      });
      const storyHtml = buildCardStoryHtml(draft.storyCard!);
      expect(storyHtml).toContain("SPOILER DA SEMANA");
      expect(storyHtml).toContain("anaheimhub.com/cards/GD07-001");
      expect(storyHtml).not.toContain("AP / HP");
    });

    it("Reel de revelação da carta da semana: usa a última carta destacada, não mostra REEL no badge do topo e inclui link e hashtags do código", async () => {
      const prisma = {
        socialMediaPost: {
          findFirst: vi.fn().mockResolvedValue({ cardCode: "ST01-001", metadata: '{"rarityTier":"LR"}' }),
          findMany: vi.fn().mockResolvedValue([]),
        },
        card: {
          findFirst: vi.fn().mockResolvedValue({ ...cardRow, rarity: "Legend Rare" }),
          findMany: vi.fn().mockResolvedValue([]),
        },
      } as any;
      const draft = await draftCardRevealReel(prisma, { apiKeyGemini: "" });
      expect(draft.type).toBe("CARD_SPOTLIGHT");
      expect(draft.cardCode).toBe("ST01-001");
      expect(draft.reelCard).toMatchObject({ code: "ST01-001", name: "Gundam", color: "blue", typeLabel: "Unidade", rarity: "LR" });
      expect(draft.content.fullCaption).toContain("@anaheimhub");
      expect(draft.content.fullCaption).toContain("CARTA DA SEMANA REVELADA");
      expect(draft.content.fullCaption).toContain("anaheimhub.com/cards/ST01-001");
      expect(draft.content.fullCaption).toContain("#ST01001");
      expect(draft.metadata).toMatchObject({ mediaKind: "REEL", rarityTier: "LR" });
      const reelHtml = buildCardRevealReelHtml(draft.reelCard!);
      expect(reelHtml).toContain("window.__recordReel");
      expect(reelHtml).toContain("CARTA DA SEMANA");
      expect(reelHtml).not.toContain("CARTA DA SEMANA • REEL");
      expect(reelHtml).toContain("@anaheimhub");
    });

    it("Discord: carrossel avisa a quantidade e mostra as primeiras imagens em galeria; Reel avisa o formato MP4", () => {
      const mediaUrls = ["/a.jpg", "/b.jpg", "/c.jpg", "/d.jpg", "/e.jpg"];
      const payload = buildDiscordSocialPayload({ id: "p1", title: "T", caption: "L", imageUrl: "/a.jpg", type: "CARD_SPOTLIGHT", mediaUrls }, "https://anaheimhub.com");
      expect(payload.embeds).toHaveLength(4);
      expect(payload.embeds.every((e) => e.url === "https://anaheimhub.com/admin#social")).toBe(true);
      expect(payload.embeds[1].image?.url).toBe("https://anaheimhub.com/b.jpg");
      expect(JSON.stringify(payload.embeds[0])).toContain("Carrossel com 5 imagens");

      const reelPayload = buildDiscordSocialPayload(
        { id: "p2", title: "Reel ST01-001", caption: "L", imageUrl: "/cover.jpg", type: "CARD_SPOTLIGHT", mediaUrls: ["/video.mp4"] },
        "https://anaheimhub.com",
      );
      expect(JSON.stringify(reelPayload.embeds[0])).toContain("Reel (vídeo MP4)");
      expect(JSON.stringify(reelPayload.embeds[0])).toContain("https://anaheimhub.com/video.mp4");
    });
  });

  describe("segunda: torneios do Brasil", () => {
    const monday = new Date("2026-10-26T15:00:00Z");
    const t = (id: string, date: string, store: string) => ({
      id,
      name: `Locals @ ${store} — ${date}`,
      organizer: store,
      country: "Brasil",
      city: "Curitiba",
      uf: "PR",
      season: null,
      tier: "SMALL_OFFICIAL" as const,
      sourceUrl: null,
      participantCount: 12,
      roundCount: null,
      date: `${date}T00:00:00.000Z`,
      updatedAt: date,
    });
    const e = (id: string, tournamentId: string, placement: number, player: string, archetype: string) => ({ id, tournamentId, playerName: player, placement, wins: 3, losses: 0, draws: 0, archetype, deckSnapshotId: null });
    const index = (tournaments: ReturnType<typeof t>[], entries: ReturnType<typeof e>[]) =>
      new VedaIndex({ tournaments, entries, snapshots: new Map(), cards: new Map(), seasons: [] });

    it("carrossel com capa, um slide por torneio e fechamento; legenda de reserva com os campeões e @arroba das lojas", async () => {
      const ix = index([t("a", "2026-10-21", "Taverna Game House"), t("b", "2026-10-23", "Meruru")], [e("e1", "a", 1, "Johannjfs", "Blue / Green Nu Gundam"), e("e2", "b", 1, "Eddie", "Red / White MF")]);
      const draft = await draftTournamentReport({} as any, { scheduledFor: monday, apiKeyGemini: "" }, { index: ix });
      expect(draft.type).toBe("TOURNAMENT_REPORT");
      // capa, 2 torneios, pizza dos decks da semana (Últimas Notícias) e fechamento
      expect(draft.slides).toHaveLength(5);
      expect(draft.slides[0]).toContain("19/10 a 25/10");
      expect(draft.slides[1]).toContain("Taverna Game House");
      expect(draft.slides[1]).toContain("Johannjfs");
      expect(draft.slides[3]).toContain("O que foi jogado");
      expect(draft.slides[3]).toContain("<svg");
      expect(draft.slides[4]).toContain("Quem venceu");
      expect(draft.metadata).toMatchObject({ weekStart: "2026-10-19", weekEnd: "2026-10-25", tournamentIds: ["a", "b"] });
      expect(draft.content.fullCaption).toContain("Taverna Game House (@tavernagamehouse)");
      expect(draft.content.fullCaption).toContain("Meruru (@merurutcg)");
      expect(draft.content.fullCaption).toContain("Johannjfs com Blue / Green Nu Gundam");
      expect(captionProblems(draft.content.fullCaption)).toEqual([]);
    });

    it("dados do torneio vão escapados para o slide", async () => {
      const ix = index([t("a", "2026-10-21", "<script>loja</script>")], [e("e1", "a", 1, "<img src=x>", "Blue")]);
      const draft = await draftTournamentReport({} as any, { scheduledFor: monday, apiKeyGemini: "" }, { index: ix });
      expect(draft.slides.join("")).not.toContain("<script>loja");
      expect(draft.slides.join("")).not.toContain("<img src=x>");
    });

    it("semana sem torneio no Brasil: vira carta do dia e o aviso explica", async () => {
      const prisma = {
        socialMediaPost: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
        card: { count: vi.fn().mockResolvedValue(1), findFirst: vi.fn().mockResolvedValue({ ...cardRow, rarity: "LR" }), findMany: vi.fn().mockResolvedValue([]) },
      } as any;
      const draft = await draftTournamentReport(prisma, { scheduledFor: monday, apiKeyGemini: "" }, { index: index([], []) });
      expect(draft.type).toBe("CARD_SPOTLIGHT");
      expect(draft.notice).toContain("Nenhum torneio no Brasil entre 19/10 e 25/10");
    });
  });

  describe("sexta: deck em destaque", () => {
    const now = new Date("2026-10-30T12:00:00Z");
    const card = (code: string) => ({ cardModelId: `m${code}`, code, nameEn: `Carta ${code}`, namePt: null, cardType: "UNIT", color: "Red", level: 2, cost: 2, imageUrl: `https://cdn/${code}.jpg` });
    function deckIndex(arch: string, n: number, place: { country: string; city: string | null; uf: string | null } = { country: "Brasil", city: "Curitiba", uf: "PR" }) {
      const tournaments = Array.from({ length: n }, (_, i) => ({
        id: `t${i}`,
        name: `Locals @ Loja ${i} — 2026-10-20`,
        organizer: `Loja ${i}`,
        ...place,
        season: null,
        tier: "SMALL_OFFICIAL" as const,
        sourceUrl: null,
        participantCount: 16,
        roundCount: null,
        date: "2026-10-20T00:00:00.000Z",
        updatedAt: "2026-10-20",
      }));
      const entries = tournaments.map((t, i) => ({ id: `e${i}`, tournamentId: t.id, playerName: `P${i}`, placement: 1, wins: 4, losses: 0, draws: 0, archetype: arch, deckSnapshotId: `s${i}` }));
      const snapshots = new Map(tournaments.map((_, i) => [`s${i}`, [{ cardId: "A", quantity: 4 }, { cardId: "B", quantity: 2 }]]));
      return new VedaIndex({ tournaments, entries, snapshots, cards: new Map([["A", card("A")], ["B", card("B")]]), seasons: [] });
    }
    const prismaWith = (metadata: string[] = []) =>
      ({
        socialMediaPost: { findMany: vi.fn().mockResolvedValue(metadata.map((m) => ({ metadata: m }))), findFirst: vi.fn().mockResolvedValue(null) },
        card: { count: vi.fn().mockResolvedValue(1), findFirst: vi.fn().mockResolvedValue({ ...cardRow, rarity: "R" }), findMany: vi.fn().mockResolvedValue([]) },
      }) as any;

    it("carrossel de 3 slides (capa, lista, cartas-chave) e metadata com o arquétipo", async () => {
      const prisma = prismaWith();
      const draft = await draftDeckFeature(prisma, { apiKeyGemini: "" }, { index: deckIndex("Red / White MF", 16), now });
      expect(draft.type).toBe("DECK_FEATURE");
      expect(draft.slides).toHaveLength(3);
      expect(draft.slides[0]).toContain("Red / White MF");
      expect(draft.slides[1]).toContain("https://cdn/A.jpg");
      expect(draft.metadata).toMatchObject({ archetypeSlug: "red-white-mf" });
      expect(draft.content.fullCaption).toContain("16 listas");
      expect(captionProblems(draft.content.fullCaption)).toEqual([]);
      expect(prisma.socialMediaPost.findMany.mock.calls[0][0].where).toMatchObject({ type: "DECK_FEATURE", status: { not: "REJECTED" } });
    });

    it("prompt da IA: rótulos legíveis, datas dd/mm e cartas com código (nada de nome de campo ou data crua)", async () => {
      genai.generateContent.mockReset().mockResolvedValue({ text: JSON.stringify({ title: "Deck", fullCaption: "Legenda #GundamCardGame" }) });
      await draftDeckFeature(prismaWith(), { apiKeyGemini: "chave" }, { index: deckIndex("Red / White MF", 16), now });
      const prompt = genai.generateContent.mock.calls[0][0].contents as string;
      expect(prompt).not.toMatch(/taxaTop25|listasNoBrasil|listaMostrada|cartasChave/);
      expect(prompt).not.toContain("2026-10-20");
      expect(prompt).toContain("20/10");
      expect(prompt).toContain("Carta A (A)");
      expect(prompt).toContain("Listas de torneios no Brasil: 16");
    });

    it("nenhuma lista do Brasil: o dado sai do prompt (a IA escrevia \"foram 0 listas no Brasil\")", async () => {
      genai.generateContent.mockReset().mockResolvedValue({ text: JSON.stringify({ title: "Deck", fullCaption: "Legenda #GundamCardGame" }) });
      await draftDeckFeature(prismaWith(), { apiKeyGemini: "chave" }, { index: deckIndex("Red / White MF", 16, { country: "Japan", city: "Tokyo", uf: null }), now });
      const prompt = genai.generateContent.mock.calls[0][0].contents as string;
      expect(prompt).not.toContain("Listas de torneios no Brasil");
      expect(prompt).toMatch(/não cite números iguais a zero/i);
    });

    it("arquétipo destacado nas últimas semanas não repete; sem outro elegível vira carta do dia com aviso", async () => {
      const draft = await draftDeckFeature(prismaWith(['{"archetypeSlug":"red-white-mf"}']), { apiKeyGemini: "" }, { index: deckIndex("Red / White MF", 16), now });
      expect(draft.type).toBe("CARD_SPOTLIGHT");
      expect(draft.notice).toContain("virou carta do dia");
    });
  });

  describe("geração em segundo plano (um post por vez)", () => {
    it("segundo pedido enquanto gera é recusado; ao terminar, o estado traz o post criado", async () => {
      resetSocialGenerationState();
      let finish!: (post: { id: string }) => void;
      const create = vi.fn(() => new Promise<{ id: string }>((resolve) => (finish = resolve)));
      expect(startSocialPostDraft({} as any, { type: "TOURNAMENT_REPORT" as any }, create as any)).toBe(true);
      expect(startSocialPostDraft({} as any, { type: "TOURNAMENT_REPORT" as any }, create as any)).toBe(false);
      expect(create).toHaveBeenCalledTimes(1);
      expect(socialGenerationState()).toMatchObject({ running: true, type: "TOURNAMENT_REPORT", postId: null });
      finish({ id: "p9" });
      await new Promise((r) => setTimeout(r, 0));
      expect(socialGenerationState()).toMatchObject({ running: false, postId: "p9", error: null });
      // terminou: pode gerar de novo
      expect(startSocialPostDraft({} as any, {}, vi.fn(async () => ({ id: "p10" })) as any)).toBe(true);
    });

    it("falha na geração fica no estado (o painel mostra) e libera a próxima", async () => {
      resetSocialGenerationState();
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      startSocialPostDraft({} as any, {}, vi.fn(async () => Promise.reject(new Error("Chromium não abriu"))) as any);
      await new Promise((r) => setTimeout(r, 0));
      err.mockRestore();
      expect(socialGenerationState()).toMatchObject({ running: false, postId: null, error: "Chromium não abriu" });
      resetSocialGenerationState();
    });
  });

  it("Gemini: uma tentativa por modelo e tempo limite (sem as 5 tentativas com espera do SDK)", async () => {
    genai.options.length = 0;
    genai.generateContent.mockReset().mockRejectedValue(new Error("503"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await generateSocialContentWithGemini({ code: "ST01-001", name: "Gundam", color: "blue", type: "UNIT" }, undefined, "chave", "");
    warn.mockRestore();
    expect(genai.options[0]).toMatchObject({ httpOptions: { timeout: 25000, retryOptions: { attempts: 1 } } });
  });

  describe("artigo publicado vira post no Instagram", () => {
    const article = {
      id: "a1",
      title: "Guia do <ST01>",
      slug: "guia-st01",
      excerpt: "Resumo curto do guia.",
      contentMd: "O **Gundam** abre o jogo e segura o ritmo.",
      coverImage: "/uploads/capa.webp",
      postType: "GUIDE",
      status: "PUBLISHED",
      publishedAt: new Date("2026-10-24T12:00:00Z"),
    };
    const prismaWith = (row: unknown) => ({ post: { findUnique: vi.fn().mockResolvedValue(row), findFirst: vi.fn().mockResolvedValue(row) } }) as any;
    const input = { articleId: "a1", apiKeyGemini: "", publicAppUrl: "https://anaheimhub.com" };

    it("imagem única com a capa e legenda com o resumo e o endereço do artigo", async () => {
      const draft = await draftArticlePost(prismaWith(article), input);
      expect(draft.type).toBe("ARTICLE");
      expect(draft.slides).toHaveLength(1);
      expect(draft.slides[0]).toContain("https://anaheimhub.com/uploads/capa.webp");
      expect(draft.slides[0]).toContain("Guia do &lt;ST01&gt;");
      expect(draft.content.fullCaption).toContain("Resumo curto do guia.");
      expect(draft.content.fullCaption).toContain("anaheimhub.com/ig/guia-st01");
      expect(captionProblems(draft.content.fullCaption)).toEqual([]);
      expect(draft.metadata).toMatchObject({ articleId: "a1", articleSlug: "guia-st01" });
    });

    it("a IA resume só o texto do artigo; se esquecer o endereço, ele entra antes das hashtags", async () => {
      genai.generateContent.mockReset().mockResolvedValue({ text: JSON.stringify({ title: "Guia", fullCaption: "Resumo da IA.\n\n#GundamCardGame #AnaheimHub" }) });
      const draft = await draftArticlePost(prismaWith(article), { ...input, apiKeyGemini: "chave", customTopic: "Foque nos combos rápidos" });
      expect(genai.generateContent.mock.calls[0][0].contents).toContain("O Gundam abre o jogo e segura o ritmo.");
      expect(draft.content.fullCaption).toMatch(/Resumo da IA\.[\s\S]*anaheimhub\.com\/ig\/guia-st01[\s\S]*#GundamCardGame #GundamTCG #GundamBrasil #TCGBrasil #AnaheimHub$/);
      expect(draft.content.hashtags).toHaveLength(5);
      expect(draft.metadata).toMatchObject({
        articleId: "a1",
        articleSlug: "guia-st01",
        provider: "gemini",
        model: "gemini-3.8-flash",
        customTopic: "Foque nos combos rápidos",
      });
      expect(draft.metadata?.prompt).toContain("Pedido do editor: \"Foque nos combos rápidos\"");
    });

    it("artigo sem capa usa o fundo padrão; artigo que não está publicado é recusado", async () => {
      const draft = await draftArticlePost(prismaWith({ ...article, coverImage: null }), input);
      expect(draft.slides[0]).not.toContain("<img");
      await expect(draftArticlePost(prismaWith({ ...article, status: "DRAFT" }), input)).rejects.toThrow(/publicado/);
      await expect(draftArticlePost(prismaWith(null), input)).rejects.toThrow(/publicado/);
    });

    it("artes prontas (guias fixos): o post é a arte 4:5 e o Story usa a arte 9:16", async () => {
      const fetchMock = vi.fn(async (_url: string) => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } }));
      vi.stubGlobal("fetch", fetchMock);
      try {
        const draft = await draftArticlePost(prismaWith(article), { ...input, articleArt: { feedUrl: "/guias/guia-st01-instagram.jpg", storyUrl: "/guias/guia-st01-story.jpg" } });
        expect(fetchMock.mock.calls[0][0]).toBe("https://anaheimhub.com/guias/guia-st01-instagram.jpg");
        expect(draft.slides).toHaveLength(1);
        expect(draft.slides[0]).toContain('src="data:image/jpeg;base64,AQID"');
        expect(draft.slides[0]).not.toContain("NOVO ARTIGO");
        expect(draft.storyArticle).toMatchObject({ storyImageUrl: "https://anaheimhub.com/guias/guia-st01-story.jpg", coverUrl: "https://anaheimhub.com/uploads/capa.webp" });
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("arte pronta que não baixa: volta para o slide montado com a capa", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("nada", { status: 404 })));
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const draft = await draftArticlePost(prismaWith(article), { ...input, articleArt: { feedUrl: "/guias/x.jpg" } });
        expect(draft.slides[0]).toContain("https://anaheimhub.com/uploads/capa.webp");
      } finally {
        warn.mockRestore();
        vi.unstubAllGlobals();
      }
    });

    it("publicar o mesmo artigo de novo não cria um segundo rascunho", async () => {
      const create = vi.fn(async (_prisma: unknown, _input: unknown) => ({ id: "s1" }));
      const prisma = { socialMediaPost: { findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "s1" }) } } as any;
      expect(await queueArticleSocialDraft(prisma, "a1", create as any)).toBe(true);
      expect(await queueArticleSocialDraft(prisma, "a1", create as any)).toBe(false);
      expect(create).toHaveBeenCalledTimes(1);
      expect(create.mock.calls[0][1]).toMatchObject({ type: "ARTICLE", articleId: "a1", slotKey: "artigo-a1" });
      expect(prisma.socialMediaPost.findUnique.mock.calls[0][0]).toEqual({ where: { slotKey: "artigo-a1" }, select: { id: true } });
    });
  });
});

describe("Story de artigo: capa e chamada", () => {
  const cover = "https://anaheimhub.com/uploads/media/capa.jpg";
  const respond = (body: string, type: string, status = 200) => vi.fn(async () => new Response(body, { status, headers: { "content-type": type } })) as unknown as typeof fetch;

  it("embute a capa como data URI (o canvas não carrega /uploads, que não manda CORS)", async () => {
    const fetchFn = respond("jpeg", "image/jpeg");
    const inlined = await inlineImageAsDataUrl(cover, fetchFn);
    expect(fetchFn).toHaveBeenCalledWith(cover, expect.anything());
    expect(inlined).toBe(`data:image/jpeg;base64,${Buffer.from("jpeg").toString("base64")}`);
    expect(buildArticleStoryHtml({ title: "T", kind: "Notícia", articleUrl: "anaheimhub.com/articles/t", coverUrl: inlined })).toContain(inlined);
  });

  it("sem conseguir a imagem, o Story sai sem capa em vez de quebrar", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await inlineImageAsDataUrl(cover, respond("x", "image/jpeg", 404))).toBe("");
    expect(await inlineImageAsDataUrl(cover, respond("<html>", "text/html"))).toBe("");
    expect(await inlineImageAsDataUrl("http://inseguro/capa.jpg", respond("x", "image/jpeg"))).toBe("");
    expect(await inlineImageAsDataUrl(null, respond("x", "image/jpeg"))).toBe("");
    warn.mockRestore();
  });

  it("o selo concorda com o tipo do artigo", () => {
    expect(articleStoryBadge("Notícia")).toBe("NOVA NOTÍCIA NO SITE");
    expect(articleStoryBadge("Análise")).toBe("NOVA ANÁLISE NO SITE");
    expect(articleStoryBadge("Guia")).toBe("NOVO GUIA NO SITE");
    expect(articleStoryBadge(null)).toBe("NOVO ARTIGO NO SITE");
  });

  it("não aceita data URI que não seja de imagem, e a chamada aponta para o link na bio", () => {
    const html = buildArticleStoryHtml({ title: "T", kind: "Notícia", articleUrl: "anaheimhub.com/articles/t", coverUrl: "data:text/html;base64,AAAA" });
    expect(html).not.toContain("data:text/html");
    expect(html).toContain("LINK NA BIO");
    expect(html).not.toContain("LER ARTIGO NO SITE");
  });
});
