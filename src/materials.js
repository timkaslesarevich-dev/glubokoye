// Materials for the city: three.js standard PBR materials extended with custom GLSL
// (facade atlas, procedural roofs, terrain, roads with markings, water, props, trees).
import * as THREE from 'three';
import { T } from './textures.js';

export const U = {
  uTime: { value: 0 }, uNight: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 },
  uFacade: { value: null }, uFacadeMask: { value: null }, uGrass: { value: null }, uDirt: { value: null },
  uAsphalt: { value: null }, uPaving: { value: null }, uSkyTint: { value: new THREE.Color(0.6, 0.7, 0.8) },
};

const GLSL_COMMON = /* glsl */`
uniform float uTime; uniform float uNight; uniform float uSnow; uniform float uWet;
vec3 unpackRGB(float f){ int c = int(f + 0.5); return vec3(float((c >> 16) & 255), float((c >> 8) & 255), float(c & 255)) / 255.0; }
vec3 toLin(vec3 c){ return pow(c, vec3(2.2)); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0; float a = 0.5; vec2 q = p; for(int i=0;i<4;i++){ v += a*vnoise(q); q *= 2.03; a *= 0.5; } return v; }
vec3 snowCol(vec2 wp){ return mix(vec3(0.80,0.84,0.92), vec3(0.95,0.97,1.0), vnoise(wp*0.35)); }
`;

const V_DECL = /* glsl */`
attribute vec2 aFac; attribute vec2 aSty;
varying vec2 vFac; flat varying vec2 vSty; varying vec3 vWPos; varying vec3 vWNrm;
`;
const V_BODY = /* glsl */`
vFac = aFac; vSty = aSty;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNrm = normalize(mat3(modelMatrix) * objectNormal);
`;
const F_DECL = /* glsl */`
varying vec2 vFac; flat varying vec2 vSty; varying vec3 vWPos; varying vec3 vWNrm;
` + GLSL_COMMON;

function patch(mat, extraUniforms, fragDecl, mapCode, opts = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: U.uTime, uNight: U.uNight, uSnow: U.uSnow, uWet: U.uWet }, extraUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + V_DECL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + V_BODY);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + F_DECL + fragDecl)
      .replace('#include <map_fragment>', 'float myRough = 0.9; float myMetal = 0.0; vec3 myEmit = vec3(0.0);\n' + mapCode)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = myRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = myMetal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += myEmit;');
    if (opts.normalCode) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + opts.normalCode);
  };
  mat.customProgramCacheKey = () => opts.key || 'm' + Math.random();
  return mat;
}

