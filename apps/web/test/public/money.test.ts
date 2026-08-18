import { describe, expect, it } from "vitest";

import { formatMinorUnitsAsInput, parseAmountToMinorUnits } from "@/lib/money";

describe("parseAmountToMinorUnits", () => {
  it("parses whole and fractional euro amounts exactly", () => {
    expect(parseAmountToMinorUnits("1250.50")).toBe(125_050);
    expect(parseAmountToMinorUnits("1000000")).toBe(100_000_000);
    expect(parseAmountToMinorUnits("0.01")).toBe(1);
    expect(parseAmountToMinorUnits("19.99")).toBe(1_999);
  });

  it("pads a single fraction digit", () => {
    expect(parseAmountToMinorUnits("5.4")).toBe(540);
  });

  it("rejects malformed input", () => {
    expect(parseAmountToMinorUnits("")).toBeNull();
    expect(parseAmountToMinorUnits("abc")).toBeNull();
    expect(parseAmountToMinorUnits("-5.00")).toBeNull();
    expect(parseAmountToMinorUnits("5.000")).toBeNull();
    expect(parseAmountToMinorUnits("1,000.00")).toBeNull();
    expect(parseAmountToMinorUnits("5.")).toBeNull();
    expect(parseAmountToMinorUnits("1e10")).toBeNull();
  });

  it("round-trips with formatMinorUnitsAsInput", () => {
    const minor = parseAmountToMinorUnits("42.05");
    expect(minor).not.toBeNull();
    expect(formatMinorUnitsAsInput(minor ?? 0)).toBe("42.05");
  });
});
