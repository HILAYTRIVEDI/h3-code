import {
  AddOnDownloadError,
  type AddOnId,
  type ClaudeAccountPlugin,
  ClaudeSettings,
  type PluginsList,
  ProviderInstanceId,
  type ProviderInstanceConfigMap,
  resolveProviderInstanceEnabled,
} from "@t3tools/contracts";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import {
  decodeInstalledPlugin,
  decodeSyncedPlugin,
  discoverClaudeSkills,
  InstalledPlugins,
  readPluginManifest,
  readSkillSettings,
  resolveClaudeConfigDirPath,
  resolveSyncedPluginBucket,
  syncedPluginDirectoryName,
  SyncedPlugins,
} from "../provider/Drivers/ClaudeSkills.ts";
import { deriveProviderInstanceConfigMap } from "../provider/ProviderInstanceRegistryHydration.ts";
import * as ServerSettingsService from "../serverSettings.ts";
import { ADD_ONS, addOnDirectory } from "./catalogue.ts";

const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);
const stringOf = (value: unknown) =>
  typeof value === "string" && value !== "" ? value : undefined;

export class AddOns extends Context.Service<
  AddOns,
  {
    /** Reads each Claude account's plugin records; nothing is written there. */
    readonly list: Effect.Effect<PluginsList>;
    /** Fetches the pinned commit into H3 Code's own folder. Nothing in it runs. */
    readonly download: (id: AddOnId) => Effect.Effect<PluginsList, AddOnDownloadError>;
  }
>()("t3/addOns/AddOns") {}

const describePlugin = Effect.fn("AddOns.describePlugin")(function* (directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = yield* readPluginManifest(directory);
  const hooksFile = yield* fileSystem
    .exists(path.join(directory, "hooks", "hooks.json"))
    .pipe(Effect.orElseSucceed(() => false));
  return {
    name: manifest?.name,
    description: stringOf(manifest?.description),
    version: stringOf(manifest?.version),
    runsHooks: hooksFile || manifest?.hooks !== undefined,
  };
});

