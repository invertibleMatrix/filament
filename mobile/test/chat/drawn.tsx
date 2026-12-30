// What the phone draws in a chat's page, with all that stands around it in the app.
import type { ReactNode } from "react";
import { render } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HereProvider, type Here } from "../../src/chat/here";
import { ListsProvider } from "../../src/chats/desk";
import { LookProvider } from "../../src/look/Look";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { PagesProvider } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import { fakeActs, given } from "../chats/given";
import { KEY } from "./there";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };

export async function draw(body: ReactNode, mine: Mine, here: Pick<Here, "chat"> & Partial<Here>) {
  const { desk, view } = given();
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <ListsProvider desk={desk} view={view} acts={fakeActs()}><PagesProvider><MenuProvider><SheetProvider>
        <HereProvider value={{ key: KEY, on: "Main PC", viewOnly: false, go: jest.fn(), copy: jest.fn(), fork: jest.fn(), write: jest.fn(), ...here }}>{body}</HereProvider>
      </SheetProvider></MenuProvider></PagesProvider></ListsProvider>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
}
