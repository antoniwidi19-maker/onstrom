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
    "#pw{left:50%!important;margin:0!important;transform:translate(calc(-50% + var(--x,0px)),calc(-50% + var(--sy,0px))) scale(var(--s,1))!important}" +
    "@media (min-width:701px){" +
    "#pw{top:36%!important;left:64%!important;width:min(72vmin,680px)!important;" +
    "transform:translate(calc(-50% + clamp(-10vw,var(--x,0px),10vw)),calc(-50% + var(--sy,0px))) scale(var(--s,1))!important}" +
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
      if (list.length < 2) return;
      var sx = 0, sy = 0, sz = 0;
      list.forEach(function (j) { sx += nrm.getX(j); sy += nrm.getY(j); sz += nrm.getZ(j); });
      var l = Math.hypot(sx, sy, sz) || 1;
      list.forEach(function (j) { nrm.setXYZ(j, sx / l, sy / l, sz / l); });
    });
    nrm.needsUpdate = true;
  })();

  var planetMat = new THREE.ShaderMaterial({ uniforms: uniforms, vertexShader: VS, fragmentShader: FS_PLANET });
  var planet = new THREE.Mesh(geo, planetMat);

  // penanda lokasi Olympus Mons di permukaan (ikut berputar bersama planet)
  var marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.018, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffb27a })
  );
  marker.position.copy(P_OLY).multiplyScalar(1 + OLY_H + 0.02);
  planet.add(marker);

  // hierarki: globe (orientasi bebas) > tiltGroup (kemiringan sumbu Mars) > planet dan bulan
  var globe = new THREE.Group();
  var tiltGroup = new THREE.Group();
  tiltGroup.add(planet);
  globe.add(tiltGroup);
  scene.add(globe);

  /* ----- Bulan: Phobos dan Deimos (skala visual, periode sesuai data) ----- */
  // Periode asli (detik) dari data NASA: Phobos 7 jam 39 menit, Deimos 30 jam 18 menit
  var PHOBOS_T = 27540, DEIMOS_T = 109080;
  var MOONS = [
    { name: "Phobos", orbit: 1.55, radius: 0.085, stretch: [1.2, 0.95, 0.85], incl: 0.018,
      period: 40, phase: 0.6, tint: [0.46, 0.41, 0.37], ampl: 0.18, seed: 3.1,
      crater: [1, 0.3, 0.2], craterR: 0.42, craterDepth: 0.12 },
    // periode Deimos sekitar 4 kali Phobos, sama seperti data asli
    { name: "Deimos", orbit: 2.45, radius: 0.048, stretch: [1.1, 1.0, 0.95], incl: 0.031,
      period: 40 * DEIMOS_T / PHOBOS_T, phase: 2.4, tint: [0.52, 0.48, 0.44], ampl: 0.12, seed: 7.7,
      crater: null, craterR: 0, craterDepth: 0 }
  ];

  function makeMoonMesh(m) {
    var g = new THREE.SphereGeometry(1, 40, 28);
    var pos = g.attributes.position;
    var v = new THREE.Vector3();
    var cdir = m.crater ? new THREE.Vector3(m.crater[0], m.crater[1], m.crater[2]).normalize() : null;
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      var n = fbmCpu(v.x * 2.2 + m.seed, v.y * 2.2, v.z * 2.2) - 0.5;
      var r = 1 + m.ampl * n;
      if (cdir) {
        var ang = v.angleTo(cdir);
        if (ang < m.craterR) {
          var t = ang / m.craterR;
          r -= m.craterDepth * (1 - t * t);
        }
      }
      v.multiplyScalar(r);
      v.x *= m.stretch[0] * m.radius;
      v.y *= m.stretch[1] * m.radius;
      v.z *= m.stretch[2] * m.radius;
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    var mat = new THREE.ShaderMaterial({
      uniforms: {
        uSunView: uniforms.uSunView,
        uTint: { value: new THREE.Vector3(m.tint[0], m.tint[1], m.tint[2]) },
        uCrater: { value: cdir ? cdir : new THREE.Vector3(0, 1, 0) },
        uCraterCos: { value: Math.cos(m.craterR) },
        uCraterOn: { value: cdir ? 1 : 0 },
        uSeed: { value: m.seed }
      },
      vertexShader: VS,
      fragmentShader: FS_MOON
    });
    return new THREE.Mesh(g, mat);
  }

  var orbitMats = [];
  MOONS.forEach(function (m) {
    m.mesh = makeMoonMesh(m);
    m.holder = new THREE.Group();
    m.holder.add(m.mesh);
    m.mesh.position.set(m.orbit, 0, 0);
    tiltGroup.add(m.holder);

    var pts = [];
    for (var k = 0; k <= 128; k++) {
      var a = k / 128 * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * m.orbit, 0, -Math.sin(a) * m.orbit));
    }
    var lineMat = new THREE.LineBasicMaterial({ color: 0xffe0c8, transparent: true, opacity: 0, depthWrite: false });
    var line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMat);
    line.rotation.x = m.incl;
    tiltGroup.add(line);
    orbitMats.push(lineMat);
  });

  // lingkaran lama dari versi sebelumnya disembunyikan, digantikan bulan 3D
  ["m1", "m2"].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.style.display = "none";
  });

  /* ----- Ukuran kanvas ----- */
  function resize() {
    var s = Math.max(120, pw.clientWidth) * K;
    renderer.setPixelRatio(Math.min(dpr, Math.max(0.8, 2048 / s)));
    renderer.setSize(s, s, false);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
  }
  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(pw);
  else window.addEventListener("resize", resize);

  /* ----- Panel informasi Olympus Mons, tombol, dan gaya ----- */
  var panelStyle = document.createElement("style");
  panelStyle.textContent =
    ".loc-card{cursor:pointer;transition:border-color .4s ease,transform .4s ease}" +
    ".loc-card:hover,.loc-card:focus-visible{border-color:rgba(255,106,43,.6);transform:translateY(-2px);outline:none}" +
    ".loc-panel{position:fixed;left:18px;top:92px;z-index:27;max-width:270px;padding:16px 18px;border-radius:10px;" +
    "background:rgba(12,10,20,.6);border:1px solid rgba(255,255,255,.12);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);" +
    "color:#eceaf2;font-family:'Manrope',system-ui,sans-serif;font-size:13px;line-height:1.55;transition:opacity .6s ease}" +
    ".loc-panel[hidden]{display:none}" +
    ".loc-panel h4{font-family:'Syne',system-ui,sans-serif;font-size:18px;margin-bottom:6px}" +
    ".loc-panel dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-family:'Space Mono',monospace;font-size:11px;letter-spacing:.06em;color:#a9a5b8}" +
    ".loc-panel dd{color:#eceaf2;margin:0}" +
    ".loc-panel p{margin-top:10px;color:#a9a5b8;font-size:12px}" +
    ".sim-ctrl{position:fixed;left:18px;bottom:22px;z-index:26;display:flex;flex-wrap:wrap;gap:8px;max-width:calc(100vw - 150px)}" +
    ".sim-ctrl button{min-width:44px;height:34px;padding:0 12px;border-radius:3px;border:1px solid rgba(255,255,255,.16);" +
    "background:rgba(12,10,20,.55);color:#eceaf2;font-family:'Space Mono',ui-monospace,Menlo,monospace;font-size:10px;" +
    "letter-spacing:.14em;text-transform:uppercase;cursor:pointer;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);" +
    "transition:border-color .3s,background .3s}" +
    ".sim-ctrl button:hover,.sim-ctrl button:focus-visible{border-color:#ff6a2b;outline:none}" +
    ".sim-ctrl button[aria-pressed=\"false\"]{color:#8b8798}" +
    ".sys-btn{position:fixed;right:70px;bottom:22px;z-index:26;padding:9px 14px;border-radius:3px;" +
    "border:1px solid rgba(255,255,255,.16);background:rgba(12,10,20,.55);color:#eceaf2;" +
    "font-family:'Space Mono',ui-monospace,Menlo,monospace;font-size:10px;letter-spacing:.18em;" +
    "text-transform:uppercase;cursor:pointer;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);" +
    "transition:border-color .3s,background .3s}" +
    ".sys-btn:hover,.sys-btn:focus-visible{border-color:#ff6a2b;outline:none}" +
    ".sys-note{position:fixed;right:70px;bottom:62px;z-index:26;max-width:260px;" +
    "font-family:'Space Mono',ui-monospace,Menlo,monospace;font-size:9px;letter-spacing:.12em;line-height:1.5;" +
    "text-transform:uppercase;color:#a9a5b8;text-align:right;opacity:0;transition:opacity .4s ease;pointer-events:none}" +
    ".sys-note.on{opacity:1}" +
    "@media (max-width:700px){.sys-btn,.sys-note{right:18px}}";
  document.head.appendChild(panelStyle);

  var panel = document.createElement("div");
  panel.className = "loc-panel";
  panel.hidden = true;
  panel.innerHTML =
    "<h4>Olympus Mons</h4>" +
    "<dl><dt>Ketinggian</dt><dd>sekitar 22 km</dd>" +
    "<dt>Diameter dasar</dt><dd>sekitar 600 km</dd>" +
    "<dt>Kaldera</dt><dd>sekitar 80 km</dd></dl>" +
    "<p>Gunung berapi perisai terbesar di tata surya. Lerengnya landai karena terbentuk dari lava yang mengalir berulang kali.</p>" +
    "<p>Relief dalam visualisasi ini dilebih-lebihkan agar terlihat.</p>";
  document.body.appendChild(panel);

  var ctrlBox = document.createElement("div");
  ctrlBox.className = "sim-ctrl";
  ctrlBox.innerHTML =
    '<button type="button" id="simPlay">Jeda</button>' +
    '<button type="button" id="simSpeed">1×</button>' +
    '<button type="button" id="simAuto" aria-pressed="true">Auto</button>' +
    '<button type="button" id="simOrbit" aria-pressed="true">Orbit</button>' +
    '<button type="button" id="simOly">Olympus</button>' +
    '<button type="button" id="simPlanet">Planet</button>' +
    '<button type="button" id="simReset">Reset</button>';
  document.body.appendChild(ctrlBox);

  var sysBtn = document.createElement("button");
  sysBtn.type = "button";
  sysBtn.className = "sys-btn";
  sysBtn.textContent = "Lihat sistem";
  sysBtn.setAttribute("aria-pressed", "false");
  document.body.appendChild(sysBtn);

  var sysNote = document.createElement("div");
  sysNote.className = "sys-note";
  sysNote.textContent = "Skala visual, bukan ukuran dan jarak sebenarnya";
  document.body.appendChild(sysNote);

  var $ = function (id) { return document.getElementById(id); };
  var simPlay = $("simPlay"), simSpeed = $("simSpeed"), simAuto = $("simAuto"), simOrbit = $("simOrbit");
  var simOly = $("simOly"), simPlanet = $("simPlanet"), simReset = $("simReset");

  /* ----- Keadaan simulasi ----- */
  var paused = false, orbitOn = true, autoOn = true, speedIdx = 1, systemView = false;
  var SPEEDS = [0.5, 1, 2, 4];
  var autoRate = reduce ? 0 : 0.05;     // rotasi harian Mars (rad/detik)
  var simT = 0;                          // waktu simulasi bulan (detik)
  var mode = "free";                     // "free" | "goto" | "return"
  var goal = null;                       // lokasi tujuan saat mode "goto"
  var dragging = false, lastX = 0, lastY = 0, pinch = 0, lastInteract = -10;
  var mom = { x: 0, y: 0 };              // momentum rotasi (rad per frame)
  var pts = {};
  var DRAG_K = 0.0055;                   // rad per piksel seret

  function count() { return Object.keys(pts).length; }
  function pinchDist() {
    var ids = Object.keys(pts);
    var a = pts[ids[0]], b = pts[ids[1]];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  function zoomBy(k) {
    var lo = mode === "goto" ? EXPLORE_MIN : DIST_MIN;
    camDistT = clamp(camDistT * k, lo, DIST_MAX);
  }

  // putar globe dengan sudut (rad) di sekitar sumbu layar X dan Y
  function applyDelta(ax, ay) {
    var qx = new THREE.Quaternion().setFromAxisAngle(AX_X, ax);
    var qy = new THREE.Quaternion().setFromAxisAngle(AX_Y, ay);
    globe.quaternion.premultiply(qy.multiply(qx));
  }

  function setPanel(on) { panel.hidden = !on; }

  function cancelGoto() {
    if (mode === "goto") {
      mode = "free";
      goal = null;
      setPanel(false);
      camDistT = clamp(camDistT, DIST_MIN, DIST_MAX);
    }
  }

  // kamera menuju lokasi di planet, dengan transisi halus
  function gotoLoc(latDeg, lonDeg, dist, showPanel) {
    goal = { P: dirFromLatLon(latDeg, lonDeg), panel: !!showPanel };
    mode = "goto";
    mom.x = 0; mom.y = 0;
    camDistT = dist;
    setPanel(!!showPanel);
    lastInteract = performance.now() / 1000;
  }

  function returnToPlanet() {
    goal = null;
    mode = "return";
    mom.x = 0; mom.y = 0;
    setPanel(false);
    camDistT = systemView ? DIST_SYS : DIST;
  }

  function resetAll() {
    returnToPlanet();
    autoOn = true;
    paused = false;
    orbitOn = true;
    speedIdx = 1;
    simPlay.textContent = "Jeda";
    simSpeed.textContent = "1×";
    simAuto.setAttribute("aria-pressed", "true");
    simOrbit.setAttribute("aria-pressed", "true");
  }

  /* ----- Tombol kontrol ----- */
  simPlay.addEventListener("click", function () {
    paused = !paused;
    simPlay.textContent = paused ? "Main" : "Jeda";
  });
  simSpeed.addEventListener("click", function () {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    simSpeed.textContent = SPEEDS[speedIdx] + "×";
  });
  simAuto.addEventListener("click", function () {
    autoOn = !autoOn;
    simAuto.setAttribute("aria-pressed", autoOn ? "true" : "false");
  });
  simOrbit.addEventListener("click", function () {
    orbitOn = !orbitOn;
    simOrbit.setAttribute("aria-pressed", orbitOn ? "true" : "false");
  });
  simOly.addEventListener("click", function () {
    systemView = false;
    sysBtn.textContent = "Lihat sistem";
    sysBtn.setAttribute("aria-pressed", "false");
    sysNote.classList.remove("on");
    gotoLoc(OLY_LAT, OLY_LON, EXPLORE_DIST, true);
  });
  simPlanet.addEventListener("click", returnToPlanet);
  simReset.addEventListener("click", resetAll);

  sysBtn.addEventListener("click", function () {
    systemView = !systemView;
    cancelGoto();
    camDistT = systemView ? DIST_SYS : DIST;
    sysBtn.textContent = systemView ? "Kembali" : "Lihat sistem";
    sysBtn.setAttribute("aria-pressed", systemView ? "true" : "false");
    sysNote.classList.toggle("on", systemView);
  });

  // kartu di bagian Fakta: Olympus Mons dan Valles Marineris
  var LOC = {
    "Olympus Mons": { lat: OLY_LAT, lon: OLY_LON, panel: true },
    "Valles Marineris": { lat: -8.5, lon: -68, panel: false }
  };
  document.querySelectorAll("#menarik .card").forEach(function (card) {
    var b = card.querySelector("b");
    var name = b && b.textContent.trim();
    if (!name || !LOC[name]) return;
    card.classList.add("loc-card");
    card.setAttribute("role", "button");
    card.setAttribute("tabindex", "0");
    card.setAttribute("aria-label", "Lihat " + name + " di planet");
    var go = function () { gotoLoc(LOC[name].lat, LOC[name].lon, EXPLORE_DIST, LOC[name].panel); };
    card.addEventListener("click", go);
    card.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); }
    });
  });

  /* ----- Seret, momentum, dan cubit (rotasi bebas 360°) ----- */
  hit.addEventListener("pointerdown", function (e) {
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    try { hit.setPointerCapture(e.pointerId); } catch (err) {}
    if (count() === 1) {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      mom.x = 0; mom.y = 0;
      cancelGoto();
      mode = "free";
      lastInteract = performance.now() / 1000;
    }
    if (count() === 2) { dragging = false; pinch = pinchDist(); }
  });

  hit.addEventListener("pointermove", function (e) {
    if (!pts[e.pointerId]) return;
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (count() === 2) {
      var d = pinchDist();
      if (pinch > 0) zoomBy(pinch / d);
      pinch = d;
      return;
    }
    if (dragging) {
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      var ax = dy * DRAG_K, ay = dx * DRAG_K;
      applyDelta(ax, ay);
      mom.x = ax;
      mom.y = ay;
      lastInteract = performance.now() / 1000;
    }
  });

  function endPointer(e) {
    delete pts[e.pointerId];
    var left = count();
    if (left === 0) dragging = false;
    if (left === 1) {
      var k = Object.keys(pts)[0];
      dragging = true;
      lastX = pts[k].x;
      lastY = pts[k].y;
    }
    if (left < 2) pinch = 0;
    lastInteract = performance.now() / 1000;
  }
  hit.addEventListener("pointerup", endPointer);
  hit.addEventListener("pointercancel", endPointer);

  hit.addEventListener("wheel", function (e) {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomBy(e.deltaY > 0 ? 1.08 : 0.92);
  }, { passive: false });

  function bind(id, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener("click", fn);
  }
  bind("zin", function () { zoomBy(0.85); });
  bind("zout", function () { zoomBy(1.18); });
  bind("zreset", function () { returnToPlanet(); });

  // arah cahaya ikut gerakan mouse
  window.addEventListener("pointermove", function (e) {
    if (reduce) return;
    var x = e.clientX / window.innerWidth - 0.5;
    var y = e.clientY / window.innerHeight - 0.5;
    sunWorld.set(-0.75 + x * 0.5, 0.35 - y * 0.4, 0.55).normalize();
  }, { passive: true });

  /* ----- Antarmuka untuk script.js ----- */
  var tiltBase = 0.44, tilt = 0.44;
  api.setTheme = function (rgb, t) {
    uniforms.uRim.value.set(rgb[0], rgb[1], rgb[2]);
    tiltBase = t;
  };
  api.nudge = function (amount) {
    mom.y = clamp(mom.y + amount, -0.05, 0.05);
  };
  api.focusOn = function (lat, lon) { gotoLoc(lat, lon, EXPLORE_DIST, false); };

  /* ----- Gerak naik-turun planet mengikuti scroll ----- */
  // Planet naik perlahan saat halaman di-scroll ke bawah, dan turun lagi saat scroll ke atas.
  // Nilai dihaluskan (easing) di setiap frame, jadi tidak melompat.
  var scrollLift = 0;
  function scrollTarget() {
    if (reduce) return 0;
    var maxRise = window.innerHeight * (mobile ? 0.22 : 0.45);
    return -Math.min(window.scrollY * 0.35, maxRise);
  }

  /* ----- Loop render (berbasis delta time) ----- */
  var q = new THREE.Quaternion(), goalQ = new THREE.Quaternion(), vTmp = new THREE.Vector3();
  var running = true, rafId = 0;
  var last = performance.now(), t0 = last, ema = 1 / 60, frames = 0;

  function frame(now) {
    if (!running) return;
    rafId = requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    var t = (now - t0) / 1000;
    var f60 = dt * 60;                              // faktor untuk kecepatan konsisten di semua perangkat
    var nowS = now / 1000;

    // momentum setelah seret dilepas
    if (mode === "free" && !dragging && (Math.abs(mom.x) + Math.abs(mom.y)) > 0.00005) {
      applyDelta(mom.x, mom.y);
      var decay = Math.pow(0.93, f60);
      mom.x *= decay;
      mom.y *= decay;
    }

    // rotasi harian Mars: berhenti saat jeda, saat berinteraksi, atau saat menuju lokasi
    var idle = nowS - lastInteract > 2.5;
    if (mode === "free" && autoOn && !paused && !dragging && idle) {
      planet.rotation.y += autoRate * dt * SPEEDS[speedIdx];
    }

    // menuju lokasi (Olympus Mons, dll.): putaran harian dihentikan agar lokasi tetap di depan
    if (mode === "goto" && goal) {
      planet.rotation.y *= Math.pow(0.92, f60);
      vTmp.copy(goal.P).applyAxisAngle(AX_Y, planet.rotation.y).applyAxisAngle(AX_Z, tilt);
      goalQ.setFromUnitVectors(vTmp.normalize(), AX_Z);
      globe.quaternion.slerp(goalQ, 1 - Math.pow(0.94, f60));
    }

    // kembali ke tampilan planet utuh
    if (mode === "return") {
      globe.quaternion.slerp(IDENT, 1 - Math.pow(0.92, f60));
      planet.rotation.y *= Math.pow(0.95, f60);
      if (globe.quaternion.angleTo(IDENT) < 0.003) mode = "free";
    }

    // kemiringan sumbu dan jarak kamera mengikuti target dengan halus
    tilt += (tiltBase - tilt) * (1 - Math.pow(0.95, f60));
    tiltGroup.rotation.z = tilt;
    camDist += (camDistT - camDist) * (1 - Math.pow(0.92, f60));
    camera.position.set(0, 0, camDist);

    // gerak naik-turun mengikuti scroll (dihaluskan)
    scrollLift += (scrollTarget() - scrollLift) * (1 - Math.pow(0.9, f60));
    pw.style.setProperty("--sy", scrollLift.toFixed(1) + "px");
    uniforms.uTime.value = t;

    // bulan mengorbit sesuai periode (dihentikan saat jeda)
    simT += dt * (reduce || paused ? 0 : SPEEDS[speedIdx]);
    MOONS.forEach(function (m) {
      m.holder.rotation.set(m.incl, m.phase + Math.PI * 2 * simT / m.period, 0);
    });
    var orbitTarget = orbitOn ? (systemView ? 0.22 : 0.08) : 0;
    orbitMats.forEach(function (mat) {
      mat.opacity += (orbitTarget - mat.opacity) * (1 - Math.pow(0.92, f60));
    });

    // arah matahari di ruang objek (ikut seluruh orientasi) dan di ruang kamera
    planet.getWorldQuaternion(q).invert();
    uniforms.uSunObj.value.copy(sunWorld).applyQuaternion(q);
    camera.updateMatrixWorld();
    uniforms.uSunView.value.copy(sunWorld).transformDirection(camera.matrixWorldInverse);

    renderer.render(scene, camera);

    // turunkan resolusi otomatis kalau frame rate rendah
    ema = ema * 0.95 + dt * 0.05;
    if (++frames % 90 === 0 && ema > 1 / 36 && dpr > 0.8) {
      dpr = Math.max(0.8, dpr - 0.1);
      renderer.setPixelRatio(dpr);
      resize();
    }
  }

  // hemat baterai: berhenti saat tab tidak dilihat
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      running = false;
      cancelAnimationFrame(rafId);
    } else if (!running) {
      running = true;
      last = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  });

  cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); fail(); });

  api.ok = true;
  rafId = requestAnimationFrame(frame);
})();
