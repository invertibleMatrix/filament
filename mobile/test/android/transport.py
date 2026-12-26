"""Run the installed library test APK against a fresh loopback host."""

import json
import re
import select
import socket
import subprocess
from pathlib import Path

from emulator import PORT, adb, shell

RUNNER = "com.filamentdev.transport.test/com.filamentdev.transport.TransportChecks"


def check_target():
    with socket.create_connection(("127.0.0.1", PORT), timeout=3):
        pass
    if (
        shell("getprop", "ro.boot.qemu.avd_name") != "FilamentDev37"
        or shell("getprop", "ro.product.cpu.abi") != "arm64-v8a"
        or shell("getprop", "sys.boot_completed") != "1"
    ):
        raise SystemExit("Expected the running FilamentDev37 ARM64 emulator")
    if not any(
        line.startswith("instrumentation:" + RUNNER + " ")
        for line in shell("pm", "list", "instrumentation").splitlines()
    ):
        raise SystemExit("Install the Filament transport library test APK first")


def exercise(info):
    match = re.fullmatch(r"https://127\.0\.0\.1:([0-9]{1,5})", info["origin"])
    if not match or not 1 <= int(match[1]) <= 65535:
        raise SystemExit("Expected the local test fixture")
    port = "tcp:" + match[1]
    adb("reverse", "--no-rebind", port, port)
    try:
        args = [part for key in ("origin", "fingerprint", "spki") for part in ("-e", key, info[key])]
        result = shell("am", "instrument", "-w", "-r", *args, RUNNER, timeout=120)
        if "FILAMENT_TRANSPORT_OK" not in result or "INSTRUMENTATION_CODE: -1" not in result:
            failure = re.search(r"FILAMENT_TRANSPORT_FAILED [a-zA-Z -]+", result)
            raise SystemExit(failure[0] if failure else "Transport instrumentation failed")
    finally:
        adb("reverse", "--remove", port)


def main():
    check_target()
    host = Path(__file__).resolve().parents[1] / "host/transport.mjs"
    with subprocess.Popen(["node", host], stdout=subprocess.PIPE, text=True) as fixture:
        try:
            if not select.select([fixture.stdout], [], [], 10)[0]:
                raise SystemExit("Loopback fixture did not start")
            exercise(json.loads(fixture.stdout.readline()))
        finally:
            fixture.terminate()
            try:
                output, _ = fixture.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                fixture.kill()
                fixture.wait()
                raise
    counts = json.loads(output)
    expected = {"claims": 3, "upgrades": 2, "redirectsFollowed": 0, "requestsAfterReplacement": 0}
    if fixture.returncode or counts != expected:
        raise SystemExit("Unexpected traffic at the loopback fixture")
    print("Android transport checks passed", counts)


if __name__ == "__main__":
    main()
