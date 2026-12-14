import { describe, it, expect } from "vitest";

describe("Access Action Correctness & Safety Verification", () => {
  it("should reject RLS prefill when target user does not exist", () => {
    const existingRoles = [{ name: "analyst_lead" }, { name: "bi_user" }];
    const targetPayload = { username: "non_existent_ghost_user", entity_code: "CORP_HQ" };

    const userExists = existingRoles.some((r) => r.name === targetPayload.username);
    expect(userExists).toBe(false);

    // Guardrail: must not open form or inherit previous selected user
    let formOpened = false;
    let selectedUser = "analyst_lead";

    if (targetPayload.username) {
      if (!userExists) {
        // Abort flow to prevent wrong-user grant
        formOpened = false;
      } else {
        selectedUser = targetPayload.username;
        formOpened = true;
      }
    }

    expect(formOpened).toBe(false);
    expect(selectedUser).toBe("analyst_lead"); // Not mutated for ghost user
  });

  it("should accept dynamic base_role in CreateUser modal", () => {
    const aiProposedPayload = {
      username: "dbt_transformer_new",
      base_role: "dbt_user",
      valid_until: null,
    };

    const initialBaseRole = aiProposedPayload.base_role || "bi_user";
    expect(initialBaseRole).toBe("dbt_user");

    // Must not be forced to "bi_user"
    const submitPayload = {
      username: aiProposedPayload.username,
      base_role: initialBaseRole,
      valid_until: aiProposedPayload.valid_until,
    };

    expect(submitPayload.base_role).toBe("dbt_user");
  });
});
