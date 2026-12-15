import { formatSantim, toSantim } from "@gym/shared";

export function parseBirr(value: string): number | null {
  if (!value.trim()) return null;
  try {
    const santim = toSantim(value);
    return santim >= 0 ? santim : null;
  } catch {
    return null;
  }
}

export function birrInput(santim: number | null | undefined): string {
  return santim === null || santim === undefined ? "" : formatSantim(santim, { symbol: false }).replace(/,/g, "");
}

export const money = (santim: number) => formatSantim(santim);
export const plainMoney = (santim: number) => formatSantim(santim, { symbol: false });
