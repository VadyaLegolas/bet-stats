import { describe, expect, it } from "vitest";

import { copyrightYears } from "./copyright-years";

describe("copyrightYears", () => {
  it("keeps the year of creation and adds the current one", () => {
    expect(copyrightYears(new Date(2026, 11, 31))).toBe("2026");
    expect(copyrightYears(new Date(2027, 0, 1))).toBe("2026–2027");
    expect(copyrightYears(new Date(2030, 5, 1))).toBe("2026–2030");
  });
});
