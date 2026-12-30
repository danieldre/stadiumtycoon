// Orthographic Three camera slaved to the game's 2D camera (js/world/camera.js): same centre, zoom, insets and view rotation.
// The projection reproduces iso.js exactly (see scale.js), so camera.cssToTile/tileToCss (= world picking, toScreenPx, the
// zoom UI's cursor anchoring, pinch, trackpad, focusBuild) stay authoritative and need no change. The only 3D extra is the
// 350 ms rotation tween: world.rotateView() switches the logical rotation at once (like 2D); the 3D view eases its azimuth
// around the centre tile, which camera.rotate() keeps fixed.
import * as THREE from './three.js';
// Tilt (Vogelperspektive): the 2D camera's proj {t, el, phi} (js/world/camera.js projOf) sets the elevation and shifts the
// azimuth by π/4 − phi, so the generalised iso.toScreen/toWorld stay exact at every tilt (top-down: el 90°, north up at r 0).
import { iso, rotXY } from '../../render/core/iso.js';
import { T, EL, PXM } from './scale.js';

/** Azimuth of screen-right on the ground for view rotation r: R = (cos θ, 0, sin θ). */
export function thetaOf(rot) {
  const o = rotXY(0, 0, rot, 100, 100), ex = rotXY(1, 0, rot, 100, 100), ey = rotXY(0, 1, rot, 100, 100);
  const gx = (ex[0] - o[0]) - (ex[1] - o[1]), gy = (ey[0] - o[0]) - (ey[1] - o[1]);
  return Math.atan2(gy, gx);
}

export function createCamera3D(cam, { motionMode } = {}) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 4000);
  camera.name = 'ortho-dimetric';
  let theta = thetaOf(cam.rot), lastRot = cam.rot, tween = null, ver = -1, key = '';
  const R = new THREE.Vector3(), U = new THREE.Vector3(), B = new THREE.Vector3(), H = new THREE.Vector3(), P = new THREE.Vector3(), M = new THREE.Matrix4();
  const DUR = 350;

  /** ground point (metres) under the camera centre (world px cx,cy) for the current logical rotation */
  function pivot() {
    const [x, y] = iso.toWorld(cam.cx, cam.cy, 0);       // shared iso: in sync with cam.rot and the tilt
    return P.set(x * T, 0, y * T);
  }
  const proj = () => cam.proj || { t: 0, el: EL, phi: Math.PI / 4 };
  /** call when the view rotation changed (world 'view' event) */
  function onRotate() {
    if (cam.rot === lastRot) return;
    const to = thetaOf(cam.rot);
    const animate = !motionMode || motionMode() === 'full';
    let d = to - theta; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    tween = animate ? { from: theta, d, t0: performance.now() } : null;
    if (!animate) theta = to;
    lastRot = cam.rot;
  }
  /** sync with the 2D camera; returns true if the 3D view changed */
  function update(now = performance.now()) {
    if (cam.rot !== lastRot) onRotate();
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / DUR), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      theta = tween.from + tween.d * e;
      if (k >= 1) { tween = null; theta = thetaOf(cam.rot); }
    }
    const [ox, oy] = cam.centre(), pj = proj();
    const k2 = [cam.cx, cam.cy, cam.zoom, cam.vw, cam.vh, ox, oy, theta, cam.W, cam.H, pj.t].join(',');
    if (k2 === key) return false;
    key = k2; ver++;
    const th = theta + (Math.PI / 4 - pj.phi);
    R.set(Math.cos(th), 0, Math.sin(th));
    H.set(R.z, 0, -R.x);                                    // ground direction "up the screen" (away from the viewer)
    B.copy(H).multiplyScalar(-Math.cos(pj.el)); B.y = Math.sin(pj.el);   // camera back vector (towards the viewer)
    U.crossVectors(B, R);
    const D = Math.max(cam.W, cam.H) * T * 2 + 600;
    M.makeBasis(R, U, B);
    camera.quaternion.setFromRotationMatrix(M);
    camera.position.copy(pivot()).addScaledVector(B, D);
    const s = PXM * cam.zoom;
    camera.left = -ox / s; camera.right = (cam.vw - ox) / s; camera.top = oy / s; camera.bottom = -(cam.vh - oy) / s;
    camera.near = 1; camera.far = D * 2;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    return true;
  }
  const ndc = new THREE.Vector2(), ray = new THREE.Raycaster();
  /** CSS px → THREE.Ray (for 3D picking) */
  function rayAt(px, py) { ndc.set((px / cam.vw) * 2 - 1, -(py / cam.vh) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.ray; }
  /** tile (x,y,z height units) → CSS px via the 3D camera (should equal camera.tileToCss when no tween runs) */
  const _p = new THREE.Vector3();
  function project(X, Y, Z) { _p.set(X, Y, Z).project(camera); return [(_p.x + 1) / 2 * cam.vw, (1 - _p.y) / 2 * cam.vh]; }
  return { camera, update, onRotate, rayAt, project, get tweening() { return !!tween; }, get theta() { return theta; }, get tilt() { return proj().t; }, get version() { return ver; }, pxPerM: () => PXM * cam.zoom };
}
