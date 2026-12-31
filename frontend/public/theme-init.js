(function () {
  try {
    var t = localStorage.getItem("pagar-theme");
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.content = t === "light" || t === "dark" ? t : "light dark";
    }
    var isDark =
      t === "dark" ||
      (t !== "light" &&
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", Boolean(isDark));
  } catch (e) {}
})();
