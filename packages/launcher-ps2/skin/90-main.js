// codemonkey.games launcher, PS2 skin — the loop.
//
// Last in the concatenation. The tests evaluate everything above this with
// __CMG_LAUNCHER_TEST__ set and drive cmgFrame() themselves.

if (!globalThis.__CMG_LAUNCHER_TEST__) {
  cmgBoot();
  while (true) cmgFrame();
}
