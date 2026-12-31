// ===== 1. API CONFIGURATION =====
const API_KEY = "YOUR_API_KEY_HERE"; // paste your OpenWeatherMap key here
const OWM = "https://api.openweathermap.org/data/2.5";

// ===== 2. APP STATE =====
const $ = id => document.getElementById(id);
let data = null;       // latest weather data
let requestId = 0;     // ignores slow, outdated responses
let unit = load("unit", "C");
let history = load("history", []);
let favorites = load("favorites", []);

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

// ===== 3. FETCHING =====
async function getJSON(url) {
  let res;
  try { res = await fetch(url); }
  catch { throw new Error("No internet connection. Check your network and try again."); }
  if (res.status === 404) throw new Error("City not found. Check the spelling and try again.");
  if (res.status === 401) throw new Error("API key rejected. Check API_KEY in script.js (new keys take a while to activate).");
  if (res.status === 429) throw new Error("Too many requests. Wait a minute and try again.");
  if (!res.ok) throw new Error("The weather service is unavailable. Try again later.");
  return res.json();
}

// query is "q=London" or "lat=..&lon=.."
async function getWeather(query) {
  const id = ++requestId;
  showMessage("");
  if (API_KEY === "YOUR_API_KEY_HERE") return showMessage("Add your API key at the top of script.js.");
  $("spinner").hidden = false;
  try {
    const now = await getJSON(`${OWM}/weather?${query}&units=metric&appid=${API_KEY}`);
    const { lat, lon } = now.coord;
    const at = `lat=${lat}&lon=${lon}`;
    // AQI and UV are extras: if they fail, the rest still shows
    const [forecast, air, uv] = await Promise.all([
      getJSON(`${OWM}/forecast?${at}&units=metric&appid=${API_KEY}`),
      getJSON(`${OWM}/air_pollution?${at}&appid=${API_KEY}`).catch(() => null),
      // UV comes from Open-Meteo (free, no key needed)
      getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=uv_index`).catch(() => null)
    ]);
    if (id !== requestId) return;
    data = { now, forecast, aqi: air?.list[0]?.main.aqi, uv: uv?.current?.uv_index };
    const name = `${now.name},${now.sys.country}`;
    history = [name, ...history.filter(c => c !== name)].slice(0, 5);
    save("history", history);
    render();
  } catch (error) {
    if (id === requestId) showMessage(error.message);
  } finally {
    if (id === requestId) $("spinner").hidden = true;
  }
}

const searchCity = city => getWeather("q=" + encodeURIComponent(city));

function myLocation(fallback) {
  const fail = () => fallback ? searchCity(fallback) : showMessage("Location unavailable. Allow location access or search for a city.");
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition(
    p => getWeather(`lat=${p.coords.latitude}&lon=${p.coords.longitude}`),
    fail, { timeout: 8000 });
}

// ===== 4. HELPERS =====
const temp = c => Math.round(unit === "C" ? c : c * 9 / 5 + 32) + "°";
const icon = w => `<img src="https://openweathermap.org/img/wn/${w.icon}@2x.png" alt="${w.description}">`;
// Format a UNIX time in the searched city's own time zone
const format = (unix, options) =>
  new Date((unix + data.now.timezone) * 1000).toLocaleString("en-GB", { ...options, timeZone: "UTC" });
const clock = unix => format(unix, { hour: "2-digit", minute: "2-digit" });

function showMessage(text) {
  $("message").textContent = text;
  $("message").hidden = !text;
}

// ===== 5. RENDERING =====
function render() {
  renderChips();
  $("unitBtn").textContent = unit === "C" ? "Show °F" : "Show °C";
  if (!data) return;
  const { now, forecast, aqi, uv } = data;
  const w = now.weather[0];
  const name = `${now.name},${now.sys.country}`;
  $("content").hidden = false;
  $("place").textContent = `${now.name}, ${now.sys.country}`;
  $("favBtn").textContent = favorites.includes(name) ? "★ Remove favorite" : "☆ Add favorite";
  $("temp").textContent = temp(now.main.temp) + unit;
  $("icon").src = `https://openweathermap.org/img/wn/${w.icon}@2x.png`;
  $("icon").alt = w.description;
  $("condition").textContent = w.description;
  updateClock();

  // Group forecast entries by local date
  const days = {};
  forecast.list.forEach(item => {
    const date = format(item.dt, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/").reverse().join("-");
    (days[date] ||= []).push(item);
  });
  const today = format(Date.now() / 1000, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/").reverse().join("-");
  const todayTemps = [now.main.temp, ...(days[today] || []).map(i => i.main.temp)];

  const aqiText = ["Good", "Fair", "Moderate", "Poor", "Very poor"][aqi - 1];
  const details = {
    "Feels like": temp(now.main.feels_like),
    "Rest of today, low / high": `${temp(Math.min(...todayTemps))} / ${temp(Math.max(...todayTemps))}`,
    "Humidity": now.main.humidity + "%",
    "Wind": unit === "C" ? Math.round(now.wind.speed * 3.6) + " km/h" : Math.round(now.wind.speed * 2.237) + " mph",
    "Pressure": now.main.pressure + " hPa",
    "Visibility": now.visibility != null ? (now.visibility / 1000).toFixed(1) + " km" : "N/A",
    "Sunrise": now.sys.sunrise ? clock(now.sys.sunrise) : "N/A",
    "Sunset": now.sys.sunset ? clock(now.sys.sunset) : "N/A",
    "Air quality": aqiText ? `${aqi}/5 ${aqiText}` : "N/A",
    "UV index": uv != null ? uv.toFixed(1) : "N/A"
  };
  $("details").innerHTML = Object.entries(details)
    .map(([label, value]) => `<div class="card">${label}<b>${value}</b></div>`).join("");

  // Hourly: arrow shows whether temperature rises or falls
  let previous = now.main.temp;
  $("hourly").innerHTML = forecast.list.slice(0, 8).map(i => {
    const arrow = i.main.temp > previous + .5 ? "▲" : i.main.temp < previous - .5 ? "▼" : "•";
    previous = i.main.temp;
    return `<div>${clock(i.dt)}${icon(i.weather[0])}<br>${temp(i.main.temp)} ${arrow}</div>`;
  }).join("");

  // Daily: the next 5 days after today
  $("daily").innerHTML = Object.keys(days).filter(d => d > today).slice(0, 5).map(d => {
    const list = days[d];
    const temps = list.map(i => i.main.temp);
    const middle = list[Math.floor(list.length / 2)];
    return `<div class="day"><span>${format(middle.dt, { weekday: "short", day: "numeric", month: "short" })}</span>
      ${icon(middle.weather[0])}<span>${temp(Math.min(...temps))} / <b>${temp(Math.max(...temps))}</b></span></div>`;
  }).join("");

  suggest(now, uv, aqi);
  setBackground(w);
}

function suggest(now, uv, aqi) {
  const t = now.main.feels_like;
  const type = now.weather[0].main;
  const wet = ["Rain", "Drizzle", "Thunderstorm"].includes(type);
  let wear = t < 5 ? "Heavy coat, gloves and a warm hat." : t < 15 ? "A jacket or sweater." :
    t < 27 ? "Light layers or a T-shirt." : "Loose, breathable cotton. Drink plenty of water.";
  if (wet) wear += " Carry an umbrella.";
  if (uv >= 3) wear += " Use sunscreen.";
  let doing = "Good for a walk, cycling or a picnic.";
  if (t > 35) doing = "Very hot: stay indoors or go out early or late.";
  if (t < 0) doing = "Freezing: keep outdoor time short.";
  if (wet || type === "Snow") doing = "Better for indoor plans like a museum or a book.";
  if (type === "Thunderstorm") doing = "Stay indoors until the storm passes.";
  if (aqi >= 4) doing = "Air quality is poor: limit outdoor exercise.";
  $("clothes").textContent = "👕 " + wear;
  $("activity").textContent = "🏃 " + doing;
}

function setBackground(w) {
  let sky = "cloudy";
  if (w.main === "Thunderstorm") sky = "storm";
  else if (["Rain", "Drizzle"].includes(w.main)) sky = "rainy";
  else if (w.main === "Snow") sky = "snowy";
  else if (w.icon.endsWith("n")) sky = "night";
  else if (w.main === "Clear") sky = "sunny";
  if (document.body.className === sky && $("sky").children.length) return;
  document.body.className = sky;
  // Create rain drops, snowflakes or stars
  const count = { rainy: 90, storm: 90, snowy: 60, night: 80 }[sky] || 0;
  const speed = sky === "snowy" ? 6 : sky === "night" ? 2 : .7;
  $("sky").innerHTML = Array.from({ length: count }, () =>
    `<i style="left:${Math.random() * 100}%;${sky === "night" ? `top:${Math.random() * 100}%;` : ""}animation-duration:${speed + Math.random()}s;animation-delay:-${Math.random() * 6}s"></i>`
  ).join("");
}

// Favorite and recent-search buttons
function renderChips() {
  [["favorites", favorites, "★"], ["history", history, "🕘"]].forEach(([id, list, mark]) => {
    $(id).replaceChildren(...list.map(city => {
      const button = document.createElement("button");
      button.textContent = `${mark} ${city}`;
      button.onclick = () => searchCity(city);
      return button;
    }));
  });
}

function updateClock() {
  if (data) $("localTime").textContent = "Local time: " +
    format(Date.now() / 1000, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

// ===== 6. EVENTS =====
$("searchForm").onsubmit = e => {   // handles both button and Enter key
  e.preventDefault();
  const city = $("cityInput").value.trim();
  city ? searchCity(city) : showMessage("Type a city name first.");
};
$("locBtn").onclick = () => myLocation();
$("unitBtn").onclick = () => { unit = unit === "C" ? "F" : "C"; save("unit", unit); render(); };
$("favBtn").onclick = () => {
  const name = `${data.now.name},${data.now.sys.country}`;
  favorites = favorites.includes(name) ? favorites.filter(c => c !== name) : [...favorites, name];
  save("favorites", favorites);
  render();
};
function setTheme(theme) {
  document.body.dataset.theme = theme;
  $("themeBtn").textContent = theme === "dark" ? "Light mode" : "Dark mode";
  save("theme", theme);
}
$("themeBtn").onclick = () => setTheme(document.body.dataset.theme === "dark" ? "light" : "dark");
window.addEventListener("offline", () => showMessage("You are offline. Showing the last loaded data."));
window.addEventListener("online", () => showMessage(""));
setInterval(updateClock, 30000);

// ===== 7. START =====
setTheme(load("theme", "dark"));
render();
myLocation(history[0] || "London");
