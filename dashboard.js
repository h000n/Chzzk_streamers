// ------------------------------------------------------------ 유틸
const fmt = new Intl.NumberFormat("ko-KR");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isEmpty = (v) => v === null || v === undefined || v === "";
const isUrl = (v) => typeof v === "string" && /^https?:\/\//.test(v);
const $id = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const PALETTE = ["#10b981", "#3b82f6", "#f59e0b", "#ef4444", "#8b5cf6", "#14b8a6", "#ec4899", "#64748b",
                 "#84cc16", "#f97316", "#06b6d4", "#a855f7", "#78716c"];

const state = {
  columns: [], rows: [], kinds: [], keyIdx: 0, primaryNum: -1, primaryCat: -1, numCols: [], cats: [],
  table: null, favs: new Set(store.get("favs:v1", [])), hiddenCols: store.get("cols:v1", {}),
  filter: { cats: {}, numCol: -1, min: null, max: null, favOnly: false },
  charts: { bar: null, pie: null }, modalKey: null, extRegistered: false, timer: null,
};

function rowKey(row) {
  const v = row[state.keyIdx];
  return isEmpty(v) ? "n:" + String(row[0] ?? "") : String(v);
}

// ------------------------------------------------------------ 테마
function setThemeLabel() {
  const dark = document.documentElement.classList.contains("dark");
  $id("btnTheme").textContent = dark ? "☀️ 라이트" : "🌙 다크";
}
function toggleTheme() {
  const dark = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", dark);
  try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch (e) {}
  setThemeLabel();
  if (state.table) scheduleRefresh();
}

// ------------------------------------------------------------ 데이터 분석
// 열 종류: 숫자만 있으면 number, 80% 이상이 http 링크면 url, 그 외 text
function columnKind(rows, i) {
  let total = 0, nums = 0, urls = 0;
  for (const r of rows) {
    const v = r[i];
    if (isEmpty(v)) continue;
    total++;
    if (typeof v === "number") nums++;
    if (isUrl(v)) urls++;
  }
  if (!total) return "text";
  if (nums === total) return "number";
  if (urls / total >= 0.8) return "url";
  return "text";
}

function analyze(columns, rows) {
  const kinds = columns.map((_, i) => columnKind(rows, i));
  const keyIdx = Math.max(0, kinds.indexOf("url"));
  let primaryNum = columns.indexOf("팔로워 수");
  if (primaryNum < 0 || kinds[primaryNum] !== "number") primaryNum = kinds.indexOf("number");
  const numCols = kinds.map((k, i) => (k === "number" ? i : -1)).filter((i) => i >= 0);

  // 값 종류가 12개 이하인 텍스트 열(예: 등급)은 드롭다운 필터/도넛 차트 대상
  const cats = [];
  columns.forEach((title, i) => {
    if (i === 0 || kinds[i] !== "text") return;
    const counts = new Map();
    let blank = 0;
    for (const r of rows) {
      const v = r[i];
      if (isEmpty(v)) { blank++; continue; }
      counts.set(String(v), (counts.get(String(v)) || 0) + 1);
      if (counts.size > 12) break;
    }
    if (counts.size < 1 || counts.size > 12) return;
    const values = [...counts.entries()].sort((a, b) => b[1] - a[1])
      .map(([value, count]) => ({ value, label: value, count }));
    if (blank) values.push({ value: "__blank__", label: "(빈값)", count: blank });
    cats.push({ idx: i, title, values });
  });
  let primaryCat = cats.find((c) => c.title === "등급");
  primaryCat = primaryCat ? primaryCat.idx : (cats.length ? cats[0].idx : -1);

  Object.assign(state, { columns, rows, kinds, keyIdx, primaryNum, numCols, cats, primaryCat });
}

