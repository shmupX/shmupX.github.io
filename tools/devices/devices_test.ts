import { assertEquals } from "@std/assert";
import { fromApi, fromStatus } from "./devices.ts";

Deno.test("fromStatus lists self and peers with their login", () => {
  const devices = fromStatus({
    Self: {
      ID: "a",
      DNSName: "host.tail.ts.net.",
      OS: "linux",
      UserID: 1,
      TailscaleIPs: ["100.64.0.1"],
    },
    Peer: {
      k: {
        ID: "b",
        HostName: "Phone",
        DNSName: "phone.tail.ts.net.",
        OS: "android",
        UserID: 2,
        Online: false,
        LastSeen: "2027-01-01T00:00:00Z",
      },
      z: { ID: "c", HostName: "new", LastSeen: "0001-01-01T00:00:00Z" },
    },
    User: { "1": { LoginName: "me@a.test" }, "2": { LoginName: "me@b.test" } },
  });
  assertEquals(devices.map((d) => [d.name, d.online, d.account]), [
    ["host", true, "me@a.test"],
    ["phone", false, "me@b.test"],
    ["new", false, ""],
  ]);
  assertEquals(devices[0].self, true);
  assertEquals(devices[1].lastSeen, "2027-01-01T00:00:00Z");
  assertEquals(devices[2].lastSeen, null);
});

Deno.test("fromApi uses connectedToControl for online", () => {
  const [d] = fromApi({
    devices: [{
      id: "1",
      name: "laptop.tail.ts.net",
      os: "windows",
      user: "me@a.test",
      addresses: ["100.64.0.9"],
      lastSeen: "2020-01-01T00:00:00Z",
      connectedToControl: true,
    }],
  });
  assertEquals([d.name, d.online, d.ip], ["laptop", true, "100.64.0.9"]);
});
