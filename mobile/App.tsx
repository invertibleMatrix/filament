// First of all: its parts read it as it reads them, so one of them asked for before it would find names not yet there.
import "../src/ui/harness/lib/labels.js";
import { useCallback, useMemo, type ComponentType, type ReactNode } from "react";
import { StatusBar } from "expo-status-bar";
import { Keyboard, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ChatPage } from "./src/chat/ChatPage";
import { ChatLater } from "./src/chat/Later";
import { Bar } from "./src/chats/Bar";
import { ListsProvider, useDesk, useLists, type Acts } from "./src/chats/desk";
import { ownKey } from "./src/chats/types";
import { LookProvider, useLook } from "./src/look/Look";
import { Gone } from "./src/machines/MachineSheet";
import { MineProvider, useMine, type Mine } from "./src/machines/mine";
import { DeepPages } from "./src/move/Deep";
import { PageRow, PagesProvider, usePages } from "./src/move/Pages";
import { Dock } from "./src/parts/Dock";
import { MenuProvider } from "./src/parts/Menu";
import { SheetProvider } from "./src/parts/Sheet";
import { ToastProvider, useToast } from "./src/parts/Toast";
import { touched } from "./src/wire/phone";

/** `Talk`: what stands behind an open chat, where there is something yet: the samples'. */
type Given = { theme?: "dark" | "light"; Talk?: ComponentType<{ children: ReactNode }> };

export default function App({ mine, theme, Talk }: Given & { mine: Mine }) {
  return (
    <GestureHandlerRootView style={styles.whole}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <LookProvider theme={theme}>
            <MineProvider mine={mine}><Phone Talk={Talk} /></MineProvider>
          </LookProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Phone({ Talk }: Given) {
  const { c, dark } = useLook();
  const pages = (
    <PagesProvider onLeaveChat={Keyboard.dismiss}>
      <MenuProvider>
        <SheetProvider>
          <Gone />
          <DeepPages>
            <Pages chat={Talk ? <ChatPage key="chat" /> : <ChatLater key="chat" />} />
          </DeepPages>
        </SheetProvider>
      </MenuProvider>
    </PagesProvider>
  );
  return (
    <View style={[styles.whole, { backgroundColor: c.bg }]} onTouchStartCapture={touched}>
      <StatusBar style={dark ? "light" : "dark"} />
      <ToastProvider>
        <Lists>{Talk ? <Talk>{pages}</Talk> : pages}</Lists>
      </ToastProvider>
    </View>
  );
}

const WHAT: Record<string, string> = { pin: "Pin", archive: "Archive", unread: "Mark as unread", clear: "Clear" };
function Lists({ children }: { children: ReactNode }) {
  const { desk, view } = useMine();
  const say = useToast();
  const acts = useMemo<Acts>(() => {
    const later = (what: string) => say(`“${WHAT[what] ?? what}” comes with a later part`);
    return { pin: () => later("pin"), archive: () => later("archive"), unread: () => later("unread"), clearDone: () => later("clear"), ask: later };
  }, [say]);
  return <ListsProvider desk={desk} view={view} acts={acts}>{children}</ListsProvider>;
}

function Pages({ chat }: { chat: ReactNode }) {
  const { go } = usePages();
  const { desk, view, acts } = useLists();
  const needs = useDesk((desk) => desk.needs);
  const open = useCallback((key: string) => {
    const row = desk.get().chats[key];
    // An agent's work is read in its chat, and so is what a flow asks.
    view.set({ chat: row ? ownKey(row) : key });
    go(2);
  }, [desk, go, view]);
  const pages = useMemo(() => [<View key="inbox" />, <Bar key="chats" onOpen={open} />, chat, <View key="panes" />], [chat, open]);
  return <PageRow pages={pages} dock={<Dock needs={needs} onSearch={() => acts.ask("search", "")} onNew={() => acts.ask("new-chat", "")} />} />;
}

const styles = StyleSheet.create({ whole: { flex: 1 } });
