const NATURE_ATTRIBUTION = {
  author: "Bitscoper Nature collection contributors",
  source: "https://github.com/bitscoper/Bitscoper_Nature",
  license: "Unsplash License / Pixabay Content License",
};

const THEME_DEFINITIONS = [
  {
    id: "watercolor-morning",
    name: "水彩晨光",
    background: "art/daily/golden-dawn.webp",
    fallbackColor: "#dfeae2",
    cardColor: "rgba(255, 253, 247, 0.94)",
    titleColor: "#17364a",
    textColor: "#2d4148",
    mutedColor: "#5d706f",
    accentColor: "#2f7467",
    accentText: "#ffffff",
    decoration: "watercolor",
    attribution: NATURE_ATTRIBUTION,
  },
  {
    id: "alpine-journal",
    name: "山雾手账",
    background: "art/daily/alpine-mist.webp",
    fallbackColor: "#e8ebe4",
    cardColor: "rgba(250, 247, 238, 0.95)",
    titleColor: "#263d3c",
    textColor: "#3d4540",
    mutedColor: "#6c7168",
    accentColor: "#66795a",
    accentText: "#ffffff",
    decoration: "paper",
    attribution: NATURE_ATTRIBUTION,
  },
  {
    id: "rose-editorial",
    name: "暮山杂志",
    background: "art/daily/rose-summit.webp",
    fallbackColor: "#e9e3df",
    cardColor: "rgba(255, 252, 247, 0.94)",
    titleColor: "#482f39",
    textColor: "#443b3c",
    mutedColor: "#75666a",
    accentColor: "#955c68",
    accentText: "#ffffff",
    decoration: "editorial",
    attribution: NATURE_ATTRIBUTION,
  },
  {
    id: "glacier-line",
    name: "冰川线描",
    background: "art/daily/blue-ice.webp",
    fallbackColor: "#dfeaf0",
    cardColor: "rgba(252, 254, 255, 0.95)",
    titleColor: "#17384d",
    textColor: "#304754",
    mutedColor: "#5e7480",
    accentColor: "#39758d",
    accentText: "#ffffff",
    decoration: "line",
    attribution: NATURE_ATTRIBUTION,
  },
  {
    id: "botanical-notes",
    name: "植物手记",
    background: "art/daily/green-botany.webp",
    fallbackColor: "#e4ece3",
    cardColor: "rgba(255, 253, 246, 0.94)",
    titleColor: "#254236",
    textColor: "#344b3f",
    mutedColor: "#607269",
    accentColor: "#4c7c61",
    accentText: "#ffffff",
    decoration: "botanical",
    attribution: NATURE_ATTRIBUTION,
  },
  {
    id: "quiet-study",
    name: "静海学习",
    background: "art/daily/quiet-glacier.webp",
    fallbackColor: "#e2ebec",
    cardColor: "rgba(253, 253, 249, 0.94)",
    titleColor: "#223c4a",
    textColor: "#354a51",
    mutedColor: "#65777b",
    accentColor: "#527885",
    accentText: "#ffffff",
    decoration: "minimal",
    attribution: NATURE_ATTRIBUTION,
  },
  {
    id: "snow-poetry",
    name: "雪枝诗页",
    background: "art/daily/snow-branch.webp",
    fallbackColor: "#edf1f2",
    cardColor: "rgba(255, 255, 252, 0.96)",
    titleColor: "#2b3a4a",
    textColor: "#3e4b54",
    mutedColor: "#6a777f",
    accentColor: "#718997",
    accentText: "#ffffff",
    decoration: "snow",
    attribution: NATURE_ATTRIBUTION,
  },
];

export const DAILY_THEMES = Object.freeze(
  THEME_DEFINITIONS.map((theme) => ({
    ...theme,
    backgroundDesktop: theme.background,
    backgroundMobile: theme.background,
  }))
);

export function localDateKey(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function themeForDate(dateKey) {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  const utcDay = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
  return DAILY_THEMES[((utcDay % DAILY_THEMES.length) + DAILY_THEMES.length) % DAILY_THEMES.length];
}

export function themeById(id) {
  return DAILY_THEMES.find((theme) => theme.id === id) || null;
}

export function themeAfter(id) {
  const index = DAILY_THEMES.findIndex((theme) => theme.id === id);
  return DAILY_THEMES[(index + 1 + DAILY_THEMES.length) % DAILY_THEMES.length];
}
