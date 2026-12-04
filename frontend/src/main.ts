import './styles.css';
import {
  ApiError,
  fetchAuthStatus,
  fetchKingdom,
  syncKingdom,
  type KingdomResponse,
  type Language,
  type Settlement,
  type WarCampaign,
} from './api/client';
import { KingdomScene } from './scene/KingdomScene';

const I18N: Record<Language, Record<string, string>> = {
  es: {
    gold: 'Oro',
    stone: 'Piedra',
    mana: 'Maná',
    defense: 'Defensa',
    repos: 'repos',
    commits: 'commits',
    issues: 'issues',
    population: 'Población',
    settlements: 'ASENTAMIENTOS',
    chronicle: 'CRÓNICA DEL REINO',
    explore: 'Explorar',
    loading: 'Consultando los anales de GitHub...',
    syncing: 'Sincronizando el reino...',
    placeholder: 'Usuario de GitHub (ej. torvalds)',
    connect: 'Conectar GitHub',
    weather_clear: '☀ Despejado',
    weather_golden: '✦ Era Dorada',
    weather_fog: '☁ Niebla',
    weather_rain: '☂ Lluvia',
    weather_storm: '⚡ Tormenta',
    weather_wildfire: '🔥 Incendios',
    weather_plague: '☣ Plaga',
    enterCity: 'Entrar a la ciudad →',
    backToIsland: '← Volver a la isla',
    cityHint: 'Esc para salir · Zoom libre',
    present: 'Hoy',
  },
  en: {
    gold: 'Gold',
    stone: 'Stone',
    mana: 'Mana',
    defense: 'Defense',
    repos: 'repos',
    commits: 'commits',
    issues: 'issues',
    population: 'Population',
    settlements: 'SETTLEMENTS',
    chronicle: 'ROYAL CHRONICLE',
    explore: 'Explore',
    loading: 'Consulting GitHub annals...',
    syncing: 'Syncing kingdom...',
    placeholder: 'GitHub username (e.g. torvalds)',
    connect: 'Connect GitHub',
    weather_clear: '☀ Clear',
    weather_golden: '✦ Golden Era',
    weather_fog: '☁ Mist',
    weather_rain: '☂ Rain',
    weather_storm: '⚡ Storm',
    weather_wildfire: '🔥 Wildfire',
    weather_plague: '☣ Plague',
    enterCity: 'Enter City →',
    backToIsland: '← Back to Island',
    cityHint: 'Esc to exit · Free camera',
    present: 'Now',
  },
};

const canvas = document.getElementById('kingdom-canvas') as HTMLCanvasElement;
const scene = new KingdomScene(canvas);
if (import.meta.env.DEV) (window as unknown as { __scene: KingdomScene }).__scene = scene;

let currentLang: Language = 'es';
let currentKingdom: KingdomResponse | null = null;
let activeWarsList: WarCampaign[] = [];
let liveResources = { gold: 0, stone: 0, mana: 0, defense: 0 };
let selectedSettlementId: string | null = null;
let activeSettlement: Settlement | null = null;
let timelineTimer: number | undefined;
let toastTimer: number | undefined;

// DOM refs
const searchForm = document.getElementById('search-form') as HTMLFormElement;
const usernameInput = document.getElementById('username-input') as HTMLInputElement;
const exploreBtn = document.getElementById('explore-btn') as HTMLButtonElement;
const syncBtn = document.getElementById('sync-btn') as HTMLButtonElement;
const authBtn = document.getElementById('auth-btn') as HTMLAnchorElement;
const toastEl = document.getElementById('toast') as HTMLDivElement;

const realmAvatar = document.getElementById('realm-avatar') as HTMLImageElement;
const realmEraLabel = document.getElementById('realm-era-label') as HTMLElement;
const realmTitle = document.getElementById('realm-title') as HTMLElement;
const realmMotto = document.getElementById('realm-motto') as HTMLElement;
const realmResources = document.getElementById('realm-resources') as HTMLElement;

const weatherBadge = document.getElementById('weather-badge') as HTMLElement;
const dominantLang = document.getElementById('dominant-lang') as HTMLElement;
const statsStrip = document.getElementById('stats-strip') as HTMLElement;

