import {
  BRAIN_TEXT_MAX,
  BRAIN_TITLE_MAX,
  type BrainNote,
  type BrainSaveInput,
  type BrainSpace,
  type EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { PlusIcon, SearchIcon } from "lucide-react";
import { useId, useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { filterNotes } from "./memoryNotes";
import { useBrain, useClaudeAccounts, useReportFailure } from "./useBrain";

const PAGE_SIZE = 50;

export function MemoryPage() {
  const gt = useGT();
  const { environmentId, state, failed } = useBrain();
  const [status, setStatus] = useState<BrainNote["status"]>("suggested");
  const [space, setSpace] = useState<BrainSpace | "all">("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [adding, setAdding] = useState(false);
  const notes = state?.notes ?? [];
  const waiting = notes.filter((note) => note.status === "suggested").length;
  const shown = filterNotes(notes, { status, space, query });

  return (
    <AppRouteModal label={gt`Memory`}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-12 shrink-0 items-center gap-3 border-b ps-5 pe-2">
          <h1 className="text-sm font-medium">
            <T>Memory</T>
          </h1>
          <ToggleGroup
            aria-label={gt`Notes to show`}
            variant="segmented"
            value={[status]}
            onValueChange={(next) => {
              const value = next[0];
              if (value !== "suggested" && value !== "kept") return;
              setStatus(value);
              setLimit(PAGE_SIZE);
            }}
          >
            <Toggle value="suggested">{gt`Inbox (${{ count: waiting }})`}</Toggle>
            <Toggle value="kept">{gt`Kept (${{ count: notes.length - waiting }})`}</Toggle>
          </ToggleGroup>
          <ToggleGroup
            aria-label={gt`Side`}
            variant="segmented"
            className="ms-auto"
            value={[space]}
            onValueChange={(next) => {
              const value = next[0];
              if (value === "all" || value === "work" || value === "personal") setSpace(value);
            }}
          >
            <Toggle value="all">
              <T context="notes of both sides">All</T>
            </Toggle>
            <Toggle value="work">
              <T>Work</T>
            </Toggle>
            <Toggle value="personal">
              <T>Personal</T>
            </Toggle>
          </ToggleGroup>
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden />
            <T>Add note</T>
          </Button>
          <AppRouteModalClose />
        </header>
        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer>
            {environmentId === null || state === null ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                {failed ? (
                  <T>Could not read the memory.</T>
                ) : (
                  <>
                    <Spinner size="sm" tone="muted" />
                    <T>Reading the memory…</T>
                  </>
                )}
              </p>
            ) : (
              <div className="flex flex-col gap-5">
                <Accounts environmentId={environmentId} accounts={state.accounts} />
                <label className="flex items-center gap-2">
                  <SearchIcon aria-hidden className="size-4 text-muted-foreground" />
                  <Input
                    value={query}
                    placeholder={gt`Search notes`}
                    aria-label={gt`Search notes`}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                {adding ? (
                  <NoteForm
                    environmentId={environmentId}
                    initial={{
                      space: space === "all" ? "work" : space,
                      title: "",
                      decision: "",
                    }}
                    onClose={() => setAdding(false)}
                  />
                ) : null}
                {shown.length === 0 ? (
                  <p className="py-10 text-center text-sm text-muted-foreground">
                    {query !== "" ? (
                      <T>No note matches.</T>
                    ) : status === "suggested" ? (
                      <T>
                        Nothing to review. When you make a decision in a session, the agent can
                        suggest it here.
                      </T>
                    ) : (
                      <T>No notes kept yet.</T>
                    )}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {shown.slice(0, limit).map((note) => (
                      <NoteCard key={note.id} environmentId={environmentId} note={note} />
                    ))}
                  </ul>
                )}
                {shown.length > limit ? (
                  <Button variant="outline" onClick={() => setLimit(limit + PAGE_SIZE)}>
                    <T>Show more</T>
                  </Button>
                ) : null}
                <p className="text-xs break-all text-muted-foreground">
                  {gt`Notes are text files in ${{ folder: state.folder }}`}
                </p>
              </div>
            )}
          </WorkspacePageContainer>
        </ScrollArea>
      </div>
    </AppRouteModal>
  );
}

function Accounts({
  environmentId,
  accounts,
}: {
  readonly environmentId: EnvironmentId;
  readonly accounts: Readonly<Record<string, BrainSpace>>;
}) {
  const gt = useGT();
  const claude = useClaudeAccounts(environmentId);
  const setAccount = useAtomCommand(serverEnvironment.brainSetAccount, { reportFailure: false });
  const report = useReportFailure();
  return (
    <section className="flex flex-col gap-3 rounded-xl border p-4">
      <div>
        <h2 className="text-sm font-medium">
          <T>Accounts</T>
        </h2>
        <p className="text-xs text-muted-foreground">
          <T>Each account only gets the notes of its own side. An account that is off gets none.</T>
        </p>
      </div>
      {claude.map((account) => (
        <div key={account.instanceId} className="flex items-center justify-between gap-3 text-sm">
          <span className="truncate">{account.displayName}</span>
          <ToggleGroup
            aria-label={gt`Side of ${{ account: account.displayName }}`}
            variant="segmented"
            value={[accounts[account.instanceId] ?? "off"]}
            onValueChange={(next) => {
              const value = next[0];
              if (value !== "work" && value !== "personal" && value !== "off") return;
              void setAccount({
                environmentId,
                input: { instanceId: account.instanceId, space: value === "off" ? null : value },
              }).then((result) => report(result, gt`Could not link the account`));
            }}
          >
            <Toggle value="off">
              <T context="an account that uses no memory">Off</T>
            </Toggle>
            <Toggle value="work">
              <T>Work</T>
            </Toggle>
            <Toggle value="personal">
              <T>Personal</T>
            </Toggle>
          </ToggleGroup>
        </div>
      ))}
    </section>
  );
}

function NoteCard({
  environmentId,
  note,
}: {
  readonly environmentId: EnvironmentId;
  readonly note: BrainNote;
}) {
  const gt = useGT();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = useAtomCommand(serverEnvironment.brainSave, { reportFailure: false });
  const remove = useAtomCommand(serverEnvironment.brainDelete, { reportFailure: false });
  const report = useReportFailure();
  if (editing) {
    return (
      <li>
        <NoteForm environmentId={environmentId} initial={note} onClose={() => setEditing(false)} />
      </li>
    );
  }
  const drop = () => {
    setBusy(true);
    void remove({ environmentId, input: { ids: [note.id] } }).then((result) => {
      setBusy(false);
      report(result, gt`Could not delete the note`);
    });
  };
  return (
    <li className="flex flex-col gap-2 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-medium">{note.title}</h3>
        {note.project ? <Badge variant="outline">{note.project}</Badge> : null}
        <Badge variant="outline">{note.space === "work" ? gt`Work` : gt`Personal`}</Badge>
      </div>
      <p className="text-sm whitespace-pre-wrap">{note.decision}</p>
      {note.why ? (
        <p className="text-sm whitespace-pre-wrap text-muted-foreground">
          {gt`Why: ${{ why: note.why }}`}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {gt`From: ${{ source: note.source }}`}
        </span>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => setEditing(true)}>
          <T>Edit</T>
        </Button>
        {note.status === "suggested" ? (
          <>
            <Button size="xs" variant="ghost" disabled={busy} onClick={drop}>
              <T context="discard a suggested note">Drop</T>
            </Button>
            <Button
              size="xs"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void save({ environmentId, input: toInput(note) }).then((result) => {
                  setBusy(false);
                  report(result, gt`Could not keep the note`);
                });
              }}
            >
              <T context="accept a suggested note">Keep</T>
            </Button>
          </>
        ) : confirming ? (
          <Button size="xs" variant="destructive" disabled={busy} onClick={drop}>
            <T>Delete for good</T>
          </Button>
        ) : (
          <Button size="xs" variant="ghost" onClick={() => setConfirming(true)}>
            <T>Delete</T>
          </Button>
        )}
      </div>
    </li>
  );
}

const toInput = ({ id, space, title, decision, why, project }: BrainNote): BrainSaveInput => ({
  id,
  space,
  title,
  decision,
  ...(why === undefined ? {} : { why }),
  ...(project === undefined ? {} : { project }),
});

function NoteForm({
  environmentId,
  initial,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly initial: BrainSaveInput;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const formId = useId();
  const [space, setSpace] = useState(initial.space);
  const [title, setTitle] = useState(initial.title);
  const [decision, setDecision] = useState(initial.decision);
  const [why, setWhy] = useState(initial.why ?? "");
  const [project, setProject] = useState(initial.project ?? "");
  const [busy, setBusy] = useState(false);
  const save = useAtomCommand(serverEnvironment.brainSave, { reportFailure: false });
  const report = useReportFailure();
  return (
    <form
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void save({
          environmentId,
          input: {
            ...(initial.id === undefined ? {} : { id: initial.id }),
            space,
            title: title.trim(),
            decision: decision.trim(),
            ...(why.trim() === "" ? {} : { why: why.trim() }),
            ...(project.trim() === "" ? {} : { project: project.trim() }),
          },
        }).then((result) => {
          setBusy(false);
          if (report(result, gt`Could not save the note`)) onClose();
        });
      }}
    >
      <label className="flex flex-col gap-1 text-xs" htmlFor={`${formId}-title`}>
        <T context="label of a note's title">Title</T>
        <Input
          id={`${formId}-title`}
          value={title}
          maxLength={BRAIN_TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs" htmlFor={`${formId}-decision`}>
        <T>What you decided</T>
        <Textarea
          id={`${formId}-decision`}
          value={decision}
          maxLength={BRAIN_TEXT_MAX}
          onChange={(event) => setDecision(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs" htmlFor={`${formId}-why`}>
        <T>Why (optional)</T>
        <Textarea
          id={`${formId}-why`}
          value={why}
          maxLength={BRAIN_TEXT_MAX}
          onChange={(event) => setWhy(event.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs" htmlFor={`${formId}-project`}>
        <T>Project (leave empty if it applies everywhere)</T>
        <Input
          id={`${formId}-project`}
          value={project}
          maxLength={200}
          onChange={(event) => setProject(event.target.value)}
        />
      </label>
      <div className="flex items-center justify-between gap-3">
        <ToggleGroup
          aria-label={gt`Side`}
          variant="segmented"
          value={[space]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "work" || value === "personal") setSpace(value);
          }}
        >
          <Toggle value="work">
            <T>Work</T>
          </Toggle>
          <Toggle value="personal">
            <T>Personal</T>
          </Toggle>
        </ToggleGroup>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            type="submit"
            size="sm"
            disabled={busy || title.trim() === "" || decision.trim() === ""}
          >
            <T>Save</T>
          </Button>
        </div>
      </div>
    </form>
  );
}
