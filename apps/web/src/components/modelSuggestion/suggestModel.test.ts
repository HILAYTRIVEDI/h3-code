import { describe, expect, it } from "vite-plus/test";

import { classifyRequest, suggestModel } from "./suggestModel";

const model = (slug: string, extra: { isUnavailable?: boolean; isCustom?: boolean } = {}) => ({
  slug,
  name: slug,
  isCustom: false,
  ...extra,
});
const models = [
  model("claude-opus-5-5"),
  model("claude-opus-5-6"),
  model("claude-sonnet-5-6"),
  model("claude-fable-5-2"),
  model("claude-haiku-4-5"),
  model("claude-haiku-5-5"),
];
const advise = (prompt: string, selectedModel: string, started = false, list = models) => {
  const advice = suggestModel({ prompt, selectedModel, started, models: list });
  return advice === null ? null : `${advice.verdict} ${advice.model.slug}`;
};

describe("classifyRequest", () => {
  it.each([
    ["Fix the typo in the header", "small"],
    ["What does this function do?", "small"],
    ["Add a button to export the table", "routine"],
    ["Write unit tests for the date helper", "routine"],
    ["Find the root cause of the random logouts", "hard"],
    ["Migrate the database to Postgres", "hard"],
    // Pasted text brings words that say nothing about the ask.
    [`Post this update: ${"word ".repeat(80)} database migration`, "normal"],
    ["What is the quality of the code?", "normal"],
    ["Create the branch and show me the result", "normal"],
    ["Continue", null],
    ["Yes please", null],
    ["", null],
    ["/review what is here", null],
    // A small question about a fault is not small work.
    ["What is causing this error?", "normal"],
    ["Add a login page with email and password", "normal"],
  ])("%s", (prompt, kind) => {
    expect(classifyRequest(prompt)).toBe(kind);
  });
});

describe("suggestModel", () => {
  it("suggests the newest model that suits a new session's first request", () => {
    expect(advise("Fix the typo in the header", "claude-opus-5-6")).toBe("switch claude-haiku-5-5");
    expect(advise("Add a button to export", "claude-fable-5-2")).toBe("switch claude-sonnet-5-6");
    expect(advise("Add a login page with email", "claude-haiku-5-5")).toBe(
      "switch claude-sonnet-5-6",
    );
    expect(advise("Add a login page with email", "claude-fable-5-2")).toBe(
      "switch claude-opus-5-6",
    );
  });

  it("says when the selected model suits the request", () => {
    expect(advise("Add a login page with email", "claude-opus-5-5")).toBe("fits claude-opus-5-5");
    expect(advise("Add a button to export", "claude-haiku-5-5")).toBe("fits claude-haiku-5-5");
    expect(advise("Migrate the database now", "claude-fable-5-2")).toBe("fits claude-fable-5-2");
  });

  it("keeps the model of a started session unless the work is hard, as a change rereads it all", () => {
    expect(advise("Fix the typo in the header", "claude-opus-5-6", true)).toBe(
      "stay claude-opus-5-6",
    );
    expect(advise("Migrate the database now", "claude-haiku-5-5", true)).toBe(
      "switch claude-opus-5-6",
    );
  });

  it("keeps the selected model when the better one is not offered, and leaves other models alone", () => {
    const list = [
      model("claude-opus-5-6"),
      model("claude-haiku-5-5", { isUnavailable: true }),
      model("gpt-5.5"),
    ];
    expect(advise("Fix the typo here", "claude-opus-5-6", false, list)).toBe(
      "fits claude-opus-5-6",
    );
    expect(advise("Fix the typo here", "gpt-5.5", false, list)).toBeNull();
  });
});