const inspectorPanel = document.getElementById('inspector-panel') as HTMLElement;
const inspClose = document.getElementById('insp-close') as HTMLButtonElement;
const enterCityBtn = document.getElementById('enter-city-btn') as HTMLButtonElement;
const cityModeBar = document.getElementById('city-mode-bar') as HTMLElement;
const exitCityBtn = document.getElementById('exit-city-btn') as HTMLButtonElement;
const warBanner = document.getElementById('war-banner') as HTMLButtonElement;
const warBannerText = document.getElementById('war-banner-text') as HTMLElement;
const timelineBar = document.getElementById('timeline-bar') as HTMLElement;
const timelineSlider = document.getElementById('timeline-slider') as HTMLInputElement;
const timelinePlayBtn = document.getElementById('timeline-play-btn') as HTMLButtonElement;
const timelineNowBtn = document.getElementById('timeline-now-btn') as HTMLButtonElement;
const timelineEraText = document.getElementById('timeline-era-text') as HTMLElement;
const timelineReposText = document.getElementById('timeline-repos-text') as HTMLElement;
const realmBanner = document.querySelector('.realm-banner') as HTMLElement;
const statusBar = document.querySelector('.status-bar') as HTMLElement;
const rosterPanel = document.getElementById('roster-panel') as HTMLElement;
const rosterList = document.getElementById('roster-list') as HTMLUListElement;
const rosterCount = document.getElementById('roster-count') as HTMLElement;
const chroniclePanel = document.getElementById('chronicle-panel') as HTMLElement;
const chronicleList = document.getElementById('chronicle-list') as HTMLUListElement;
const syncedAtEl = document.getElementById('synced-at') as HTMLElement;

function showToast(msg: string, sticky = false): void {
  window.clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  if (!sticky) {
    toastTimer = window.setTimeout(() => toastEl.classList.add('hidden'), 3200);
  }
}

function hideToast(): void {
  window.clearTimeout(toastTimer);
  toastEl.classList.add('hidden');
}

function applyLanguageStrings(): void {
  const dict = I18N[currentLang];
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (key && dict[key]) el.textContent = dict[key];
  });
  exploreBtn.textContent = dict.explore;
  usernameInput.placeholder = dict.placeholder;
  authBtn.textContent = dict.connect;

  document.querySelectorAll<HTMLButtonElement>('.pill-btn[data-lang]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === currentLang);
  });

  if (currentKingdom) {
    const wKey = `weather_${currentKingdom.weather.condition}`;
    weatherBadge.textContent = dict[wKey] || currentKingdom.weather.condition;
  }
}

function renderKingdom(k: KingdomResponse, preserveCamera = false): void {
  currentKingdom = k;
  selectedSettlementId = null;
  inspectorPanel.classList.add('hidden');

  scene.loadKingdom(k, preserveCamera);

  realmEraLabel.textContent = `ERA ${k.era} (${k.viewingYear}) · @${k.username}`;
  realmTitle.textContent = k.realmName;
  realmMotto.textContent = k.motto || '';
  if (k.avatarUrl) {
    realmAvatar.src = k.avatarUrl;
    realmAvatar.classList.remove('hidden');
  } else {
    realmAvatar.classList.add('hidden');
  }

  // Update Era Timeline scrubber
  if (k.foundedYear < k.currentYear && !scene.isInCityMode()) {
    timelineBar.classList.remove('hidden');
    timelineSlider.min = String(k.foundedYear);
    timelineSlider.max = String(k.currentYear);
    timelineSlider.value = String(k.viewingYear);
    timelineEraText.textContent = `ERA ${k.era} · ${k.viewingYear}`;
    timelineReposText.textContent = `${k.stats.totalRepos} repos`;
    timelineNowBtn.classList.toggle('active', k.viewingYear === k.currentYear);
  } else {
    timelineBar.classList.add('hidden');
  }

  realmResources.classList.remove('hidden');
  liveResources = { ...k.resources };
  activeWarsList = [...(k.wars || [])];
  updateWarBanner();
  updateResourceUI();

  const dict = I18N[currentLang];
  weatherBadge.textContent = dict[`weather_${k.weather.condition}`] || k.weather.condition;
  dominantLang.textContent = k.stats.dominantLanguage;

  statsStrip.classList.remove('hidden');
  document.getElementById('stat-repos')!.textContent = String(k.stats.totalRepos);
  document.getElementById('stat-stars')!.textContent = k.stats.totalStars.toLocaleString();
  document.getElementById('stat-commits')!.textContent = String(k.stats.recentCommits);
  document.getElementById('stat-issues')!.textContent = String(k.stats.openIssues);

  // Settlements roster
  rosterPanel.classList.remove('hidden');
  rosterCount.textContent = String(k.settlements.length);
  rosterList.innerHTML = '';
  for (const s of k.settlements) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'roster-btn';
    btn.dataset.sid = s.id;
    btn.innerHTML = `<span>${escapeHtml(s.displayName)}</span><span class="roster-meta">${escapeHtml(s.language)} · ★${s.stars}</span>`;
    btn.addEventListener('click', () => {
      scene.focusSettlement(s);
      openInspector(s);
    });
    li.appendChild(btn);
    rosterList.appendChild(li);
  }

  // Chronicle
  chroniclePanel.classList.remove('hidden');
  syncedAtEl.textContent = new Date(k.syncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  chronicleList.innerHTML = '';
  for (const ev of k.recentEvents) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chronicle-item';
    btn.textContent = ev.text;
    if (ev.settlementId) {
      btn.addEventListener('click', () => {
        const target = k.settlements.find((s) => s.id === ev.settlementId);
        if (target) {
          scene.focusSettlement(target);
          openInspector(target);
        }
      });
    }
    li.appendChild(btn);
    chronicleList.appendChild(li);
  }
}