const WALL_FRAG = /* glsl */`
uniform sampler2D uFacade; uniform sampler2D uFacadeMask;
`;
const WALL_MAP = /* glsl */`
int style = int(vSty.x + 0.5);
vec3 wallCol = toLin(unpackRGB(vSty.y));
float h = vFac.y; float u = vFac.x;
float floorH = 3.0;
if (style == 0) floorH = 3.0; else if (style == 1) floorH = 2.8; else if (style == 2) floorH = 3.2;
else if (style == 3) floorH = 3.4; else if (style == 4) floorH = 5.0; else if (style == 5) floorH = 3.5;
else if (style == 6) floorH = 9.0; else if (style == 7) floorH = 2.6;
float fv = h / floorH;
float fl = floor(fv); float fy = fract(fv);
float cell = floor(u); float fx = fract(u);
vec3 wc255 = floor(unpackRGB(vSty.y) * 255.0);
float bseed = hash12(vec2(wc255.r * 7.13 + wc255.g * 0.37, wc255.b * 3.1 + floor(vWPos.y * 0.0)));
vec2 qn = floor(vWNrm.xz * 6.0 + 0.5);
float cseed = hash12(vec2(cell * 1.37 + qn.x * 2.17 + bseed * 91.0, fl * 3.1 + qn.y * 1.73));
float du = abs(dFdx(u)) + abs(dFdy(u));
int tile = 18;
if (style == 0) {
  tile = bseed < 0.32 ? 0 : (bseed < 0.56 ? 1 : (bseed < 0.8 ? 2 : 20));
  if (cseed < 0.07) tile = (tile == 1) ? 19 : 18;
} else if (style == 1) {
  tile = 3;
  if (fl >= 1.0 && cseed < 0.38) tile = 4;
  if (fl < 1.0 && (abs(cell - 1.0) < 0.5 || cseed < 0.06)) tile = 17;
  if (cseed > 0.96) tile = 5;
} else if (style == 2) {
  if (bseed < 0.5) { tile = mod(cell, 3.0) > 1.5 ? 9 : 8; if (fl < 1.0 && abs(cell - 1.0) < 0.5) tile = 23; }
  else if (bseed < 0.78) tile = 6; else tile = 7;
} else if (style == 3) {
  tile = fl < 1.0 ? (bseed < 0.5 ? 10 : 21) : (bseed < 0.5 ? 8 : 13);
} else if (style == 4) {
  tile = cseed < 0.8 ? 11 : 12;
} else if (style == 5) {
  tile = 13; if (fl < 1.0 && abs(cell - 1.0) < 0.5) tile = 22;
} else if (style == 6) {
  tile = mod(cell, 2.0) < 1.0 ? 14 : 15;
} else if (style == 7) {
  tile = bseed < 0.6 ? 16 : 19;
}
if (du < 1e-6 && style != 6) tile = (style == 2 && bseed >= 0.5) ? 19 : 18;
vec2 tl = vec2(float(tile - (tile / 8) * 8), float(tile / 8));
vec2 auv = vec2((tl.x * 256.0 + 8.0 + fx * 240.0) / 2048.0, 1.0 - (tl.y * 256.0 + 8.0 + (1.0 - fy) * 240.0) / 2048.0);
vec2 gx = vec2(dFdx(u), -dFdx(fv)) * (240.0 / 2048.0);
vec2 gy = vec2(dFdy(u), -dFdy(fv)) * (240.0 / 2048.0);
vec4 tc = textureGrad(uFacade, auv, gx, gy);
float mk = textureGrad(uFacadeMask, auv, gx, gy).r;
float isGlass = smoothstep(0.7, 0.95, mk);
float untinted = smoothstep(0.25, 0.45, mk) * (1.0 - isGlass);
vec3 col = mix(tc.rgb * wallCol * 1.45, tc.rgb, clamp(untinted + isGlass, 0.0, 1.0));
if (style == 9) { col = vec3(0.55, 0.68, 0.62); isGlass = 0.6; }
float grime = vnoise(vWPos.xz * 0.7 + vWPos.y * 1.3);
col *= mix(0.72, 1.0, smoothstep(0.0, 2.2, h)) * (0.9 + 0.12 * grime);
if (h < 0.5) col = mix(col * 0.6, vec3(0.16, 0.15, 0.14), 0.5);
float lit = step(0.42, hash12(vec2(cseed * 13.7, fl + cell * 0.71))) * uNight;
vec3 litCol = mix(vec3(1.0, 0.68, 0.36), vec3(0.75, 0.85, 1.0), step(0.86, cseed));
if (style == 4) litCol = vec3(0.8, 0.9, 1.0);
myEmit = litCol * lit * isGlass * (style == 6 ? 0.7 : (style == 3 && fl < 1.0 ? 0.75 : 1.15));
diffuseColor.rgb = col;
myRough = mix(0.88, 0.12, isGlass);
myMetal = isGlass * 0.25;
if (uSnow > 0.0 && style != 9) {
  float ledge = smoothstep(0.0, 0.03, fy) * (1.0 - smoothstep(0.03, 0.06, fy)) * (1.0 - isGlass);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 1.0), ledge * uSnow * 0.7);
}
`;

