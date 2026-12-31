import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(root, "dist");
const gamesRoot = resolve(root, "games");
const games = JSON.parse(readFileSync(resolve(root, "games.json"), "utf8")).games;
const npmCli = resolve(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
const buildId = process.env.BUILD_ID || process.env.GITHUB_SHA?.slice(0, 12) || (process.env.CI ? `build-${Date.now()}` : "dev");
let spaFallback;

function removeOutput(path) {
  if (!existsSync(path)) return;
  if (process.platform === "win32") {
    try {
      execFileSync("cmd", ["/c", "if", "exist", path, "rd", "/s", "/q", path], { stdio: "ignore" });
    } catch {
      // dist 目录本身被外部进程占用（如本地预览服务的工作目录/句柄）时降级：
      // 清空全部内容而保留目录本身，vite emptyOutDir 随后会再清空并完整重建，产物正确性不受影响。
      for (const entry of readdirSync(path)) {
        rmSync(resolve(path, entry), { recursive: true, force: true });
      }
    }
  } else {
    execFileSync("rm", ["-rf", path], { stdio: "ignore" });
  }
}

const SKIPPED = new Set(["node_modules", "dist", "tests", "test", "__tests__"]);

function copyGame(source, destination, exclude = []) {
  const skipped = new Set([...SKIPPED, ...exclude]);
  cpSync(source, destination, {
    recursive: true,
    filter: (src) => {
      if (src === source) return true;
      const top = relative(source, src).split(sep)[0];
      if (!top || top === "..") return true;
      return !skipped.has(top) && !top.startsWith(".");
    },
  });
}

function runNpm(args, cwd, execPath = process.execPath) {
  const options = { cwd, stdio: "inherit" };
  const cli = resolve(dirname(execPath), "node_modules", "npm", "bin", "npm-cli.js");
  if (process.platform === "win32") {
    execFileSync(execPath, [existsSync(cli) ? cli : npmCli, ...args], options);
  } else {
    execFileSync("npm", args, options);
  }
}

/** 子游戏若自带 node_modules，优先用钉在目录内的 Node 构建，避免宿主 Node 版本过旧 */
function resolveGameExecPath(source) {
  if (process.platform !== "win32") return process.execPath;
  const pinned = resolve(source, "node-tool", "node.exe");
  return existsSync(pinned) ? pinned : process.execPath;
}

// ==================== 全局统计与广告标签注入总开关 ====================
// 优先级：环境变量显式指定 > 默认配置。设为 false 或 "0" 或 "false" 即停用。
const enableAnalytics = process.env.ENABLE_ANALYTICS !== "false" && process.env.ENABLE_ANALYTICS !== "0";
const gaMeasurementId = process.env.GA_MEASUREMENT_ID || "G-D67E3XTNSS";

const enableAds = process.env.ENABLE_ADS !== "false" && process.env.ENABLE_ADS !== "0";
const adClientId = process.env.ADSENSE_CLIENT_ID || "";

function buildGlobalSiteTags() {
  const tags = [];

  if (enableAnalytics && gaMeasurementId) {
    tags.push(`
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=${gaMeasurementId}"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', '${gaMeasurementId}');
  </script>`);
  }

  if (enableAds && adClientId) {
    tags.push(`
  <!-- Google AdSense -->
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adClientId}" crossorigin="anonymous"></script>`);
  }

  return tags.join("\n");
}

function buildAdsterraResponsiveBannerHtml(extraStyle = "") {
  return `
  <div class="doin-ad-banner" aria-label="Advertisement" style="display:flex;justify-content:center;align-items:center;${extraStyle}">
    <script>
      (function(){
        var isDesktop = window.matchMedia && window.matchMedia('(min-width: 768px)').matches;
        window.atOptions = isDesktop
          ? { key: '674d944624296007d34999b74e5f70a8', format: 'iframe', height: 90, width: 728, params: {} }
          : { key: '34264bbbd7b6b7e424970d3bcffb2fb2', format: 'iframe', height: 50, width: 320, params: {} };
        var src = isDesktop
          ? 'https://bauval.org/22/674d944624296007d34999b74e5f70a8'
          : 'https://bauval.org/22/34264bbbd7b6b7e424970d3bcffb2fb2';
        document.write('<scr' + 'ipt data-cfasync="false" src="' + src + '"></scr' + 'ipt>');
      })();
    </script>
  </div>`;
}

function buildAdsterraHomeNativeHtml() {
  return `
  <div class="doin-ad-native" aria-label="Advertisement" style="width:min(100%,1280px);margin:0 auto 24px;padding:0 16px;">
    <script async fetchpriority="high" data-cfasync="false" src="https://bauval.org/21/ccb6143ee3b61d411dc79791cf410621"></script>
    <div id="container-ccb6143ee3b61d411dc79791cf410621"></div>
  </div>`;
}

function buildAdsterraGameMobileStickyHtml() {
  return `
  <div class="doin-ad-mobile-sticky" aria-label="Advertisement" style="position:fixed;left:0;right:0;bottom:env(safe-area-inset-bottom,0px);z-index:9999;display:flex;justify-content:center;pointer-events:none;">
    <div style="pointer-events:auto;width:320px;height:50px;">
      <script>
        (function(){
          if (!window.matchMedia || !window.matchMedia('(max-width: 767.98px)').matches) return;
          window.atOptions = { key: '34264bbbd7b6b7e424970d3bcffb2fb2', format: 'iframe', height: 50, width: 320, params: {} };
          document.write('<scr' + 'ipt data-cfasync="false" src="https://bauval.org/22/34264bbbd7b6b7e424970d3bcffb2fb2"></scr' + 'ipt>');
        })();
      </script>
    </div>
  </div>`;
}

function preRenderGameGrid(directory) {
  const indexHtmlPath = resolve(directory, "index.html");
  if (!existsSync(indexHtmlPath)) return;
  let html = readFileSync(indexHtmlPath, "utf8");
  const targetTag = '<section class="game-grid" id="game-grid" aria-label="Game list">';
  if (!html.includes(targetTag)) return;

  const cardsHtml = games.filter(g => !g.comingSoon).map(g => {
    const titleEn = g.en?.title || g.title;
    const titleZh = g.title;
    return `      <a class="game-card" href="${g.url}" aria-label="${titleEn}">
        <picture class="game-card__picture">
          <img class="game-card__cover" src="${g.cover}" alt="${titleEn}" width="640" height="640" loading="lazy" decoding="async">
        </picture>
        <span class="game-card__title">${titleZh}</span>
      </a>`;
  }).join("\n");

  const regex = /<section class="game-grid" id="game-grid" aria-label="Game list">[\s\S]*?<\/section>/;
  const replacement = `${targetTag}\n${cardsHtml}\n      <noscript><p class="noscript-msg">JavaScript is required for search and filtering.</p></noscript>\n    </section>`;

  if (regex.test(html)) {
    html = html.replace(regex, replacement);
    writeFileSync(indexHtmlPath, html, "utf8");
    console.log(`Pre-rendered ${games.filter(g => !g.comingSoon).length} game cards into ${indexHtmlPath}`);
  }
}

const GLOBAL_SITE_TAGS = buildGlobalSiteTags();

function injectGlobalSiteTags(directory) {
  if (!GLOBAL_SITE_TAGS.trim()) return;

  for (const entry of readdirSync(directory)) {
    const path = resolve(directory, entry);
    if (statSync(path).isDirectory()) {
      injectGlobalSiteTags(path);
      continue;
    }
    if (!entry.endsWith(".html")) continue;
    let html = readFileSync(path, "utf8");
    if (html.includes("<head>") && !html.includes("googletagmanager.com") && !html.includes("pagead2.googlesyndication.com")) {
      html = html.replace("<head>", `<head>${GLOBAL_SITE_TAGS}`);
      writeFileSync(path, html);
    }
  }
}

function injectAdsterraUnits(directory) {
  if (!enableAds) return;

  const homeIndex = resolve(directory, "index.html");
  if (existsSync(homeIndex)) {
    let html = readFileSync(homeIndex, "utf8");
    let changed = false;
    if (html.includes("</header>") && !html.includes("doin-ad-banner")) {
      html = html.replace("</header>", `</header>${buildAdsterraResponsiveBannerHtml("margin:0 auto 20px;")}`);
      changed = true;
    }
    if (html.includes('<footer class="site-footer">') && !html.includes("doin-ad-native")) {
      html = html.replace('<footer class="site-footer">', `${buildAdsterraHomeNativeHtml()}\n  <footer class="site-footer">`);
      changed = true;
    }
    if (changed) writeFileSync(homeIndex, html, "utf8");
  }

  function injectSubgames(dir) {
    for (const entry of readdirSync(dir)) {
      const path = resolve(dir, entry);
      if (statSync(path).isDirectory()) {
        injectSubgames(path);
        continue;
      }
      if (!entry.endsWith(".html")) continue;
      if (path === homeIndex) continue;
      let html = readFileSync(path, "utf8");
      if (html.includes("</body>") && !html.includes("doin-ad-mobile-sticky")) {
        html = html.replace("</body>", `${buildAdsterraGameMobileStickyHtml()}\n</body>`);
        writeFileSync(path, html, "utf8");
      }
    }
  }

  injectSubgames(directory);
}

function rewriteBuildVersion(directory) {
  const extensions = new Set([".css", ".html", ".js", ".mjs"]);
  for (const entry of readdirSync(directory)) {
    const path = resolve(directory, entry);
    if (statSync(path).isDirectory()) {
      rewriteBuildVersion(path);
      continue;
    }
    if (!extensions.has(path.slice(path.lastIndexOf(".")))) continue;
    const source = readFileSync(path, "utf8");
    const rewritten = source.replaceAll("?v=dev", `?v=${buildId}`);
    if (rewritten !== source) writeFileSync(path, rewritten);
  }
}

removeOutput(output);
mkdirSync(output, { recursive: true });

for (const entry of ["assets", "css", "js"]) {
  cpSync(resolve(root, entry), resolve(output, entry), { recursive: true });
}
for (const file of ["index.html", "games.json", "robots.txt"]) {
  cpSync(resolve(root, file), resolve(output, file));
}

for (const game of games) {
  if (game.comingSoon) continue;
  const source = resolve(gamesRoot, game.slug);
  if (!existsSync(source)) throw new Error("Missing source for published game: " + game.slug);

  const packageFile = resolve(source, "package.json");
  const staticIndex = resolve(source, "index.html");
  const destination = resolve(output, game.slug);
  if (existsSync(packageFile)) {
    const packageJson = JSON.parse(readFileSync(packageFile, "utf8"));
    if (!packageJson.scripts || !packageJson.scripts.build) throw new Error("No build script for game: " + game.slug);
    if (process.env.CI || !existsSync(resolve(source, "node_modules"))) {
      runNpm(["ci"], source, resolveGameExecPath(source));
    }
    const built = resolve(source, "dist");
    removeOutput(built);
    runNpm(["run", "build"], source, resolveGameExecPath(source));
    if (!existsSync(resolve(built, "index.html"))) throw new Error("Build produced no index.html for game: " + game.slug);
    cpSync(built, destination, { recursive: true });
  } else if (existsSync(staticIndex)) {
    copyGame(source, destination, game.exclude);
  } else {
    throw new Error("Game needs index.html or package.json: " + game.slug);
  }

  if (game.spa) {
    const index = resolve(destination, "index.html");
    if (spaFallback) throw new Error("Only one history-mode SPA fallback is supported by GitHub Pages");
    cpSync(index, resolve(destination, "404.html"));
    const routesDir = resolve(source, "src", "routes");
    const routes = Array.isArray(game.spaRoutes)
      ? game.spaRoutes
      : existsSync(routesDir)
        ? readdirSync(routesDir)
            .filter((f) => f.endsWith(".tsx") && f !== "__root.tsx" && f !== "index.tsx")
            .map((f) => f.slice(0, -4))
        : [];
    for (const route of routes) {
      const cleanRoute = route.replace(/^\/+|\/+$/g, "");
      if (cleanRoute) cpSync(index, resolve(destination, `${cleanRoute}.html`));
    }
    spaFallback = index;
  }
}

if (spaFallback) cpSync(spaFallback, resolve(output, "404.html"));

injectGlobalSiteTags(output);
preRenderGameGrid(output);
injectAdsterraUnits(output);
rewriteBuildVersion(output);

execFileSync("node", [resolve(root, "scripts/gen-sitemap.mjs"), resolve(output, "sitemap.xml")], { stdio: "inherit" });
console.log(`Built static site: ${output} (build ${buildId})`);