/** Plugins installed for a whole Claude account, then those its claude.ai organization syncs. */
const readAccountPlugins = Effect.fn("AddOns.readAccountPlugins")(function* (
  instanceId: ProviderInstanceId,
  config: ClaudeSettings,
  environment: NodeJS.ProcessEnv,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const configDir = yield* resolveClaudeConfigDirPath(config, environment);
  const { enabledPlugins, syncedPluginsHidden } = yield* readSkillSettings(
    configDir,
    undefined,
    environment,
    config.launchArgs,
  );
  const pluginsDir = path.join(configDir, "plugins");
  const plugins: Array<ClaudeAccountPlugin> = [];
  const add = Effect.fnUntraced(function* (input: {
    readonly directory: string;
    readonly fallbackName: string;
    readonly key: (name: string) => string;
    readonly version?: string | undefined;
    readonly enabledByDefault: boolean;
  }) {
    const found = yield* describePlugin(input.directory);
    const name = found.name ?? input.fallbackName;
    const key = input.key(name);
    const version = found.version ?? input.version;
    plugins.push({
      instanceId,
      key,
      name,
      ...(found.description === undefined ? {} : { description: found.description }),
      ...(version === undefined ? {} : { version }),
      enabled: enabledPlugins.get(key) ?? input.enabledByDefault,
      runsHooks: found.runsHooks,
    });
  });

  const installed = yield* fileSystem
    .readFileString(path.join(pluginsDir, "installed_plugins.json"))
    .pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(InstalledPlugins)),
      Effect.orElseSucceed(() => undefined),
    );
  for (const [key, records] of Object.entries(installed?.plugins ?? {}).sort()) {
    // One installed for a single folder follows that folder, not the account.
    const install = records
      .flatMap((record) => Option.toArray(decodeInstalledPlugin(record)))
      .find((record) => record.scope === "user");
    if (install === undefined) continue;
    yield* add({
      directory: install.installPath,
      fallbackName: key.split("@")[0] ?? key,
      key: () => key,
      version: install.version,
      enabledByDefault: false,
    });
  }

  const bucket = syncedPluginsHidden
    ? undefined
    : yield* resolveSyncedPluginBucket(config, configDir, environment);
  if (bucket === undefined) return plugins;
  const bucketDir = path.join(pluginsDir, "synced", bucket);
  const synced = yield* fileSystem.readFileString(path.join(bucketDir, "manifest.json")).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(SyncedPlugins)),
    Effect.orElseSucceed(() => undefined),
  );
  for (const row of synced?.plugins ?? []) {
    const plugin = Option.getOrUndefined(decodeSyncedPlugin(row));
    const directoryName = plugin === undefined ? "" : syncedPluginDirectoryName(plugin.name);
    if (plugin === undefined || directoryName === "" || directoryName.startsWith(".")) continue;
    const generation = plugin.generation ?? 1;
    yield* add({
      directory: path.join(
        bucketDir,
        generation >= 2 ? `${directoryName}~g${generation}` : directoryName,
      ),
      fallbackName: directoryName,
      key: (name) => `${name}@synced`,
      enabledByDefault: true,
    });
  }
  return plugins;
});

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { baseDir } = yield* ServerConfig.ServerConfig;
  const processRunner = yield* ProcessRunner.ProcessRunner;
  const serverSettings = yield* ServerSettingsService.ServerSettingsService;
  const hostEnvironment = yield* HostProcess.Environment;
  const downloads = yield* Semaphore.make(1);
  const isDownloaded = (id: AddOnId) =>
    fileSystem
      .exists(path.join(addOnDirectory(baseDir, id)!, ".claude-plugin", "plugin.json"))
      .pipe(Effect.orElseSucceed(() => false));

  const list = Effect.fn("AddOns.list")(function* () {
    const instances = yield* serverSettings.getSettings.pipe(
      Effect.map(deriveProviderInstanceConfigMap),
      Effect.orElseSucceed((): ProviderInstanceConfigMap => ({})),
    );
    const accounts = yield* Effect.forEach(
      Object.entries(instances).filter(
        ([, instance]) =>
          instance.driver === "claudeAgent" && resolveProviderInstanceEnabled(instance),
      ),
      ([id, instance]) =>
        Effect.gen(function* () {
          const config = Option.getOrUndefined(decodeClaudeSettings(instance.config ?? {}));
          if (config === undefined) return { plugins: [], skills: [] };
          const environment = yield* mergeProviderInstanceEnvironment(
            instance.environment,
            hostEnvironment,
          );
          const instanceId = ProviderInstanceId.make(id);
          const skills = yield* discoverClaudeSkills(config, undefined, environment);
          return {
            plugins: yield* readAccountPlugins(instanceId, config, environment),
            skills: skills.flatMap(({ name, description, enabled }) =>
              enabled
                ? [{ instanceId, name, ...(description === undefined ? {} : { description }) }]
                : [],
            ),
          };
        }),
    );
    const addOns = yield* Effect.forEach(ADD_ONS, (addOn) =>
      Effect.map(isDownloaded(addOn.id), (downloaded) => ({ ...addOn, downloaded })),
    );
    return {
      plugins: accounts.flatMap((account) => account.plugins),
      skills: accounts.flatMap((account) => account.skills),
      addOns,
    };
  });
  const provided = list().pipe(
    Effect.provideService(FileSystem.FileSystem, fileSystem),
    Effect.provideService(Path.Path, path),
  );

  const fetchPinned = Effect.fn("AddOns.download")(function* (id: AddOnId) {
    if (yield* isDownloaded(id)) return;
    const addOn = ADD_ONS.find((candidate) => candidate.id === id)!;
    const target = addOnDirectory(baseDir, id)!;
    const staging = `${target}.partial`;
    yield* fileSystem.remove(staging, { recursive: true, force: true });
    yield* fileSystem.makeDirectory(staging, { recursive: true });
    const git = Effect.fnUntraced(function* (...args: ReadonlyArray<string>) {
      const result = yield* processRunner.run({
        command: "git",
        args: ["-c", "core.hooksPath=/dev/null", ...args],
        cwd: staging,
        timeout: "2 minutes",
        env: { ...hostEnvironment, GIT_TERMINAL_PROMPT: "0" },
      });
      if (result.code !== 0) {
        return yield* new AddOnDownloadError({
          id,
          detail: result.stderr.trim().split("\n").at(-1) ?? "git failed",
        });
      }
      return result.stdout.trim();
    });
    yield* git("init", "--quiet");
    yield* git("fetch", "--quiet", "--depth", "1", addOn.url, addOn.commit);
    yield* git("checkout", "--quiet", "--detach", addOn.commit);
    // Git already verifies the content against the commit id; this checks it is the pinned one.
    const head = yield* git("rev-parse", "HEAD");
    if (head !== addOn.commit) {
      return yield* new AddOnDownloadError({ id, detail: `unexpected commit ${head}` });
    }
    yield* fileSystem.remove(target, { recursive: true, force: true });
    yield* fileSystem.rename(staging, target);
  });

  const download = Effect.fn("AddOns.downloadAndList")(function* (id: AddOnId) {
    yield* downloads
      .withPermits(1)(fetchPinned(id))
      .pipe(
        Effect.mapError((cause) =>
          cause._tag === "AddOnDownloadError"
            ? cause
            : new AddOnDownloadError({ id, detail: cause.message }),
        ),
      );
    return yield* provided;
  });
  return AddOns.of({ list: provided, download });
});

export const layer = Layer.effect(AddOns, make);
