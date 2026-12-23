import { DEFAULT_SERVER_SETTINGS, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import { describe, expect, it } from "vite-plus/test";

import {
  isPluginOn,
  isSkillOn,
  pluginSwitchPatch,
  skillSwitchPatch,
  standaloneSkills,
} from "./PluginSettings.logic";

const shop = ProjectId.make("shop");
const blog = ProjectId.make("blog");
const team = ProviderInstanceId.make("team");
const personal = ProviderInstanceId.make("personal");

describe("plugin switches", () => {
  it("covers one account in one project and leaves no trace once undone", () => {
    const start = applyServerSettingsPatch(DEFAULT_SERVER_SETTINGS, {
      projectSettingsOverrides: { [shop]: { defaultAutoPull: true } },
    });
    const on = applyServerSettingsPatch(
      start,
      pluginSwitchPatch(start, [shop], personal, "ponytail@h3-code", true, false),
    );
    const state = (settings: typeof on, project: ProjectId, account: ProviderInstanceId) =>
      isPluginOn(settings, project, account, "ponytail@h3-code", false);
    expect([state(on, shop, personal), state(on, shop, team), state(on, blog, personal)]).toEqual([
      true,
      false,
      false,
    ]);
    const undone = applyServerSettingsPatch(
      on,
      pluginSwitchPatch(on, [shop], personal, "ponytail@h3-code", false, false),
    );
    expect(undone.projectSettingsOverrides).toEqual(start.projectSettingsOverrides);
  });

  it("turns off a plugin the account has on", () => {
    const off = applyServerSettingsPatch(
      DEFAULT_SERVER_SETTINGS,
      pluginSwitchPatch(DEFAULT_SERVER_SETTINGS, [shop], team, "design@market", false, true),
    );
    expect(isPluginOn(off, shop, team, "design@market", true)).toBe(false);
    expect(isPluginOn(off, blog, team, "design@market", true)).toBe(true);
  });
});

describe("skill switches", () => {
  it("lets a project differ from the environment in either direction", () => {
    const everywhereOff = applyServerSettingsPatch(
      DEFAULT_SERVER_SETTINGS,
      skillSwitchPatch(DEFAULT_SERVER_SETTINGS, [], "review", false),
    );
    expect(isSkillOn(everywhereOff, null, "review")).toBe(false);
    const shopOn = applyServerSettingsPatch(
      everywhereOff,
      skillSwitchPatch(everywhereOff, [shop], "review", true),
    );
    expect(isSkillOn(shopOn, shop, "review")).toBe(true);
    expect(isSkillOn(shopOn, blog, "review")).toBe(false);
    const undone = applyServerSettingsPatch(
      shopOn,
      skillSwitchPatch(shopOn, [shop], "review", false),
    );
    expect(undone.projectSettingsOverrides).toEqual({});
  });

  it("leaves a plugin's skills to the plugin", () => {
    const skill = (name: string) => ({ name, path: `/${name}`, enabled: true });
    expect(
      standaloneSkills(
        [skill("review"), skill("design:layout"), skill("anthropic-skills:pdf")],
        [
          {
            instanceId: team,
            key: "design@market",
            name: "Design",
            enabled: true,
            runsHooks: false,
          },
        ],
      ).map((entry) => entry.name),
    ).toEqual(["anthropic-skills:pdf", "review"]);
  });
});
