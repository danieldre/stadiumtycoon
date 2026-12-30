// Stadion-Tycoon – deterministic random numbers; the seed lives in the saved object (`o.rng`).
export function rand(o) {
  let a = (o.rng = (o.rng + 0x6d2b79f5) | 0);
  a = Math.imul(a ^ (a >>> 15), a | 1);
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}
