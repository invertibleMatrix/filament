import { StatusBar } from "expo-status-bar";
import { StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { LookProvider, useLook } from "./src/look/Look";

export default function App() {
  return (
    <GestureHandlerRootView style={styles.whole}>
      <SafeAreaProvider>
        <LookProvider>
          <Phone />
        </LookProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Phone() {
  const { c, dark } = useLook();
  return (
    <View style={[styles.whole, { backgroundColor: c.bg }]}>
      <StatusBar style={dark ? "light" : "dark"} />
    </View>
  );
}

const styles = StyleSheet.create({ whole: { flex: 1 } });
