import { makeMutable } from "react-native-reanimated";

/** A finger that opened a menu has done its work: until it is lifted and set down again, no page moves under it. */
export const taken = makeMutable(false);
