try {
  var s = localStorage.getItem("color-scheme");
  if (s === "light" || s === "dark") {
    document.documentElement.dataset.theme = s;
  } else {
    delete document.documentElement.dataset.theme;
  }
  var m = document.querySelectorAll('meta[name="color-scheme"]');
  for (var i = 0; i < m.length; i++) {
    m[i].content = s ?? "light dark";
  }
  var a = localStorage.getItem("maa-accent-color");
  if (a) {
    var P = {
      violet: ["#7c3aed", "#a78bfa", "#ffffff", "#09090b"],
      rose: ["#e11d48", "#fb7185", "#ffffff", "#09090b"],
      orange: ["#ea580c", "#fb923c", "#ffffff", "#09090b"],
      amber: ["#d97706", "#fbbf24", "#ffffff", "#09090b"],
      emerald: ["#059669", "#34d399", "#ffffff", "#09090b"],
      teal: ["#0d9488", "#2dd4bf", "#ffffff", "#09090b"],
      slate: ["#334155", "#cbd5e1", "#ffffff", "#09090b"],
    };
    var r = document.documentElement.style;
    if (P[a]) {
      r.setProperty("--primary-light", P[a][0]);
      r.setProperty("--primary-dark", P[a][1]);
      r.setProperty("--primary-foreground-light", P[a][2]);
      r.setProperty("--primary-foreground-dark", P[a][3]);
    } else if (/^#[0-9a-f]{6}$/i.test(a)) {
      r.setProperty("--primary-light", a);
      r.setProperty("--primary-dark", a);
    }
  }
} catch {
  // Ignore storage errors
}
