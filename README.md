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

## Superpowers

T3 Code runs the agents. These are the things H3 Code adds on top.

| Superpower                                                        | What it does for you                                             |
| ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Proof before done](#proof-before-done)                           | Runs your tests when an agent says it's finished                 |
| [A clean stop before your limit](#a-clean-stop-before-your-limit) | Pauses with files whole, and continues after the reset           |
| [Clash warning](#clash-warning)                                   | Tells you when two sessions change the same file                 |
| [Model advice](#model-advice)                                     | Says which Claude model suits each request, without using tokens |
| [Orchestrator](#orchestrator)                                     | One chat that sees and plans all your sessions                   |
| [Decision memory](#decision-memory)                               | Remembers the choices you approve                                |
| [Usage breakdown](#usage-breakdown)                               | Shows usage by session, project and account                      |
| [Add-ons per project](#add-ons-per-project)                       | Switches plugins and skills on for one project only              |
| [Six themes](#six-themes)                                         | Three dark, three light                                          |
| [No tracking](#no-tracking)                                       | The original's usage events and error reports are removed        |

![Examples of the four notices: tests failed, paused before the usage limit, two sessions changed the same file, and a lighter model suits the request.](./docs/h3-images/four-notices.png)

_The four notices, as drawn on the website. The screenshots above and below are from the app._

### Proof before done

Mark any project action, such as your tests or type check, with **Check the agent's work with this when it finishes**. It then runs after every finished turn that changed files. The sidebar shows a green or red shield for each session, and **Ask agent to fix** sends the failure back with its output. A check is stopped after 10 minutes, and at most two sessions are checked at once.

### A clean stop before your limit

You get a warning at 85% of a usage limit. At 95% of the 5-hour limit, or 99% of a longer one, the agent is asked to finish its current step and list what is left. The session pauses and continues by itself after the reset. You can also continue at once, or cancel. The switch is **Settings → Usage limits → Stop cleanly before a limit**.

### Clash warning

When two sessions change the same file while both are working, both show a warning that names the file and links to the other session. Changes made one after the other don't count.

### Model advice

A line above the composer controls says whether the selected Claude model suits your request, or which one suits it better: Haiku for small questions, Sonnet or Opus for normal work, Opus for hard problems. Simple word rules on your Mac decide this, so it is a hint and can be wrong. Your model never changes unless you click.

### Orchestrator

One chat above all projects. It gets the live status of your sessions with every message, points out what needs you, and plans work across projects. It has no file or shell access, and you approve each time it starts, messages or stops a session.

There is one for **Work** and one for **Personal**. You choose the side of each Claude account under **Memory**, and an orchestrator only sees sessions of its own side. If one account runs out, H3 Code waits; it never moves work to the other.

### Decision memory

Agents can suggest a decision worth keeping, with the reason for it. It lands in your inbox, and only what you approve is saved, as plain text files on your Mac. Later sessions on the same side can look it up.

### Usage breakdown

The Usage page can group by session, project or account, as well as by model and time.

### Add-ons per project

**Settings → Tools** lists the plugins and skills of each Claude account and switches them per project, without changing your account folders. It also offers three add-ons by other authors: [Ponytail](https://github.com/DietrichGebert/ponytail), [Caveman](https://github.com/JuliusBrussee/caveman) and [Superpowers](https://github.com/obra/superpowers). Each is pinned to one version and off until you turn it on.

### Six themes

| ![H3 Code in the Petrol theme](./site/img/petrol.webp) | ![H3 Code in the Pitch Black theme](./site/img/pitch-black.webp) |
| :---: | :---: |
| **Petrol** | **Pitch Black** |
| ![H3 Code in the Ink theme](./site/img/ink.webp) | ![H3 Code in the Porcelain theme](./site/img/porcelain.webp) |
| **Ink** | **Porcelain** |
| ![H3 Code in the Lemon Paper theme](./site/img/lemon-paper.webp) | ![H3 Code in the Coral Paper theme](./site/img/coral-paper.webp) |
| **Lemon Paper** | **Coral Paper** |

Click a picture to see it full size.

### No tracking

Usage events, automatic error reports, trace uploads, T3 Connect and automatic updates are removed or switched off. H3 Code itself only looks up the newest versions of your agents and a public list of models. Agents such as Claude Code have telemetry of their own, which H3 Code doesn't change.

### Small things

Drop a folder on the app icon to open it as a project. The sidebar groups sessions by project and shows which account each one uses.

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
