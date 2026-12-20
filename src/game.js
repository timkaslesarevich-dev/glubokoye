// Shared game state. Every module imports G and reads/writes the parts it owns.
export const G = {
  scene: null, camera: null, renderer: null,
  data: null,        // city.json  (lanes, streets, trees, landmarks, map info)
  wd: null,          // world.json (collision footprints, water, lamps, signs, places, ramps, pickups)
  meshBuf: null,     // ArrayBuffer of city_mesh.bin
  mapImg: null,      // HTMLImageElement of map.png
  ground: null,      // Ground (src/ground.js): height(x,z), normal(x,z), surface(x,z)
  world: null, city: null, sky: null, cam: null, player: null, hud: null, audio: null,
  traffic: null, peds: null, police: null, missions: null, gps: null, fx: null, input: null,
  vehicles: [],      // every live Vehicle
  time: 13.0,        // hours (0..24)
  timeSpeed: 1 / 60, // game hours per real second
  winter: false,
  rain: 0,
  night: 0,
  money: 250,
  wanted: 0,
  state: 'title',
  now: 0,
  dt: 0,
  slowmo: 1,
  stats: { stolen: 0, distance: 0, cherries: 0, jumps: 0, missions: 0, busted: 0, wasted: 0, playTime: 0, knocked: 0 },
  progress: { cherries: [], jumps: [], missions: [] },
  settings: {
    quality: 'high', volume: 0.8, music: 0.6, sfx: 0.9, mouse: 1.0, invertY: false,
    traffic: 28, peds: 34, timeSpeed: 1, fov: 70, showFps: false, voice: true,
  },
};

export const LAYER = { GROUND: 0, LANDUSE: 1, ROAD: 2, WALL: 3, ROOF: 4, WATER: 5, BASIN: 6, PROPS: 7, STREAM: 8 };
export const WATER_Y = -0.25;
