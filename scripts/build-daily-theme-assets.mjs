import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(rootDir, "public");
const themesDir = path.join(publicDir, "assets", "themes");
const playwrightPath =
  process.env.PLAYWRIGHT_MODULE ||
  "C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright";
const browserExecutable =
  process.env.BROWSER_EXECUTABLE ||
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

const photoThemes = [
  ["watercolor-morning", "golden-dawn.webp"],
  ["alpine-journal", "alpine-mist.webp"],
  ["rose-editorial", "rose-summit.webp"],
  ["glacier-line", "blue-ice.webp"],
  ["botanical-notes", "green-botany.webp"],
  ["quiet-study", "quiet-glacier.webp"],
  ["snow-poetry", "snow-branch.webp"],
];

const pexelsThemes = [
  ["lake-moraine-01", "417074", "50% 50%", "54% 48%"],
  ["morning-market-02", "31921460", "50% 50%", "52% 48%"],
  ["old-town-03", "20053542", "50% 48%", "56% 42%"],
  ["waterfall-04", "210186", "50% 46%", "58% 45%"],
  ["market-vegetables-05", "29487648", "50% 50%", "52% 48%"],
  ["cafe-outdoor-06", "30858979", "50% 50%", "52% 48%"],
  ["dubai-fog-07", "325185", "50% 46%", "54% 43%"],
  ["old-town-08", "6459923", "50% 48%", "56% 45%"],
  ["market-food-09", "25078478", "50% 48%", "52% 44%"],
  ["mountain-stars-10", "355465", "50% 45%", "52% 42%"],
  ["night-neon-11", "30315838", "50% 48%", "55% 45%"],
  ["old-town-12", "1666025", "50% 46%", "55% 43%"],
  ["lake-panorama-13", "358482", "50% 50%", "52% 48%"],
  ["rain-street-14", "14701909", "50% 48%", "54% 45%"],
  ["green-railway-15", "34950", "50% 50%", "53% 48%"],
  ["old-town-16", "37505438", "50% 45%", "55% 42%"],
  ["night-pizzeria-17", "30129374", "50% 50%", "54% 48%"],
  ["autumn-path-18", "1591447", "50% 45%", "51% 42%"],
  ["old-town-19", "3049347", "50% 44%", "54% 41%"],
  ["rain-traffic-20", "12361774", "50% 48%", "52% 46%"],
  ["market-grapes-21", "12956002", "50% 50%", "54% 47%"],
  ["shop-flower-22", "31979031", "50% 46%", "53% 43%"],
  ["market-aerial-23", "14336999", "50% 52%", "50% 50%"],
  ["night-rain-24", "19765661", "50% 46%", "54% 43%"],
  ["cafe-street-25", "33386968", "50% 48%", "52% 45%"],
  ["railway-street-26", "11495691", "50% 46%", "54% 44%"],
  ["station-bw-27", "26977312", "50% 48%", "54% 45%"],
  ["station-people-28", "10151451", "50% 46%", "54% 43%"],
  ["subway-bw-29", "2913522", "50% 48%", "54% 45%"],
  ["station-street-30", "34476104", "50% 50%", "52% 48%"],
];

function focusPercent(value) {
  return Number.parseFloat(String(value).split("%")[0]) / 100;
}

async function renderThemeImage(page, dataUrl, width, height, focus) {
  return page.evaluate(
    async ({ url, targetWidth, targetHeight, focusX, focusY }) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const context = canvas.getContext("2d");
      const targetRatio = targetWidth / targetHeight;
      const sourceRatio = image.naturalWidth / image.naturalHeight;
      let sx = 0;
      let sy = 0;
      let sw = image.naturalWidth;
      let sh = image.naturalHeight;
      if (sourceRatio > targetRatio) {
        sw = sh * targetRatio;
        sx = Math.max(0, (image.naturalWidth - sw) * focusX);
      } else {
        sh = sw / targetRatio;
        sy = Math.max(0, (image.naturalHeight - sh) * focusY);
      }
      context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/webp", 0.82);
    },
    {
      url: dataUrl,
      targetWidth: width,
      targetHeight: height,
      focusX: focusPercent(focus[0]),
      focusY: focusPercent(focus[1]),
    }
  );
}

async function buildPhotoThemes() {
  const { chromium } = await import(pathToFileURL(path.join(playwrightPath, "index.mjs")).href);
  const browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
  const page = await browser.newPage();
  try {
    for (const [id, file] of photoThemes) {
      const dir = path.join(themesDir, id);
      await mkdir(dir, { recursive: true });
      const source = path.join(publicDir, "art", "daily", file);
      await copyFile(source, path.join(dir, "desktop.webp"));
      const dataUrl = `data:image/webp;base64,${(await readFile(source)).toString("base64")}`;
      const desktopDataUrl = await renderThemeImage(
        page,
        dataUrl,
        1600,
        1000,
        ["50%", "50%"]
      );
      const mobileDataUrl = await renderThemeImage(
        page,
        dataUrl,
        900,
        1400,
        ["50%", "45%"]
      );
      await writeFile(
        path.join(dir, "desktop.webp"),
        Buffer.from(desktopDataUrl.split(",")[1], "base64")
      );
      await writeFile(
        path.join(dir, "mobile.webp"),
        Buffer.from(mobileDataUrl.split(",")[1], "base64")
      );
    }
  } finally {
    await browser.close();
  }
}