function openInspector(s: Settlement): void {
  selectedSettlementId = s.id;
  activeSettlement = s;
  inspectorPanel.classList.remove('hidden');
  document.getElementById('insp-kind')!.textContent = s.kind.toUpperCase();
  document.getElementById('insp-name')!.textContent = s.displayName;
  document.getElementById('insp-lore')!.textContent =
    s.displayName !== s.loreName ? `«${s.loreName}»` : `${s.architecture} · (${s.x}, ${s.y})`;
  document.getElementById('insp-lang')!.textContent = s.language;
  document.getElementById('insp-arch')!.textContent = s.architecture;
  document.getElementById('insp-tier')!.textContent = `Tier ${s.tier}`;
  document.getElementById('insp-pop')!.textContent = s.population.toLocaleString();
  document.getElementById('insp-stars')!.textContent = s.stars.toLocaleString();
  document.getElementById('insp-forks')!.textContent = s.forks.toLocaleString();
  document.getElementById('insp-issues')!.textContent = s.openIssues.toLocaleString();

  const privacyNote = document.getElementById('insp-privacy-note')!;
  privacyNote.classList.toggle('hidden', !s.isPrivate);

  rosterList.querySelectorAll<HTMLButtonElement>('.roster-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.sid === selectedSettlementId);
  });
}

