export const SANTIM_PER_BIRR = 100;
export const CURRENCY = "ETB";

const AMOUNT_PATTERN = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

export function toSantim(birr: string): number {
  const match = AMOUNT_PATTERN.exec(birr.trim().replace(/,/g, ""));
  if (!match) throw new Error(`Invalid amount: ${birr}`);
  const [, sign, whole = "0", fraction = ""] = match;
  const santim = Number(whole) * SANTIM_PER_BIRR + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(santim)) throw new Error(`Amount out of range: ${birr}`);
  return sign ? -santim : santim;
}

export function formatSantim(santim: number, options: { symbol?: boolean } = {}): string {
  if (!Number.isSafeInteger(santim)) throw new Error(`Invalid santim value: ${santim}`);
  const negative = santim < 0;
  const abs = Math.abs(santim);
  const whole = Math.trunc(abs / SANTIM_PER_BIRR).toLocaleString("en-US");
  const fraction = String(abs % SANTIM_PER_BIRR).padStart(2, "0");
  const value = `${negative ? "-" : ""}${whole}.${fraction}`;
  return options.symbol === false ? value : `${CURRENCY} ${value}`;
}

export function percentOf(santim: number, basisPoints: number): number {
  return Math.round((santim * basisPoints) / 10_000);
}
