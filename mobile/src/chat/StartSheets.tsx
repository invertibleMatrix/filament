// Where a new chat is to start: its project, its computer, and whether it works in the project's own folder.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { makeWords, nameFromMessage, OUTSIDE_WORDS } from "../../../src/ui/harness/lib/works-in-words.js";
import { FolderList } from "../acts/Folders";
import { useDesk } from "../chats/desk";
import { Tile } from "../look/Mark";
import { useMine } from "../machines/mine";
import { pickTap } from "../parts/feel";
import { Field, Item, Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useStore } from "../store/store";
import { DRAFT, type Folder, type Start } from "./fresh";

const useStart = () => {
  const { fresh } = useMine();
  const { close } = useSheet();
  const start = useStore(fresh.now, (now) => now);
  return { fresh, start, pick: (what: Partial<Start>) => () => { pickTap(); fresh.choose(what); close("seen"); } };
};
const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export function ProjectsSheet() {
  const { acts } = useMine();
  const { start: { machine, project }, pick } = useStart();
  const [words, setWords] = useState("");
  const [folders, setFolders] = useState(false);
  const all = acts.projectsOn(machine);
  const q = words.trim().toLowerCase();
  const found = all.filter(({ name, cwd }) => !q || name.toLowerCase().includes(q) || cwd.toLowerCase().includes(q));
  const one = ({ name, cwd }: Folder) => <Item key={cwd} lead={<Tile icon="folder" tone="blue" size={30} />} title={name} sub={cwd} picked={cwd === project?.cwd} onPress={pick({ project: { name, cwd } })} />;
  if (folders) return (
    <Sheet tall title="A folder of its own">
      <FolderList machine={machine} choose="Start it here" onChoose={(cwd) => pick({ project: { name: nameOf(cwd), cwd } })()} onLeave={() => setFolders(false)} />
    </Sheet>
  );
  return (
    <Sheet tall title="Start it in">
      <Field value={words} onChange={setWords} placeholder="Find a project" />
      <SheetScroll>
        {q ? null : (
          <>
            <Well>
              <Item lead={<Tile icon="layers" size={30} />} title="No Project" sub="In Everything, a folder of Filament's own" picked={!project} onPress={pick({ project: null, own: false })} />
              <Item lead={<Tile icon="folderOpen" tone="teal" size={30} />} title="Another folder…" goes onPress={() => setFolders(true)} />
            </Well>
            <View style={styles.gap} />
          </>
        )}
        {project && !q && !all.some(({ cwd }) => cwd === project.cwd) ? <><Well>{one(project)}</Well><View style={styles.gap} /></> : null}
        {found.length ? <Well>{found.map(one)}</Well> : <Note>{q ? `No project matches “${words.trim()}”.` : "No projects here yet."}</Note>}
      </SheetScroll>
    </Sheet>
  );
}

export function MachinesSheet() {
  const { acts, fresh } = useMine();
  const { start: { machine, project }, pick } = useStart();
  const open = fresh.open();
  const machines = useDesk((desk) => desk.machines) ?? [];
  /** The project goes along where that one has it too. */
  const to = (id: string) => pick(id === machine ? {} : { machine: id, project: acts.projectsOn(id).find(({ name }) => name === project?.name) ?? null, own: false });
  return (
    <Sheet title="Start it on">
      <SheetScroll>
        <Well>
          {machines.map(({ id, name, icon, tone, away }) => (
            <Item key={id} lead={<Tile icon={icon} tone={tone} size={30} />} title={name} sub={!open.includes(id) ? "Lets this phone look, not write" : away ? "Does not answer now" : undefined} picked={id === machine} onPress={open.includes(id) ? to(id) : undefined} />
          ))}
        </Well>
      </SheetScroll>
    </Sheet>
  );
}

export function WorksInSheet() {
  const { acts, box } = useMine();
  const { start: { machine, project, own }, pick } = useStart();
  const [plan, setPlan] = useState<any>();
  const name = nameFromMessage(box.draft(DRAFT));
  useEffect(() => {
    let left = false;
    if (project) acts.planPlace(machine, project.cwd, name).then((said) => { if (!left) setPlan(said); }, (why: Error) => { if (!left) setPlan({ ok: false, error: why.message }); });
    return () => { left = true; };
  }, [acts, machine, name, project]);
  if (!project) return <Sheet title="Where it works"><SheetScroll><Note>{OUTSIDE_WORDS}</Note><View style={styles.gap} /></SheetScroll></Sheet>;
  // A name made from the message gives way to a free one where it is taken.
  const { say } = plan?.ok ? makeWords(plan, project.cwd) : { say: "" };
  return (
    <Sheet title="Where it works" sub={project.name}>
      <SheetScroll>
        <Well>
          <Item lead={<Tile icon="folder" tone="blue" size={30} />} title="In the project's folder" sub={project.cwd} picked={!own} onPress={pick({ own: false })} />
          <Item lead={<Tile icon="gitFork" tone="green" size={30} />} title="In a worktree of its own" sub="What it changes stays apart until you merge it" picked={own} onPress={plan && !plan.ok ? undefined : pick({ own: true })} />
        </Well>
        {say ? <Note>{say}</Note> : null}
        {plan && !plan.ok ? <Wrong words={String(plan.error || "git could not tell")} /> : null}
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({ gap: { height: 12 } });
