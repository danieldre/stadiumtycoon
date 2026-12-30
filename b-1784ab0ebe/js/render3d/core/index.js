// CORE3D public entry. See js/render3d/core/README.md for the interfaces (builders, crowd, pacing).
export { createRenderer3D, webglAvailable, RENDERER_KIND } from './renderer.js';
export { registerBuilder, builderFor, genericBuilder, genericMaterial, kindOfDef } from './registry.js';
export { T, ZU, PXM, EL, ROT_Y, CHUNK, toM } from './scale.js';
