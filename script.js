/* =========================================================
   MARS — script.js
   Perbaikan:
   - Posisi planet mengikuti scroll dengan lebih responsif
   - Posisi planet dihitung ulang ketika layar berubah
   - Animasi bulan tetap berjalan
   - Animasi section dan angka tetap dipertahankan
   - Tema planet tetap mengikuti section
   ========================================================= */

(function () {
  "use strict";

  var $ = function (s) {
    return document.querySelector(s);
  };

  var qa = function (s) {
    return [].slice.call(document.querySelectorAll(s));
  };

  var reduce = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  var narrow = function () {
    return window.innerWidth <= 700;
  };

  var pw = $("#pw");

  if (!pw) return;

  var api = window.MarsPlanet || {
    setTheme: function () {},
    nudge: function () {}
  };

  /* ===== 1. Bulan yang mengorbit ===== */

  var moons = [
    {
      el: $("#m1"),
      a: 0.56,
      b: 0.15,
      sp: 0.6,
      size: 0.05,
      ph: 0,
      tl: -0.32,
      px: 0
    },
    {
      el: $("#m2"),
      a: 0.74,
      b: 0.22,
      sp: 0.3,
      size: 0.034,
      ph: 2.4,
      tl: -0.18,
      px: 0
    }
  ];

  var W = 0;

  function layout() {
    W = pw.offsetWidth;

    moons.forEach(function (m) {
      if (!m.el) return;

      m.px = m.size * W;
      m.el.style.width = m.px + "px";
      m.el.style.height = m.px + "px";
    });
  }

  /* ===== 2. Posisi planet dan tema section ===== */

  var secs = qa("section");
  var mids = [];
  var curIdx = -1;

  var rgbCur = [1, 0.42, 0.17];

  function hex(h) {
    return [
      parseInt(h.substr(1, 2), 16) / 255,
      parseInt(h.substr(3, 2), 16) / 255,
      parseInt(h.substr(5, 2), 16) / 255
    ];
  }

  function X(i) {
    return narrow()
      ? 0
      : (+secs[i].dataset.x || 0) *
        window.innerWidth * 0.24;
  }

  function S(i) {
    return +secs[i].dataset.s || 1;
  }

  function measure() {
    mids = secs.map(function (s) {
      return s.offsetTop + s.offsetHeight / 2;
    });
  }

  function planetTarget(sy) {
    var n = secs.length;

    if (!n) {
      return { x: 0, s: 1, i: 0 };
    }

    var c = sy + window.innerHeight * 0.5;

    if (c <= mids[0]) {
      return {
        x: X(0),
        s: S(0),
        i: 0
      };
    }

    if (c >= mids[n - 1]) {
      return {
        x: X(n - 1),
        s: S(n - 1),
        i: n - 1
      };
    }

    var i = 0;

    while (i < n - 2 && c > mids[i + 1]) {
      i++;
    }

    var distance = mids[i + 1] - mids[i];

    var t = distance > 0
      ? (c - mids[i]) / distance
      : 0;

    t = Math.max(0, Math.min(1, t));
    t = t * t * (3 - 2 * t);

    return {
      x: X(i) + (X(i + 1) - X(i)) * t,
      s: S(i) + (S(i + 1) - S(i)) * t,
      i: t < 0.5 ? i : i + 1
    };
  }

  function setTheme(i) {
    if (!secs[i] || i === curIdx) return;

    curIdx = i;

    var sec = secs[i];

    if (sec.dataset.c) {
      rgbCur = hex(sec.dataset.c);

      document.documentElement.style.setProperty(
        "--acc",
        sec.dataset.c
      );
    }

    api.setTheme(
      rgbCur,
      +(sec.dataset.t || 0.44)
    );
  }

  /* ===== 3. Judul, angka, dan animasi section ===== */

  qa("[data-split]").forEach(function (el) {
    var words = el.textContent.trim().split(/\s+/);

    el.innerHTML = words.map(function (w, i) {
      return (
        '<span class="w" style="--i:' +
        i +
        '">' +
        w +
        "</span>"
      );
    }).join(" ");
  });

  function count(sec) {
    qa(".c").forEach(function (el) {
      if (!sec.contains(el)) return;

      var to = +el.dataset.to;

      if (reduce) {
        el.textContent = String(to).replace("-", "−");
        return;
      }

      var t0 = null;

      function animate(t) {
        if (t0 === null) t0 = t;

        var k = Math.min(1, (t - t0) / 1700);
        var e = 1 - Math.pow(1 - k, 3);

        var jitter = k < 1
          ? (Math.random() - 0.5) *
            Math.abs(to) * 0.3 * (1 - k)
          : 0;

        el.textContent = String(
          Math.round(to * e + jitter)
        ).replace("-", "−");

        if (k < 1) {
          requestAnimationFrame(animate);
        }
      }

      requestAnimationFrame(animate);
    });
  }

  var thresholds = [];

  for (var th = 0; th <= 20; th++) {
    thresholds.push(th / 20);
  }

  var io = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (e) {
        var s = e.target;

        var vh = Math.min(
          e.boundingClientRect.height,
          window.innerHeight
        );

        var visible = vh > 0
          ? e.intersectionRect.height / vh
          : 0;

        var on = visible > 0.45;
        var was = s.classList.contains("in");

        s.classList.toggle("in", on);

        if (on && !was) {
          count(s);
        }
      });
    },
    { threshold: thresholds }
  );

  secs.forEach(function (s) {
    io.observe(s);
  });

  /* ===== 4. Animasi scroll dan planet ===== */

  var sy = window.scrollY;
  var lastSy = sy;

  var px = 0;
  var ps = 1;

  var nav = $("nav.top");

  var ghostEls = secs.map(function (s) {
    return s.querySelector(".ghost");
  });

  function frame() {
    sy += (window.scrollY - sy) * 0.08;

    api.nudge((sy - lastSy) * 0.00005);

    lastSy = sy;

    var tg = planetTarget(sy);

    var smooth = narrow() ? 0.12 : 0.10;

    px += (tg.x - px) * smooth;
    ps += (tg.s - ps) * smooth;

    pw.style.setProperty(
      "--x",
      px.toFixed(1) + "px"
    );

    pw.style.setProperty(
      "--s",
      ps.toFixed(3)
    );

    setTheme(tg.i);

    /* Orbit bulan */

    var t = performance.now() / 1000;
    var f = narrow() ? 0.78 : 1;

    moons.forEach(function (m) {
      if (!m.el) return;

      var ang = (reduce ? 0 : t) * m.sp + m.ph;

      var x = Math.cos(ang) * m.a * W * f;
      var y = Math.sin(ang) * m.b * W * f;

      var c = Math.cos(m.tl);
      var s = Math.sin(m.tl);

      var xr = x * c - y * s;
      var yr = x * s + y * c;

      var sc = 1 + 0.28 * Math.sin(ang);

      m.el.style.zIndex =
        Math.sin(ang) > 0 ? 3 : 1;

      m.el.style.transform =
        "translate(" +
        (W / 2 + xr - m.px / 2).toFixed(1) +
        "px," +
        (W / 2 + yr - m.px / 2).toFixed(1) +
        "px) scale(" +
        sc.toFixed(3) +
        ")";
    });

    /* Efek tulisan ghost */

    for (var g = 0; g < ghostEls.length; g++) {
      if (!ghostEls[g]) continue;

      ghostEls[g].style.transform =
        "translateX(" +
        (
          (mids[g] - sy - window.innerHeight * 0.5) *
          -0.12
        ).toFixed(1) +
        "px)";
    }

    if (nav) {
      nav.classList.toggle(
        "scrolled",
        window.scrollY > 40
      );
    }

    requestAnimationFrame(frame);
  }

  /* ===== 5. GSAP ===== */

  function gsapSetup() {
    if (!window.gsap || reduce) return;

    gsap.from("nav.top", {
      y: -18,
      opacity: 0,
      duration: 1.2,
      ease: "power3.out"
    });

    gsap.from("#cv", {
      opacity: 0,
      duration: 2.4,
      ease: "power2.out"
    });

    qa(".btn").forEach(function (b) {
      b.addEventListener("mouseenter", function () {
        gsap.to(b, {
          scale: 1.04,
          duration: 0.3,
          ease: "power2.out"
        });
      });

      b.addEventListener("mouseleave", function () {
        gsap.to(b, {
          scale: 1,
          duration: 0.4,
          ease: "power2.out"
        });
      });
    });
  }

  /* ===== 6. Resize ===== */

  window.addEventListener("resize", function () {
    layout();
    measure();

    var target = planetTarget(window.scrollY);

    px = target.x;
    ps = target.s;

    pw.style.setProperty(
      "--x",
      px.toFixed(1) + "px"
    );

    pw.style.setProperty(
      "--s",
      ps.toFixed(3)
    );

    setTheme(target.i);
  });

  window.addEventListener("load", function () {
    measure();
  });

  /* ===== 7. Start ===== */

  layout();
  measure();

  pw.style.transition = "none";

  var start = planetTarget(sy);

  px = start.x;
  ps = start.s;

  setTheme(start.i);
  gsapSetup();

  requestAnimationFrame(frame);

})();