async function buildPexelsThemes() {
  const { chromium } = await import(pathToFileURL(path.join(playwrightPath, "index.mjs")).href);
  const browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
  const page = await browser.newPage();
  try {
    const requestedIds = new Set(
      String(process.env.THEME_IDS || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
    );
    const themes = requestedIds.size
      ? pexelsThemes.filter(([id]) => requestedIds.has(id))
      : pexelsThemes;
    for (const [id, photoId, desktopFocus, mobileFocus] of themes) {
      const dir = path.join(themesDir, id);
      await mkdir(dir, { recursive: true });
      const sourceUrls = [
        `https://images.pexels.com/photos/${photoId}/pexels-photo-${photoId}.jpeg?auto=compress&cs=tinysrgb&w=1920`,
        `https://images.pexels.com/photos/${photoId}/pexels-photo.jpg?auto=compress&cs=tinysrgb&w=1920`,
      ];
      let response;
      for (const sourceUrl of sourceUrls) {
        response = await fetch(sourceUrl, {
          headers: { "User-Agent": "VocabTrail/1.0 educational project" },
        });
        if (response.ok) break;
      }
      if (!response?.ok) {
        throw new Error(`Pexels photo ${photoId} failed: ${response?.status || "network"}`);
      }
      const dataUrl = `data:image/jpeg;base64,${Buffer.from(
        await response.arrayBuffer()
      ).toString("base64")}`;
      const [desktopX, desktopY] = desktopFocus.split(" ");
      const [mobileX, mobileY] = mobileFocus.split(" ");
      const desktopDataUrl = await renderThemeImage(
        page,
        dataUrl,
        1600,
        1000,
        [desktopX, desktopY]
      );
      const mobileDataUrl = await renderThemeImage(
        page,
        dataUrl,
        900,
        1400,
        [mobileX, mobileY]
      );
      await writeFile(
        path.join(dir, "desktop.webp"),
        Buffer.from(desktopDataUrl.split(",")[1], "base64")
      );
      await writeFile(
        path.join(dir, "mobile.webp"),
        Buffer.from(mobileDataUrl.split(",")[1], "base64")
      );
    }
  } finally {
    await browser.close();
  }
}

function sceneSvg({ width, height, sky, horizon, accent, glow, scene }) {
  const sceneShapes = {
    sea: `
      <circle cx="${width * 0.72}" cy="${height * 0.25}" r="${width * 0.07}" fill="${glow}" opacity=".75"/>
      <path d="M0 ${height * 0.6} Q ${width * 0.24} ${height * 0.56} ${width * 0.5} ${height * 0.61} T ${width} ${height * 0.6} V ${height} H0Z" fill="${horizon}" opacity=".55"/>
      <path d="M0 ${height * 0.67} Q ${width * 0.2} ${height * 0.63} ${width * 0.42} ${height * 0.69} T ${width} ${height * 0.67}" fill="none" stroke="#ffffff" stroke-opacity=".35" stroke-width="${width * 0.006}"/>
      <path d="M0 ${height * 0.76} Q ${width * 0.24} ${height * 0.71} ${width * 0.5} ${height * 0.77} T ${width} ${height * 0.75}" fill="none" stroke="#ffffff" stroke-opacity=".2" stroke-width="${width * 0.004}"/>`,
    sunset: `
      <circle cx="${width * 0.68}" cy="${height * 0.29}" r="${width * 0.09}" fill="${glow}" opacity=".85"/>
      <path d="M0 ${height * 0.68} L ${width * 0.18} ${height * 0.5} L ${width * 0.35} ${height * 0.65} L ${width * 0.52} ${height * 0.43} L ${width * 0.7} ${height * 0.65} L ${width * 0.86} ${height * 0.52} L ${width} ${height * 0.66} V ${height} H0Z" fill="${horizon}" opacity=".72"/>
      <path d="M0 ${height * 0.78} Q ${width * 0.2} ${height * 0.62} ${width * 0.42} ${height * 0.78} T ${width} ${height * 0.72} V ${height} H0Z" fill="${accent}" opacity=".34"/>`,
    forest: `
      ${Array.from({ length: 9 }, (_, index) => {
        const x = (index + 0.5) * (width / 9);
        const top = height * (0.28 + (index % 3) * 0.08);
        return `<path d="M${x} ${top} L${x - width * 0.085} ${height * 0.72} H${x + width * 0.085}Z" fill="${index % 2 ? accent : horizon}" opacity="${0.28 + (index % 3) * 0.12}"/>`;
      }).join("")}
      <rect y="${height * 0.72}" width="${width}" height="${height * 0.28}" fill="${horizon}" opacity=".32"/>`,
    line: `
      <path d="M0 ${height * 0.7} L${width * 0.16} ${height * 0.45} L${width * 0.3} ${height * 0.64} L${width * 0.5} ${height * 0.36} L${width * 0.68} ${height * 0.63} L${width * 0.84} ${height * 0.49} L${width} ${height * 0.69}" fill="none" stroke="${accent}" stroke-width="${width * 0.004}" opacity=".5"/>
      <path d="M0 ${height * 0.79} L${width * 0.2} ${height * 0.58} L${width * 0.4} ${height * 0.75} L${width * 0.6} ${height * 0.55} L${width * 0.8} ${height * 0.76} L${width} ${height * 0.61}" fill="none" stroke="${horizon}" stroke-width="${width * 0.0025}" opacity=".45"/>`,
    rain: `
      ${Array.from({ length: 26 }, (_, index) => `<circle cx="${(index * 73) % width}" cy="${(index * 131) % height}" r="${2 + (index % 4)}" fill="${glow}" opacity="${0.12 + (index % 3) * 0.06}"/>`).join("")}
      <path d="M0 ${height * 0.73} Q ${width * 0.28} ${height * 0.58} ${width * 0.55} ${height * 0.76} T ${width} ${height * 0.68} V ${height} H0Z" fill="${horizon}" opacity=".42"/>
      <path d="M${width * 0.12} ${height * 0.78} Q ${width * 0.3} ${height * 0.4} ${width * 0.45} ${height * 0.75}" fill="none" stroke="${accent}" stroke-width="${width * 0.012}" opacity=".35"/>`,
    stars: `
      ${Array.from({ length: 36 }, (_, index) => `<circle cx="${(index * 97) % width}" cy="${(index * 61) % (height * 0.62)}" r="${1 + (index % 3)}" fill="${glow}" opacity="${0.4 + (index % 5) * 0.1}"/>`).join("")}
      <circle cx="${width * 0.74}" cy="${height * 0.22}" r="${width * 0.065}" fill="${glow}" opacity=".82"/>
      <path d="M0 ${height * 0.76} L${width * 0.2} ${height * 0.58} L${width * 0.38} ${height * 0.74} L${width * 0.58} ${height * 0.53} L${width * 0.78} ${height * 0.72} L${width} ${height * 0.6} V ${height} H0Z" fill="${horizon}"/>`,
    travel: `
      <circle cx="${width * 0.25}" cy="${height * 0.29}" r="${width * 0.08}" fill="${glow}" opacity=".9"/>
      <path d="M0 ${height * 0.68} L${width * 0.24} ${height * 0.44} L${width * 0.44} ${height * 0.65} L${width * 0.67} ${height * 0.39} L${width * 0.86} ${height * 0.64} L${width} ${height * 0.53} V ${height} H0Z" fill="${horizon}" opacity=".78"/>
      <path d="M0 ${height * 0.82} Q ${width * 0.24} ${height * 0.72} ${width * 0.5} ${height * 0.83} T ${width} ${height * 0.8} V ${height} H0Z" fill="${accent}" opacity=".35"/>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}" stop-opacity=".45"/></linearGradient></defs>
    <rect width="${width}" height="${height}" fill="url(#sky)"/>
    ${sceneShapes[scene]}
  </svg>`;
}

const vectorThemes = [
  ["sea-glass", "#b9dbe8", "#4e879b", "#f5d9a5", "#fff7d6", "sea"],
  ["sunset-canvas", "#f3c7a2", "#bd715d", "#6e5362", "#ffe7b8", "sunset"],
  ["forest-paper", "#dce9d7", "#4f765f", "#9db886", "#f7f2df", "forest"],
  ["line-mountain", "#f2efe4", "#77909d", "#3f646e", "#ffffff", "line"],
  ["rain-garden", "#c9ded6", "#4f796d", "#779d7f", "#e9fff6", "rain"],
  ["night-stars", "#172b45", "#314c62", "#83a9b7", "#f3e7b4", "stars"],
  ["retro-travel", "#e8d9b8", "#8d6f4e", "#3e7068", "#d16e45", "travel"],
];

async function buildVectorThemes() {
  for (const [id, sky, horizon, accent, glow, scene] of vectorThemes) {
    const dir = path.join(themesDir, id);
    await mkdir(dir, { recursive: true });
    await writeFile(
      path.join(dir, "desktop.svg"),
      sceneSvg({ width: 1600, height: 1000, sky, horizon, accent, glow, scene })
    );
    await writeFile(
      path.join(dir, "mobile.svg"),
      sceneSvg({ width: 900, height: 1400, sky, horizon, accent, glow, scene })
    );
  }
}

await buildPexelsThemes();
console.log(`Built ${pexelsThemes.length} daily photography theme definitions.`);
