// Sky dome with sun, moon, stars and clouds; sun/moon lights with moving shadow box; fog;
// time of day for Glubokoye (55.14 N); weather: clear, rain, snow.
import * as THREE from 'three';
import { G } from './game.js';
import { U } from './materials.js';
import { clamp, smooth, lerp } from './util.js';

const SKY_VS = /* glsl */`
varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }
`;
const SKY_FS = /* glsl */`
uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uNight; uniform float uTime; uniform float uCloud; uniform vec3 uMoon;
varying vec3 vDir;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); vec2 u=f*f*(3.0-2.0*f); return mix(mix(h12(i),h12(i+vec2(1,0)),u.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),u.x),u.y); }
float fb(vec2 p){ float v=0.0; float a=0.5; for(int i=0;i<5;i++){ v+=a*n2(p); p*=2.07; a*=0.5; } return v; }
void main(){
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHor, uTop, pow(h, 0.55));
  if (d.y < 0.0) col = mix(uHor, uHor * 0.55, min(1.0, -d.y * 6.0));
  float sd = max(dot(d, normalize(uSun)), 0.0);
  col += uSunCol * (pow(sd, 900.0) * 18.0 + pow(sd, 12.0) * 0.25 + pow(sd, 3.0) * 0.08) * (1.0 - uNight);
  float md = max(dot(d, normalize(uMoon)), 0.0);
  col += vec3(0.8, 0.85, 1.0) * smoothstep(0.9993, 0.9996, md) * uNight;
  // stars
  if (uNight > 0.05 && d.y > 0.0) {
    vec2 sp = d.xz / (d.y + 0.35) * 220.0;
    float s = h12(floor(sp));
    float tw = 0.6 + 0.4 * sin(uTime * 3.0 + s * 50.0);
    col += vec3(step(0.9965, s) * tw * uNight * smoothstep(0.0, 0.25, d.y));
  }
  // clouds
  if (d.y > 0.0) {
    vec2 cp = d.xz / (d.y + 0.08) * 1.6 + vec2(uTime * 0.004, uTime * 0.002);
    float c = fb(cp);
    float cov = smoothstep(0.62 - uCloud * 0.42, 0.95 - uCloud * 0.3, c) * smoothstep(0.0, 0.18, d.y);
    vec3 cc = mix(vec3(1.0), uSunCol, 0.25) * mix(1.0, 0.35, uCloud) * (1.0 - 0.85 * uNight) + uHor * 0.2;
    col = mix(col, cc, cov * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const PRECIP_VS = /* glsl */`
