(function () {
  "use strict";

  const DATA = window.TRIP_DATA;
  const STORAGE_KEYS = {
    theme: "tokyo2027_theme",
    checks: "tokyo2027_checks_v1",
    customChecks: "tokyo2027_custom_checks_v1",
    day1Variant: "tokyo2027_day1_variant",
    activeDay: "tokyo2027_active_day",
    noteSync: "tokyo2027_note_sync_v1"
  };

  let state = {
    activeTab: "home",
    activeDay: Number(localStorage.getItem(STORAGE_KEYS.activeDay)) || 1,
    day1Variant: localStorage.getItem(STORAGE_KEYS.day1Variant) || "A",
    diningFilter: "all",
    activeVegCard: "general",
    activeHotelInfo: "yaesu",
    syncedNotes: loadJson(STORAGE_KEYS.noteSync, null),
    checkedMap: loadJson(STORAGE_KEYS.checks, {}),
    customChecks: loadJson(STORAGE_KEYS.customChecks, []),
    weatherByDate: {}, // YYYY-MM-DD -> { max, min, code, pop, zone }
    bayWeatherByDate: {}
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function mapSearchUrl(query) {
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);
  }

  function mapDirUrl(origin, dest) {
    return (
      "https://www.google.com/maps/dir/?api=1&origin=" +
      encodeURIComponent(origin) +
      "&destination=" +
      encodeURIComponent(dest) +
      "&travelmode=transit"
    );
  }

  // WMO Weather Code -> Icon & Traditional Chinese label
  function wmoInfo(code) {
    const map = {
      0: { icon: "☀️", text: "晴朗" },
      1: { icon: "🌤️", text: "大致天晴" },
      2: { icon: "⛅", text: "局部多雲" },
      3: { icon: "☁️", text: "多雲" },
      45: { icon: "🌫️", text: "有霧" },
      48: { icon: "🌫️", text: "霧凇" },
      51: { icon: "🌦️", text: "微雨" },
      53: { icon: "🌦️", text: "毛毛雨" },
      55: { icon: "🌧️", text: "細雨" },
      61: { icon: "🌧️", text: "小雨" },
      63: { icon: "🌧️", text: "中雨" },
      65: { icon: "🌧️", text: "大雨" },
      71: { icon: "🌨️", text: "小雪" },
      73: { icon: "❄️", text: "中雪" },
      75: { icon: "❄️", text: "大雪" },
      80: { icon: "🌦️", text: "陣雨" },
      81: { icon: "🌧️", text: "驟雨" },
      82: { icon: "⛈️", text: "強陣雨" },
      95: { icon: "⛈️", text: "雷陣雨" }
    };
    return map[code] || { icon: "🌤️", text: "多雲時晴" };
  }

  // Theme Setup
  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    applyTheme(theme);

    document.getElementById("themeToggleBtn").addEventListener("click", function () {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      localStorage.setItem(STORAGE_KEYS.theme, next);
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.getElementById("themeToggleBtn").textContent = theme === "dark" ? "☀️" : "🌙";
  }

  // Trip Countdown Pill
  function updateCountdown() {
    const pill = document.getElementById("tripCountdownPill");
    const now = new Date();
    const start = new Date("2027-02-24T00:00:00+09:00");
    const end = new Date("2027-03-01T23:59:59+09:00");
    if (now < start) {
      const diffDays = Math.ceil((start - now) / (1000 * 60 * 60 * 24));
      pill.textContent = "距離出發 " + diffDays + " 日";
    } else if (now <= end) {
      const dayIdx = Math.floor((now - start) / (1000 * 60 * 60 * 24)) + 1;
      pill.textContent = "🇯🇵 旅程進行中 Day " + dayIdx;
    } else {
      pill.textContent = "東京 2027 旅程紀錄";
    }
  }

  // Tab Navigation
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".tab-panel").forEach(function (el) {
      el.classList.toggle("active", el.id === "tab-" + tabName);
    });
    document.querySelectorAll(".nav-tab, .bottom-nav-item").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tabName);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openDayDetail(dayNum) {
    state.activeDay = dayNum;
    localStorage.setItem(STORAGE_KEYS.activeDay, String(dayNum));
    renderScheduleTab();
    switchTab("schedule");
  }

  // Live Weather Fetch (Open-Meteo: Central Tokyo + Tokyo Bay Ariake/Kasai)
  async function fetchWeather() {
    const currentRow = document.getElementById("weatherCurrentRow");
    const updatedAt = document.getElementById("weatherUpdatedAt");
    const refreshBtn = document.getElementById("refreshWeatherBtn");

    try {
      refreshBtn.disabled = true;
      refreshBtn.textContent = "更新中…";

      const centralUrl =
        "https://api.open-meteo.com/v1/forecast?latitude=35.6812&longitude=139.7671&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTokyo&forecast_days=16";
      const bayUrl =
        "https://api.open-meteo.com/v1/forecast?latitude=35.6372&longitude=139.7925&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTokyo&forecast_days=16";

      const [centralRes, bayRes] = await Promise.all([fetch(centralUrl), fetch(bayUrl)]);
      if (!centralRes.ok) throw new Error("Weather API HTTP " + centralRes.status);
      const centralData = await centralRes.json();
      const bayData = bayRes.ok ? await bayRes.json() : null;

      // Parse daily map
      state.weatherByDate = {};
      if (centralData.daily && centralData.daily.time) {
        centralData.daily.time.forEach(function (d, i) {
          state.weatherByDate[d] = {
            code: centralData.daily.weather_code[i],
            max: Math.round(centralData.daily.temperature_2m_max[i]),
            min: Math.round(centralData.daily.temperature_2m_min[i]),
            pop: centralData.daily.precipitation_probability_max
              ? centralData.daily.precipitation_probability_max[i]
              : 0
          };
        });
      }

      state.bayWeatherByDate = {};
      if (bayData && bayData.daily && bayData.daily.time) {
        bayData.daily.time.forEach(function (d, i) {
          state.bayWeatherByDate[d] = {
            code: bayData.daily.weather_code[i],
            max: Math.round(bayData.daily.temperature_2m_max[i]),
            min: Math.round(bayData.daily.temperature_2m_min[i]),
            pop: bayData.daily.precipitation_probability_max
              ? bayData.daily.precipitation_probability_max[i]
              : 0
          };
        });
      }

      // Render current Tokyo weather
      if (centralData.current) {
        const cur = centralData.current;
        const info = wmoInfo(cur.weather_code);
        currentRow.innerHTML =
          '<span class="weather-now-temp">' +
          info.icon +
          " " +
          Math.round(cur.temperature_2m) +
          "°C</span>" +
          '<div class="weather-now-detail">' +
          "<div><strong>東京站／銀座實況：" +
          escapeHtml(info.text) +
          "</strong>（體感 " +
          Math.round(cur.apparent_temperature) +
          "°C）</div>" +
          "<div>風速 " +
          Math.round(cur.wind_speed_10m) +
          " km/h｜每 30 分鐘自動連線更新</div>" +
          "</div>";
      }

      // Render 7-day strip (if trip dates are in forecast window, prioritize showing trip dates!)
      const stripEl = document.getElementById("weather7DayStrip");
      const stripTitleEl = document.getElementById("weatherStripTitle");
      const tripDates = DATA.days.map(function (d) { return d.date; });
      const hasTripForecast = tripDates.some(function (d) { return Boolean(state.weatherByDate[d]); });

      let displayDates = [];
      if (hasTripForecast) {
        stripTitleEl.textContent = "🎯 2027.02.24 – 03.01 旅程每日實時天氣預報（已進入預報期！）";
        displayDates = tripDates.filter(function (d) { return Boolean(state.weatherByDate[d]); });
      } else {
        stripTitleEl.textContent =
          "東京未來 7 日實時預報（出發前 14 日起，此處及下方每日行程卡將自動切換為 2/24–3/1 實時預報）";
        displayDates = (centralData.daily.time || []).slice(0, 7);
      }

      stripEl.innerHTML = displayDates
        .map(function (d) {
          const matchedDay = DATA.days.find(function (day) { return day.date === d; });
          const w =
            matchedDay && matchedDay.weatherZone === "bay" && state.bayWeatherByDate[d]
              ? state.bayWeatherByDate[d]
              : state.weatherByDate[d];
          if (!w) return "";
          const info = wmoInfo(w.code);
          const shortDate = d.slice(5).replace("-", "/");
          const label = matchedDay ? "D" + matchedDay.dayNum + " " + shortDate : shortDate;
          return (
            '<div class="w-mini-card ' +
            (matchedDay ? "is-trip-day" : "") +
            '">' +
            '<div class="w-mini-date">' +
            escapeHtml(label) +
            "</div>" +
            '<div class="w-mini-icon" title="' +
            escapeHtml(info.text) +
            '">' +
            info.icon +
            "</div>" +
            '<div class="w-mini-temp">' +
            w.min +
            "° / " +
            w.max +
            "°C</div>" +
            '<div class="w-mini-pop">💧 ' +
            (w.pop != null ? w.pop : 0) +
            "%</div>" +
            "</div>"
          );
        })
        .join("");

      const nowStr = new Date().toLocaleTimeString("zh-HK", { hour: "2-digit", minute: "2-digit" });
      updatedAt.textContent = "最後更新：" + nowStr;

      // Re-render home cards & sidebar so per-day weather badges reflect fresh forecast
      renderHomeDays();
      renderScheduleTab();
    } catch (err) {
      currentRow.innerHTML =
        '<span class="weather-now-detail">⚠️ 暫時無法連線至天氣伺服器（離線模式：下方顯示 2 月尾東京歷史氣候基準 3°C–12°C）</span>';
      updatedAt.textContent = "離線狀態";
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = "🔄 立即更新";
    }
  }

  function getDayWeatherBadge(day) {
    const source = day.weatherZone === "bay" ? state.bayWeatherByDate : state.weatherByDate;
    const live = source[day.date] || state.weatherByDate[day.date];
    if (live) {
      const info = wmoInfo(live.code);
      return {
        isLive: true,
        text: info.icon + " " + info.text + " " + live.min + "°–" + live.max + "°C (💧" + (live.pop || 0) + "%)"
      };
    }
    return {
      isLive: false,
      text: "❄️ 歷年均溫 " + day.historicalTemp
    };
  }

  // Render Home Quick Hotels & Day Overview Cards
  function renderHomeQuickHotels() {
    const container = document.getElementById("homeHotelPills");
    container.innerHTML = DATA.hotels
      .map(function (h) {
        return (
          '<a class="btn-map" href="' +
          mapSearchUrl(h.mapQuery) +
          '" target="_blank" rel="noopener noreferrer">' +
          "📍 " +
          escapeHtml(h.area) +
          "｜" +
          escapeHtml(h.nameZh.replace("Super Hotel Premier ", "Super Hotel ").replace("天然溫泉 七寶之湯 ", "")) +
          "</a>"
        );
      })
      .join("");
  }

  function renderHomeDays() {
    const grid = document.getElementById("homeDaysGrid");
    grid.innerHTML = DATA.days
      .map(function (day) {
        const hotel = DATA.hotels.find(function (h) { return h.id === day.hotelId; });
        const wBadge = getDayWeatherBadge(day);
        const shortDate = day.date.slice(5).replace("-", "/");
        const lis = day.highlights
          .map(function (hl) { return "<li>" + escapeHtml(hl) + "</li>"; })
          .join("");

        return (
          '<article class="day-overview-card">' +
          "<div>" +
          '<div class="day-card-top">' +
          "<div>" +
          '<span class="day-badge">DAY ' +
          day.dayNum +
          "</span>" +
          '<span class="day-date-str">' +
          escapeHtml(shortDate + " (" + day.weekday + ")") +
          "</span>" +
          "</div>" +
          '<span class="day-weather-pill ' +
          (wBadge.isLive ? "live" : "") +
          '">' +
          escapeHtml(wBadge.text) +
          "</span>" +
          "</div>" +
          '<h3 class="day-theme-title">' +
          escapeHtml(day.theme) +
          "</h3>" +
          '<ul class="day-highlights-list">' +
          lis +
          "</ul>" +
          "</div>" +
          '<div class="day-card-footer">' +
          (hotel
            ? '<a class="day-hotel-tag" href="' +
              mapSearchUrl(hotel.mapQuery) +
              '" target="_blank" rel="noopener noreferrer">🏨 ' +
              escapeHtml(hotel.area) +
              " 📍</a>"
            : "<span></span>") +
          '<button type="button" class="btn-open-day" data-goto-day="' +
          day.dayNum +
          '">路線＆點餐 →</button>' +
          "</div>" +
          "</article>"
        );
      })
      .join("");

    grid.querySelectorAll("[data-goto-day]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openDayDetail(Number(btn.getAttribute("data-goto-day")));
      });
    });
  }

  // Render Schedule Tab
  function renderScheduleTab() {
    const bar = document.getElementById("daySelectorBar");
    bar.innerHTML = DATA.days
      .map(function (d) {
        const shortDate = d.date.slice(5).replace("-", "/");
        const activeClass = d.dayNum === state.activeDay ? "active" : "";
        return (
          '<button type="button" class="day-pill-btn ' +
          activeClass +
          '" data-select-day="' +
          d.dayNum +
          '">' +
          "Day " +
          d.dayNum +
          "｜" +
          shortDate +
          " (" +
          d.weekday +
          ")" +
          "</button>"
        );
      })
      .join("");

    bar.querySelectorAll("[data-select-day]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.activeDay = Number(btn.getAttribute("data-select-day"));
        localStorage.setItem(STORAGE_KEYS.activeDay, String(state.activeDay));
        renderScheduleTab();
      });
    });

    const day = DATA.days.find(function (d) { return d.dayNum === state.activeDay; }) || DATA.days[0];
    const hotel = DATA.hotels.find(function (h) { return h.id === day.hotelId; });
    const wBadge = getDayWeatherBadge(day);

    // Sidebar Summary
    const sidebar = document.getElementById("daySummarySidebar");
    sidebar.innerHTML =
      '<div class="sidebar-card">' +
      '<div class="section-eyebrow">DAY ' +
      day.dayNum +
      "｜" +
      escapeHtml(day.date + " (" + day.weekday + ")") +
      "</div>" +
      "<h3>" +
      escapeHtml(day.theme) +
      "</h3>" +
      '<div class="sidebar-meta-box">' +
      "<div><strong>🌤️ 當日天氣：</strong>" +
      escapeHtml(wBadge.text) +
      "</div>" +
      '<div style="margin-top:0.25rem;color:var(--text-secondary);">' +
      escapeHtml(day.historicalDesc) +
      "</div>" +
      "</div>" +
      (hotel
        ? '<div class="sidebar-meta-box">' +
          "<div><strong>🏨 當晚住宿（" +
          escapeHtml(hotel.status) +
          "）：</strong></div>" +
          '<div style="font-weight:700;margin-top:0.2rem;">' +
          escapeHtml(hotel.nameZh) +
          "</div>" +
          (getSyncedHotelItem(hotel.id)
            ? '<div style="margin-top:0.25rem;font-size:0.79rem;"><strong>' +
              escapeHtml(state.syncedNotes.lblRef || "編號") +
              '：</strong><span class="ref-code-mono">' +
              escapeHtml(formatSyncedRef(getSyncedHotelItem(hotel.id))) +
              "</span></div>"
            : "") +
          '<div style="margin-top:0.25rem;color:var(--text-secondary);">♨️ ' +
          escapeHtml(hotel.bath) +
          "</div>" +
          '<div style="margin-top:0.25rem;color:var(--brand-amber);font-weight:600;">💡 ' +
          escapeHtml(hotel.tip) +
          "</div>" +
          '<div class="map-actions">' +
          '<button type="button" class="btn-info-card" data-open-hinfo="' +
          escapeHtml(hotel.id) +
          '">資訊</button>' +
          '<a class="btn-map" href="' +
          mapSearchUrl(hotel.mapQuery) +
          '" target="_blank" rel="noopener noreferrer">📍 酒店 Google Map</a>' +
          "</div>" +
          "</div>"
        : "") +
      "</div>";

    sidebar.querySelectorAll("[data-open-hinfo]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openHotelInfoModal(btn.getAttribute("data-open-hinfo"));
      });
    });

    // Right Timeline Column
    const col = document.getElementById("dayTimelineColumn");
    let switcherHtml = "";
    let timelineItems = day.items || [];

    if (day.hasVariants) {
      timelineItems = (day.commonMorning || []).concat(day.variants[state.day1Variant] || []);
      switcherHtml =
        '<div class="variant-switcher">' +
        '<div class="variant-switcher-label">🔀 Day 1 晚間行程切換（視乎 Ticketjam 搏唔搏到聖桑門票）：</div>' +
        '<div class="variant-btns">' +
        '<button type="button" class="variant-btn ' +
        (state.day1Variant === "A" ? "active" : "") +
        '" data-v="A">' +
        escapeHtml(day.variantLabels.A) +
        "</button>" +
        '<button type="button" class="variant-btn ' +
        (state.day1Variant === "B" ? "active" : "") +
        '" data-v="B">' +
        escapeHtml(day.variantLabels.B) +
        "</button>" +
        "</div>" +
        "</div>";
    }

    col.innerHTML =
      switcherHtml +
      '<div class="timeline-list">' +
      timelineItems.map(function (it, idx) { return renderTimelineItem(it, idx); }).join("") +
      "</div>";

    col.querySelectorAll("[data-v]").forEach(function (vBtn) {
      vBtn.addEventListener("click", function () {
        state.day1Variant = vBtn.getAttribute("data-v");
        localStorage.setItem(STORAGE_KEYS.day1Variant, state.day1Variant);
        renderScheduleTab();
      });
    });

    col.querySelectorAll("[data-open-veg]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openVegModal(btn.getAttribute("data-open-veg"));
      });
    });

    col.querySelectorAll("[data-open-hinfo]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openHotelInfoModal(btn.getAttribute("data-open-hinfo"));
      });
    });

    // 1-Tap toggle for On-Route Sweet/Drink full detail drawer
    col.querySelectorAll("[data-toggle-sweet]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const targetId = btn.getAttribute("data-toggle-sweet");
        const drawer = document.getElementById(targetId);
        if (!drawer) return;
        const willOpen = drawer.hidden;
        drawer.hidden = !willOpen;
        btn.classList.toggle("is-open", willOpen);
        btn.innerHTML = willOpen ? "📖 收起詳介 ▴" : "📖 一鍵詳介 ▾";
      });
    });

    // 1-Tap toggle for Embedded Backup Restaurant detail panel
    function toggleBackupPanel(targetId) {
      const panel = document.getElementById(targetId);
      if (!panel) return;
      const card = panel.closest(".backup-entry-card");
      const btn = card ? card.querySelector("[data-toggle-backup]") : null;
      const willOpen = panel.hidden;
      panel.hidden = !willOpen;
      if (card) card.classList.toggle("is-open", willOpen);
      if (btn) {
        btn.classList.toggle("is-open", willOpen);
        btn.textContent = willOpen ? "收起詳介 ▴" : "📖 一鍵詳介 ▾";
      }
    }

    col.querySelectorAll("[data-toggle-backup]").forEach(function (el) {
      el.addEventListener("click", function () {
        toggleBackupPanel(el.getAttribute("data-toggle-backup"));
      });
    });
  }

  function inferVegCardType(titleStr) {
    return titleStr.indexOf("てんぷら") >= 0 ||
      titleStr.indexOf("天一") >= 0 ||
      titleStr.indexOf("蕎麦") >= 0 ||
      titleStr.indexOf("更科") >= 0 ||
      titleStr.indexOf("味農家") >= 0
      ? "tempura"
      : "general";
  }

  function renderEmbeddedBackups(backups, parentKey) {
    if (!backups || backups.length === 0) return "";
    const cardsHtml = backups
      .map(function (b, bIdx) {
        const panelId = "bpanel_" + parentKey + "_" + bIdx;
        const cardType = inferVegCardType(b.name || "");
        return (
          '<div class="backup-entry-card">' +
          '<div class="backup-entry-top">' +
          '<div class="backup-entry-info" data-toggle-backup="' +
          panelId +
          '" role="button" tabindex="0">' +
          '<div class="backup-item-name">🔄 後備 ' +
          (bIdx + 1) +
          "：" +
          escapeHtml(b.name) +
          "</div>" +
          '<div class="backup-item-tag">' +
          escapeHtml(b.tag || b.note || "") +
          "</div>" +
          "</div>" +
          '<div class="backup-entry-actions">' +
          '<button type="button" class="btn-backup-detail" data-toggle-backup="' +
          panelId +
          '">📖 一鍵詳介 ▾</button>' +
          '<a class="btn-map btn-map-sm" href="' +
          mapSearchUrl(b.mapQuery) +
          '" target="_blank" rel="noopener noreferrer">📍 Map</a>' +
          "</div>" +
          "</div>" +
          '<div class="backup-detail-panel" id="' +
          panelId +
          '" hidden>' +
          (b.hours ? '<div class="backup-hours-line">🕒 營業時間：' + escapeHtml(b.hours) + "</div>" : "") +
          (b.detail ? '<p class="backup-detail-desc">' + escapeHtml(b.detail) + "</p>" : "") +
          '<div class="order-must-box" style="margin-top:0.35rem;"><strong>🍽️ 叫乜嘢食：</strong>' +
          escapeHtml(b.order) +
          "</div>" +
          (b.vegNote ? '<div class="veg-tip-box">🌱 <strong>蛋奶素貼士：</strong>' + escapeHtml(b.vegNote) + "</div>" : "") +
          '<div class="map-actions" style="margin-top:0.45rem;">' +
          '<a class="btn-map" href="' +
          mapSearchUrl(b.mapQuery) +
          '" target="_blank" rel="noopener noreferrer">📍 Google Map 顯示位置</a>' +
          '<button type="button" class="btn-dir" data-open-veg="' +
          cardType +
          '">🇯🇵 出示素食日文卡</button>' +
          "</div>" +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    return (
      '<div class="embedded-backups-box">' +
      '<div class="embedded-backups-header">' +
      "<span>🔄 後備餐廳（共 " +
      backups.length +
      " 間｜一鍵按入睇詳介＆必點菜式）</span>" +
      "</div>" +
      '<div class="backup-cards-stack">' +
      cardsHtml +
      "</div>" +
      "</div>"
    );
  }

  function renderTimelineItem(item, idx) {
    const itemKey = "d" + state.activeDay + "_" + idx;
    const isSweet = item.type === "food" && item.subType === "sweet";

    // Compact On-Route Sweet/Drink Card: ultra-simple 1-2 sentences upfront, 1-tap for full details!
    if (isSweet) {
      const sweetDrawerId = "sweet_drawer_" + itemKey;
      const cardType = inferVegCardType(item.title || "");
      return (
        '<article class="tl-card type-sweet">' +
        '<div class="tl-top-row">' +
        '<span class="tl-time">' +
        escapeHtml(item.time) +
        "</span>" +
        '<span class="tl-badge sweet">🍮 ' +
        escapeHtml(item.mealLabel || "順路甜品／飲品") +
        "</span>" +
        "</div>" +
        '<h4 class="tl-title">' +
        escapeHtml(item.title) +
        "</h4>" +
        '<p class="sweet-brief-text">' +
        escapeHtml(item.brief || item.orderMust) +
        "</p>" +
        '<div class="map-actions">' +
        '<button type="button" class="btn-toggle-detail" data-toggle-sweet="' +
        sweetDrawerId +
        '">📖 一鍵詳介 ▾</button>' +
        (item.mapQuery
          ? '<a class="btn-map" href="' +
            mapSearchUrl(item.mapQuery) +
            '" target="_blank" rel="noopener noreferrer">📍 Google Map</a>'
          : "") +
        (item.dirOrigin && item.dirDest
          ? '<a class="btn-dir" href="' +
            mapDirUrl(item.dirOrigin, item.dirDest) +
            '" target="_blank" rel="noopener noreferrer">🧭 路線導航</a>'
          : "") +
        "</div>" +
        '<div class="sweet-detail-drawer" id="' +
        sweetDrawerId +
        '" hidden>' +
        (item.desc ? '<p class="tl-desc">' + escapeHtml(item.desc) + "</p>" : "") +
        (item.orderMust
          ? '<div class="order-must-box"><strong>🍽️ 詳細點餐名稱：</strong>' + escapeHtml(item.orderMust) + "</div>"
          : "") +
        (item.vegTip
          ? '<div class="veg-tip-box">🌱 <strong>蛋奶素貼士：</strong>' + escapeHtml(item.vegTip) + "</div>"
          : "") +
        '<div class="map-actions">' +
        '<button type="button" class="btn-dir" data-open-veg="' +
        cardType +
        '">🇯🇵 出示素食日文卡</button>' +
        "</div>" +
        renderEmbeddedBackups(item.backups, itemKey) +
        "</div>" +
        "</article>"
      );
    }

    // Standard Cards (Transit / Spot / Event / Hotel / Primary Meal with Embedded Backups Box)
    const borderStyle = item.lineColor ? ' style="border-left-color:' + item.lineColor + ';"' : "";
    let badgeHtml = "";
    if (item.lineBadge) {
      const bg = item.lineColor || "#334155";
      badgeHtml =
        '<span class="tl-badge" style="background:' + bg + ';">🚇 ' + escapeHtml(item.lineBadge) + "</span>";
    } else if (item.mealLabel) {
      badgeHtml = '<span class="tl-badge food">🍴 ' + escapeHtml(item.mealLabel) + "</span>";
    } else if (item.badge) {
      badgeHtml =
        '<span class="tl-badge ' +
        (item.type === "event" ? "event" : "") +
        '">' +
        escapeHtml(item.badge) +
        "</span>";
    }

    let bodyHtml = "";
    if (item.desc) {
      bodyHtml += '<p class="tl-desc">' + escapeHtml(item.desc) + "</p>";
    }
    if (item.routeDetail) {
      bodyHtml += '<div class="transit-route-box"><strong>🧭 班次＆路線：</strong>' + escapeHtml(item.routeDetail) + "</div>";
    }
    if (item.backupRoute) {
      bodyHtml += '<div class="transit-backup-box"><strong>🔄 後備路線：</strong>' + escapeHtml(item.backupRoute) + "</div>";
    }
    if (item.orderMust) {
      bodyHtml += '<div class="order-must-box"><strong>🍽️ 叫乜嘢食：</strong>' + escapeHtml(item.orderMust) + "</div>";
    }
    if (item.vegTip) {
      bodyHtml += '<div class="veg-tip-box">🌱 <strong>蛋奶素貼士：</strong>' + escapeHtml(item.vegTip) + "</div>";
    }

    let mapBtns = '<div class="map-actions">';
    if (item.mapQuery) {
      mapBtns +=
        '<a class="btn-map" href="' +
        mapSearchUrl(item.mapQuery) +
        '" target="_blank" rel="noopener noreferrer">📍 Google Map</a>';
    }
    if (item.dirOrigin && item.dirDest) {
      mapBtns +=
        '<a class="btn-dir" href="' +
        mapDirUrl(item.dirOrigin, item.dirDest) +
        '" target="_blank" rel="noopener noreferrer">🧭 乘車／步行導航</a>';
    }
    if (item.type === "food") {
      const cardType = inferVegCardType(item.title || "");
      mapBtns +=
        '<button type="button" class="btn-dir" data-open-veg="' +
        cardType +
        '">🇯🇵 出示素食日文卡</button>';
    }
    if (item.type === "hotel" || item.hotelRefId) {
      const curDay = DATA.days.find(function (d) { return d.dayNum === state.activeDay; });
      const vId = item.hotelRefId || (curDay ? curDay.hotelId : "yaesu");
      mapBtns +=
        '<button type="button" class="btn-info-card" data-open-hinfo="' +
        escapeHtml(vId) +
        '">資訊</button>';
    }
    mapBtns += "</div>";

    const backupsHtml = renderEmbeddedBackups(item.backups, itemKey);

    return (
      '<article class="tl-card type-' +
      escapeHtml(item.type) +
      '"' +
      borderStyle +
      ">" +
      '<div class="tl-top-row">' +
      '<span class="tl-time">' +
      escapeHtml(item.time) +
      "</span>" +
      badgeHtml +
      "</div>" +
      '<h4 class="tl-title">' +
      escapeHtml(item.title) +
      "</h4>" +
      bodyHtml +
      mapBtns +
      backupsHtml +
      "</article>"
    );
  }

  // Render Dining Directory Tab
  function collectAllDining() {
    const list = [];
    DATA.days.forEach(function (day) {
      const shortDate = "Day " + day.dayNum + " (" + day.date.slice(5).replace("-", "/") + ")";
      let items = day.items ? day.items.slice() : [];
      if (day.hasVariants) {
        items = items.concat(day.variants.A || [], day.variants.B || []);
      }
      items.forEach(function (it) {
        if (it.type !== "food") return;
        const isBreakfast = Boolean(it.mealLabel && it.mealLabel.indexOf("早餐") >= 0);
        const isSweet = it.subType === "sweet" ||
          (!isBreakfast &&
            Boolean(it.mealLabel && (it.mealLabel.indexOf("甜品") >= 0 || it.mealLabel.indexOf("飲品") >= 0 || it.mealLabel.indexOf("茶") >= 0 || it.mealLabel.indexOf("JBL") >= 0)));
        let kind = "primary";
        let kindLabel = "⭐ 主選正餐";
        if (isBreakfast) {
          kind = "breakfast";
          kindLabel = "🌅 " + it.mealLabel;
        } else if (isSweet) {
          kind = "sweet";
          kindLabel = "🍮 順路甜品・飲品";
        }
        list.push({
          kind: kind,
          kindLabel: kindLabel,
          dayLabel: shortDate,
          mealLabel: it.mealLabel || "餐飲",
          name: it.title,
          desc: it.desc || it.brief || "",
          order: it.orderMust,
          tip: it.vegTip,
          mapQuery: it.mapQuery
        });

        if (it.backups) {
          it.backups.forEach(function (b) {
            list.push({
              kind: "backup",
              kindLabel: "🔄 後備（" + (it.mealLabel || shortDate) + "）",
              dayLabel: shortDate,
              mealLabel: "後備選擇",
              name: b.name,
              desc: (b.hours ? "🕒 " + b.hours + "｜" : "") + (b.detail || b.tag || b.note || ""),
              order: b.order,
              tip: b.vegNote || "",
              mapQuery: b.mapQuery
            });
          });
        }
      });
    });
    return list;
  }

  function renderDiningTab() {
    const all = collectAllDining();
    const filtered = all.filter(function (d) {
      if (state.diningFilter === "all") return true;
      return d.kind === state.diningFilter;
    });

    const grid = document.getElementById("diningCardsGrid");
    grid.innerHTML = filtered
      .map(function (d) {
        return (
          '<article class="info-card">' +
          "<div>" +
          '<div class="tl-top-row">' +
          '<span class="tl-time">' +
          escapeHtml(d.dayLabel) +
          "</span>" +
          '<span class="tl-badge ' +
          (d.kind === "backup" ? "" : "food") +
          '">' +
          escapeHtml(d.kindLabel) +
          "</span>" +
          "</div>" +
          '<h3 class="tl-title">' +
          escapeHtml(d.name) +
          "</h3>" +
          '<p class="tl-desc">' +
          escapeHtml(d.desc) +
          "</p>" +
          '<div class="order-must-box"><strong>🍽️ 叫乜嘢食：</strong>' +
          escapeHtml(d.order) +
          "</div>" +
          (d.tip ? '<div class="veg-tip-box">🌱 ' + escapeHtml(d.tip) + "</div>" : "") +
          "</div>" +
          '<div class="map-actions">' +
          '<a class="btn-map" href="' +
          mapSearchUrl(d.mapQuery) +
          '" target="_blank" rel="noopener noreferrer">📍 Google Map</a>' +
          "</div>" +
          "</article>"
        );
      })
      .join("");
  }

  // Render Checklist Tab & Update Progress Badges
  function renderChecklistTab() {
    const groups = DATA.checklists.map(function (g) {
      return { category: g.category, items: g.items.slice(), isCustom: false };
    });

    if (state.customChecks.length > 0) {
      groups.unshift({
        category: "📝 自訂新增檢查項目",
        items: state.customChecks,
        isCustom: true
      });
    }

    let total = 0;
    let done = 0;
    groups.forEach(function (g) {
      g.items.forEach(function (it) {
        total += 1;
        if (state.checkedMap[it.id]) done += 1;
      });
    });

    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    document.getElementById("topCheckBadge").textContent = pct + "%";
    document.getElementById("bottomCheckBadge").textContent = pct + "%";
    document.getElementById("checklistPctBadge").textContent = pct + "%";
    document.getElementById("homeProgressBar").style.width = pct + "%";
    document.getElementById("mainProgressBar").style.width = pct + "%";
    document.getElementById("homeProgressText").textContent = "已完成 " + done + " / " + total + " 項（" + pct + "%）";
    document.getElementById("mainProgressCount").textContent = "已完成 " + done + " / " + total + " 項";

    const grid = document.getElementById("checklistGroupsGrid");
    grid.innerHTML = groups
      .map(function (g) {
        const rows = g.items
          .map(function (it) {
            const checked = Boolean(state.checkedMap[it.id]);
            return (
              '<label class="check-item-row ' +
              (checked ? "done" : "") +
              '">' +
              '<input type="checkbox" data-check-id="' +
              escapeHtml(it.id) +
              '" ' +
              (checked ? "checked" : "") +
              " />" +
              "<span>" +
              escapeHtml(it.text) +
              "</span>" +
              (g.isCustom
                ? '<button type="button" class="btn-del-custom" data-del-custom="' +
                  escapeHtml(it.id) +
                  '" title="刪除">✕</button>'
                : "") +
              "</label>"
            );
          })
          .join("");

        return (
          '<div class="check-group-card">' +
          '<h3 class="check-group-title">' +
          escapeHtml(g.category) +
          "</h3>" +
          rows +
          "</div>"
        );
      })
      .join("");

    grid.querySelectorAll("[data-check-id]").forEach(function (cb) {
      cb.addEventListener("change", function () {
        const id = cb.getAttribute("data-check-id");
        state.checkedMap[id] = cb.checked;
        saveJson(STORAGE_KEYS.checks, state.checkedMap);
        renderChecklistTab();
      });
    });

    grid.querySelectorAll("[data-del-custom]").forEach(function (delBtn) {
      delBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        const id = delBtn.getAttribute("data-del-custom");
        state.customChecks = state.customChecks.filter(function (c) { return c.id !== id; });
        delete state.checkedMap[id];
        saveJson(STORAGE_KEYS.customChecks, state.customChecks);
        saveJson(STORAGE_KEYS.checks, state.checkedMap);
        renderChecklistTab();
      });
    });
  }

  // Render Tools, Hotels & JBL Tab + Day 6 Airport Calculator
  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function minsToHHMM(totalMins) {
    const m = ((totalMins % 1440) + 1440) % 1440;
    return pad2(Math.floor(m / 60)) + ":" + pad2(m % 60);
  }

  function updateAirportCalc() {
    const fVal = document.getElementById("flightTimeInput").value || "16:50";
    const mode = document.getElementById("airportModeSelect").value;
    const parts = fVal.split(":");
    const flightMins = Number(parts[0]) * 60 + Number(parts[1] || 0);

    // Target arriving at NRT 150 mins (2.5h) before departure
    const targetNrtArrive = flightMins - 150;
    const box = document.getElementById("calcResultBox");

    if (mode === "bus") {
      // Bus ride ~68 mins; 11-12h runs every 10m, 13h+ runs every 20m (:00, :20, :40)
      const rawBusDepart = targetNrtArrive - 68;
      const rawHour = Math.floor(rawBusDepart / 60);
      const step = rawHour >= 13 ? 20 : 10;
      const busDepart = Math.floor(rawBusDepart / step) * step;
      const busArrive = busDepart + 65;
      const hotelPickup = busDepart - 20; // 5m taxi + 15m buffer
      const endWalk = hotelPickup - 10;
      const intervalNote = step === 20 ? "13時台起每 20 分鐘一班（:00 / :20 / :40）" : "11–12時台每 10 分鐘一班";

      box.innerHTML =
        "<div><strong>🎯 針對 " +
        escapeHtml(fVal) +
        " 起飛航班（東京站八重洲南口 TYO-NRT 機場巴士方案）：</strong></div>" +
        '<ul style="margin:0.45rem 0 0;padding-left:1.2rem;">' +
        "<li><strong>" +
        minsToHHMM(endWalk) +
        "</strong>：結束東銀座午餐／歌舞伎座「壽月堂」買手信，步行返酒店</li>" +
        "<li><strong>" +
        minsToHHMM(hotelPickup) +
        "</strong>：返抵 <strong>Dormy Inn PREMIUM 銀座</strong> 前台拎篋，門口截的士（5 分鐘）往「東京駅八重洲南口 高速バス 7・8 番のりば」</li>" +
        "<li><strong>" +
        minsToHHMM(busDepart) +
        " 發車</strong>：乘搭 <strong>AIRPORT BUS TYO-NRT</strong>（" +
        intervalNote +
        "，直接拍 Suica ¥1,500，篋放車底）</li>" +
        "<li><strong>約 " +
        minsToHHMM(busArrive) +
        "</strong>：直達成田機場航廈出發大堂（預留約 2.5 小時辦理登機＆逛免稅店）</li>" +
        "</ul>";
    } else {
      // Skyliner ride 41 mins; runs every 20 mins (:00, :20, :40)
      const rawSkyDepart = targetNrtArrive - 43;
      const skyDepart = Math.floor(rawSkyDepart / 20) * 20;
      const skyArrive = skyDepart + 41;
      const leaveHotel = skyDepart - 32; // 4m walk Exit 3 + 12m Hibiya line + 12m transfer Keisei Ueno
      const endWalk = leaveHotel - 10;

      box.innerHTML =
        "<div><strong>🎯 針對 " +
        escapeHtml(fVal) +
        " 起飛航班（東銀座日比谷線 ➔ 京成上野 Skyliner 對號座方案）：</strong></div>" +
        '<ul style="margin:0.45rem 0 0;padding-left:1.2rem;">' +
        "<li><strong>" +
        minsToHHMM(endWalk) +
        "</strong>：結束東銀座散步，步行返 Dormy Inn 前台拎篋</li>" +
        "<li><strong>" +
        minsToHHMM(leaveHotel) +
        "</strong>：由酒店行去「東銀座駅（3號升降機口）」搭<strong>日比谷線（北千住行，12 分鐘）</strong>至「上野駅」轉往京成上野站</li>" +
        "<li><strong>" +
        minsToHHMM(skyDepart) +
        " 發車</strong>：乘搭 <strong>京成 Skyliner</strong>（全車對號座，車程 41 分鐘）</li>" +
        "<li><strong>" +
        minsToHHMM(skyArrive) +
        "</strong>：準時抵達成田機場駅（預留約 2.5 小時辦理登機）</li>" +
        "</ul>";
    }
  }

  // Personal Note Sync & Hotel Info Modal
  function b64ToBytes(b64) {
    const bin = window.atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      arr[i] = bin.charCodeAt(i);
    }
    return arr;
  }

  async function parseNoteSync(codeStr) {
    const cfg = DATA.noteSync;
    if (!cfg || !cfg.d) throw new Error("No sync data");
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("請使用 HTTPS 網址開啟");
    }
    const rawBytes = new TextEncoder().encode(String(codeStr || "").trim());
    const baseKey = await window.crypto.subtle.importKey("raw", rawBytes, { name: "PBKDF2" }, false, ["deriveKey"]);
    const derived = await window.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt: b64ToBytes(cfg.s),
        iterations: cfg.k,
        hash: "SHA-256"
      },
      baseKey,
      { name: "AES-CBC", length: 256 },
      false,
      ["decrypt"]
    );
    const outBuf = await window.crypto.subtle.decrypt(
      { name: "AES-CBC", iv: b64ToBytes(cfg.v) },
      derived,
      b64ToBytes(cfg.d)
    );
    const parsed = JSON.parse(new TextDecoder("utf-8").decode(outBuf));
    if (!parsed || !parsed.items || !parsed.items.yaesu) {
      throw new Error("Mismatch");
    }
    return parsed;
  }

  function getSyncedHotelItem(hotelId) {
    return state.syncedNotes && state.syncedNotes.items && state.syncedNotes.items[hotelId]
      ? state.syncedNotes.items[hotelId]
      : null;
  }

  function formatSyncedRef(u) {
    if (!u || !u.ref) return "";
    const subLbl = (state.syncedNotes && state.syncedNotes.lblSub) || "Sub";
    return u.subRef ? u.ref + "（" + subLbl + " " + u.subRef + "）" : u.ref;
  }

  function copyTextWithFeedback(btnEl, text) {
    if (!text || !navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(function () {
      const orig = btnEl.textContent;
      btnEl.textContent = "✅ 已複製";
      setTimeout(function () {
        btnEl.textContent = orig;
      }, 1500);
    });
  }

  function bindSyncControls(containerEl) {
    const form = containerEl.querySelector("[data-sync-form]");
    if (form) {
      form.addEventListener("submit", async function (e) {
        e.preventDefault();
        const input = form.querySelector("[data-sync-input]");
        const submitBtn = form.querySelector("[data-sync-submit]");
        const errEl = containerEl.querySelector("[data-sync-err]");
        const val = input ? input.value.trim() : "";
        if (!val) return;
        try {
          if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = "處理中…";
          }
          if (errEl) errEl.hidden = true;
          const res = await parseNoteSync(val);
          state.syncedNotes = res;
          saveJson(STORAGE_KEYS.noteSync, res);
          renderToolsTab();
          renderScheduleTab();
          if (!document.getElementById("hotelInfoModal").hidden) {
            renderHotelInfoModalContent();
          }
        } catch (_) {
          if (errEl) {
            errEl.textContent = "同步碼無效，請重新檢查。";
            errEl.hidden = false;
          }
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = "套用";
          }
        }
      });
    }

    const resetBtn = containerEl.querySelector("[data-sync-reset]");
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        state.syncedNotes = null;
        try {
          localStorage.removeItem(STORAGE_KEYS.noteSync);
        } catch (_) {}
        renderToolsTab();
        renderScheduleTab();
        if (!document.getElementById("hotelInfoModal").hidden) {
          renderHotelInfoModalContent();
        }
      });
    }
  }

  function renderSyncBarHtml() {
    if (state.syncedNotes) {
      return (
        '<div class="sync-bar-row">' +
        "<span>個人備註已套用（僅儲存於本機瀏覽器）</span>" +
        '<button type="button" class="btn-sync-reset" data-sync-reset="1">重設</button>' +
        "</div>"
      );
    }
    return (
      '<div class="sync-bar-row">' +
      "<span>個人備註同步</span>" +
      '<form class="sync-form" data-sync-form="1">' +
      '<input type="password" class="sync-input" data-sync-input="1" placeholder="備註同步碼" autocomplete="off" />' +
      '<button type="submit" class="btn-sync-apply" data-sync-submit="1">套用</button>' +
      "</form>" +
      "</div>" +
      '<div class="sync-err-msg" data-sync-err="1" hidden></div>'
    );
  }

  function renderToolsTab() {
    const hotelsGrid = document.getElementById("hotelsDetailGrid");
    hotelsGrid.innerHTML = DATA.hotels
      .map(function (h) {
        const inf = h.info || {};
        const u = getSyncedHotelItem(h.id);
        return (
          '<article class="info-card">' +
          "<div>" +
          '<div class="section-eyebrow">' +
          escapeHtml(h.nights) +
          "</div>" +
          '<h3 class="tl-title">' +
          escapeHtml(h.nameZh) +
          "</h3>" +
          '<p class="tl-desc" style="margin-bottom:0.35rem;"><strong>' +
          escapeHtml(h.status) +
          "</strong></p>" +
          '<div class="hotel-meta-box">' +
          '<div class="hotel-meta-head">' +
          "<span>🏨 住宿概要</span>" +
          '<span style="font-size:0.74rem;color:var(--text-muted);">Check-in ' +
          escapeHtml(h.checkIn) +
          " / Out " +
          escapeHtml(h.checkOut) +
          "</span>" +
          "</div>" +
          (u && state.syncedNotes
            ? '<div class="hotel-kv-row"><span class="hotel-kv-label">' +
              escapeHtml(state.syncedNotes.lblRef) +
              '：</span><span class="ref-code-mono">' +
              escapeHtml(formatSyncedRef(u)) +
              "</span>" +
              '<button type="button" class="btn-copy-sm" data-copy-ref="' +
              escapeHtml(u.ref) +
              '">複製</button></div>' +
              '<div class="hotel-kv-row"><span class="hotel-kv-label">' +
              escapeHtml(state.syncedNotes.lblOwner) +
              "：</span>" +
              escapeHtml(state.syncedNotes.owner) +
              "</div>"
            : "") +
          '<div class="hotel-kv-row"><span class="hotel-kv-label">房型方案：</span>' +
          escapeHtml(inf.roomPlan || "") +
          "</div>" +
          '<div class="hotel-kv-row"><span class="hotel-kv-label">入住時間：</span>' +
          escapeHtml(inf.arrivalNote || "") +
          "</div>" +
          '<div class="hotel-kv-row"><span class="hotel-kv-label">費用參考：</span>' +
          escapeHtml(inf.rateInfo || "") +
          "</div>" +
          '<div class="hotel-kv-row"><span class="hotel-kv-label">變更規則：</span>' +
          escapeHtml(inf.policyNote || "") +
          "</div>" +
          '<div class="hotel-kv-row"><span class="hotel-kv-label">地址電話：</span>' +
          escapeHtml((inf.address || "") + " ｜ TEL: " + (inf.phone || "")) +
          "</div>" +
          "</div>" +
          '<div class="order-must-box"><strong>♨️ 浴場／溫泉：</strong>' +
          escapeHtml(h.bath) +
          "</div>" +
          '<div class="transit-route-box"><strong>🚇 出入交通：</strong>' +
          escapeHtml(h.access) +
          "</div>" +
          '<div class="veg-tip-box">💡 ' +
          escapeHtml(h.tip) +
          "</div>" +
          "</div>" +
          '<div class="map-actions">' +
          '<button type="button" class="btn-info-card" data-open-hinfo="' +
          escapeHtml(h.id) +
          '">資訊</button>' +
          '<a class="btn-map" href="' +
          mapSearchUrl(h.mapQuery) +
          '" target="_blank" rel="noopener noreferrer">📍 Google Map</a>' +
          (inf.phone
            ? '<a class="btn-dir" href="tel:' +
              escapeHtml(inf.phone) +
              '">📞 ' +
              escapeHtml(inf.phone) +
              "</a>"
            : "") +
          "</div>" +
          "</article>"
        );
      })
      .join("");

    hotelsGrid.querySelectorAll("[data-copy-ref]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        copyTextWithFeedback(btn, btn.getAttribute("data-copy-ref"));
      });
    });

    hotelsGrid.querySelectorAll("[data-open-hinfo]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openHotelInfoModal(btn.getAttribute("data-open-hinfo"));
      });
    });

    document.getElementById("jblCardsGrid").innerHTML = DATA.jblSpots
      .map(function (j) {
        return (
          '<article class="info-card">' +
          "<div>" +
          '<div class="section-eyebrow">🔊 ' +
          escapeHtml(j.gear) +
          "</div>" +
          '<h3 class="tl-title">' +
          escapeHtml(j.name) +
          "</h3>" +
          '<p class="tl-desc"><strong>位置：</strong>' +
          escapeHtml(j.area) +
          "<br/><strong>營業時間：</strong>" +
          escapeHtml(j.hours) +
          "</p>" +
          '<div class="veg-tip-box">' +
          escapeHtml(j.rule) +
          "</div>" +
          "</div>" +
          '<div class="map-actions">' +
          '<a class="btn-map" href="' +
          mapSearchUrl(j.mapQuery) +
          '" target="_blank" rel="noopener noreferrer">📍 Google Map</a>' +
          "</div>" +
          "</article>"
        );
      })
      .join("");

    const footerEl = document.getElementById("noteSyncFooter");
    footerEl.innerHTML = renderSyncBarHtml();
    bindSyncControls(footerEl);

    updateAirportCalc();
  }

  function openHotelInfoModal(hotelId) {
    state.activeHotelInfo = hotelId || "yaesu";
    document.getElementById("hotelInfoModal").hidden = false;
    renderHotelInfoModalContent();
  }

  function closeHotelInfoModal() {
    document.getElementById("hotelInfoModal").hidden = true;
  }

  function renderHotelInfoModalContent() {
    const tabsEl = document.getElementById("hotelInfoTabs");
    tabsEl.innerHTML = DATA.hotels
      .map(function (h) {
        return (
          '<button type="button" class="veg-tab-btn ' +
          (h.id === state.activeHotelInfo ? "active" : "") +
          '" data-hitab="' +
          escapeHtml(h.id) +
          '">' +
          escapeHtml(h.area) +
          "</button>"
        );
      })
      .join("");

    tabsEl.querySelectorAll("[data-hitab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.activeHotelInfo = btn.getAttribute("data-hitab");
        renderHotelInfoModalContent();
      });
    });

    const hotel =
      DATA.hotels.find(function (h) { return h.id === state.activeHotelInfo; }) || DATA.hotels[0];
    const inf = hotel.info || {};
    const u = getSyncedHotelItem(hotel.id);
    const displayEl = document.getElementById("hotelInfoDisplay");
    const titleEl = document.getElementById("hotelInfoTitle");

    if (u && state.syncedNotes) {
      titleEl.textContent = state.syncedNotes.docTitle || hotel.nameZh;
      displayEl.innerHTML =
        '<div class="jp-info-card">' +
        '<h4 class="jp-info-title">' +
        escapeHtml(state.syncedNotes.docTitle) +
        "</h4>" +
        '<div class="jp-ref-box">' +
        '<div style="font-size:0.78rem;color:#1E3A5F;font-weight:700;">' +
        escapeHtml(state.syncedNotes.lblRef) +
        "</div>" +
        '<div class="jp-ref-num">' +
        escapeHtml(formatSyncedRef(u)) +
        "</div>" +
        "</div>" +
        '<div class="jp-info-table">' +
        "<div><strong>ホテル名：</strong>" +
        escapeHtml(u.jpHotel || hotel.name) +
        "</div>" +
        "<div><strong>" +
        escapeHtml(state.syncedNotes.lblOwner) +
        "：</strong>" +
        escapeHtml(state.syncedNotes.owner) +
        "</div>" +
        "<div><strong>日程：</strong>" +
        escapeHtml(u.dates) +
        "</div>" +
        "<div><strong>プラン・部屋：</strong>" +
        escapeHtml(u.jpPlan) +
        "</div>" +
        "<div><strong>お支払い：</strong>" +
        escapeHtml(u.payment) +
        "</div>" +
        "</div>" +
        "</div>" +
        '<div class="map-actions" style="margin-top:0.75rem;">' +
        '<button type="button" class="btn-map" data-modal-copy="' +
        escapeHtml(u.ref) +
        '">複製編號</button>' +
        '<a class="btn-dir" href="' +
        mapSearchUrl(hotel.mapQuery) +
        '" target="_blank" rel="noopener noreferrer">📍 Google Map</a>' +
        (inf.phone ? '<a class="btn-dir" href="tel:' + escapeHtml(inf.phone) + '">📞 ' + escapeHtml(inf.phone) + "</a>" : "") +
        "</div>";

      const copyBtn = displayEl.querySelector("[data-modal-copy]");
      if (copyBtn) {
        copyBtn.addEventListener("click", function () {
          copyTextWithFeedback(copyBtn, copyBtn.getAttribute("data-modal-copy"));
        });
      }
    } else {
      titleEl.textContent = "酒店基本資訊";
      displayEl.innerHTML =
        '<div class="jp-info-card">' +
        '<h4 class="jp-info-title">' +
        escapeHtml(hotel.name) +
        "</h4>" +
        '<div class="jp-info-table">' +
        "<div><strong>所在地：</strong>" +
        escapeHtml(inf.address || "") +
        "</div>" +
        "<div><strong>電話番号：</strong>" +
        escapeHtml(inf.phone || "") +
        "</div>" +
        "<div><strong>宿泊日程：</strong>" +
        escapeHtml(hotel.nights + "（IN " + hotel.checkIn + " / OUT " + hotel.checkOut + "）") +
        "</div>" +
        "<div><strong>部屋・プラン：</strong>" +
        escapeHtml(inf.roomPlan || "") +
        "</div>" +
        "<div><strong>大浴場・温泉：</strong>" +
        escapeHtml(hotel.bath || "") +
        "</div>" +
        "<div><strong>アクセス：</strong>" +
        escapeHtml(hotel.access || "") +
        "</div>" +
        "</div>" +
        "</div>" +
        '<div class="map-actions" style="margin-top:0.75rem;">' +
        '<a class="btn-map" href="' +
        mapSearchUrl(hotel.mapQuery) +
        '" target="_blank" rel="noopener noreferrer">📍 Google Map</a>' +
        (inf.phone ? '<a class="btn-dir" href="tel:' + escapeHtml(inf.phone) + '">📞 ' + escapeHtml(inf.phone) + "</a>" : "") +
        "</div>" +
        '<div class="note-sync-footer" style="margin-top:0.85rem;padding:0.65rem 0 0;">' +
        renderSyncBarHtml() +
        "</div>";

      bindSyncControls(displayEl);
    }
  }

  // Vegetarian Japanese Communication Modal
  function openVegModal(cardId) {
    state.activeVegCard = cardId || "general";
    const modal = document.getElementById("vegModal");
    modal.hidden = false;
    renderVegModalContent();
  }

  function closeVegModal() {
    document.getElementById("vegModal").hidden = true;
  }

  function renderVegModalContent() {
    const tabsEl = document.getElementById("vegCardTabs");
    tabsEl.innerHTML = DATA.vegCards
      .map(function (c) {
        return (
          '<button type="button" class="veg-tab-btn ' +
          (c.id === state.activeVegCard ? "active" : "") +
          '" data-vcard="' +
          c.id +
          '">' +
          escapeHtml(c.title) +
          "</button>"
        );
      })
      .join("");

    tabsEl.querySelectorAll("[data-vcard]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.activeVegCard = btn.getAttribute("data-vcard");
        renderVegModalContent();
      });
    });

    const card =
      DATA.vegCards.find(function (c) { return c.id === state.activeVegCard; }) || DATA.vegCards[0];
    document.getElementById("vegCardDisplay").innerHTML =
      '<div class="jp-show-card">' +
      '<h4 class="jp-show-title">' +
      escapeHtml(card.jpTitle) +
      "</h4>" +
      '<p class="jp-show-body">' +
      escapeHtml(card.jpBody) +
      "</p>" +
      "</div>" +
      '<div class="zh-explain-note"><strong>中文對照：</strong>' +
      escapeHtml(card.zhNote) +
      "</div>";
  }

  // Bind Global Events & Boot
  function init() {
    initTheme();
    updateCountdown();
    renderHomeQuickHotels();
    renderHomeDays();
    renderScheduleTab();
    renderDiningTab();
    renderChecklistTab();
    renderToolsTab();

    // Navigation clicks
    document.querySelectorAll(".nav-tab, .bottom-nav-item").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchTab(btn.getAttribute("data-tab"));
      });
    });

    document.getElementById("brandHomeBtn").addEventListener("click", function () {
      switchTab("home");
    });

    document.getElementById("jumpToChecklistCard").addEventListener("click", function () {
      switchTab("checklist");
    });

    document.getElementById("jumpToHotelsBtn").addEventListener("click", function () {
      switchTab("tools");
      setTimeout(function () {
        const sec = document.getElementById("hotelsInfoSection");
        if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    });

    // Dining filters
    document.querySelectorAll("#diningFilterPills .filter-pill").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.diningFilter = btn.getAttribute("data-filter");
        document.querySelectorAll("#diningFilterPills .filter-pill").forEach(function (b) {
          b.classList.toggle("active", b === btn);
        });
        renderDiningTab();
      });
    });

    // Checklist form & reset
    document.getElementById("addCheckForm").addEventListener("submit", function (e) {
      e.preventDefault();
      const input = document.getElementById("customCheckInput");
      const val = input.value.trim();
      if (!val) return;
      const newId = "custom_" + Date.now();
      state.customChecks.push({ id: newId, text: val });
      saveJson(STORAGE_KEYS.customChecks, state.customChecks);
      input.value = "";
      renderChecklistTab();
    });

    document.getElementById("resetChecklistBtn").addEventListener("click", function () {
      if (window.confirm("確定要重設所有勾選進度嗎？（自訂新增的項目會保留）")) {
        state.checkedMap = {};
        saveJson(STORAGE_KEYS.checks, state.checkedMap);
        renderChecklistTab();
      }
    });

    // Airport calculator inputs
    document.getElementById("flightTimeInput").addEventListener("input", updateAirportCalc);
    document.getElementById("airportModeSelect").addEventListener("change", updateAirportCalc);
    document.querySelectorAll("[data-ftime]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        document.getElementById("flightTimeInput").value = chip.getAttribute("data-ftime");
        updateAirportCalc();
      });
    });

    // Veg modal events
    document.getElementById("openVegModalBtn").addEventListener("click", function () {
      openVegModal("general");
    });
    document.getElementById("diningOpenVegBtn").addEventListener("click", function () {
      openVegModal("general");
    });
    document.getElementById("closeVegModalBtn").addEventListener("click", closeVegModal);
    document.getElementById("vegModal").addEventListener("click", function (e) {
      if (e.target.id === "vegModal") closeVegModal();
    });
    document.getElementById("closeHotelInfoBtn").addEventListener("click", closeHotelInfoModal);
    document.getElementById("hotelInfoModal").addEventListener("click", function (e) {
      if (e.target.id === "hotelInfoModal") closeHotelInfoModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        closeVegModal();
        closeHotelInfoModal();
      }
    });

    // Weather fetch + 30-min auto refresh
    document.getElementById("refreshWeatherBtn").addEventListener("click", fetchWeather);
    fetchWeather();
    setInterval(fetchWeather, 30 * 60 * 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