// ------------------------------------------------------------ 표 구성
function buildColumns() {
  const cols = [{
    title: "★", data: null, orderable: false, searchable: false, className: "dt-center", width: "28px",
    render: (d, t, row) => {
      if (t !== "display") return "";
      const k = rowKey(row), on = state.favs.has(k);
      return `<button class="fav-btn${on ? " on" : ""}" data-key="${esc(k)}" type="button" aria-label="즐겨찾기">${on ? "★" : "☆"}</button>`;
    },
  }];
  state.columns.forEach((title, i) => {
    const kind = state.kinds[i];
    const col = { title, data: i, defaultContent: "", visible: state.hiddenCols[title] !== false };
    if (kind === "number") {
      col.className = "dt-right";
      col.render = (d, t) => (t === "display" && !isEmpty(d) ? fmt.format(d) : d);
    } else {
      col.render = (d, t) => {
        if (t !== "display" || isEmpty(d)) return d;
        return isUrl(d)
          ? `<a href="${esc(d)}" target="_blank" rel="noopener" class="text-emerald-600 dark:text-emerald-400 hover:underline">바로가기</a>`
          : esc(d);
      };
    }
    cols.push(col);
  });
  return cols;
}

function buildFilters() {
  const parts = [];
  state.cats.forEach((c) => {
    const opts = c.values.map((v) =>
      `<option value="${esc(v.value)}">${esc(v.label)} (${fmt.format(v.count)})</option>`).join("");
    parts.push(`<label class="flex items-center gap-1 text-sm">
      <span class="text-slate-500 dark:text-slate-400">${esc(c.title)}</span>
      <select class="field cat-filter" data-col="${c.idx}"><option value="">전체</option>${opts}</select></label>`);
  });
  if (state.numCols.length) {
    const opts = state.numCols.map((i) =>
      `<option value="${i}"${i === state.primaryNum ? " selected" : ""}>${esc(state.columns[i])}</option>`).join("");
    parts.push(`<div class="flex items-center gap-1 text-sm">
      <select id="numCol" class="field">${opts}</select>
      <input id="numMin" type="number" class="field w-24" placeholder="최소">
      <span>~</span>
      <input id="numMax" type="number" class="field w-24" placeholder="최대"></div>`);
  }
  parts.push(`<label class="flex items-center gap-1 text-sm cursor-pointer"><input id="favOnly" type="checkbox"> ★만 보기</label>`);
  parts.push(`<button id="btnReset" class="btn" type="button">필터 초기화</button>`);
  $id("filters").innerHTML = parts.join("");
}

function buildColChooser() {
  $id("colPanel").innerHTML = state.columns.map((c, i) =>
    `<label class="flex items-center gap-2 py-1 text-sm cursor-pointer">
       <input type="checkbox" class="col-toggle" data-i="${i}"${state.hiddenCols[c] === false ? "" : " checked"}> ${esc(c)}</label>`).join("");
}

function readFilters() {
  const f = { cats: {}, numCol: -1, min: null, max: null, favOnly: false };
  document.querySelectorAll(".cat-filter").forEach((s) => { f.cats[s.dataset.col] = s.value; });
  const nc = $id("numCol");
  if (nc) {
    f.numCol = Number(nc.value);
    const mn = $id("numMin").value, mx = $id("numMax").value;
    f.min = mn === "" ? null : Number(mn);
    f.max = mx === "" ? null : Number(mx);
  }
  const fo = $id("favOnly");
  f.favOnly = !!(fo && fo.checked);
  state.filter = f;
}

function registerSearchExt() {
  if (state.extRegistered) return;
  state.extRegistered = true;
  $.fn.dataTable.ext.search.push(function (settings, data, dataIndex, rowData) {
    if (settings.nTable.id !== "table") return true;
    const f = state.filter;
    for (const col in f.cats) {
      const sel = f.cats[col];
      if (!sel) continue;
      const v = rowData[col];
      if ((isEmpty(v) ? "__blank__" : String(v)) !== sel) return false;
    }
    if (f.numCol >= 0 && (f.min !== null || f.max !== null)) {
      const raw = rowData[f.numCol], n = Number(raw);
      if (isEmpty(raw) || !isFinite(n)) return false;
      if (f.min !== null && n < f.min) return false;
      if (f.max !== null && n > f.max) return false;
    }
    if (f.favOnly && !state.favs.has(rowKey(rowData))) return false;
    return true;
  });
}

