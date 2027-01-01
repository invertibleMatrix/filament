// What the phone draws in a chat's page, with all that stands around it in the app.
import type { ReactNode } from "react";
import { render } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HereProvider, type Here } from "../../src/chat/here";
import { TalkProvider, type Talk, type TalkActs } from "../../src/chat/talk";
import { ViewerProvider } from "../../src/chat/Viewer";
import { ListsProvider } from "../../src/chats/desk";
import { bookOf, picksOf, setupOf } from "../../src/composer/setup";
import { LookProvider } from "../../src/look/Look";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { PagesProvider } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import models from "../../src/sample/models.json";
import { createStore, type Reads } from "../../src/store/store";
import { fakeActs, given } from "../chats/given";
import { KEY } from "./there";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const book = bookOf(models.answer, { agents: models.accounts }, { upstreams: models.upstreams }, { shipped: [], saved: [] });
/** What its composer stands on: a machine's models, and no setting read yet. */
const talk = createStore<Talk>({ setup: setupOf({ model: "claude-opus-5-6" }, undefined, book, 0), picks: picksOf(book), book, why: "" });

export async function draw(body: ReactNode, mine: Mine, here: Pick<Here, "chat"> & Partial<Here>) {
  const { desk, view } = given();
  const acts = fakeActs();
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <ListsProvider desk={desk} view={view} acts={acts}><PagesProvider><MenuProvider><ViewerProvider><SheetProvider>
        <TalkProvider place={{ machine: "pc", chain: "c" }} chat={here.chat} talk={talk} state={createStore({}) as unknown as Reads<never>} facts={createStore({}) as unknown as Reads<never>} acts={{} as TalkActs}><HereProvider value={{ key: KEY, on: "Main PC", viewOnly: false, go: jest.fn(), copy: jest.fn(), fork: jest.fn(), back: jest.fn(), write: jest.fn(), ...here }}>{body}</HereProvider></TalkProvider>
      </SheetProvider></ViewerProvider></MenuProvider></PagesProvider></ListsProvider>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  return acts;
}
