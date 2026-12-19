// Ground queries for every system: height, normal and surface type at a world (x, z) point.
// Contract (docs/contracts.md): all code that needs the ground level must call G.ground.height(x, z)
// instead of assuming y = 0, so the terrain stage can swap in a real DEM heightfield here.
// Right now the world is still flat; surface() starts with a single default and is refined later.
import { G } from './game.js';

export const SURFACES = ['asphalt', 'concrete', 'gravel', 'dirt', 'grass', 'sand', 'snow', 'wood', 'track', 'water'];

export class Ground {
  constructor() {
    this.flat = true;     // true until a heightfield is loaded
  }

  // Ground height in metres (y) at world x/z.
  height(x, z) { return 0; }

  // Unit surface normal at x/z; writes into `out` if given (any {x,y,z} object).
  normal(x, z, out) {
    out = out || { x: 0, y: 1, z: 0 };
    out.x = 0; out.y = 1; out.z = 0;
    return out;
  }

  // Surface type at x/z, one of SURFACES.
  surface(x, z) { return 'asphalt'; }
}

export function installGround() {
  G.ground = new Ground();
  return G.ground;
}
