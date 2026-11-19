// ==========================================================================
// 榮譽積點管理系統 — /search 排行榜頁面重建版（vanilla JS）
// 原版：React + Redux-saga + Ant Design（CRA build，hash router）
// 後端：https://honor.backend.iiv.tw
// 行為依原版逆向重現：
//   1) 進頁面即拉 GET /api/Activity/Order?school_id=...  → 各活動組 Top10 排行
//   2) 隱藏輸入框永遠聚焦（RFID 讀卡機=鍵盤），送出 card_id
//      → GET /api/Stu_Activity/ActGroupPoint?card_id=... → 學生姓名/學號 + 各組積點
//   3) GET /api/Banner/GetAll?school_id=... → 底部跑馬燈
//   4) 每 30 分鐘自動重拉（原版 18e5 ms）
//   5) 欄位規則：英文(blueA)/讀經(blue)/閱讀(red)/跑步(green)/榮譽(yellow)，
//      有「英文」時排除「讀經」，否則排除「英文」
// 網路不可達時 fallback 到 data.json（實測擷取樣本）。
// ==========================================================================
(function () {
  "use strict";

  var API = "https://honor.backend.iiv.tw";

  // ---- 從 hash 拿 school_id：#/search?school_id=xxxx ------------------------
  var schoolId = "";
  var hq = location.hash.split("?")[1] || "";
  hq.split("&").forEach(function (kv) {
    var p = kv.split("=");
    if (p[0] === "school_id") schoolId = decodeURIComponent(p[1] || "");
  });
  if (!schoolId) {
    // 無參數時用分析時的預設學校
    schoolId = "283b80a6-a69e-4848-a5df-e3162d21f7f2";
  }

  // ---- 欄位定義（照原版 renderOrderView）-----------------------------------
  var COLS = [
    { name: "英文",  color: "blueA",  score: "A" },
    { name: "讀經",  color: "blue",   score: "A" },
    { name: "閱讀",  color: "red",    score: "B" },
    { name: "跑步",  color: "green",  score: "C" },
    { name: "榮譽",  color: "yellow", score: "D" }
  ];
  // API 回的 act_group 名稱可能為「跑步活動」「榮譽積點」— 前綴比對容錯
  function groupData(order, name) {
    for (var k in order) {
      if (k.indexOf(name) === 0) return order[k];
    }
    return null;
  }

  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }

  function getImage(url) {
    return url.replace(/\\/g, "/");
  }

  // ---- 樣本 fallback（離線時） ----------------------------------------------
  function loadSample() {
    return fetch("data.json").then(function (r) { return r.json(); });
  }

  // ---- 渲染排行榜 ----------------------------------------------------------
  var gOrder = null;

  function renderOrder(order) {
    var root = document.getElementById("scoring");
    root.innerHTML = "";
    // 原版規則：有英→拿掉讀經；否則拿掉英文
    var cols = COLS.filter(function (c) {
      var hasEng = groupData(order, "英文") !== null;
      return (hasEng ? c.name !== "讀經" : c.name !== "英文");
    });
    cols.forEach(function (col) {
      var g = groupData(order, col.name);
      var rows = g && g.stu_orders ? g.stu_orders : [];
      if (g && !rows.length && g.act_group_id) rows = []; // 空組照樣畫框（原版 Empty 也畫）
      var panel = document.createElement("div");
      panel.className = "panel " + col.color;
      var head = document.createElement("div");
      head.className = "head";
      var list = document.createElement("div");
      rows.forEach(function (s, i) {
        var rank = i + 1;
        var row = document.createElement("div");
        row.className = "ranking";
        row.style.backgroundImage = "url(assets/bk-" + (rank < 10 ? "0" : "") + rank + ".svg)";
        row.innerHTML =
          '<div class="sp"></div>' +
          '<div class="who">' +
            '<p class="ranking_name">' + esc(s.stu_name) + "</p>" +
            '<p class="ranking_id_num">' + esc(s.stu_id) + "</p>" +
          "</div>" +
          '<div class="num">' + esc(s.point) + "</div>";
        list.appendChild(row);
      });
      head.appendChild(list);
      var foot = document.createElement("div");
      foot.className = "foot";
      panel.appendChild(head);
      panel.appendChild(foot);
      root.appendChild(panel);
    });
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---- 學生查詢（靠卡） -----------------------------------------------------
  var childPool = ["boy_01", "boy_02", "boy_03", "boy_04", "gril_01", "gril_02", "gril_03", "gril_04"];

  function handleCard(cardId) {
    if (!cardId) return;
    getJSON(API + "/api/Stu_Activity/ActGroupPoint?card_id=" + encodeURIComponent(cardId))
      .then(function (res) {
        if (!res.success || !res.data) return;
        var d = res.data;
        var sp = d.student || {};
        document.getElementById("stuName").textContent = sp.stu_name || "　";
        document.getElementById("stuId").textContent = sp.stu_id || "---";
        var rec = d.stu_points || {};
        setScore("scoreA", rec.readBook);
        setScore("scoreB", rec.read);
        setScore("scoreC", rec.run);
        setScore("scoreD", rec.honor);
      })
      .catch(function () { /* 查無資料 — 原版也靜默 */ });
  }

  function setScore(id, v) {
    document.getElementById(id).textContent = (typeof v === "number") ? v : "0";
  }

  // 隨機換頭像（原版 child1~child8 由 state.currentActor 控制）
  function randomAvatar() {
    var n = childPool[Math.floor(Math.random() * childPool.length)];
    document.getElementById("userImg").src = "assets/" + n + ".svg";
  }

  // ---- 跑馬燈 ---------------------------------------------------------------
  var banners = [];
  var bannerIdx = 0;

  function renderBanners(list) {
    banners = list.map(function (b) { return getImage(b.banner_url); });
    var wrap = document.getElementById("bannerWrap");
    if (!banners.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    nextBanner();
  }

  function nextBanner() {
    if (!banners.length) return;
    document.getElementById("bannerImg").src = banners[bannerIdx % banners.length];
    bannerIdx++;
  }
  setInterval(nextBanner, 5000);

  // ---- 初始資料 + 每 30 分鐘刷新 --------------------------------------------
  var sourceTag = null;

  function tagSource(mode) {
    if (!sourceTag) {
      sourceTag = document.createElement("div");
      sourceTag.className = "source-tag";
      document.body.appendChild(sourceTag);
    }
    sourceTag.textContent = mode === "live"
      ? "資料來源: honor.backend.iiv.tw (live)"
      : "資料來源: 內建樣本 data.json (後端不可達)";
  }

  function getInitialData() {
    var base = schoolId ? "?school_id=" + encodeURIComponent(schoolId) : "";
    getJSON(API + "/api/Activity/Order" + base)
      .then(function (res) {
        if (!res.success) throw new Error("api");
        gOrder = res.data.list || [];
        renderOrder(gOrder);
        tagSource("live");
        return getJSON(API + "/api/Banner/GetAll" + base);
      })
      .then(function (res) {
        if (res && res.success) renderBanners(res.data.list || []);
      })
      .catch(function () {
        return loadSample().then(function (s) {
          gOrder = s.order;
          renderOrder(gOrder);
          renderBanners(s.banners || []);
          tagSource("sample");
        });
      });
    randomAvatar();
  }

  // ---- 表單事件 -------------------------------------------------------------
  document.getElementById("cardForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var input = document.getElementById("keyInput");
    handleCard(input.value.trim());
    input.value = "";
    // 原版：送出後立刻回焦（document.activeElement 不是 INPUT 就 re-focus）
    input.focus();
  });
  document.addEventListener("click", function () {
    var input = document.getElementById("keyInput");
    if (document.activeElement !== input) input.focus();
  });

  // ---- 啟動 -----------------------------------------------------------------
  getInitialData();
  setInterval(getInitialData, 18e5); // 30 分鐘
})();
