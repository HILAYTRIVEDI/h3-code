<p align="center">
  <a href="https://hilaytrivedi.github.io/h3-code/"><img src="./site/img/logo.svg" width="112" height="112" alt="H3 Code logo" /></a>
</p>

<h1 align="center">H3 Code</h1>

<p align="center">Your agents say they're done. H3 Code checks.</p>

<p align="center">
  <a href="https://github.com/HILAYTRIVEDI/h3-code/releases/latest"><strong>Download for Mac</strong></a> ·
  <a href="https://hilaytrivedi.github.io/h3-code/">Website</a> ·
  <a href="./docs/h3-code.md">Build and maintain</a>
</p>

> **This is an unofficial fork.** H3 Code is based on the source code of [T3 Code](https://github.com/pingdotgg/t3code). It is not made by, affiliated with or endorsed by T3 Tools, Inc. For the official app, go to their repository.

![H3 Code with three sessions in one project. The open session says it is done, and H3 Code shows that the tests failed.](./site/img/petrol.webp)

H3 Code is a Mac app that runs several coding agents side by side, with your own Claude Code or Codex login. T3 Code provides the foundation: sessions, worktrees, diffs and support for many agents.

## What H3 Code adds

- **Proof before done.** Choose the commands that prove the work, such as tests. They run after each finished turn that changed files, and a failure can go back to the agent with one click.
- **A clean stop before your usage limit.** The agent finishes its step, the session pauses, and it continues after the reset.
- **A warning when two sessions change the same file.**
- **A better model for the request.** For every request, a line above the composer controls says whether your Claude model suits it, or which one suits it better. It uses no tokens, and your model stays unless you click.
- **An orchestrator and a memory for each side.** Work and personal accounts stay apart. The orchestrator asks before it acts, and you approve every remembered decision.
- **Usage by session, project and account.**
- **Six themes**, and folders that open as projects when you drop them on the app icon.

It also removes things: usage events, error reports, trace uploads, T3 Connect and automatic updates.

## Install

You need a Mac with an Apple chip, macOS 13 or later, and an agent such as [Claude Code](https://claude.com/product/claude-code) that is signed in.

1. Download the `.dmg` from [Releases](https://github.com/HILAYTRIVEDI/h3-code/releases/latest) and drag H3 Code to Applications.
2. Open it once. macOS blocks it, because the app isn't signed with a paid Apple developer account.
3. Go to **System Settings → Privacy & Security** and click **Open Anyway**.

It keeps its data in `~/.h3`, apart from an installed T3 Code. New versions appear under Releases; the app does not update itself.

## Known limits

- Built and tested on macOS with Claude. The Windows, Linux and mobile code is T3 Code's and has not been tested here.
- Most pages in [`docs/`](./docs/README.md) are T3 Code's and describe the original app. [`docs/h3-code.md`](./docs/h3-code.md) covers this fork.
- This is a personal project, without support.

## License

The source code is under the [MIT License](./LICENSE), copyright T3 Tools, Inc. The T3 Code name, logos and icons belong to T3 Tools, Inc. and are not covered by it; see [TRADEMARK.md](./TRADEMARK.md). The website uses [Funnel Display](./site/funnel-display-LICENSE.txt) under the SIL Open Font License.
