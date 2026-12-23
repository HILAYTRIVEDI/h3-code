import {
  type ClaudeAccountPlugin,
  type ProjectId,
  type ProviderInstanceId,
  type ServerProviderSkill,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts";
import { isSkillDisabled } from "@t3tools/shared/agentTools";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";

export function isPluginOn(
  settings: Pick<ServerSettings, "projectSettingsOverrides">,
  projectId: ProjectId,
  instanceId: ProviderInstanceId,
  key: string,
  accountDefault: boolean,
): boolean {
  return (
    settings.projectSettingsOverrides[projectId]?.claudePlugins?.[instanceId]?.[key] ??
    accountDefault
  );
}

/** Saves a switch for these projects; one that matches the account's own setting is dropped. */
export function pluginSwitchPatch(
  settings: Pick<ServerSettings, "projectSettingsOverrides">,
  projectIds: ReadonlyArray<ProjectId>,
  instanceId: ProviderInstanceId,
  key: string,
  on: boolean,
  accountDefault: boolean,
): ServerSettingsPatch {
  return {
    projectSettingsOverrides: Object.fromEntries(
      projectIds.map((projectId) => {
        const { claudePlugins, ...entry } = settings.projectSettingsOverrides[projectId] ?? {};
        const { [key]: _replaced, ...others } = claudePlugins?.[instanceId] ?? {};
        const account = on === accountDefault ? others : { ...others, [key]: on };
        const { [instanceId]: _account, ...accounts } = claudePlugins ?? {};
        const next = {
          ...accounts,
          ...(Object.keys(account).length === 0 ? {} : { [instanceId]: account }),
        };
        const merged = {
          ...entry,
          ...(Object.keys(next).length === 0 ? {} : { claudePlugins: next }),
        };
        return [projectId, Object.keys(merged).length === 0 ? null : merged];
      }),
    ),
  };
}

export function isSkillOn(settings: ServerSettings, projectId: ProjectId | null, name: string) {
  return !isSkillDisabled(
    resolveProjectSettings(settings, projectId).settings.disabledSkills,
    name,
  );
}

/** Without a project the switch covers the environment; with one it only records a difference. */
export function skillSwitchPatch(
  settings: ServerSettings,
  projectIds: ReadonlyArray<ProjectId>,
  name: string,
  on: boolean,
): ServerSettingsPatch {
  const same = (other: string) => other.toLowerCase() === name.toLowerCase();
  if (projectIds.length === 0) {
    const others = settings.disabledSkills.filter((other) => !same(other));
    return { disabledSkills: on ? others : [...others, name] };
  }
  const inherited = !isSkillDisabled(settings.disabledSkills, name);
  return {
    projectSettingsOverrides: Object.fromEntries(
      projectIds.map((projectId) => {
        const { disabledSkills, ...entry } = settings.projectSettingsOverrides[projectId] ?? {};
        const others = Object.fromEntries(
          Object.entries(disabledSkills ?? {}).filter(([other]) => !same(other)),
        );
        const next = on === inherited ? others : { ...others, [name]: !on };
        const merged = {
          ...entry,
          ...(Object.keys(next).length === 0 ? {} : { disabledSkills: next }),
        };
        return [projectId, Object.keys(merged).length === 0 ? null : merged];
      }),
    ),
  };
}

type AccountSkill = Pick<ServerProviderSkill, "name" | "description"> & {
  readonly enabled?: boolean;
};

/** An account's skills that no plugin of its brings; those follow the plugin's switch. */
export function standaloneSkills(
  skills: ReadonlyArray<AccountSkill>,
  plugins: ReadonlyArray<ClaudeAccountPlugin>,
): ReadonlyArray<AccountSkill> {
  const names = new Set(plugins.map((plugin) => plugin.name.toLowerCase()));
  return skills
    .filter(
      (skill) =>
        skill.enabled !== false &&
        !(skill.name.includes(":") && names.has(skill.name.split(":")[0]!.toLowerCase())),
    )
    .toSorted((a, b) => a.name.localeCompare(b.name));
}
