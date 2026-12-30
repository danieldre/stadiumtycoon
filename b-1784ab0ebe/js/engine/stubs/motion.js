// MOTION stub: no FX, same interface as ui/motion/index.js.
export function installMotion(game, { fxCanvas } = {}) {
  return { destroy() {}, stub: true, resize() {}, canvas: fxCanvas };
}
export default installMotion;