const ROOF_MAP = /* glsl */`
int kind = int(vSty.x + 0.5);
vec3 col = toLin(unpackRGB(vSty.y));
vec2 slope = vWNrm.xz; float sl = length(slope);
vec2 across = sl > 0.05 ? vec2(-slope.y, slope.x) / sl : vec2(1.0, 0.0);
float t = dot(vWPos.xz, across);
float rough = 0.75; float metal = 0.0;
if (kind == 0) { float rib = 0.5 + 0.5 * sin(t * 26.0); col *= 0.82 + 0.22 * rib; col *= 0.9 + 0.14 * vnoise(vWPos.xz * 0.8); rough = 0.45; metal = 0.45; }
else if (kind == 1) { float row = step(fract(vWPos.y * 2.2), 0.1); float wave = 0.5 + 0.5 * sin(t * 18.0); col *= (0.86 + 0.14 * wave) * (1.0 - 0.18 * row) * (0.9 + 0.15 * vnoise(vWPos.xz * 1.3)); rough = 0.85; }
else if (kind == 2) { col *= 0.8 + 0.28 * fbm(vWPos.xz * 0.6); rough = 0.95; }
else if (kind == 3) { col = vec3(0.95, 0.62, 0.18); rough = 0.18; metal = 1.0; }
else if (kind == 4) { col = vec3(0.6, 0.75, 0.7); rough = 0.08; metal = 0.1; }
if (uSnow > 0.0 && kind != 3) {
  float cover = smoothstep(0.25, 0.65, vWNrm.y) * uSnow * (0.85 + 0.15 * vnoise(vWPos.xz * 2.0));
  col = mix(col, snowCol(vWPos.xz), cover); rough = mix(rough, 0.9, cover); metal = mix(metal, 0.0, cover);
}
if (uWet > 0.0) { rough *= 1.0 - 0.6 * uWet; col *= 1.0 - 0.15 * uWet; }
diffuseColor.rgb = col; myRough = rough; myMetal = metal;
`;

const TERRAIN_FRAG = /* glsl */`
uniform sampler2D uGrass; uniform sampler2D uDirt; uniform sampler2D uAsphalt;
`;
const TERRAIN_MAP = /* glsl */`
int style = int(vSty.x + 0.5);
vec2 wp = vWPos.xz;
vec3 g = texture(uGrass, wp / 7.0).rgb;
vec3 g2 = texture(uGrass, wp / 23.0 + 0.37).rgb;
g = mix(g, g2, 0.35);
vec3 d = texture(uDirt, wp / 6.0).rgb;
float big = fbm(wp * 0.012);
float mid = vnoise(wp * 0.08);
vec3 col = g * mix(vec3(0.95, 1.0, 0.85), vec3(1.1, 1.05, 0.8), big);
float snowK = 1.0; float rough = 0.95;
if (style == 1) { col = mix(d * vec3(0.55, 0.5, 0.42), g * 0.65, 0.35 + 0.3 * mid); snowK = 0.75; }
else if (style == 2) { float rows = 0.5 + 0.5 * sin(dot(wp, vec2(0.6, 0.8)) * 2.6); col = mix(d * vec3(0.95, 0.9, 0.75), g * vec3(1.1, 1.0, 0.7), smoothstep(0.35, 0.7, fbm(wp * 0.006))) * (0.85 + 0.15 * rows); }
else if (style == 3) { col = mix(g, d, 0.18 * smoothstep(0.55, 0.75, fbm(wp * 0.15))); }
else if (style == 4) { col = mix(d * vec3(0.8, 0.8, 0.8), g * 0.8, 0.22 * smoothstep(0.55, 0.8, fbm(wp * 0.08))); rough = 0.9; }
else if (style == 5) { col = g * vec3(0.92, 1.0, 0.9); }
else if (style == 6) { col = d * vec3(1.6, 1.45, 1.05); }
else if (style == 7) { col = mix(g * vec3(0.7, 0.8, 0.7), d * 0.6, 0.3 * mid); snowK = 0.85; }
else if (style == 8) { float st = step(0.5, fract(wp.x / 5.0)); col = g * mix(vec3(0.8, 1.1, 0.75), vec3(0.9, 1.25, 0.8), st); }
else if (style == 9) { col = texture(uAsphalt, wp / 5.0).rgb; rough = 0.85; }
else if (style == 10) { col = g * vec3(0.95, 1.15, 0.85); }
else if (style == 11) { float beds = step(0.5, fract(dot(wp, vec2(0.7, 0.7)) / 3.0)); col = mix(g, d * 0.8, beds * 0.55); }
else if (style == 12) { col = g * vec3(0.8, 0.9, 0.7); }
else if (style == 13) { col = d * vec3(1.25, 1.15, 0.9); snowK = 0.7; }
else if (style == 14) { col = d * 0.45; snowK = 0.0; }
if (uSnow > 0.0) { float c = clamp(uSnow * snowK * (0.85 + 0.2 * vnoise(wp * 0.7)), 0.0, 1.0); col = mix(col, snowCol(wp), c); rough = mix(rough, 0.8, c); }
if (uWet > 0.0) { col *= 1.0 - 0.18 * uWet; rough = mix(rough, 0.55, uWet); }
diffuseColor.rgb = col; myRough = rough;
`;

