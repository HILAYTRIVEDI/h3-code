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
const suggest = (prompt: string, selectedModel: string, started = false, list = models) =>
  suggestModel({ prompt, selectedModel, started, models: list })?.model.slug ?? null;

describe("classifyRequest", () => {
  it.each([
    ["Fix the typo in the header", "small"],
    ["What does this function do?", "small"],
    ["Add a button to export the table", "routine"],
    ["Write unit tests for the date helper", "routine"],
    ["Find the root cause of the random logouts", "hard"],
    ["Migrate the database to Postgres", "hard"],
    // Pasted text brings words that say nothing about the ask.
    [`Post this update: ${"word ".repeat(80)} database migration`, null],
    ["What is the quality of the code?", null],
    ["Create the branch and show me the result", null],
    ["Continue", null],
    ["", null],
    ["/review what is here", null],
    // A small question about a fault is not small work.
    ["What is causing this error?", null],
    ["Add a login page with email and password", null],
  ])("%s", (prompt, kind) => {
    expect(classifyRequest(prompt)).toBe(kind);
  });
});

describe("suggestModel", () => {
  it("suggests the newest lighter model for easy work in a new session", () => {
    expect(suggest("Fix the typo in the header", "claude-opus-5-6")).toBe("claude-haiku-5-5");
    expect(suggest("Add a button to export", "claude-fable-5-2")).toBe("claude-sonnet-5-6");
  });

  it("keeps the model of a started session for easy work, as a change rereads it all", () => {
    expect(suggest("Fix the typo in the header", "claude-opus-5-6", true)).toBeNull();
  });

  it("suggests Opus for hard work at any time, and never Fable", () => {
    expect(suggest("Migrate the database", "claude-haiku-5-5", true)).toBe("claude-opus-5-6");
    expect(suggest("Migrate the database", "claude-opus-5-5")).toBeNull();
    expect(suggest("Migrate the database", "claude-fable-5-2")).toBeNull();
  });

  it("stays quiet when the model already fits, is unknown, or the better one is not offered", () => {
    expect(suggest("Fix the typo", "claude-haiku-5-5")).toBeNull();
    expect(suggest("Fix the typo", "gpt-5.5")).toBeNull();
    expect(
      suggest("Fix the typo", "claude-opus-5-6", false, [
        model("claude-haiku-5-5", { isUnavailable: true }),
      ]),
    ).toBeNull();
  });
});
