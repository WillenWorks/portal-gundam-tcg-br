/** Endereço público de uma carta: pelo código, em minúsculas (/cards/gd01-001). Antes era o id interno
 *  (/cards/cmurc4…), que não diz nada para quem lê o link nem para o Google. O id antigo continua abrindo:
 *  o servidor responde 301 para o endereço novo. Sem código conhecido, fica o id. */
export const cardSlug = (code: string) => code.trim().toLowerCase();

export function cardPath(card: { id?: string | null; code?: string | null }): string {
  const key = card.code?.trim() ? cardSlug(card.code) : (card.id ?? "");
  return `/cards/${encodeURIComponent(key)}`;
}