uniform float uTime; uniform vec3 uCam; uniform float uSpeed; uniform float uSize; uniform float uBox;
attribute float aSeed;
varying float vA;
void main(){
  vec3 p = position;
  p.y = mod(p.y - uTime * uSpeed * (0.8 + 0.4 * aSeed), uBox * 0.7);
  p.x += sin(uTime * 0.7 + aSeed * 20.0) * 0.6 * (1.0 - min(uSpeed / 10.0, 1.0));
  vec3 base = uCam - vec3(uBox * 0.5, uBox * 0.25, uBox * 0.5);
  vec3 w = base + vec3(mod(p.x - base.x, uBox), p.y, mod(p.z - base.z, uBox));
  vec4 mv = modelViewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * 300.0 / -mv.z;
  vA = clamp(1.0 - (-mv.z) / (uBox * 0.6), 0.0, 1.0);
}
`;
const PRECIP_FS = /* glsl */`
uniform vec3 uColor; uniform float uRain;
varying float vA;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float a;
  if (uRain > 0.5) a = (1.0 - smoothstep(0.0, 0.08, abs(c.x))) * (1.0 - smoothstep(0.3, 0.5, abs(c.y)));
  else a = 1.0 - smoothstep(0.25, 0.5, length(c));
  gl_FragColor = vec4(uColor, a * vA * 0.85);
}
`;

export class Sky {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.uni = {
      uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: new THREE.Color(1, 0.95, 0.85) }, uNight: { value: 0 }, uTime: U.uTime, uCloud: { value: 0.3 },
      uMoon: { value: new THREE.Vector3(0, 1, 0) },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4f5a3a, 0.8);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.6);
    this.sun.castShadow = true;
    this.setShadowQuality(G.settings.quality);
    scene.add(this.sun);
    scene.add(this.sun.target);
    scene.fog = new THREE.FogExp2(0xa9c4dd, 0.0011);

    // precipitation
    const N = 9000;
    const box = 70;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos[i * 3] = Math.random() * box; pos[i * 3 + 1] = Math.random() * box * 0.7; pos[i * 3 + 2] = Math.random() * box; seed[i] = Math.random(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.puni = { uTime: U.uTime, uCam: { value: new THREE.Vector3() }, uSpeed: { value: 1.5 }, uSize: { value: 0.12 }, uBox: { value: box }, uColor: { value: new THREE.Color(1, 1, 1) }, uRain: { value: 0 } };
    this.precip = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.puni, vertexShader: PRECIP_VS, fragmentShader: PRECIP_FS, transparent: true, depthWrite: false }));
    this.precip.frustumCulled = false;
    this.precip.visible = false;
    scene.add(this.precip);

    // environment map for reflections
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), mat));
    this.envRT = null;
    this._envTimer = 0;
    this._lastEnvKey = '';
    this.cloud = 0.3;
    this.weather = 'clear';
    this._weatherTimer = 600;
  }

  setShadowQuality(q) {
    const s = this.sun;
    if (q === 'low') { s.castShadow = false; return; }
    s.castShadow = true;
    const size = q === 'high' ? 4096 : 2048;
    const ext = q === 'high' ? 140 : 100;
    s.shadow.mapSize.set(size, size);
    const c = s.shadow.camera;
    c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 10; c.far = 900;
    c.updateProjectionMatrix();
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.04;
    if (s.shadow.map) { s.shadow.map.dispose(); s.shadow.map = null; }
  }

  sunDirection(hours) {
    const lat = (55.14 * Math.PI) / 180;
    const decl = ((G.winter ? -23 : 21) * Math.PI) / 180;
    const ha = ((hours - 13.15) * 15 * Math.PI) / 180;
    const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
    const el = Math.asin(clamp(sinEl, -1, 1));
    const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
    const hz = Math.cos(el);
    return new THREE.Vector3(-Math.sin(az) * hz, Math.sin(el), Math.cos(az) * hz);
  }

  setWeather(w) {
    this.weather = w;
    this.precip.visible = w === 'rain' || w === 'snow';
    this.puni.uRain.value = w === 'rain' ? 1 : 0;
    this.puni.uSpeed.value = w === 'rain' ? 14 : 1.4;
    this.puni.uSize.value = w === 'rain' ? 0.3 : 0.13;
    this.puni.uColor.value.set(w === 'rain' ? 0xa8b8c8 : 0xffffff);
  }

  update(dt, focus, cam) {
    G.time = (G.time + dt * G.timeSpeed + 24) % 24;
    const sd = this.sunDirection(G.time);
    const el = (Math.asin(clamp(sd.y, -1, 1)) * 180) / Math.PI;
    const day = smooth(-6, 6, el);
    const golden = 1 - smooth(2, 18, el);
    const night = 1 - smooth(-7, 3, el);
    G.night = night;
    U.uNight.value = night;
    // weather drift: occasional rain in summer
    this._weatherTimer -= dt;
    if (this._weatherTimer < 0) {
      this._weatherTimer = 300 + Math.random() * 600;
      if (!G.winter) this.setWeather(Math.random() < 0.3 ? 'rain' : 'clear');
    }
    const rainy = this.weather === 'rain' ? 1 : 0;
    const snowy = this.weather === 'snow' ? 1 : 0;
    const targetCloud = 0.25 + rainy * 0.7 + snowy * 0.55 + (G.winter ? 0.2 : 0);
    this.cloud = lerp(this.cloud, targetCloud, 1 - Math.exp(-dt * 0.3));
    U.uWet.value = lerp(U.uWet.value, rainy, 1 - Math.exp(-dt * 0.15));
    G.rain = rainy;
    const w = G.winter ? 1 : 0;
    U.uSnow.value = lerp(U.uSnow.value, w, 1 - Math.exp(-dt * 1.5));
    const ov = this.cloud;
    const topDay = new THREE.Color(0.18, 0.40, 0.78).lerp(new THREE.Color(0.45, 0.52, 0.62), ov * 0.8);
    const horDay = new THREE.Color(0.66, 0.78, 0.92).lerp(new THREE.Color(0.72, 0.75, 0.80), ov * 0.8);
    const horGold = new THREE.Color(1.0, 0.58, 0.32);
    const top = new THREE.Color(0.012, 0.02, 0.06).lerp(topDay, day);
    const hor = new THREE.Color(0.05, 0.07, 0.13).lerp(horDay.clone().lerp(horGold, golden * day * (1 - ov * 0.7)), day);
    this.uni.uTop.value.copy(top);
    this.uni.uHor.value.copy(hor);
    this.uni.uSun.value.copy(sd);
    this.uni.uMoon.value.set(-sd.x, Math.max(0.3, -sd.y), -sd.z).normalize();
    this.uni.uNight.value = night;
    this.uni.uCloud.value = ov;
    const warm = new THREE.Color(1, 0.96, 0.9).lerp(new THREE.Color(1, 0.6, 0.35), golden);
    this.uni.uSunCol.value.copy(warm);
    U.uSkyTint.value.copy(hor);
    // lights
    const sunUp = el > -3;
    const lightDir = sunUp ? sd : new THREE.Vector3(-sd.x, Math.max(0.35, -sd.y), -sd.z).normalize();
    const fx = Math.round(focus.x), fz = Math.round(focus.z);
    this.sun.position.set(fx + lightDir.x * 400, lightDir.y * 400, fz + lightDir.z * 400);
    this.sun.target.position.set(fx, 0, fz);
    this.sun.target.updateMatrixWorld();
    if (sunUp) {
      this.sun.color.copy(warm);
      this.sun.intensity = smooth(-3, 10, el) * (2.8 - 1.9 * ov);
    } else {
      this.sun.color.setRGB(0.55, 0.65, 0.95);
      this.sun.intensity = 0.55 * night;
    }
    this.hemi.color.copy(top.clone().lerp(new THREE.Color(1, 1, 1), 0.35));
    this.hemi.groundColor.setRGB(0.22, 0.24, 0.18).lerp(new THREE.Color(0.7, 0.72, 0.78), U.uSnow.value * 0.6);
    this.hemi.intensity = lerp(0.42, 0.85, day) + 0.25 * ov * day;
    const fogCol = hor.clone().lerp(new THREE.Color(0.55, 0.58, 0.62), ov * 0.5 * day);
    this.scene.fog.color.copy(fogCol);
    const q = G.settings.quality;
    const baseFog = q === 'low' ? 0.0022 : q === 'medium' ? 0.0015 : 0.0011;
    this.scene.fog.density = baseFog + rainy * 0.0016 + snowy * 0.0014 + night * 0.0004;
    this.renderer.toneMappingExposure = lerp(1.7, 0.95, day);
    // precipitation follows the camera
    if (this.precip.visible) this.puni.uCam.value.copy(cam.position);
    // reflections
    this.scene.environmentIntensity = lerp(0.15, 1.0, day);
    this._envTimer -= dt;
    const key = Math.round(G.time * 4) + '_' + this.weather + '_' + (G.winter ? 1 : 0);
    if (this._envTimer < 0 && key !== this._lastEnvKey) {
      this._envTimer = 2;
      this._lastEnvKey = key;
      const rt = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 1000);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
  }

  timeString() {
    const h = Math.floor(G.time), m = Math.floor((G.time - h) * 60);
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
}
