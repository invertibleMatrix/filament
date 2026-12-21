// @ts-check
// Compiled with the process-table helper. A Job assigned by CreateProcess closes the gap between
// launching a wrapper and observing its first child. Only stdin, stdout and stderr go to the agent.
export const START_FAILED = 0x464a0001;
export const JOB = String.raw`
public static class FilamentAgentJob {
  [StructLayout(LayoutKind.Sequential)]
  struct Startup {
    public int size;
    public IntPtr reserved, desktop, title;
    public int x, y, width, height, columns, rows, fill, flags;
    public short show, bytes;
    public IntPtr data, input, output, error, attributes;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct ProcessInfo {
    public IntPtr process, thread;
    public uint pid, tid;
  }
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern IntPtr OpenProcess(int rights, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern IntPtr CreateJobObject(IntPtr security, string name);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr info, int size);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool UpdateProcThreadAttribute(IntPtr list, int flags, IntPtr key, IntPtr value, IntPtr size, IntPtr prev, IntPtr returned);
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  static extern bool CreateProcessW(string app, StringBuilder line, IntPtr process, IntPtr thread, bool inherit,
    int flags, IntPtr env, string cwd, ref Startup start, out ProcessInfo pi);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern IntPtr GetStdHandle(int n);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern uint WaitForMultipleObjects(int n, IntPtr[] handles, bool all, uint timeout);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool GetExitCodeProcess(IntPtr process, out int code);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr handle);

  static void Check(bool ok) {
    if (!ok) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
  }

  // This helper runs one command then exits. Keep its job handle private and close it on every exit path.
  public static int Run(int owner, string command) {
    IntPtr parent = OpenProcess(0x100000, false, owner);
    Check(parent != IntPtr.Zero);
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    Check(job != IntPtr.Zero);
    try {
      // JOBOBJECT_EXTENDED_LIMIT_INFORMATION starts with two 64-bit times, then LimitFlags.
      int size = IntPtr.Size == 8 ? 144 : 112;
      IntPtr limits = Marshal.AllocHGlobal(size);
      Marshal.Copy(new byte[size], 0, limits, size);
      Marshal.WriteInt32(limits, 16, 0x2000); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
      Check(SetInformationJobObject(job, 9, limits, size));
      Startup start = new Startup();
      start.size = Marshal.SizeOf(start);
      start.flags = 0x100; // STARTF_USESTDHANDLES
      start.input = GetStdHandle(-10);
      start.output = GetStdHandle(-11);
      start.error = GetStdHandle(-12);
      IntPtr bytes = IntPtr.Zero;
      InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref bytes);
      start.attributes = Marshal.AllocHGlobal(bytes);
      Check(InitializeProcThreadAttributeList(start.attributes, 2, 0, ref bytes));
      IntPtr handles = Marshal.AllocHGlobal(4 * IntPtr.Size);
      int count = 0;
      foreach (IntPtr h in new IntPtr[] { start.input, start.output, start.error }) {
        if (h == IntPtr.Zero || h == new IntPtr(-1)) continue;
        Check(SetHandleInformation(h, 1, 1));
        Marshal.WriteIntPtr(handles, count++ * IntPtr.Size, h);
      }
      IntPtr jobs = IntPtr.Add(handles, count * IntPtr.Size);
      Marshal.WriteIntPtr(jobs, job);
      Check(UpdateProcThreadAttribute(start.attributes, 0, new IntPtr(0x20002), handles, new IntPtr(count * IntPtr.Size), IntPtr.Zero, IntPtr.Zero));
      Check(UpdateProcThreadAttribute(start.attributes, 0, new IntPtr(0x2000D), jobs, new IntPtr(IntPtr.Size), IntPtr.Zero, IntPtr.Zero));
      ProcessInfo pi;
      if (!CreateProcessW(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, true, 0x08080000,
          IntPtr.Zero, null, ref start, out pi)) {
        int error = Marshal.GetLastWin32Error();
        Console.Error.WriteLine(new System.ComponentModel.Win32Exception(error).Message);
        return ${START_FAILED};
      }
      CloseHandle(pi.thread);
      uint ended = WaitForMultipleObjects(2, new IntPtr[] { pi.process, parent }, false, 0xffffffff);
      if (ended != 0) return 1;
      int code;
      Check(GetExitCodeProcess(pi.process, out code));
      return code;
    } finally { CloseHandle(job); }
  }
}
`;

// Match the Windows argument quoting of a direct spawn, including empty arguments and trailing slashes.
export function jobLine(file, args) {
  return [file, ...args].map((v) => {
    const s = String(v);
    if (s && !/[\s"]/.test(s)) return s;
    return '"' + s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1") + '"';
  }).join(" ");
}
