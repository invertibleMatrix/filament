"""The private adb server and the test emulator, as docs/android.md sets them up."""

import shlex
import subprocess
from pathlib import Path

ADB = Path.home() / "Library/Developer/FilamentMobile/sdk/platform-tools/adb"
PORT = 5047
SERIAL = "emulator-5576"


def adb(*args, timeout=25):
    return subprocess.check_output(
        [ADB, "-H", "127.0.0.1", "-P", str(PORT), "-s", SERIAL, *args],
        stderr=subprocess.PIPE,
        timeout=timeout,
    )


def shell(*args, timeout=25):
    # ADB sends one command to the Android shell. Keep the URL's ampersands literal.
    return adb("shell", shlex.join(args), timeout=timeout).decode().strip()
