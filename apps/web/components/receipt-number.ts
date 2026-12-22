/**
 * Округление чисел квитанции только для показа. Сама строка квитанции не меняется:
 * страница, которая округляет, обязана показать рядом и точное значение.
 */
export function roundedShare(stored: string, digits: number, signed = false): string {
  const value = Number(stored);
  if (stored.trim() === "" || !Number.isFinite(value)) return stored;
  const magnitude = Math.abs(value * 100).toFixed(digits);
  const sign = Number(magnitude) === 0 ? "" : value < 0 ? "−" : signed ? "+" : "";
  return `${sign}${magnitude}%`;
}
