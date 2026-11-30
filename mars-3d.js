/* =========================================================
   MARS — mars-3d.js (versi 10)
   Planet Mars 3D interaktif dengan Three.js:
   - Rotasi bebas 360° (quaternion): seret mouse atau satu jari, lalu momentum
   - Rotasi harian otomatis, berhenti saat pengguna berinteraksi
   - Olympus Mons sebagai relief 3D pada geometri bola (ketinggian dilebih-lebihkan)
   - Mode eksplorasi: kamera menuju Olympus Mons, penanda lokasi, dan panel info
   - Phobos dan Deimos mengorbit di bidang ekuator Mars
   - Kontrol: Jeda, kecepatan, Auto, Orbit, Olympus, Planet, Reset, Lihat sistem
   - Berhenti saat tab tidak aktif; jika WebGL tidak ada, pakai cadangan CSS (.nogl)
   Catatan: skala jarak, ukuran bulan, dan tinggi gunung sengaja diperbesar agar terlihat.
   ========================================================= */
(function () {
  "use strict";

  var TEXTURE_URL = "mars-texture.jpg";
  var BUMP_URL = "mars-bump.jpg";   // peta relief (opsional)

  var pw = document.getElementById("pw");
  var cv = document.getElementById("cv");
  var api = { ok: false, setTheme: function () {}, nudge: function () {}, focusOn: function () {} };
  window.MarsPlanet = api;

  function fail() {
    if (pw) pw.classList.add("nogl");
    var z = document.querySelector(".zoom");
    if (z) z.style.display = "none";
    var h = document.querySelector(".pw-hit");
    if (h) h.style.display = "none";
  }
  if (!pw || !cv || typeof THREE === "undefined") { fail(); return; }

  /* ----- Gaya: bersihkan elemen dekoratif, kanvas lebih besar, area sentuh terpisah ----- */
  var cleanStyle = document.createElement("style");
  cleanStyle.textContent =
    ".ghost,.rays{display:none!important}" +
    ".pw::before{display:none!important}" +
    ".pf{animation:none!important;overflow:visible!important}" +
    ".pw{overflow:visible!important}" +
    "#cv{left:-70%!important;top:-70%!important;width:240%!important;height:240%!important;inset:auto!important;pointer-events:none!important}" +
    ".pw-hit{position:absolute;inset:0;z-index:3;pointer-events:auto;touch-action:pan-y;cursor:grab}" +
    ".pw-hit:active{cursor:grabbing}" +
    "#pw{left:50%!important;margin:0!important;transform:translate(calc(-50% + var(--x,0px)),-50%) scale(var(--s,1))!important}" +
    "@media (min-width:701px){" +
    "#pw{top:36%!important;left:64%!important;width:min(72vmin,680px)!important;" +
    "transform:translate(calc(-50% + clamp(-10vw,var(--x,0px),10vw)),-50%) scale(var(--s,1))!important}" +
    "}";
  document.head.appendChild(cleanStyle);

  // area sentuh (seukuran planet) terpisah dari kanvas, supaya kanvas yang lebih besar tidak menangkap klik di sekitarnya
  var hit = document.createElement("div");
  hit.className = "pw-hit";
  hit.setAttribute("aria-hidden", "true");
  pw.querySelector(".pf").appendChild(hit);

  /* ----- Shader ----- */
  var VS = [
    "varying vec3 vPos;",
    "varying vec3 vN;",
    "varying vec3 vNO;",
    "varying vec3 vView;",
    "void main() {",
    "  vPos = position;",
    "  vNO = normal;",
    "  vN = normalize(normalMatrix * normal);",
    "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
    "  vView = -mv.xyz;",
    "  gl_Position = projectionMatrix * mv;",
    "}"
  ].join("\n");

  var FS_PLANET = `
uniform float uTime;
uniform float uLow;
uniform float uHasMap;
uniform sampler2D uMap;
uniform sampler2D uBump;
uniform float uHasBump;
uniform vec3 uSunObj;
uniform vec3 uSunView;
uniform vec3 uRim;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vNO;
varying vec3 vView;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0,0.0,0.0)), f.x),
        mix(hash(i + vec3(0.0,1.0,0.0)), hash(i + vec3(1.0,1.0,0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0,0.0,1.0)), hash(i + vec3(1.0,0.0,1.0)), f.x),
        mix(hash(i + vec3(0.0,1.0,1.0)), hash(i + vec3(1.0,1.0,1.0)), f.x), f.y),
    f.z);
}
float fbm4(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.02 + vec3(5.2, 1.3, 8.1);
    a *= 0.5;
  }
  return v;
}
float fbm3(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = p * 2.02 + vec3(5.2, 1.3, 8.1);
    a *= 0.5;
  }
  return v;
}
float H(vec3 p) {
  float c = fbm4(p * 1.6);
  float d = fbm3(p * 5.0 + c * 2.0);
  float n = noise(p * 14.0);
  float k = (n - 0.78) * 16.0;
  return c * 0.55 + d * 0.45 + exp(-k * k) * 0.028 - smoothstep(0.78, 0.92, n) * 0.03;
}
vec2 craters(vec3 p) {
  vec3 g = floor(p);
  vec3 f = fract(p);
  float dark = 0.0;
  float rim = 0.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      for (int k = -1; k <= 1; k++) {
        vec3 o = vec3(float(i), float(j), float(k));
        vec3 c = g + o;
        float h = hash(c);
        if (h > 0.6) {
          vec3 cp = o + vec3(hash(c + 1.7), hash(c + 3.1), hash(c + 5.3));
          float rad = 0.12 + 0.2 * hash(c + 7.9);
          float dd = length(f - cp) / rad;
          dark += 1.0 - smoothstep(0.0, 1.0, dd);
          rim += smoothstep(0.8, 1.0, dd) * (1.0 - smoothstep(1.0, 1.25, dd));
        }
      }
    }
  }
  return vec2(clamp(dark, 0.0, 1.0), clamp(rim, 0.0, 1.0));
}

void main() {
  vec3 q = normalize(vPos);
  vec3 sunO = normalize(uSunObj);

  // normal dari geometri (sudah memuat relief Olympus Mons)
  vec3 Nb = normalize(vNO);
  vec3 N = Nb;

  // bayangan kecil dari derau (hanya di desktop, dan hanya tanpa foto)
  if (uLow < 0.5 && uHasMap < 0.5) {
    float e = 0.012;
    float h0 = H(q);
    vec3 g = vec3(H(q + vec3(e,0.0,0.0)) - h0, H(q + vec3(0.0,e,0.0)) - h0, H(q + vec3(0.0,0.0,e)) - h0) / e;
    g -= dot(g, q) * q;
    N = normalize(Nb - g * 0.12);
  }

  // relief dari peta ketinggian (mars-bump.jpg), jika tersedia
  if (uHasMap > 0.5 && uHasBump > 0.5) {
    float uu = atan(q.z, q.x) / 6.2831853 + 0.5;
    float vv = asin(clamp(q.y, -1.0, 1.0)) / 3.1415927 + 0.5;
    float eb = 0.0015;
    float hL = texture2D(uBump, vec2(uu - eb, vv)).r;
    float hR = texture2D(uBump, vec2(uu + eb, vv)).r;
    float hD = texture2D(uBump, vec2(uu, vv - eb)).r;
    float hU = texture2D(uBump, vec2(uu, vv + eb)).r;
    vec2 gr = vec2(hR - hL, hU - hD);
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), q) + vec3(1e-4));
    vec3 B = cross(q, T);
    N = normalize(Nb - (gr.x * T + gr.y * B) * 4.0);
  }

  vec3 alb;
  if (uHasMap > 0.5) {
    // peta Mars (proyeksi equirectangular)
    float u = atan(q.z, q.x) / 6.2831853 + 0.5;
    float v = asin(clamp(q.y, -1.0, 1.0)) / 3.1415927 + 0.5;
    alb = texture2D(uMap, vec2(u, v)).rgb;
  } else {
    // cadangan: permukaan prosedural
    float c = fbm4(q * 1.6);
    float d = fbm3(q * 5.0 + c * 2.0);
    vec3 rust = vec3(0.60, 0.28, 0.14);
    vec3 bright = vec3(0.84, 0.53, 0.32);
    vec3 dark = vec3(0.22, 0.13, 0.11);
    vec3 ice = vec3(0.93, 0.94, 0.96);
    alb = mix(rust, bright, smoothstep(0.35, 0.75, d));
    alb = mix(alb, dark, (1.0 - smoothstep(0.38, 0.50, c)) * 0.85);
    if (uLow < 0.5) {
      vec2 cr = craters(q * 6.0);
      alb *= 1.0 - 0.45 * cr.x;
      alb += 0.10 * cr.y;
    }
    float lat = abs(q.y) + (fbm3(q * 6.0) - 0.5) * 0.12;
    alb = mix(alb, ice, smoothstep(0.84, 0.92, lat));
    if (uLow < 0.5) {
      float dust = smoothstep(0.55, 0.85, fbm3(q * 2.0 + vec3(uTime * 0.01, 0.0, 0.0))) * 0.25;
      alb = mix(alb, bright, dust);
    }
  }

  // detail halus agar tetap tajam saat di-zoom (hanya tanpa foto)
  if (uHasMap < 0.5) alb *= 0.94 + 0.12 * noise(q * 40.0);

  // pencahayaan dengan batas siang-malam yang lembut
  float term = smoothstep(-0.05, 0.22, dot(q, sunO));
  float dif = max(dot(N, sunO), 0.0) * term;
  vec3 col = alb * (dif * vec3(1.0, 0.95, 0.88) * 1.35 + vec3(0.012, 0.007, 0.01));
  // redup di tepi planet, supaya terlihat seperti bola
  float mu = max(dot(normalize(vN), normalize(vView)), 0.0);
  col *= 0.55 + 0.45 * pow(mu, 0.5);

  // atmosfer sangat tipis: hanya samar di tepi yang terkena cahaya
  vec3 nV = normalize(vN);
  vec3 vV = normalize(vView);
  float fr = pow(max(1.0 - dot(nV, vV), 0.0), 5.0);
  float litEdge = max(dot(nV, uSunView), 0.0);
  col += uRim * fr * 0.12 * litEdge;

  gl_FragColor = vec4(col, 1.0);
}`;

  // bulan: permukaan berbatu dan berkawah, pencahayaan sama dengan planet
  var FS_MOON = `
uniform vec3 uSunView;
uniform vec3 uTint;
uniform vec3 uCrater;
uniform float uCraterCos;
uniform float uCraterOn;
uniform float uSeed;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vView;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0,0.0,0.0)), f.x),
        mix(hash(i + vec3(0.0,1.0,0.0)), hash(i + vec3(1.0,1.0,0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0,0.0,1.0)), hash(i + vec3(1.0,0.0,1.0)), f.x),
        mix(hash(i + vec3(0.0,1.0,1.0)), hash(i + vec3(1.0,1.0,1.0)), f.x), f.y),
    f.z);
}

void main() {
  vec3 d = normalize(vPos);
  float g = noise(d * 7.0 + uSeed) * 0.6 + noise(d * 18.0 + uSeed * 1.7) * 0.4;
  vec3 alb = uTint * (0.72 + 0.56 * g);
  // kawah besar (Stickney di Phobos): bagian dalam lebih gelap
  float cd = dot(d, normalize(uCrater));
  float bowl = uCraterOn * smoothstep(uCraterCos, 1.0, cd);
  alb *= 1.0 - 0.35 * bowl;
  float dif = max(dot(normalize(vN), normalize(uSunView)), 0.0);
  vec3 col = alb * (dif * 1.25 + 0.035);
  gl_FragColor = vec4(col, 1.0);
}`;

  /* ----- Renderer, scene, kamera ----- */
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var mobile = window.innerWidth <= 700 || /Mobi|Android/i.test(navigator.userAgent);
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: cv,
      alpha: true,
      antialias: !mobile,
      powerPreference: "high-performance"
    });
  } catch (err) {
    fail();
    return;
  }

  var dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 2);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);

  // K: kanvas 2,4× ukuran planet. Jarak kamera dikalikan K agar ukuran planet di layar tetap sama,
  // sehingga cincin orbit tidak terpotong di tepi kanvas
  var K = 2.4;
  var DIST = 5.0 * K, DIST_MIN = 4.2 * K, DIST_MAX = 10.0 * K, DIST_SYS = 10.0 * K;
  var EXPLORE_DIST = 4.6, EXPLORE_MIN = 4.1;   // jarak dekat untuk melihat Olympus Mons (sudah termasuk K)
  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  var camDist = DIST, camDistT = DIST;
  camera.position.set(0, 0, camDist);

  var AX_X = new THREE.Vector3(1, 0, 0), AX_Y = new THREE.Vector3(0, 1, 0), AX_Z = new THREE.Vector3(0, 0, 1);
  var IDENT = new THREE.Quaternion();

  // tekstur sementara (1 piksel) sebelum foto selesai dimuat
  var placeholder = new THREE.DataTexture(new Uint8Array([150, 80, 45, 255]), 1, 1, THREE.RGBAFormat);
  placeholder.needsUpdate = true;
  var placeholderBump = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  placeholderBump.needsUpdate = true;

  var sunWorld = new THREE.Vector3(-0.75, 0.35, 0.55).normalize();
  var uniforms = {
    uTime: { value: 0 },
    uLow: { value: mobile ? 1 : 0 },
    uHasMap: { value: 0 },
    uMap: { value: placeholder },
    uBump: { value: placeholderBump },
    uHasBump: { value: 0 },
    uSunObj: { value: new THREE.Vector3() },
    uSunView: { value: new THREE.Vector3(0, 0, 1) },
    uRim: { value: new THREE.Vector3(1, 0.42, 0.17) }
  };

  /* ----- Memuat foto Mars dan peta relief ----- */
  function loadTex(url, done) {
    var img = new Image();
    img.onload = function () {
      var maxW = mobile ? 2048 : 4096;
      var w = Math.min(img.width, maxW);
      var h = Math.max(1, Math.round(w * img.height / img.width));
      var c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      var tex = new THREE.Texture(c);
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      done(tex);
    };
    img.onerror = function () { /* tetap pakai permukaan prosedural */ };
    img.src = url;
  }
  loadTex(TEXTURE_URL, function (tex) { uniforms.uMap.value = tex; uniforms.uHasMap.value = 1; });
  loadTex(BUMP_URL, function (tex) { uniforms.uBump.value = tex; uniforms.uHasBump.value = 1; });

  /* ----- Derau dan fungsi bantu ----- */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // arah dari lintang dan bujur (konvensi sama dengan peta: u dari bujur, v dari lintang)
  function dirFromLatLon(latDeg, lonDeg) {
    var la = latDeg * Math.PI / 180, lo = lonDeg * Math.PI / 180;
    return new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo));
  }

  function h3(x, y, z) {
    var s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    return s - Math.floor(s);
  }
  function vnoise(x, y, z) {
    var xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    var xf = x - xi, yf = y - yi, zf = z - zi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    var c000 = h3(xi, yi, zi), c100 = h3(xi + 1, yi, zi);
    var c010 = h3(xi, yi + 1, zi), c110 = h3(xi + 1, yi + 1, zi);
    var c001 = h3(xi, yi, zi + 1), c101 = h3(xi + 1, yi, zi + 1);
    var c011 = h3(xi, yi + 1, zi + 1), c111 = h3(xi + 1, yi + 1, zi + 1);
    var x00 = c000 + (c100 - c000) * u, x10 = c010 + (c110 - c010) * u;
    var x01 = c001 + (c101 - c001) * u, x11 = c011 + (c111 - c011) * u;
    var y0 = x00 + (x10 - x00) * v, y1 = x01 + (x11 - x01) * v;
    return y0 + (y1 - y0) * w;
  }
  function fbmCpu(x, y, z) {
    return vnoise(x, y, z) * 0.6 + vnoise(x * 2.1, y * 2.1, z * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3, z * 4.3) * 0.1;
  }

  /* ----- Olympus Mons: relief 3D pada permukaan bola ----- */
  var OLY_LAT = 18.65, OLY_LON = -133.8;
  var OLY_R = 0.088;   // jari-jari dasar (radian), sekitar 300 km dibagi jari-jari Mars
  var OLY_H = 0.07;    // tinggi (dilebih-lebihkan; aslinya sekitar 22 km)
  var P_OLY = dirFromLatLon(OLY_LAT, OLY_LON);

  // tinggi relief pada titik v (satuan bola): gunung perisai landai, kaldera di puncak, tepi kaldera sedikit naik
  function oxyHeight(v) {
    var ang = Math.acos(clamp(v.dot(P_OLY), -1, 1));
    var x = ang / OLY_R;
    if (x >= 1.2) return 0;
    var h = OLY_H * Math.pow(Math.max(0, 1 - x * x), 1.6);
    var t = clamp((0.2 - x) / 0.15, 0, 1);
    h -= OLY_H * 0.2 * t * t * (3 - 2 * t);
    h += OLY_H * 0.08 * Math.exp(-Math.pow((x - 0.22) / 0.05, 2));
    return h;
  }

  /* ----- Planet: geometri bola dengan relief Olympus Mons ----- */
  var segW = mobile ? 128 : 256, segH = mobile ? 64 : 128;
  var geo = new THREE.SphereGeometry(1, segW, segH);
  var gp = geo.attributes.position, gv = new THREE.Vector3();
  for (var gi = 0; gi < gp.count; gi++) {
    gv.fromBufferAttribute(gp, gi).normalize();
    var rr = 1 + 0.003 * (fbmCpu(gv.x * 3 + 1.7, gv.y * 3, gv.z * 3) - 0.5) + oxyHeight(gv);
    gp.setXYZ(gi, gv.x * rr, gv.y * rr, gv.z * rr);
  }
  gp.needsUpdate = true;
  geo.computeVertexNormals();

  // samakan normal pada titik duplikat di garis sambungan bola agar tidak ada garis terang
  (function smoothSeam() {
    var nrm = geo.attributes.normal, buckets = {}, i, key;
    var P = geo.attributes.position;
    for (i = 0; i < P.count; i++) {
      key = Math.round(P.getX(i) * 1e4) + "," + Math.round(P.getY(i) * 1e4) + "," + Math.round(P.getZ(i) * 1e4);
      (buckets[key] = buckets[key] || []).push(i);
    }
    Object.keys(buckets).forEach(function (k) {
      var list = buckets[k];
      if (list.length
