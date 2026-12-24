// Runs before the first paint (a classic blocking script, no imports): sets the saved language and direction so an
// Urdu page never flashes left-to-right. guitext.ts writes the value when the language changes.
(() => {
  try {
    const [tag, dir] = (localStorage.getItem("jamat.lang.html") ?? "").split(" ");
    if (tag && dir) {
      document.documentElement.lang = tag;
      document.documentElement.dir = dir;
    }
  } catch { /* storage unavailable: keep the default */ }
})();
