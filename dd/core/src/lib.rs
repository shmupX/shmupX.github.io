//! dd-core — DD's WebAssembly core.
//!
//! One small module that runs unchanged in DD's Bun main process and in every
//! Svelte 5 view. It holds the work that is per pixel or per sample, so it is
//! written once instead of once per tool:
//!
//!   * `dd_motion_grid` — how much each cell of a camera frame moved since the
//!     last frame (the camera-feed shmup spawns enemies from it).
//!   * `dd_onsets` / `dd_tempo` — drum hits in a mono PCM buffer and the tempo
//!     they imply (what MV Creator's SYNC HITS and the BPM triggers need).
//!
//! No std, no allocator crate: memory comes from a bump arena after
//! `__heap_base`. JS calls `dd_alloc`, writes into the returned offset of the
//! exported memory, calls a function, reads the result, and `dd_reset`s.

#![no_std]

use core::arch::wasm32;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    wasm32::unreachable()
}

/// Bumped whenever an export changes meaning; views and Bun both print it.
const VERSION: u32 = 1;

extern "C" {
    static __heap_base: u8;
}

static mut HEAP_TOP: usize = 0;

fn heap_base() -> usize {
    unsafe { &__heap_base as *const u8 as usize }
}

#[no_mangle]
pub extern "C" fn dd_version() -> u32 {
    VERSION
}

/// Forget every allocation. Call once per frame or per job.
#[no_mangle]
pub extern "C" fn dd_reset() {
    unsafe { HEAP_TOP = heap_base() }
}

/// Reserve `len` bytes, 16-byte aligned, growing memory when needed.
/// Returns 0 when memory can't grow.
#[no_mangle]
pub extern "C" fn dd_alloc(len: usize) -> usize {
    unsafe {
        if HEAP_TOP == 0 {
            HEAP_TOP = heap_base();
        }
        let start = (HEAP_TOP + 15) & !15;
        let end = start + len;
        let have = wasm32::memory_size(0) * 65536;
        if end > have {
            let pages = (end - have + 65535) / 65536;
            if wasm32::memory_grow(0, pages) == usize::MAX {
                return 0;
            }
        }
        HEAP_TOP = end;
        start
    }
}

#[inline(always)]
fn luma(p: &[u8]) -> i32 {
    // Rec. 601 weights in integers: (77 R + 150 G + 29 B) / 256.
    ((77 * p[0] as i32) + (150 * p[1] as i32) + (29 * p[2] as i32)) >> 8
}

/// Compare two RGBA frames of `w`×`h` and count, per cell of a `cols`×`rows`
/// grid, the pixels whose brightness changed by more than `threshold`
/// (0–255). Counts go to `out` as `cols*rows` little-endian u32s.
/// Returns the total number of changed pixels.
#[no_mangle]
pub extern "C" fn dd_motion_grid(
    prev: *const u8,
    cur: *const u8,
    w: u32,
    h: u32,
    cols: u32,
    rows: u32,
    threshold: u32,
    out: *mut u32,
) -> u32 {
    if w == 0 || h == 0 || cols == 0 || rows == 0 {
        return 0;
    }
    let (w, h, cols, rows) = (w as usize, h as usize, cols as usize, rows as usize);
    let n = w * h * 4;
    let prev = unsafe { core::slice::from_raw_parts(prev, n) };
    let cur = unsafe { core::slice::from_raw_parts(cur, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out, cols * rows) };
    for c in out.iter_mut() {
        *c = 0;
    }
    let t = threshold as i32;
    let mut total = 0u32;
    for y in 0..h {
        let row = (y * rows / h) * cols;
        for x in 0..w {
            let i = (y * w + x) * 4;
            let d = luma(&cur[i..i + 3]) - luma(&prev[i..i + 3]);
            if d > t || -d > t {
                out[row + x * cols / w] += 1;
                total += 1;
            }
        }
    }
    total
}