// ------------------------------------------------------------ 통계 / 차트
const filteredRows = () => state.table.rows({ search: "applied" }).data().toArray();

function statCard(label, value) {
  return `<div class="card p-4"><div class="text-xs text-slate-500 dark:text-slate-400">${esc(label)}</div>
    <div class="mt-1 text-xl sm:text-2xl font-bold">${esc(value)}</div></div>`;
}

function rankedRows(rows) {
  const pn = state.primaryNum;
  if (pn < 0) return [];
  return rows.filter(r => Number.isFinite(r[pn])).sort((a, b) => b[pn] - a[pn]);
}

function updateStats(rows, ranked) {
  const cards = [statCard("전체", fmt.format(state.rows.length)), statCard("표시 중", fmt.format(rows.length))];
  const pn = state.primaryNum;
  if (pn >= 0) {
    const vals = ranked.map(r => r[pn]);
    const name = state.columns[pn];
    if (vals.length) {
      const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
      const mid = vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2;
      cards.push(statCard(name + " 평균", fmt.format(Math.round(avg))));
      cards.push(statCard(name + " 중앙값", fmt.format(Math.round(mid))));
      cards.push(statCard(name + " 최대", fmt.format(vals[0])));
    } else {
      ["평균", "중앙값", "최대"].forEach((t) => cards.push(statCard(name + " " + t, "-")));
    }
  }
  cards.push(statCard("즐겨찾기", fmt.format(state.favs.size)));
  $id("stats").innerHTML = cards.join("");
}

