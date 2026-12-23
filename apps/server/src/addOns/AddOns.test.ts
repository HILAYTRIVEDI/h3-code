import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { ChildProcessSpawner } from "effect/process";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as AddOns from "./AddOns.ts";
import { ADD_ONS, addOnDirectory } from "./catalogue.ts";

const claude = ProviderInstanceId.make("claudeAgent");

const setup = (gitHead: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "add-ons-" });
    const plugins = path.join(home, "claude", "plugins");
    const write = Effect.fnUntraced(function* (file: string, value: unknown) {
      yield* fs.makeDirectory(path.dirname(file), { recursive: true });
      yield* fs.writeFileString(file, JSON.stringify(value));
    });
    const design = path.join(plugins, "cache", "design");
    yield* write(path.join(design, ".claude-plugin", "plugin.json"), {
      name: "design",
      version: "2.0.0",
      description: "Design help",
      hooks: "./hooks.json",
    });
    yield* write(path.join(plugins, "installed_plugins.json"), {
      plugins: {
        "design@market": [{ scope: "user", installPath: design }],
        "local-only@market": [{ scope: "local", installPath: design, projectPath: "/elsewhere" }],
      },
    });
    yield* write(path.join(home, "claude", "settings.json"), {
      enabledPlugins: { "design@market": true },
    });
    yield* fs.makeDirectory(path.join(home, "claude", "skills", "review"), { recursive: true });
    yield* fs.writeFileString(
      path.join(home, "claude", "skills", "review", "SKILL.md"),
      "---\ndescription: Reviews code\n---\n",
    );
    const commands: Array<ReadonlyArray<string>> = [];
    const run: ProcessRunner.ProcessRunner["Service"]["run"] = (input) =>
      Effect.gen(function* () {
        commands.push(input.args.slice(2));
        if (input.args.includes("checkout")) {
          yield* write(path.join(input.cwd!, ".claude-plugin", "plugin.json"), {}).pipe(
            Effect.orDie,
          );
        }
        return {
          stdout: input.args.includes("rev-parse") ? `${gitHead}\n` : "",
          stderr: "",
          code: ChildProcessSpawner.ExitCode(0),
          timedOut: false,
          stdoutTruncated: false,
          stderrTruncated: false,
          stdoutInvalidUtf8: false,
          stderrInvalidUtf8: false,
        };
      });
    const baseDir = path.join(home, "h3");
    const layer = AddOns.layer.pipe(
      Layer.provide(Layer.succeed(ProcessRunner.ProcessRunner, { run })),
      Layer.provide(ServerConfig.ServerConfig.layerTest(home, baseDir)),
      Layer.provide(
        ServerSettings.layerTest({
          providerInstances: {
            [claude]: {
              driver: ProviderDriverKind.make("claudeAgent"),
              enabled: true,
              config: { homePath: path.join(home, "claude") },
            },
          },
        }),
      ),
      Layer.provide(Layer.succeed(HostProcess.HomeDirectory, home)),
      Layer.provide(Layer.succeed(HostProcess.Environment, {})),
      Layer.provideMerge(NodeServices.layer),
    );
    return { layer, commands, baseDir };
  });

const superpowers = ADD_ONS.find((addOn) => addOn.id === "superpowers")!;

it.layer(NodeServices.layer)("AddOns", (it) => {
  it.effect("lists an account's own plugins and downloads an add-on at its pin", () =>
    Effect.gen(function* () {
      const { layer, commands, baseDir } = yield* setup(superpowers.commit);
      yield* Effect.gen(function* () {
        const addOns = yield* AddOns.AddOns;
        const before = yield* addOns.list;
        assert.deepStrictEqual(before.plugins, [
          {
            instanceId: claude,
            key: "design@market",
            name: "design",
            description: "Design help",
            version: "2.0.0",
            enabled: true,
            runsHooks: true,
          },
        ]);
        assert.deepStrictEqual(before.skills, [
          { instanceId: claude, name: "review", description: "Reviews code" },
        ]);
        assert.isTrue(before.addOns.every((addOn) => !addOn.downloaded));

        const after = yield* addOns.download("superpowers");
        assert.deepStrictEqual(
          after.addOns.filter((addOn) => addOn.downloaded).map((addOn) => addOn.id),
          ["superpowers"],
        );
        assert.deepInclude(commands, [
          "fetch",
          "--quiet",
          "--depth",
          "1",
          superpowers.url,
          superpowers.commit,
        ]);
        const fs = yield* FileSystem.FileSystem;
        assert.isTrue(yield* fs.exists(addOnDirectory(baseDir, "superpowers")!));
      }).pipe(Effect.provide(layer));
    }),
  );

  it.effect("keeps nothing when the checkout is not the pinned commit", () =>
    Effect.gen(function* () {
      const { layer } = yield* setup("0000000000000000000000000000000000000000");
      yield* Effect.gen(function* () {
        const addOns = yield* AddOns.AddOns;
        const error = yield* Effect.flip(addOns.download("superpowers"));
        assert.include(error.message, "unexpected commit");
        assert.isTrue((yield* addOns.list).addOns.every((addOn) => !addOn.downloaded));
      }).pipe(Effect.provide(layer));
    }),
  );
});
