import { ScrollView } from "react-native";
import type { RiderProps } from "./Rider";

/** In a browser no keyboard comes up, and what follows one does not hear the page scroll there. */
export const Rider = ({ offset: _offset, extraContentPadding: _more, freeze: _freeze, ...props }: RiderProps) => <ScrollView {...props} showsVerticalScrollIndicator={false} />;
