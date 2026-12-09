import { promises as dns } from "node:dns";

/* Robôs de busca verificados (Google e Bing) não entram no limite de pedidos da API.
 *
 * O Google renderiza o JavaScript das páginas e, do mesmo IP, abre muitas em sequência. Quando a API responde 429,
 * a página mostra erro e o Search Console registra "soft 404". O user-agent sozinho não prova nada (qualquer um
 * escreve "Googlebot"), então a verificação é a que o próprio Google recomenda: DNS reverso do IP termina num
 * domínio do buscador e o DNS direto desse nome volta ao mesmo IP. O resultado fica guardado por IP. */

const CRAWLER_UA = /(Googlebot|Google-InspectionTool|GoogleOther|AdsBot-Google|Mediapartners-Google|bingbot)/i;
const CRAWLER_HOST = /\.(googlebot\.com|google\.com|googleusercontent\.com|search\.msn\.com)$/i;

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 5000;
const LOOKUP_TIMEOUT_MS = 1500;

export interface CrawlerResolver {
  reverse(ip: string): Promise<string[]>;
  lookup(hostname: string): Promise<string[]>;
}

const systemResolver: CrawlerResolver = {
  reverse: (ip) => dns.reverse(ip),
  lookup: async (hostname) => (await dns.lookup(hostname, { all: true })).map((a) => a.address),
};

export function isCrawlerUserAgent(userAgent: string | undefined | null): boolean {
  return Boolean(userAgent && CRAWLER_UA.test(userAgent));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

export function createCrawlerVerifier(resolver: CrawlerResolver = systemResolver, now: () => number = Date.now) {
  const cache = new Map<string, { ok: boolean; at: number }>();
  const pending = new Map<string, Promise<boolean>>();

  async function check(ip: string): Promise<boolean> {
    try {
      const hosts = await withTimeout(resolver.reverse(ip), LOOKUP_TIMEOUT_MS);
      for (const host of hosts) {
        if (!CRAWLER_HOST.test(host)) continue;
        const addresses = await withTimeout(resolver.lookup(host), LOOKUP_TIMEOUT_MS);
        if (addresses.includes(ip)) return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  return {
    /** true só para robô de busca confirmado por DNS. Pedido sem user-agent de robô nem consulta o DNS. */
    async isVerified(ip: string | undefined, userAgent: string | undefined | null): Promise<boolean> {
      if (!ip || !isCrawlerUserAgent(userAgent)) return false;
      const hit = cache.get(ip);
      if (hit && now() - hit.at < TTL_MS) return hit.ok;
      let running = pending.get(ip);
      if (!running) {
        running = check(ip).then((ok) => {
          if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
          cache.set(ip, { ok, at: now() });
          pending.delete(ip);
          return ok;
        });
        pending.set(ip, running);
      }
      return running;
    },
  };
}

export const crawlerVerifier = createCrawlerVerifier();