const ROAD_FRAG = /* glsl */`
uniform sampler2D uAsphalt; uniform sampler2D uPaving; uniform sampler2D uDirt;
float lineMask(float d, float hw){ return 1.0 - smoothstep(hw * 0.7, hw * 1.3, abs(d)); }
`;
const ROAD_MAP = /* glsl */`
int style = int(vSty.x + 0.5);
vec2 wp = vWPos.xz;
float across = vFac.x; float along = vFac.y;
float lanesEnc = mod(vSty.y + 0.25, 10.0) - 0.25;
float width = max(floor(vSty.y / 10.0 + 0.05) / 10.0, 1.0);
float xm = (across - 0.5) * width;
vec3 asph = texture(uAsphalt, wp / 4.0).rgb * (0.9 + 0.2 * fbm(wp * 0.05));
vec3 col = asph; float rough = 0.85; float mark = 0.0; float snowCover = 0.6;
if (style == 0 || style == 6 || style == 9 || style == 10) {
  col = asph * (style == 10 ? 1.08 : 1.0);
  snowCover = 0.6 + 0.4 * smoothstep(0.15, 0.45, abs(across - 0.5));
} else if (style == 1 || style == 2) {
  float dash = step(fract(along / 9.0), 0.35);
  if (style == 1) mark = lineMask(xm, 0.07) * dash;
  else {
    mark = max(lineMask(xm - 0.14, 0.07), lineMask(xm + 0.14, 0.07));
    float lanes = max(lanesEnc, 2.0);
    if (lanes >= 4.0) { float lw = width / lanes; for (int k = 1; k < 3; k++) { float off = float(k) * lw; mark = max(mark, lineMask(xm - off, 0.07) * dash); mark = max(mark, lineMask(xm + off, 0.07) * dash); } }
    mark = max(mark, lineMask(abs(xm) - (width * 0.5 - 0.35), 0.07));
  }
  snowCover = 0.4 + 0.6 * smoothstep(0.12, 0.42, abs(across - 0.5));
} else if (style == 3) {
  col = texture(uDirt, wp / 5.0).rgb * 0.95;
  float rut = lineMask(abs(xm) - 0.8, 0.28); col *= 1.0 - 0.2 * rut;
  col = mix(col, vec3(0.12, 0.17, 0.07), (1.0 - smoothstep(0.0, 0.3, abs(xm))) * 0.45);
  rough = 0.95; snowCover = 0.9;
} else if (style == 4 || style == 7 || style == 13 || style == 11) {
  col = texture(uPaving, wp / (style == 13 ? 3.0 : 2.0)).rgb * (style == 7 ? 0.92 : 1.0);
  if (style == 11) col *= 1.0 - 0.3 * step(fract(along / 0.33), 0.12);
  rough = 0.85; snowCover = 0.9;
} else if (style == 5) {
  col = texture(uDirt, wp / 4.0).rgb * vec3(1.1, 1.0, 0.85); rough = 0.97; snowCover = 1.0;
} else if (style == 8) {
  col = texture(uDirt, wp / 2.0).rgb * vec3(0.75, 0.75, 0.75);
  float sleeper = step(fract(along / 0.6), 0.38) * step(abs(xm), 1.25);
  col = mix(col, vec3(0.13, 0.09, 0.06), sleeper);
  float rail = max(lineMask(xm - 0.76, 0.05), lineMask(xm + 0.76, 0.05));
  col = mix(col, vec3(0.45, 0.45, 0.48), rail); rough = mix(0.95, 0.25, rail); snowCover = 0.8 * (1.0 - rail);
} else if (style == 12) {
  if (step(fract(vFac.y / 1.0), 0.5) < 0.5) discard;
  col = vec3(0.8); rough = 0.6; snowCover = 0.6;
}
col = mix(col, vec3(0.82, 0.82, 0.8), mark);
rough = mix(rough, 0.55, mark);
if (uWet > 0.0) { col *= 1.0 - 0.3 * uWet; rough = mix(rough, 0.12, uWet * (style == 5 || style == 3 ? 0.4 : 1.0)); }
if (uSnow > 0.0) {
  float c = clamp(snowCover * uSnow * (0.8 + 0.2 * vnoise(wp * 1.5)), 0.0, 1.0);
  vec3 sc = snowCol(wp);
  if (style <= 2 || style == 6 || style == 10) sc = mix(sc, vec3(0.45, 0.45, 0.47), 0.35 * (1.0 - smoothstep(0.1, 0.35, abs(across - 0.5))));
  col = mix(col, sc, c); rough = mix(rough, 0.8, c);
}
diffuseColor.rgb = col; myRough = rough;
`;

