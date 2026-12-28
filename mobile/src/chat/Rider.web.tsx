import { ScrollView } from "react-native";
import type { RiderProps } from "./Rider";

/** In a browser no keyboard comes up, and what follows one does not hear the page scroll there. It tells of a scroll's
 *  start alone unless it is asked for more; a phone tells every frame. */
export const Rider = ({ offset: _offset, extraContentPadding: _more, freeze: _freeze, onContentInsetChange: _inset, ...props }: RiderProps) => <ScrollView {...props} scrollEventThrottle={16} showsVerticalScrollIndicator={false} />;
