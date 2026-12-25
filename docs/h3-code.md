# Maintaining H3 Code

H3 Code is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code) (MIT). `origin` is this fork; the `upstream` remote is T3 Code and has pushing disabled.

- **Branches:** `main` follows upstream unchanged. `h3-code` holds the fork.
- **Everything the fork changed:** `git log --oneline main..h3-code` and `git diff --stat main...h3-code`.

## Data folders

| App                            | Data                                               |
| ------------------------------ | -------------------------------------------------- |
| Installed H3 Code              | `~/.h3` and `~/Library/Application Support/h3code` |
| Development preview, when used | `~/.h3-dev`                                        |
| T3 Code                        | `~/.t3`, never touched by H3 Code                  |

## Open a folder as a project

Drop a folder on the H3 Code icon in the Dock or Finder, drop it on the sidebar, or run `~/.h3/bin/t3 <folder>`. A folder that is already a project opens again instead of being added twice.

## Set up the tools again

Building needs tools that are not kept installed. The [`toolchain`](../toolchain) folder holds `env.sh`, the pinned pnpm version, the logo files and the prebuilt helper. Starting on a new Mac:

```sh
git clone https://github.com/HILAYTRIVEDI/h3-code.git ~/Developer/h3code
cd ~/Developer/h3code
git remote add -t main upstream https://github.com/pingdotgg/t3code
git remote set-url --push upstream DISABLED
nvm install 26.15.1
(cd toolchain && npm ci)
source toolchain/env.sh
pnpm install
```

To try changes before building, run `node scripts/dev-runner.ts dev:desktop --home-dir ~/.h3-dev`. It never uses the installed app's data.

## Get updates from T3 Code

```sh
git switch main && git pull --ff-only upstream main
git switch h3-code && git merge main
pnpm install
vp check && vp run i18n:check && vp run knip:check && vp test
```

If a merge goes wrong, `git merge --abort` returns to where you were. Check these after each merge:

1. **New telemetry.** Look through `git diff ORIG_HEAD HEAD -- '*[tT]elemetry*' '*otel*'` and search the changes for new `https://` addresses. Files deleted by the fork that upstream changed show up as conflicts; keep them deleted.
2. **New T3 names in UI text.** Search the changes for `T3 Code`.
3. **New UI text.** Run `vp run i18n:generate` in `apps/web` and translate what is new.

## Build the app

```sh
T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR=true vp run dist:desktop:dmg:arm64
```

The flag reuses a prebuilt helper, so Rust is not needed. Copy `toolchain/resource-monitor/t3-resource-monitor`, or the one from the matching official release (`t3-<version>-darwin-arm64.tar.gz`, check it against `SHA256SUMS`) into `native/resource-monitor/target/aarch64-apple-darwin/release/`. Take a newer one when `native/resource-monitor` changed. The app has no update feed; build and install it again to update.

## Publish a version

1. Build the app, then `gh release create h3-<version> <file.dmg> -R HILAYTRIVEDI/h3-code`.
2. The website is the `site` folder. Commit it, then `git push --force origin $(git commit-tree 'h3-code:site' -m Website):refs/heads/gh-pages` publishes it.

## Where the T3 name remains, and why

- `@t3tools/*` packages, `T3CODE_*` variables, the `t3` command, storage keys and protocol fields: internal names that upstream code and saved data rely on.
- Names sent to other services (the Codex client name, the ChatGPT sign-in `agent_name_hint`, Antigravity and Muse client info): their servers may only accept known clients.
- `LICENSE`, copyright notices and `TRADEMARK.md`: required by the license.
- Links to T3 Code's source, release notes and model list: they lead to the original project.
- The mobile app, Windows installer process names, release scripts, code comments and most pages in `docs/`: not used by this app, and left alone so updates merge cleanly.

## Remove H3 Code from a Mac

Quit the app first. This deletes the app, its sessions, settings and memory notes. It does not touch T3 Code (`~/.t3`) or your Claude and Codex accounts.

```sh
rm -rf "/Applications/H3 Code.app" ~/.h3
rm -rf ~/Library/"Application Support"/h3code ~/Library/"Application Support"/h3code-backend-recovery
rm -f ~/Library/Preferences/com.hilaytrivedi.h3code*.plist
security delete-generic-password -s "h3code Safe Storage"
```

The source folder is separate. Before deleting it, check that `git status` is clean and that `git log --oneline origin/h3-code..h3-code` prints nothing.