const PROPS_MAP = /* glsl */`
int kind = int(vSty.x + 0.5);
vec3 col = toLin(unpackRGB(vSty.y));
float n = vnoise(vWPos.xz * 3.0 + vWPos.y * 2.0);
float rough = 0.8; float metal = 0.0;
if (kind == 0 || kind == 5) { col *= 0.88 + 0.18 * n; rough = 0.9; }
else if (kind == 1) { col *= 0.85 + 0.25 * n; rough = 0.4; metal = 0.8; }
else if (kind == 2) { rough = 0.45; metal = 0.35; }
else if (kind == 3) { rough = 0.18; metal = 1.0; col = vec3(0.95, 0.65, 0.2); }
else if (kind == 4) { rough = 0.12; metal = 0.05; }
else if (kind == 6) { col *= 0.8 + 0.3 * vnoise(vec2(vWPos.y * 40.0, (vWPos.x + vWPos.z) * 2.0)); rough = 0.85; }
else if (kind == 7) { myEmit = col * uNight * 6.0; rough = 0.3; }
if (uSnow > 0.0 && kind != 7) { float cover = smoothstep(0.55, 0.85, vWNrm.y) * uSnow; col = mix(col, snowCol(vWPos.xz), cover); metal = mix(metal, 0.0, cover); }
diffuseColor.rgb = col; myRough = rough; myMetal = metal;
`;

const WATER_MAP = /* glsl */`
float isStream = step(0.5, vSty.x);
vec3 deep = vec3(0.025, 0.07, 0.09); vec3 shallow = vec3(0.06, 0.16, 0.17);
vec3 col = mix(deep, shallow, 0.35 + 0.3 * fbm(vWPos.xz * 0.02));
vec3 iceC = mix(vec3(0.62, 0.72, 0.82), snowCol(vWPos.xz), smoothstep(0.35, 0.7, fbm(vWPos.xz * 0.08)));
diffuseColor.rgb = mix(col, iceC, uSnow);
diffuseColor.a = mix(0.86, 1.0, uSnow);
myRough = mix(0.03, 0.5, uSnow); myMetal = mix(0.2, 0.0, uSnow);
`;
const WATER_NORMAL = /* glsl */`
{
  vec2 p = vWPos.xz; float t = uTime;
  vec2 gr = vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.9 + t * 1.3) * 0.9
          + vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 1.7 + t * 1.9) * 0.55
          + vec2(0.3, -0.95) * cos(dot(p, vec2(0.3, -0.95)) * 3.1 + t * 2.6) * 0.3
          + vec2(-0.9, -0.2) * cos(dot(p, vec2(-0.9, -0.2)) * 5.3 + t * 3.4) * 0.18;
  gr *= 0.05 * (1.0 - uSnow) * (1.0 + uWet);
  vec3 nw = normalize(vec3(-gr.x, 1.0, -gr.y));
  normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
}
`;