function updateCharts(rows, ranked) {
  if (typeof Chart === "undefined") return;
  const dark = document.documentElement.classList.contains("dark");
  const text = dark ? "#cbd5e1" : "#475569", grid = dark ? "#334155" : "#e2e8f0";
  let anyChart = false;

  const pn = state.primaryNum;
  if (pn >= 0) {
    anyChart = true;
    $id("barCard").style.display = "";
    const top = ranked.slice(0, 10);
    $id("barTitle").textContent = `${state.columns[pn]} 상위 ${top.length}`;
    if (!state.charts.bar) {
      state.charts.bar = new Chart($id("barChart"), {
        type: "bar",
        data: { labels: [], datasets: [{ data: [], backgroundColor: "#10b981", borderRadius: 4 }] },
        options: {
          indexAxis: "y", maintainAspectRatio: false, plugins: { legend: { display: false } },
          scales: { x: { ticks: {}, grid: {} }, y: { ticks: {}, grid: { display: false } } },
        },
      });
    }
    const c = state.charts.bar;
    c.data.labels = top.map((r) => { const s = String(r[0] ?? ""); return s.length > 14 ? s.slice(0, 13) + "…" : s; });
    c.data.datasets[0].data = top.map((r) => Number(r[pn]));
    c.options.scales.x.ticks.color = text; c.options.scales.x.grid.color = grid;
    c.options.scales.y.ticks.color = text;
    c.update("none");
  }

  const pc = state.primaryCat;
  if (pc >= 0) {
    anyChart = true;
    $id("pieCard").style.display = "";
    let known = 0;
    const counts = new Map();
    rows.forEach((r) => {
      if (isEmpty(r[pc])) return;
      known++;
      const k = String(r[pc]);
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    $id("pieTitle").textContent = state.columns[pc] + " 분포 · 값 있음 " +
      fmt.format(known) + " / " + fmt.format(rows.length) + "명";
    $id("pieChart").parentElement.hidden = known === 0;
    $id("pieNote").textContent = known ? "값이 없는 채널은 차트에서 제외됩니다." : "표시할 등급 정보가 없습니다.";
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (!state.charts.pie) {
      state.charts.pie = new Chart($id("pieChart"), {
        type: "doughnut",
        data: { labels: [], datasets: [{ data: [], backgroundColor: PALETTE, borderWidth: 0 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { position: "right", labels: {} } } },
      });
    }
    const c = state.charts.pie;
    c.data.labels = entries.map((e) => e[0]);
    c.data.datasets[0].data = entries.map((e) => e[1]);
    c.options.plugins.legend.labels.color = text;
    c.update("none");
  }
  if (anyChart) $id("charts").style.display = "";
}

function scheduleRefresh() {
  clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    const rows = filteredRows();
    const ranked = rankedRows(rows);
    updateStats(rows, ranked);
    updateCharts(rows, ranked);
  }, 120);
}

// ------------------------------------------------------------ CSV 내보내기
function exportCsv() {
  const rows = state.table.rows({ search: "applied", order: "applied" }).data().toArray();
  // 앞쪽 공백·제어 문자·서식 문자는 검사할 때만 건너뛴다. 탭과 개행은 그 자체도 보호한다.
  const formulaPrefix = /^[\s\p{Cc}\p{Cf}]*[\t\r\n=+@＝＋＠－-]/u;
  const q = (v) => {
    if (isEmpty(v)) return "";
    let s = String(v);
    if (typeof v === "string" && formulaPrefix.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [state.columns.map(q).join(",")]
    .concat(rows.map((r) => state.columns.map((_, i) => q(r[i])).join(",")));
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `data_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------ 즐겨찾기 / 상세 보기
function toggleFav(key) {
  if (state.favs.has(key)) state.favs.delete(key); else state.favs.add(key);
  store.set("favs:v1", [...state.favs]);
  const on = state.favs.has(key);
  document.querySelectorAll(".fav-btn").forEach((b) => {
    if (b.dataset.key === key) { b.classList.toggle("on", on); b.textContent = on ? "★" : "☆"; }
  });
  if (state.modalKey === key) setModalFavLabel();
  if (state.filter.favOnly) state.table.draw(false); else scheduleRefresh();
}

function setModalFavLabel() {
  $id("modalFav").textContent = state.favs.has(state.modalKey) ? "★ 즐겨찾기 해제" : "☆ 즐겨찾기에 추가";
}

function openModal(row) {
  $id("modalTitle").textContent = String(row[0] ?? "");
  $id("modalBody").innerHTML = state.columns.map((c, i) => {
    const v = row[i];
    let val;
    if (isEmpty(v)) val = '<span class="text-slate-400">-</span>';
    else if (isUrl(v)) val = `<a href="${esc(v)}" target="_blank" rel="noopener" class="text-emerald-600 dark:text-emerald-400 hover:underline">${esc(v)}</a>`;
    else if (state.kinds[i] === "number") val = esc(fmt.format(v));
    else val = esc(v);
    return `<div class="py-2 flex gap-3"><dt class="w-28 shrink-0 text-slate-500 dark:text-slate-400">${esc(c)}</dt><dd class="break-all">${val}</dd></div>`;
  }).join("");
  state.modalKey = rowKey(row);
  setModalFavLabel();
  $id("modal").style.display = "flex";
}
function closeModal() { $id("modal").style.display = "none"; state.modalKey = null; }

// ------------------------------------------------------------ 초기화
function showError(message) {
  const box = $id("error");
  box.innerHTML = esc(message) + ' <button id="btnRetry" class="btn ml-2" type="button">다시 시도</button>';
  box.classList.remove("hidden");
  $id("updated").textContent = "데이터를 불러오지 못했습니다.";
  $id("btnRetry").onclick = () => {
    box.classList.add("hidden");
    $id("updated").textContent = "불러오는 중...";
    init();
  };
}

function describeUpdated(payload, count) {
  const date = new Date(payload.source_changed_at || "");
  const total = " · 총 " + fmt.format(count) + "명";
  if (!Number.isFinite(date.getTime())) return "원본 변경일 미상" + total;
  const label = date.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });
  const days = Math.floor((Date.now() - date.getTime()) / 86400000);
  return "원본 변경일 " + label + " KST" + total + (days >= 2 ? " · 원본 변경 후 " + days + "일 경과" : "");
}

function bindEvents() {
  $id("btnTheme").onclick = toggleTheme;
  $id("btnCsv").onclick = () => { if (state.table) exportCsv(); };

  // 열 선택 패널
  const panel = $id("colPanel");
  $id("btnCols").onclick = (e) => { e.stopPropagation(); panel.style.display = panel.style.display === "none" ? "block" : "none"; };
  panel.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", () => { panel.style.display = "none"; });
  panel.addEventListener("change", (e) => {
    if (!e.target.classList.contains("col-toggle") || !state.table) return;
    const i = Number(e.target.dataset.i), title = state.columns[i];
    state.table.column(i + 1).visible(e.target.checked);
    if (e.target.checked) delete state.hiddenCols[title]; else state.hiddenCols[title] = false;
    store.set("cols:v1", state.hiddenCols);
    state.table.columns.adjust();
  });

  // 필터
  let timer;
  const apply = () => { if (!state.table) return; readFilters(); state.table.draw(); };
  const filters = $id("filters");
  filters.addEventListener("change", apply);
  filters.addEventListener("input", (e) => {
    if (e.target.type === "number") { clearTimeout(timer); timer = setTimeout(apply, 250); }
  });
  filters.addEventListener("click", (e) => {
    if (e.target.id !== "btnReset" || !state.table) return;
    document.querySelectorAll(".cat-filter").forEach((s) => { s.value = ""; });
    ["numMin", "numMax"].forEach((id) => { const el = $id(id); if (el) el.value = ""; });
    const fo = $id("favOnly"); if (fo) fo.checked = false;
    const si = document.querySelector(".dt-search input"); if (si) si.value = "";
    readFilters();
    state.table.search("").draw();
  });

  // 상세 보기 / 단축키
  $id("modalClose").onclick = closeModal;
  $id("modal").addEventListener("click", (e) => { if (e.target === $id("modal")) closeModal(); });
  $id("modalFav").onclick = () => { if (state.modalKey !== null) toggleFav(state.modalKey); };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeModal(); panel.style.display = "none"; return; }
    const tag = (e.target.tagName || "").toLowerCase();
    if (e.key === "/" && tag !== "input" && tag !== "select" && tag !== "textarea") {
      const si = document.querySelector(".dt-search input");
      if (si) { e.preventDefault(); si.focus(); }
    }
  });
}

async function init() {
  let payload;
  try {
    const res = await fetch("data.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("data.json 을 불러오지 못했습니다 (HTTP " + res.status + ")");
    payload = await res.json();
  } catch (e) {
    showError(e.message);
    return;
  }
  if (!Array.isArray(payload.columns) || !Array.isArray(payload.rows)) {
    showError("data.json 형식이 올바르지 않습니다.");
    return;
  }

  $id("updated").textContent = describeUpdated(payload, payload.rows.length);
  if (!window.jQuery?.fn?.DataTable) {
    showError("표 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인하고 페이지를 새로고침하세요.");
    return;
  }
  analyze(payload.columns, payload.rows);
  buildFilters();
  buildColChooser();
  readFilters();
  registerSearchExt();

  state.table = $("#table").DataTable({
    data: state.rows,
    columns: buildColumns(),
    pageLength: 25,
    lengthMenu: [10, 25, 50, 100],
    order: state.primaryNum >= 0 ? [[state.primaryNum + 1, "desc"]] : [],
    scrollX: true,
    autoWidth: false,
    deferRender: true,
    language: {
      search: "검색:",
      lengthMenu: "_MENU_ 개씩 보기",
      info: "총 _TOTAL_개 중 _START_–_END_",
      infoEmpty: "데이터가 없습니다.",
      infoFiltered: "(전체 _MAX_개에서 필터링)",
      zeroRecords: "검색 결과가 없습니다.",
      emptyTable: "데이터가 없습니다.",
    },
  });
  state.table.on("draw", scheduleRefresh);

  $("#table tbody").on("click", ".fav-btn", function (e) {
    e.stopPropagation();
    toggleFav(this.dataset.key);
  });
  $("#table tbody").on("click", "tr", function (e) {
    if (e.target.closest("a,button,input,label")) return;
    const row = state.table.row(this).data();
    if (row) openModal(row);
  });

  scheduleRefresh();
}

setThemeLabel();
bindEvents();
init();