async function loadUser(username: string, forceSync = false, year?: number, preserveCamera = false): Promise<void> {
  const clean = username.trim();
  if (!clean) return;

  exploreBtn.disabled = true;
  syncBtn.disabled = true;
  if (!preserveCamera) {
    showToast(forceSync ? I18N[currentLang].syncing : I18N[currentLang].loading, true);
  }

  try {
    const data = forceSync
      ? await syncKingdom(clean, currentLang)
      : await fetchKingdom(clean, currentLang, year);
    renderKingdom(data, preserveCamera);
    const url = new URL(window.location.href);
    url.searchParams.set('u', data.username);
    if (year && year < data.currentYear) {
      url.searchParams.set('year', String(year));
    } else {
      url.searchParams.delete('year');
    }
    window.history.replaceState({}, '', url.toString());
    hideToast();
  } catch (err) {
    if (err instanceof ApiError) {
      const extra = err.retryAfterSeconds ? ` (${err.retryAfterSeconds}s)` : '';
      showToast(`${err.message}${extra}`);
    } else {
      showToast('Error al conectar con el servidor.');
    }
  } finally {
    exploreBtn.disabled = false;
    syncBtn.disabled = false;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function updateWarBanner(): void {
  if (activeWarsList.length === 0 || scene.isInCityMode()) {
    warBanner.classList.add('hidden');
    return;
  }
  const w = activeWarsList[0];
  warBanner.classList.remove('hidden');
  warBannerText.textContent = `${w.name}: ${w.attackerName} → ${w.defenderName} (${w.durationDays}d)`;
}

function updateResourceUI(): void {
  document.getElementById('res-gold')!.textContent = liveResources.gold.toLocaleString();
  document.getElementById('res-stone')!.textContent = liveResources.stone.toLocaleString();
  document.getElementById('res-mana')!.textContent = liveResources.mana.toLocaleString();
  document.getElementById('res-defense')!.textContent = liveResources.defense.toLocaleString();

}

function enterCityView(s: Settlement): void {
  activeSettlement = s;
  selectedSettlementId = s.id;
  const layoutName = scene.enterCity(s);

  // Switch HUD to focused City Mode
  stopTimelapse();
  realmBanner.classList.add('hidden');
  statusBar.classList.add('hidden');
  warBanner.classList.add('hidden');
  timelineBar.classList.add('hidden');
  rosterPanel.classList.add('hidden');
  chroniclePanel.classList.add('hidden');
  enterCityBtn.classList.add('hidden');

  cityModeBar.classList.remove('hidden');
  document.getElementById('city-bar-arch')!.textContent = `${s.architecture.toUpperCase()} · ${layoutName.replace('_', ' ').toUpperCase()} · ${s.language.toUpperCase()}`;
  document.getElementById('city-bar-name')!.textContent = s.displayName;
  openInspector(s);
}

function exitCityView(): void {
  if (!scene.isInCityMode()) return;
  scene.exitCity();

  cityModeBar.classList.add('hidden');
  realmBanner.classList.remove('hidden');
  statusBar.classList.remove('hidden');
  enterCityBtn.classList.remove('hidden');
  if (currentKingdom) {
    rosterPanel.classList.remove('hidden');
    chroniclePanel.classList.remove('hidden');
    if (currentKingdom.foundedYear < currentKingdom.currentYear) {
      timelineBar.classList.remove('hidden');
    }
  }
  updateWarBanner();
}

function stopTimelapse(): void {
  if (timelineTimer !== undefined) {
    window.clearInterval(timelineTimer);
    timelineTimer = undefined;
    timelinePlayBtn.textContent = '▶';
  }
}

timelineSlider.addEventListener('input', () => {
  if (!currentKingdom) return;
  const yr = Number(timelineSlider.value);
  timelineEraText.textContent = `ERA ${yr - currentKingdom.foundedYear + 1} · ${yr}`;
});

timelineSlider.addEventListener('change', () => {
  stopTimelapse();
  if (!currentKingdom) return;
  const yr = Number(timelineSlider.value);
  void loadUser(currentKingdom.username, false, yr, true);
});

timelineNowBtn.addEventListener('click', () => {
  stopTimelapse();
  if (!currentKingdom) return;
  void loadUser(currentKingdom.username, false, currentKingdom.currentYear, true);
});

timelinePlayBtn.addEventListener('click', () => {
  if (!currentKingdom) return;
  if (timelineTimer !== undefined) {
    stopTimelapse();
    return;
  }
  timelinePlayBtn.textContent = '⏸';
  let yr = currentKingdom.viewingYear >= currentKingdom.currentYear ? currentKingdom.foundedYear : currentKingdom.viewingYear;
  const username = currentKingdom.username;
  const maxYear = currentKingdom.currentYear;

  void loadUser(username, false, yr, true);
  timelineTimer = window.setInterval(() => {
    yr++;
    if (yr > maxYear) {
      stopTimelapse();
      return;
    }
    void loadUser(username, false, yr, true);
  }, 1450);
});

// Event bindings
scene.onSelectSettlement = (s) => {
  if (s) openInspector(s);
};

scene.onEnterSettlement = (s) => {
  enterCityView(s);
};

enterCityBtn.addEventListener('click', () => {
  if (activeSettlement) enterCityView(activeSettlement);
});

exitCityBtn.addEventListener('click', () => {
  exitCityView();
});

warBanner.addEventListener('click', () => {
  if (activeWarsList.length > 0) {
    scene.focusWar(activeWarsList[0]);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && scene.isInCityMode()) {
    exitCityView();
  }
});

inspClose.addEventListener('click', () => {
  inspectorPanel.classList.add('hidden');
  selectedSettlementId = null;
  scene.clearSelection();
  rosterList.querySelectorAll('.roster-btn.active').forEach((el) => el.classList.remove('active'));
});

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  void loadUser(usernameInput.value, false);
});

syncBtn.addEventListener('click', () => {
  const target = usernameInput.value.trim() || currentKingdom?.username;
  if (target) void loadUser(target, true);
});

document.querySelectorAll<HTMLButtonElement>('.pill-btn[data-lang]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const lang = btn.dataset.lang as Language;
    if (lang === currentLang) return;
    currentLang = lang;
    applyLanguageStrings();
    if (currentKingdom) {
      void loadUser(currentKingdom.username, false);
    }
  });
});

// Init
async function boot(): Promise<void> {
  applyLanguageStrings();

  try {
    const auth = await fetchAuthStatus();
    if (auth.oauthEnabled && !auth.authenticated) {
      authBtn.classList.remove('hidden');
    } else if (auth.authenticated && auth.user) {
      authBtn.textContent = `@${auth.user.login}`;
      authBtn.href = '#';
      authBtn.classList.remove('hidden');
    }
  } catch {
    // ignore auth check errors during boot
  }

  const params = new URLSearchParams(window.location.search);
  const initialUser = params.get('u') || 'torvalds';
  const initialYear = params.get('year') ? Number(params.get('year')) : undefined;
  usernameInput.value = initialUser;
  await loadUser(initialUser, false, initialYear);
}

void boot();