/// Find drum hits in `n` mono f32 samples at `rate` Hz. A hit is a 512-sample
/// window whose energy is at least `sensitivity` times the average of the
/// previous ~0.5 s and above a silence floor, at least 100 ms after the last
/// hit. Writes up to `max` sample offsets to `out`; returns how many.
#[no_mangle]
pub extern "C" fn dd_onsets(
    samples: *const f32,
    n: u32,
    rate: u32,
    sensitivity: f32,
    out: *mut u32,
    max: u32,
) -> u32 {
    const HOP: usize = 512;
    const HISTORY: usize = 43; // ~0.5 s at 44.1 kHz
    let n = n as usize;
    let s = unsafe { core::slice::from_raw_parts(samples, n) };
    let out = unsafe { core::slice::from_raw_parts_mut(out, max as usize) };
    let refractory = (rate as usize / 10).max(HOP);
    let mut ring = [0f32; HISTORY];
    let mut filled = 0usize;
    let mut found = 0usize;
    let mut last: Option<usize> = None;
    let mut win = 0usize;
    while (win + 1) * HOP <= n && found < out.len() {
        let start = win * HOP;
        let mut e = 0f32;
        for v in &s[start..start + HOP] {
            e += v * v;
        }
        e /= HOP as f32;
        let avg = if filled == 0 {
            0.0
        } else {
            let k = filled.min(HISTORY);
            let mut sum = 0f32;
            for v in &ring[..k] {
                sum += v;
            }
            sum / k as f32
        };
        let rested = match last {
            Some(l) => start - l >= refractory,
            None => true,
        };
        if filled >= 4 && rested && e > 1e-4 && e > avg * sensitivity {
            // Sharpen to the sample: the first one in this window or the one
            // before it that reaches 30% of the local peak.
            let from = start.saturating_sub(HOP);
            let to = (start + HOP).min(n);
            let mut peak = 0f32;
            for v in &s[from..to] {
                peak = peak.max(v.abs());
            }
            let mut at = start;
            for (k, v) in s[from..to].iter().enumerate() {
                if v.abs() >= peak * 0.3 {
                    at = from + k;
                    break;
                }
            }
            out[found] = at as u32;
            found += 1;
            last = Some(start);
        }
        ring[win % HISTORY] = e;
        filled += 1;
        win += 1;
    }
    found as u32
}

/// Estimate tempo from `count` hit offsets (samples at `rate` Hz): vote every
/// gap between nearby hits into a 1-BPM histogram folded into 70–180 BPM, and
/// return the winner refined by the gaps that agree with it, to 0.1 BPM
/// (0 when there are fewer than 3 hits).
#[no_mangle]
pub extern "C" fn dd_tempo(onsets: *const u32, count: u32, rate: u32) -> f32 {
    let count = count as usize;
    if count < 3 || rate == 0 {
        return 0.0;
    }
    let o = unsafe { core::slice::from_raw_parts(onsets, count) };
    let mut votes = [0f32; 181];
    for i in 0..count {
        for j in i + 1..count.min(i + 5) {
            let gap = (o[j] - o[i]) as f32 / rate as f32;
            if gap <= 0.0 {
                continue;
            }
            let mut bpm = 60.0 / gap;
            while bpm < 70.0 {
                bpm *= 2.0;
            }
            while bpm > 180.0 {
                bpm /= 2.0;
            }
            // Nearer neighbours are stronger evidence of the beat itself.
            let weight = 1.0 / (j - i) as f32;
            let b = (bpm + 0.5) as usize;
            if b <= 180 {
                votes[b] += weight;
                if b > 70 {
                    votes[b - 1] += weight * 0.5;
                }
                if b < 180 {
                    votes[b + 1] += weight * 0.5;
                }
            }
        }
    }
    let mut best = 70usize;
    for b in 70..=180 {
        if votes[b] > votes[best] {
            best = b;
        }
    }
    // Refine: average every neighbouring gap that agrees with the winner.
    let (mut sum, mut used) = (0f32, 0f32);
    for i in 0..count - 1 {
        let gap = (o[i + 1] - o[i]) as f32 / rate as f32;
        if gap <= 0.0 {
            continue;
        }
        let mut bpm = 60.0 / gap;
        while bpm < 70.0 {
            bpm *= 2.0;
        }
        while bpm > 180.0 {
            bpm /= 2.0;
        }
        let d = bpm - best as f32;
        if d > -3.0 && d < 3.0 {
            sum += bpm;
            used += 1.0;
        }
    }
    if used == 0.0 {
        return best as f32;
    }
    // One decimal place is as fine as MV Creator's BPM fields go.
    ((sum / used) * 10.0 + 0.5) as u32 as f32 / 10.0
}
