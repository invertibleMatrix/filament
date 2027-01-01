// Where a press on a link in something read in a pane leads: an artifact of that machine, a page of the web, or a chat.
import { useCallback } from "react";
import { Linking } from "react-native";
import { chatKey } from "../../../src/ui/rules/family.js";
import { useLists } from "../chats/desk";
import type { Place } from "../words/places";
import { linkTo } from "./artifact/frame";

export function useGoes(machine: string) {
  const { acts } = useLists();
  return useCallback((to: Place) => {
    const web = "web" in to ? linkTo(to.web) : null;
    if (web && "artifact" in web) acts.artifact(machine, web.artifact);
    else if ("web" in to) void Linking.openURL(to.web).catch(() => {});
    else acts.ask("chat", chatKey(machine, to.chat));
  }, [acts, machine]);
}
