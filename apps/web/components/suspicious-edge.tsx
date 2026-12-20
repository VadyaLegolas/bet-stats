/** Display-only warning: it changes neither the stored receipt nor the value policy. */
export const SUSPICIOUS_EDGE_MINIMUM = 0.1;

export const SUSPICIOUS_EDGE_TEXT = "Модель расходится с букмекером на 10 процентных пунктов или больше. Вероятнее ошибка модели или пропущенная новость, чем выгодная ставка.";

export function isSuspiciousEdge(edge: string | null, market: string): boolean {
  return edge !== null && !market.startsWith("ASIAN_HANDICAP") && Number(edge) >= SUSPICIOUS_EDGE_MINIMUM;
}

export function SuspiciousEdgeNote({ edge, market }: { edge: string | null; market: string }) {
  return isSuspiciousEdge(edge, market) ? <p className="state-notice tone-warning">{SUSPICIOUS_EDGE_TEXT}</p> : null;
}
