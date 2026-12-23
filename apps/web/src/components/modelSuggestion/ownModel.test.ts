import { ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { forgetOwnModel, ownModelSelection, rememberOwnModel } from "./ownModel";

const thread = ThreadId.make("thread-1");
const pick = (model: string) => createModelSelection(ProviderInstanceId.make("claudeAgent"), model);

beforeEach(() => {
  const values = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("window", { localStorage, dispatchEvent: () => true });
});
afterEach(() => vi.unstubAllGlobals());

describe("ownModelSelection", () => {
  it("gives the user's model back through several suggestions", () => {
    rememberOwnModel(thread, "haiku", pick("sonnet"));
    expect(ownModelSelection(thread, pick("haiku"))).toEqual(pick("sonnet"));
    rememberOwnModel(thread, "opus", pick("haiku"));
    expect(ownModelSelection(thread, pick("opus"))).toEqual(pick("sonnet"));
    expect(ownModelSelection(ThreadId.make("thread-2"), pick("opus"))).toEqual(pick("opus"));
  });

  it("follows a model the user picks by hand afterwards", () => {
    rememberOwnModel(thread, "haiku", pick("opus"));
    expect(ownModelSelection(thread, pick("sonnet"))).toEqual(pick("sonnet"));
    forgetOwnModel(thread);
    expect(ownModelSelection(thread, pick("haiku"))).toEqual(pick("haiku"));
  });
});
