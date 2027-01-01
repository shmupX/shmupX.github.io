// Turns what Tailscale knows into one flat device list, plus the devices that
// never join the tailnet (a console, a watch) from a hand-kept JSON file.
//
// Two sources, in this order:
//   1. `tailscale status --json` on the machine this runs on. No key needed:
//      the local daemon already knows every peer, its owner and whether it
//      is online.
//   2. The Tailscale API, only when TAILSCALE_API_KEY is set in the
//      environment (never in a file in this repo). Use it when the server
//      runs somewhere without tailscaled.

export type Device = {
  id: string;
  name: string;
  os: string;
  account: string;
  ip: string;
  online: boolean;
  lastSeen: string | null;
  self: boolean;
  source: "tailscale" | "manual";
  note?: string;
};

type StatusNode = {
  ID?: string;
  HostName?: string;
  DNSName?: string;
  OS?: string;
  UserID?: number;
  TailscaleIPs?: string[];
  Online?: boolean;
  LastSeen?: string;
};

type Status = {
  Self?: StatusNode;
  Peer?: Record<string, StatusNode>;
  User?: Record<string, { LoginName?: string; DisplayName?: string }>;
};

// Tailscale reports "never" as the zero time.
function seen(value: string | undefined): string | null {
  if (!value || value.startsWith("0001-")) return null;
  return value;
}

function shortName(node: StatusNode): string {
  const dns = node.DNSName?.split(".")[0];
  return dns || node.HostName || "unknown";
}

export function fromStatus(status: Status): Device[] {
  const users = status.User ?? {};
  const account = (id?: number) =>
    id === undefined ? "" : users[String(id)]?.LoginName ?? "";
  const nodes: Array<[StatusNode, boolean]> = [];
  if (status.Self) nodes.push([status.Self, true]);
  for (const peer of Object.values(status.Peer ?? {})) {
    nodes.push([peer, false]);
  }
  return nodes.map(([node, self]) => ({
    id: node.ID ?? shortName(node),
    name: shortName(node),
    os: node.OS ?? "",
    account: account(node.UserID),
    ip: node.TailscaleIPs?.[0] ?? "",
    online: self || Boolean(node.Online),
    lastSeen: self ? new Date().toISOString() : seen(node.LastSeen),
    self,
    source: "tailscale",
  }));
}

type ApiDevice = {
  id?: string;
  name?: string;
  hostname?: string;
  os?: string;
  user?: string;
  addresses?: string[];
  lastSeen?: string;
  connectedToControl?: boolean;
};

export function fromApi(body: { devices?: ApiDevice[] }): Device[] {
  const fiveMinutes = 5 * 60 * 1000;
  return (body.devices ?? []).map((d) => {
    const last = seen(d.lastSeen);
    const recent = last !== null && Date.now() - Date.parse(last) < fiveMinutes;
    return {
      id: d.id ?? d.name ?? "unknown",
      name: d.name?.split(".")[0] || d.hostname || "unknown",
      os: d.os ?? "",
      account: d.user ?? "",
      ip: d.addresses?.[0] ?? "",
      online: d.connectedToControl ?? recent,
      lastSeen: last,
      self: false,
      source: "tailscale",
    };
  });
}

export async function readTailscale(): Promise<Device[]> {
  const key = Deno.env.get("TAILSCALE_API_KEY");
  if (key) {
    const tailnet = Deno.env.get("TAILSCALE_TAILNET") ?? "-";
    const res = await fetch(
      `https://api.tailscale.com/api/v2/tailnet/${
        encodeURIComponent(tailnet)
      }/devices?fields=all`,
      { headers: { Authorization: `Bearer ${key}` } },
    );
    if (!res.ok) throw new Error(`Tailscale API answered ${res.status}`);
    return fromApi(await res.json());
  }
  // A saved status file stands in for the daemon when testing.
  const fixture = Deno.env.get("DEVICES_STATUS_FILE");
  if (fixture) return fromStatus(JSON.parse(await Deno.readTextFile(fixture)));
  const out = await new Deno.Command("tailscale", {
    args: ["status", "--json"],
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!out.success) {
    throw new Error(
      new TextDecoder().decode(out.stderr).trim() ||
        "tailscale status failed",
    );
  }
  return fromStatus(JSON.parse(new TextDecoder().decode(out.stdout)));
}

type ManualEntry = {
  name: string;
  os?: string;
  account?: string;
  note?: string;
};

export async function readManual(path: string): Promise<Device[]> {
  let entries: ManualEntry[];
  try {
    entries = JSON.parse(await Deno.readTextFile(path));
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) return [];
    throw err;
  }
  return entries.map((e, i) => ({
    id: `manual-${i}`,
    name: e.name,
    os: e.os ?? "",
    account: e.account ?? "",
    ip: "",
    online: false,
    lastSeen: null,
    self: false,
    source: "manual",
    note: e.note,
  }));
}
