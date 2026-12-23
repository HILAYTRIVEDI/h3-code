import {
  addOnPluginKey,
  type AddOn,
  type AddOnId,
  type EnvironmentId,
  type ProjectId,
  type ServerProvider,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { deriveProviderInstanceEntries } from "../../providerInstances";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { FoldedSettingsSection } from "./FoldedSettingsSection";
import {
  isPluginOn,
  isSkillOn,
  pluginSwitchPatch,
  skillSwitchPatch,
  standaloneSkills,
} from "./PluginSettings.logic";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const ADD_ON_COPY: Record<AddOnId, { readonly name: string; readonly description: string }> = {
  ponytail: {
    name: "Ponytail",
    description: msg(
      "Asks for the simplest working solution. Runs a script at session start and on every prompt, and keeps a cost log in ~/.config/ponytail. Sends nothing unless you set a webhook.",
    ),
  },
  caveman: {
    name: "Caveman",
    description: msg(
      "Shortens the agent's prose. Runs a script at session start and end and on every prompt. Its setup skill can route requests through the maker's gateway, so don't run that one.",
    ),
  },
  superpowers: {
    name: "Superpowers",
    description: msg(
      "Adds planning, testing and debugging skills. Runs one script at session start. H3 Code turns off the version ping of its brainstorming page.",
    ),
  },
};

const NO_PROVIDERS: ReadonlyArray<ServerProvider> = [];

/** Add-ons, then each account's own plugins and skills, with switches for the selected project. */
export function PluginSettings({
  environmentId,
  settings,
  projectIds,
  projectScoped,
  canWrite,
}: {
  readonly environmentId: EnvironmentId;
  readonly settings: ServerSettings;
  readonly projectIds: ReadonlyArray<ProjectId>;
  readonly projectScoped: boolean;
  readonly canWrite: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const query = useEnvironmentQuery(serverEnvironment.plugins({ environmentId, input: {} }), m);
  const providers = useEnvironmentProvidersIgnoringCheckedAt().get(environmentId) ?? NO_PROVIDERS;
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings);
  const save = (patch: ServerSettingsPatch) => {
    void updateSettings({ environmentId, input: { patch } });
  };
  const accounts = deriveProviderInstanceEntries(providers).filter((entry) => entry.enabled);
  const claudeAccounts = accounts.filter((entry) => entry.driverKind === "claudeAgent");
  // Grouped checkouts of one project switch together, so the first speaks for all.
  const projectId = projectScoped ? projectIds[0] : undefined;
  const plugins = query.data?.plugins ?? [];

  return (
    <>
      <SettingsSection
        id="add-ons"
        title={gt`Add-ons`}
        description={
          projectScoped ? (
            <T>Off until you turn one on, for this project and one account at a time.</T>
          ) : (
            <T>Off until you turn one on. Select a project to do that.</T>
          )
        }
      >
        {query.data === null ? (
          <SettingsRow
            title={
              query.error === null ? (
                <span className="inline-flex items-center gap-2">
                  <Spinner size="sm" tone="muted" />
                  <T>Reading plugins…</T>
                </span>
              ) : (
                <T>Couldn't read plugins</T>
              )
            }
            description={query.error === null ? undefined : <span role="alert">{query.error}</span>}
          />
        ) : (
          query.data.addOns.map((addOn) => (
            <SettingsRow
              key={addOn.id}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {ADD_ON_COPY[addOn.id].name}
                  <a
                    href={`${addOn.url}/tree/${addOn.commit}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-xs text-muted-foreground hover:underline"
                  >
                    {`${addOn.version} · ${addOn.commit.slice(0, 7)}`}
                  </a>
                </span>
              }
              description={m(ADD_ON_COPY[addOn.id].description)}
              control={
                !addOn.downloaded ? (
                  <DownloadAddOn
                    environmentId={environmentId}
                    addOn={addOn}
                    disabled={!canWrite}
                    onDownloaded={() => query.refresh()}
                  />
                ) : projectId === undefined ? (
                  <Badge variant="outline">
                    <T>Downloaded</T>
                  </Badge>
                ) : (
                  <div className="flex flex-col items-end gap-2">
                    {claudeAccounts.map((account) => {
                      const key = addOnPluginKey(addOn.id);
                      return (
                        <label
                          key={account.instanceId}
                          className="flex items-center gap-2 text-xs text-muted-foreground"
                        >
                          {account.displayName}
                          <Switch
                            checked={isPluginOn(
                              settings,
                              projectId,
                              account.instanceId,
                              key,
                              false,
                            )}
                            disabled={!canWrite}
                            aria-label={gt`${{ addOn: ADD_ON_COPY[addOn.id].name }} for ${{ account: account.displayName }}`}
                            onCheckedChange={(on) =>
                              save(
                                pluginSwitchPatch(
                                  settings,
                                  projectIds,
                                  account.instanceId,
                                  key,
                                  on,
                                  false,
                                ),
                              )
                            }
                          />
                        </label>
                      );
                    })}
                  </div>
                )
              }
            />
          ))
        )}
      </SettingsSection>
      {accounts.map((account) => {
        const own = plugins.filter((plugin) => plugin.instanceId === account.instanceId);
        const skills = standaloneSkills(
          account.driverKind === "claudeAgent"
            ? (query.data?.skills ?? []).filter((skill) => skill.instanceId === account.instanceId)
            : account.snapshot.skills,
          own,
        );
        if (own.length === 0 && skills.length === 0) return null;
        // Only these drivers can hide one skill.
        const switchable = ["claudeAgent", "codex", "opencode"].includes(account.driverKind);
        return (
          <FoldedSettingsSection
            key={account.instanceId}
            id={`plugins-${account.instanceId}`}
            title={account.displayName}
            summary={[
              own.length > 0
                ? gt`${plural({ count: own.length }, { one: part`${{ count: own.length }} plugin`, other: part`${{ count: own.length }} plugins` })}`
                : null,
              skills.length > 0
                ? gt`${plural({ count: skills.length }, { one: part`${{ count: skills.length }} skill`, other: part`${{ count: skills.length }} skills` })}`
                : null,
            ]
              .filter((text) => text !== null)
              .join(", ")}
          >
            {own.map((plugin) => (
              <SettingsRow
                key={plugin.key}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {plugin.name}
                    <Badge variant="outline">
                      <T>Plugin</T>
                    </Badge>
                    {plugin.runsHooks ? (
                      <Badge variant="outline">
                        <T>Runs scripts</T>
                      </Badge>
                    ) : null}
                  </span>
                }
                description={<span className="line-clamp-2">{plugin.description}</span>}
                control={
                  <Switch
                    checked={
                      projectId === undefined
                        ? plugin.enabled
                        : isPluginOn(
                            settings,
                            projectId,
                            account.instanceId,
                            plugin.key,
                            plugin.enabled,
                          )
                    }
                    disabled={!canWrite || projectId === undefined}
                    title={
                      projectId === undefined ? gt`Select a project to switch this` : undefined
                    }
                    aria-label={gt`${{ plugin: plugin.name }} for ${{ account: account.displayName }}`}
                    onCheckedChange={(on) =>
                      save(
                        pluginSwitchPatch(
                          settings,
                          projectIds,
                          account.instanceId,
                          plugin.key,
                          on,
                          plugin.enabled,
                        ),
                      )
                    }
                  />
                }
              />
            ))}
            {skills.map((skill) => (
              <SettingsRow
                key={skill.name}
                title={skill.name}
                description={<span className="line-clamp-2">{skill.description}</span>}
                control={
                  switchable ? (
                    <Switch
                      checked={isSkillOn(settings, projectId ?? null, skill.name)}
                      disabled={!canWrite}
                      title={gt`Applies to every account that has this skill`}
                      aria-label={gt`Skill ${{ skill: skill.name }}`}
                      onCheckedChange={(on) =>
                        save(
                          skillSwitchPatch(
                            settings,
                            projectScoped ? projectIds : [],
                            skill.name,
                            on,
                          ),
                        )
                      }
                    />
                  ) : null
                }
              />
            ))}
          </FoldedSettingsSection>
        );
      })}
    </>
  );
}

function DownloadAddOn({
  environmentId,
  addOn,
  disabled,
  onDownloaded,
}: {
  readonly environmentId: EnvironmentId;
  readonly addOn: AddOn;
  readonly disabled: boolean;
  readonly onDownloaded: () => void;
}) {
  const gt = useGT();
  const download = useAtomCommand(serverEnvironment.downloadAddOn);
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={disabled || busy}
      aria-label={gt`Download ${{ addOn: ADD_ON_COPY[addOn.id].name }}`}
      onClick={() => {
        setBusy(true);
        void download({ environmentId, input: { id: addOn.id } }).then(() => {
          setBusy(false);
          onDownloaded();
        });
      }}
    >
      {busy ? <Spinner size="sm" tone="muted" /> : null}
      <T>Download</T>
    </Button>
  );
}
