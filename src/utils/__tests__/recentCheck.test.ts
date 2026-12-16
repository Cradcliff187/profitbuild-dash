import { describe, expect, it } from "vitest";
import { needsCheck, PASSWORD_CHECK_GAP_MS } from "@/utils/recentCheck";
import { sameRoles } from "@/utils/roleList";

describe("needsCheck (forced password change)", () => {
  const t0 = 1_800_000_000_000;

  it("checks when nothing has been checked yet", () => {
    expect(needsCheck(null, "u1", t0)).toBe(true);
  });

  it("does not ask again for the same user inside the gap", () => {
    expect(needsCheck({ userId: "u1", at: t0 }, "u1", t0 + 5_000)).toBe(false);
    expect(needsCheck({ userId: "u1", at: t0 }, "u1", t0 + PASSWORD_CHECK_GAP_MS - 1)).toBe(false);
  });

  it("asks again once the gap has passed", () => {
    expect(needsCheck({ userId: "u1", at: t0 }, "u1", t0 + PASSWORD_CHECK_GAP_MS)).toBe(true);
  });

  it("always checks a different user (shared phone, next person signs in)", () => {
    expect(needsCheck({ userId: "u1", at: t0 }, "u2", t0 + 1)).toBe(true);
  });
});

describe("sameRoles", () => {
  it("ignores order", () => {
    expect(sameRoles(["admin", "field_worker"], ["field_worker", "admin"])).toBe(true);
  });
  it("sees an added or removed role", () => {
    expect(sameRoles(["admin"], ["admin", "field_worker"])).toBe(false);
    expect(sameRoles(["field_worker"], [])).toBe(false);
    expect(sameRoles([], [])).toBe(true);
  });
});
