// The folders of a machine, one level at a time, to choose one of.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { Item, Note, Well, Wrong } from "../parts/Group";
import { SheetScroll } from "../parts/Sheet";
import type { Folders } from "./acts";

/** `onLeave`: back from the top of them. */
export function FolderList({ machine, choose, onChoose, onLeave }: { machine: string; choose: string; onChoose: (path: string) => void; onLeave: () => void }) {
  const c = useColors();
  const { acts } = useMine();
  const [path, setPath] = useState("");
  /** The last one listed stays as it was where the next cannot be read. */
  const [at, setAt] = useState<{ path: string; is: Folders } | null>(null);
  const [wrong, setWrong] = useState("");
  useEffect(() => {
    let left = false;
    setWrong("");
    acts.folders(machine, path).then((is) => { if (!left) setAt({ path, is }); }, (why: Error) => { if (!left) setWrong(why.message); });
    return () => { left = true; };
  }, [acts, machine, path]);
  return (
    <>
      <SheetScroll>
        {at?.path ? <Note>{at.path}</Note> : null}
        {wrong ? <Wrong words={wrong} /> : null}
        <View style={styles.gap} />
        <Well>
          <Item lead={<Icon name="chevronLeft" size={18} color={c.l2} />} title={at?.path ? "Up" : "The projects"} onPress={() => (at?.path ? setPath(at.is.parent ?? "") : onLeave())} />
          {at?.is.dirs.map((dir) => <Item key={dir.path} lead={<Icon name="folder" size={18} color={c.l2} />} title={dir.name} goes onPress={() => setPath(dir.path)} />)}
        </Well>
        {at && !at.is.dirs.length ? <Note>No subfolders here.</Note> : null}
      </SheetScroll>
      <View style={styles.foot}><Button main grow disabled={!at?.path} onPress={() => onChoose(at!.path)}>{choose}</Button></View>
    </>
  );
}

const styles = StyleSheet.create({
  gap: { height: 8 },
  foot: { flexDirection: "row", paddingHorizontal: 14, paddingTop: 10, paddingBottom: 18 },
});
