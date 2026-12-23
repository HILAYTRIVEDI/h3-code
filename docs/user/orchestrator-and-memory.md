# Orchestrator and memory

Both sit at the top of the sidebar and cover every project. Open **Memory** first and link each
Claude account to **Work** or **Personal**. An account that is **Off** gets no notes and has no
orchestrator.

## Orchestrator

Select **Work** or **Personal** next to **Orchestrator**. Each side has its own chat, which:

- sees the sessions of its own side's accounts only, and the names of all projects;
- gets the live status of every session on its side with each message you send: running, waiting for
  you, paused, failed checks and recently finished;
- plans first, and asks you to approve each session it starts, messages or stops;
- has no file, shell or web tools of its own. The work happens in the sessions it starts;
- starts sessions that ask before they act, unless the approval you give says otherwise.

These limits stay in place whatever permission mode the chat shows. If you switch the chat to an
account of the other side, it stops working until you switch back.

## Memory

Notes hold what you decided and why. Agents read only **Kept** notes of their own side. When you make
a lasting decision in a session, the agent can suggest it, and it waits in the **Inbox** until you
keep, edit or drop it. Notes that look like they hold a password or key are refused.

Notes are text files in `<h3-home>/brain/work` and `<h3-home>/brain/personal`. You can edit, add or
back them up yourself. The folder a file is in decides its side.

The split covers these notes and the orchestrator. A normal session can still read another session of
this app when you ask it to, whichever account that one ran on.
