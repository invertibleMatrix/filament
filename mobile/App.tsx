// First of all: its parts read it as it reads them, so one of them asked for before it would find names not yet there.
import "../src/ui/harness/lib/labels.js";
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import { StatusBar } from "expo-status-bar";
import { Appearance, Keyboard, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { hands } from "./modules/filament-transport";
import { Asking, Lists } from "./src/acts/doing";
import { ChatPage } from "./src/chat/ChatPage";
import { ChatSetup } from "./src/chat/Setup";
import { ViewerProvider } from "./src/chat/Viewer";
import { Bar } from "./src/chats/Bar";
import { useLists } from "./src/chats/desk";
import { ownKey } from "./src/chats/types";
import { Inbox } from "./src/inbox/Inbox";
import { LookProvider, useLook } from "./src/look/Look";
import { Gone } from "./src/machines/MachineSheet";
import { MineProvider, useMine, type Mine } from "./src/machines/mine";
import { DeepPages } from "./src/move/Deep";
import { PageRow, PagesProvider, usePages } from "./src/move/Pages";
import { Panes } from "./src/panes/Panes";
import { Dock } from "./src/parts/Dock";
import { MenuProvider } from "./src/parts/Menu";
import { SheetProvider } from "./src/parts/Sheet";
import { ToastProvider } from "./src/parts/Toast";
import { useStore } from "./src/store/store";
import { touched } from "./src/wire/phone";

export default function App({ mine, theme }: { mine: Mine; theme?: "dark" | "light" }) {
  return (
    <GestureHandlerRootView style={styles.whole}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <MineProvider mine={mine}><Looks theme={theme}><Phone /></Looks></MineProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** As the person set it on this phone, unless `theme` says which. */
function Looks({ theme, children }: { theme?: "dark" | "light"; children: ReactNode }) {
  const set = useStore(useMine().prefs, (prefs) => prefs.theme);
  const own = theme ?? (set || undefined);
  // The phone's own parts in the app look so too: its dialogs, its keyboard.
  useEffect(() => Appearance.setColorScheme?.(own ?? "unspecified"), [own]);
  return <LookProvider theme={own}>{children}</LookProvider>;
}

function Phone() {
  const { c, dark } = useLook();
  useEffect(() => void hands?.bars(dark), [dark]);
  const pages = (
    <PagesProvider onLeaveChat={Keyboard.dismiss}>
      <MenuProvider>
        <ViewerProvider>
          <SheetProvider>
            <Gone />
            <DeepPages>
              <Asking />
              <Pages />
            </DeepPages>
          </SheetProvider>
        </ViewerProvider>
      </MenuProvider>
    </PagesProvider>
  );
  return (
    <View style={[styles.whole, { backgroundColor: c.bg }]} onTouchStartCapture={touched}>
      <StatusBar style={dark ? "light" : "dark"} />
      <ToastProvider>
        <Lists><ChatSetup>{pages}</ChatSetup></Lists>
      </ToastProvider>
    </View>
  );
}

function Pages() {
  const { go } = usePages();
  const { desk, view, acts } = useLists();
  const needs = useStore(useMine().inbox, (now) => now.needs);
  const open = useCallback((key: string) => {
    const row = desk.get().chats[key];
    if (row?.agent) return acts.agent(row, row.agent);
    // What a flow asks is read in its chat.
    view.set({ chat: row ? ownKey(row) : key });
    go(2);
  }, [acts, desk, go, view]);
  const pages = useMemo(() => [<Inbox key="inbox" onOpen={open} />, <Bar key="chats" onOpen={open} />, <ChatPage key="chat" />, <Panes key="panes" />], [open]);
  return <PageRow pages={pages} dock={<Dock needs={needs} onSearch={() => acts.ask("search", "")} onNew={() => acts.ask("new-chat", "")} />} />;
}

const styles = StyleSheet.create({ whole: { flex: 1 } });
