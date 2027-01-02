// The camera in the pairing sheet: it reads one code, and hands over what it says.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Arc } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";

const ROUND = 24;
/** The camera starts once the sheet has risen: starting it takes the phone's own thread. */
const RISEN = 320;
/** A code that came to nothing is read again after this long: the phone may have joined the network meanwhile. */
const AGAIN = 4_000;
const QR = { barcodeTypes: ["qr" as const] };

/** `busy`: what is done with the code just read. `hint`: what was wrong with it. */
export function Scan({ onRead, busy, hint }: { onRead: (text: string) => void; busy: string; hint: string }) {
  const c = useColors();
  const [allowed, ask] = useCameraPermissions();
  const [risen, setRisen] = useState(false);
  const last = useRef({ data: "", at: 0 });
  useEffect(() => {
    const timer = setTimeout(() => setRisen(true), RISEN);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => { if (!busy) last.current.at = Date.now(); }, [busy]);
  const asks = risen && allowed?.status === "undetermined";
  useEffect(() => { if (asks) void ask(); }, [asks, ask]);
  const read = ({ data }: { data: string }) => {
    if (busy || (data === last.current.data && Date.now() - last.current.at < AGAIN)) return;
    last.current = { data, at: Date.now() };
    onRead(data);
  };
  return (
    <View style={styles.view}>
      {allowed?.granted && risen ? <CameraView style={StyleSheet.absoluteFill} barcodeScannerSettings={QR} onBarcodeScanned={read} /> : null}
      {allowed && !allowed.granted && allowed.status !== "undetermined" ? (
        <Over>
          <Icon name="camera" size={30} color="#fff" />
          <Words color="#fff" line={21} style={styles.middle}>Filament needs the camera to read the code.</Words>
          <Button small main onPress={() => void (allowed.canAskAgain ? ask() : Linking.openSettings())}>{allowed.canAskAgain ? "Allow the camera" : "Open settings"}</Button>
        </Over>
      ) : busy ? (
        <Over dim>
          <Arc size={34} width={3} color="#fff" />
          <Words weight={600} color="#fff">{busy}</Words>
        </Over>
      ) : (
        <View pointerEvents="none" style={styles.finder}>
          {(["0deg", "90deg", "180deg", "270deg"] as const).map((rotate) => <View key={rotate} style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}><View style={styles.corner} /></View>)}
        </View>
      )}
      {hint && !busy ? <View pointerEvents="none" accessibilityLiveRegion="polite" style={styles.hint}><Words size={14} line={19} weight={600} color="#fff" style={styles.middle}>{hint}</Words></View> : null}
      {/* The phone draws the camera on a surface of its own, which no rounded corner cuts: they are painted over it. */}
      <View pointerEvents="none" style={[styles.corners, { borderColor: c.sheet }]} />
    </View>
  );
}

const Over = ({ dim, children }: { dim?: boolean; children: ReactNode }) => <View style={[styles.over, dim ? styles.dim : null]}>{children}</View>;

const EDGE = 12;
const styles = StyleSheet.create({
  view: { width: "100%", aspectRatio: 1, borderRadius: ROUND, overflow: "hidden", backgroundColor: "#14161b" },
  corners: { position: "absolute", top: -EDGE, left: -EDGE, right: -EDGE, bottom: -EDGE, borderWidth: EDGE, borderRadius: ROUND + EDGE },
  finder: { position: "absolute", left: "20%", top: "20%", width: "60%", height: "60%" },
  corner: { width: 34, height: 34, borderColor: "#fff", borderTopWidth: 3.5, borderLeftWidth: 3.5, borderTopLeftRadius: 12 },
  over: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 14, paddingHorizontal: 40 },
  dim: { backgroundColor: "rgba(0,0,0,0.55)" },
  middle: { textAlign: "center" },
  hint: { position: "absolute", left: 14, right: 14, bottom: 14, paddingVertical: 9, paddingHorizontal: 14, borderRadius: 16, backgroundColor: "rgba(0,0,0,0.72)" },
});
