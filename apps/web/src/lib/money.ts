/**
 * Parses a decimal string (e.g. "1250.50") into integer minor units (125050)
 * without ever going through floating-point arithmetic, so amounts are exact
 * regardless of magnitude. Returns null for anything that isn't a plain,
 * non-negative decimal with at most two fraction digits.
 */
export function parseAmountToMinorUnits(input: string): number | null {
  const trimmed = input.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) {
    return null;
  }

  const [, whole, fraction = ""] = match;
  if (!Number.isSafeInteger(Number(whole))) {
    return null;
  }

  const paddedFraction = fraction.padEnd(2, "0");
  const minorUnits = Number(whole) * 100 + Number(paddedFraction);
  return Number.isSafeInteger(minorUnits) ? minorUnits : null;
}

export function formatMinorUnitsAsInput(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const absolute = Math.abs(minor);
  const whole = Math.trunc(absolute / 100);
  const fraction = String(absolute % 100).padStart(2, "0");
  return `${sign}${whole}.${fraction}`;
}

export function formatMoney(minor: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }).format(minor / 100);
}
