// Launches DD with `hutch electrobun dev` and DD_SMOKE=1, and passes once the
// app prints that its window's view loaded and reached the core and that it
// installed an eShop game and served it from this computer. Used by the
// DD test build workflow so a build that can't open its window fails there.
const LIMIT_MS = 240_000;
const proc = Bun.spawn(["hutch", "electrobun", "dev"], {
  cwd: new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  env: { ...process.env, DD_SMOKE: "1" },
  stdout: "pipe",
  stderr: "pipe",
});

let passed = false;
let sawView = false;
let failed = "";
const watch = async (stream: ReadableStream<Uint8Array>) => {
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    const text = decoder.decode(chunk);
    process.stdout.write(text);
    if (text.includes("DD_SMOKE view-ready")) sawView = true;
    if (text.includes("DD_SMOKE install-failed")) failed = "installing 95-demo failed";
    if (text.includes("DD_SMOKE install-ok") && !passed) {
      passed = true;
      // The app quits itself; stop the dev runner too if it lingers.
      setTimeout(() => proc.kill(), 10_000);
    }
    if (text.includes("DD_SMOKE timeout")) failed = "view never reported in";
  }
};
const timer = setTimeout(() => {
  failed ||= sawView ? "the view loaded but the install never finished" : `no view-ready line within ${LIMIT_MS / 1000} s`;
  proc.kill();
}, LIMIT_MS);
await Promise.all([watch(proc.stdout), watch(proc.stderr), proc.exited]);
clearTimeout(timer);

if (passed && !failed) {
  console.log("\nDD smoke test passed: the window opened, the view reached the core, and an eShop game installed and served offline.");
  process.exit(0);
}
console.error(`\nDD smoke test failed: ${failed || `app exited (${proc.exitCode}) before its view reported in`}`);
process.exit(1);