export const M = {};

export function makeMaterials() {
  U.uFacade.value = T.facade; U.uFacadeMask.value = T.facadeMask;
  U.uGrass.value = T.grass; U.uDirt.value = T.dirt; U.uAsphalt.value = T.asphalt; U.uPaving.value = T.paving;
  M.wall = patch(new THREE.MeshStandardMaterial(), { uFacade: U.uFacade, uFacadeMask: U.uFacadeMask }, WALL_FRAG, WALL_MAP, { key: 'wall' });
  M.roof = patch(new THREE.MeshStandardMaterial(), {}, '', ROOF_MAP, { key: 'roof' });
  M.terrain = patch(new THREE.MeshStandardMaterial(), { uGrass: U.uGrass, uDirt: U.uDirt, uAsphalt: U.uAsphalt }, TERRAIN_FRAG, TERRAIN_MAP, { key: 'terrain' });
  M.road = patch(new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    { uAsphalt: U.uAsphalt, uPaving: U.uPaving, uDirt: U.uDirt }, ROAD_FRAG, ROAD_MAP, { key: 'road' });
  M.landuse = patch(new THREE.MeshStandardMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    { uGrass: U.uGrass, uDirt: U.uDirt, uAsphalt: U.uAsphalt }, TERRAIN_FRAG, TERRAIN_MAP, { key: 'landuse' });
  M.props = patch(new THREE.MeshStandardMaterial(), {}, '', PROPS_MAP, { key: 'props' });
  M.water = patch(new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false }), {}, '', WATER_MAP, { key: 'water', normalCode: WATER_NORMAL });
  M.stream = patch(new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), {}, '', WATER_MAP, { key: 'stream', normalCode: WATER_NORMAL });
  M.trees = makeTreeMaterial(false);
  M.treesLeaf = makeTreeMaterial(true);
  return M;
}

function makeTreeMaterial(leafy) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime; sh.uniforms.uSnow = U.uSnow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vTW; varying float vCrown; varying vec3 vTN;')
      .replace('#include <color_vertex>', `
        #if defined( USE_COLOR )
          vColor = color;
          vCrown = step(0.99, color.g) * step(0.99, color.r);
          #ifdef USE_INSTANCING_COLOR
            if (vCrown > 0.5) vColor = instanceColor;
          #endif
        #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float sw = sin(uTime * 1.3 + ip.x * 0.31 + ip.z * 0.17) * 0.05 * max(transformed.y - 1.5, 0.0) * 0.25;
          transformed.x += sw; transformed.z += sw * 0.6;
          vTW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
          vTN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vTW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTN = objectNormal;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow; varying vec3 vTW; varying float vCrown; varying vec3 vTN;\n' +
        'float th(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float leaf = th(floor(vTW * 4.0));
        ${leafy ? 'if (vCrown > 0.5 && uSnow > 0.0 && leaf < 0.72 * uSnow) discard;' : ''}
        if (vCrown > 0.5) {
          diffuseColor.rgb *= 0.75 + 0.45 * leaf;
          ${leafy ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.075, 0.06), uSnow);' : ''}
          float cover = smoothstep(0.15, 0.75, vTN.y) * uSnow * (0.5 + 0.5 * leaf);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.88, 0.95), cover);
        }`);
  };
  m.customProgramCacheKey = () => (leafy ? 'treeLeaf' : 'tree');
  return m;
}

export function layerMaterial(layer) {
  switch (layer) {
    case 0: case 6: return M.terrain;
    case 1: return M.landuse;
    case 2: return M.road;
    case 3: return M.wall;
    case 4: return M.roof;
    case 5: return M.water;
    case 7: return M.props;
    case 8: return M.stream;
  }
  return M.terrain;
}
