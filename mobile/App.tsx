// First of all: its parts read it as it reads them, so one of them asked for before it would find names not yet there.
import "../src/ui/harness/lib/labels.js";
import { useCallback, useMemo } from "react";
import { StatusBar } from "expo-status-bar";
import { Keyboard, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ChatPage } from "./src/chat/ChatPage";
import { Bar } from "./src/chats/Bar";
import { useDesk, useLists } from "./src/chats/desk";
import { LookProvider, useLook } from "./src/look/Look";
import { Gone } from "./src/machines/MachineSheet";
import { MineProvider, type Mine } from "./src/machines/mine";
import { DeepPages } from "./src/move/Deep";
import { PageRow, PagesProvider, usePages } from "./src/move/Pages";
import { Dock } from "./src/parts/Dock";
import { MenuProvider } from "./src/parts/Menu";
import { SheetProvider } from "./src/parts/Sheet";
import { ToastProvider } from "./src/parts/Toast";
import { SampleTalk } from "./src/sample/Open";
import { Sample } from "./src/sample/Sample";
import { touched } from "./src/wire/phone";

export default function App({ mine, theme }: { mine: Mine; theme?: "dark" | "light" }) {
  return (
    <GestureHandlerRootView style={styles.whole}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <LookProvider theme={theme}>
            <MineProvider mine={mine}><Phone /></MineProvider>
          </LookProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Phone() {
  const { c, dark } = useLook();
  return (
    <View style={[styles.whole, { backgroundColor: c.bg }]} onTouchStartCapture={touched}>
      <StatusBar style={dark ? "light" : "dark"} />
      <ToastProvider>
        <Sample>
          <SampleTalk>
            <PagesProvider onLeaveChat={Keyboard.dismiss}>
              <MenuProvider>
                <SheetProvider>
                  <Gone />
                  <DeepPages>
                    <Pages />
                  </DeepPages>
                </SheetProvider>
              </MenuProvider>
            </PagesProvider>
          </SampleTalk>
        </Sample>
      </ToastProvider>
    </View>
  );
}

function Pages() {
  const { go } = usePages();
  const { view, acts } = useLists();
  const needs = useDesk((desk) => desk.now.filter((row) => row.group === "needs").length);
  const open = useCallback((chat: string) => {
    view.set({ chat });
    go(2);
  }, [go, view]);
  const pages = useMemo(() => [<View key="inbox" />, <Bar key="chats" onOpen={open} />, <ChatPage key="chat" />, <View key="panes" />], [open]);
  return <PageRow pages={pages} dock={<Dock needs={needs} onSearch={() => acts.ask("search", "")} onNew={() => acts.ask("new-chat", "")} />} />;
}

const styles = StyleSheet.create({ whole: { flex: 1 } });
