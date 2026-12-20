(function () {
  const cfg = window.AI_OFFICE_CONFIG || {};
  const BASE = (cfg.RELAY_BASE_URL || "").replace(/\/+$/, "");
  const SESSION_KEY = "ai_office_session_token";
  const USER_KEY = "ai_office_user";
  const MODE_KEY = "ai_office_mode";
  const TURNS_KEY = "ai_office_turns";
  const ROOM_KEY = "ai_office_room";

  const authGate = document.getElementById("authGate");
  const appShell = document.getElementById("appShell");
  const authError = document.getElementById("authError");
  const userEmailLabel = document.getElementById("userEmailLabel");
  const roomSelect = document.getElementById("roomSelect");
  const kitBtn = document.getElementById("kitBtn");
  const kitPanel = document.getElementById("kitPanel");
  const kitCloseBtn = document.getElementById("kitCloseBtn");
  const kitBody = document.getElementById("kitBody");
  const logoutBtn = document.getElementById("logoutBtn");

  const tabs = document.querySelectorAll(".tab");
  const tabRoom = document.getElementById("tabRoom");
  const tabDirect = document.getElementById("tabDirect");

  const feedList = document.getElementById("feedList");
  const roomStatus = document.getElementById("roomStatus");
  const clearViewBtn = document.getElementById("clearViewBtn");
  const restoreViewBtn = document.getElementById("restoreViewBtn");

  const modeSingleBtn = document.getElementById("modeSingleBtn");
  const modeMeetingBtn = document.getElementById("modeMeetingBtn");
  const turnPills = document.getElementById("turnPills");
  const modeHint = document.getElementById("modeHint");
  const roomInput = document.getElementById("roomInput");
  const roomForm = document.getElementById("roomForm");

  const targetPills = document.querySelectorAll(".target-pill");
  const directForm = document.getElementById("directForm");
  const directInput = document.getElementById("directInput");
  const directReplies = document.getElementById("directReplies");

  let directTarget = "web";
  let hiddenBeforeTs = null;
  let lastFeedItems = [];
  let feedTimer = null;
  let directTimer = null;

  function getToken() {
    return sessionStorage.getItem(SESSION_KEY) || "";
  }

  function logout(msg) {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(USER_KEY);
    clearInterval(feedTimer);
    clearInterval(directTimer);
    appShell.hidden = true;
    kitPanel.hidden = true;
    authGate.hidden = false;
    if (msg) {
      authError.textContent = msg;
      authError.hidden = false;
    }
  }

  async function api(path, options) {
    const token = getToken();
    const headers = Object.assign({}, (options && options.headers) || {}, {
      "Content-Type": "application/json",
    });
    if (token) headers.Authorization = "Bearer " + token;
    const res = await fetch(BASE + path, Object.assign({}, options, { headers }));
    if (res.status === 401) {
      logout("세션이 만료되었거나 인증에 실패했어요. 다시 로그인해 주세요.");
      throw new Error("Unauthorized");
    }
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(txt || "HTTP " + res.status);
    }
    return res.json();
  }

  function getMode() {
    return sessionStorage.getItem(MODE_KEY) || "single";
  }

  function getRoom() {
    return sessionStorage.getItem(ROOM_KEY) || "";
  }

  function roomQuery() {
    const r = getRoom();
    return r ? "?owner=" + encodeURIComponent(r) : "";
  }

  function setupRooms(user) {
    const isJinhyo = (user.owner || "jinhyo") === "jinhyo";
    const options = isJinhyo
      ? [["jinhyo", "🔒 내 방 (연금·주식)"], ["songi", "🏠 함께 방 (송이·진효)"]]
      : [["songi", "🏠 함께 방"]];
    roomSelect.innerHTML = "";
    for (const [value, label] of options) {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = label;
      roomSelect.appendChild(opt);
    }
    if (!options.some(([v]) => v === getRoom())) {
      sessionStorage.setItem(ROOM_KEY, options[0][0]);
    }
    roomSelect.value = getRoom();
    roomSelect.hidden = options.length <= 1;
  }

  function getTurns() {
    const t = Number(sessionStorage.getItem(TURNS_KEY) || "4");
    return [4, 6, 8].includes(t) ? t : 4;
  }

  function syncModeUI() {
    const mode = getMode();
    const turns = getTurns();
    const isMeeting = mode === "meeting";
    modeSingleBtn.classList.toggle("active", !isMeeting);
    modeMeetingBtn.classList.toggle("active", isMeeting);
    turnPills.hidden = !isMeeting;
    document.querySelectorAll(".turn-pill").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.turns) === turns);
    });
    if (isMeeting) {
      modeHint.textContent = `자동 회의 ${turns}턴 · 메타 뮤즈와 피클AI가 번갈아 토론합니다.`;
      roomInput.placeholder = `${turns}턴 자동 회의 주제를 입력하세요`;
    } else {
      modeHint.textContent = "1회 질문 모드 · 메타 뮤즈에게 바로 물어봅니다.";
      roomInput.placeholder = "메타 뮤즈에게 보낼 질문을 입력하세요";
    }
  }

  function stripFirstTurnPrefix(text) {
    return String(text || "").replace(/^\[자동 회의\s+\d+\/\d+\]\s*/i, "");
  }

  function speakerForSource(source) {
    return source === "pickle" ? { cls: "pickle", name: "피클AI", avatar: "피" } : { cls: "muse", name: "메타 뮤즈", avatar: "뮤" };
  }

  function renderFeed(items) {
    lastFeedItems = items;
    const visible = hiddenBeforeTs
      ? items.filter((it) => (it.created_at || "") > hiddenBeforeTs)
      : items;

    feedList.innerHTML = "";
    let waiting = false;

    for (const it of visible) {
      const isMeeting = Boolean(it.meeting_id);
      const turn = it.turn_index || 1;
      const maxTurns = it.max_turns || 1;
      const target = speakerForSource(it.source);

      if (isMeeting && turn >= 2) {
        const badge = document.createElement("div");
        badge.className = "relay-badge";
        badge.textContent = `🤝 회의 ${turn}/${maxTurns} · ${target.name}에게 전달 중`;
        feedList.appendChild(badge);
      } else {
        const row = document.createElement("div");
        row.className = "msg-row me";
        const avatar = document.createElement("div");
        avatar.className = "avatar me";
        avatar.textContent = "나";
        const body = document.createElement("div");
        body.className = "msg-body";
        const meta = document.createElement("div");
        meta.className = "msg-meta";
        if (isMeeting) {
          const b = document.createElement("span");
          b.className = "turn-badge";
          b.textContent = `회의 ${turn}/${maxTurns}`;
          meta.appendChild(b);
        }
        const who = document.createElement("span");
        who.textContent = "나";
        meta.appendChild(who);
        const bubble = document.createElement("div");
        bubble.className = "bubble me";
        bubble.textContent = isMeeting ? stripFirstTurnPrefix(it.message) : it.message;
        body.append(meta, bubble);
        row.append(avatar, body);
        feedList.appendChild(row);
      }

      if (it.status === "pending") waiting = true;
      if (it.status === "done" && it.reply) {
        const row = document.createElement("div");
        row.className = "msg-row ai";
        const avatar = document.createElement("div");
        avatar.className = "avatar " + target.cls;
        avatar.textContent = target.avatar;
        const body = document.createElement("div");
        body.className = "msg-body";
        const meta = document.createElement("div");
        meta.className = "msg-meta";
        const who = document.createElement("span");
        who.textContent = target.name;
        meta.appendChild(who);
        if (isMeeting) {
          const b = document.createElement("span");
          b.className = "turn-badge";
          b.textContent = `회의 ${turn}/${maxTurns}`;
          meta.appendChild(b);
        }
        const bubble = document.createElement("div");
        bubble.className = "bubble " + target.cls;
        bubble.textContent = it.reply;
        body.append(meta, bubble);
        row.append(avatar, body);
        feedList.appendChild(row);
      }
    }

    roomStatus.textContent = waiting ? "다음 답변을 기다려요" : "동기화됨";
    feedList.scrollTop = feedList.scrollHeight;
  }

  async function refreshFeed() {
    try {
      const data = await api("/api/agent-chat/feed" + roomQuery());
      renderFeed(data.items || []);
    } catch (e) {
      if (e.message !== "Unauthorized") roomStatus.textContent = "동기화 대기 중";
    }
  }

  async function refreshDirectReplies() {
    try {
      const data = await api("/api/muse-chat/replies" + roomQuery());
      const items = data.items || [];
      if (!items.length) return;
      const ids = [];
      for (const it of items) {
        ids.push(it.id);
        const card = document.createElement("article");
        card.className = "reply-card";
        const sp = speakerForSource(it.source);
        const sm = document.createElement("small");
        sm.textContent = `${sp.name} 답변 · ${it.message.slice(0, 40)}`;
        const p = document.createElement("p");
        p.textContent = it.reply || "";
        card.append(sm, p);
        directReplies.prepend(card);
      }
      await api("/api/muse-chat/ack" + roomQuery(), { method: "POST", body: JSON.stringify({ ids }) });
    } catch (_) {}
  }

  function enterApp() {
    const user = JSON.parse(sessionStorage.getItem(USER_KEY) || "{}");
    userEmailLabel.textContent = user.email || "로그인됨";
    setupRooms(user);
    authGate.hidden = true;
    appShell.hidden = false;
    syncModeUI();
    refreshFeed();
    refreshDirectReplies();
    clearInterval(feedTimer);
    clearInterval(directTimer);
    feedTimer = setInterval(refreshFeed, 28000);
    directTimer = setInterval(refreshDirectReplies, 25000);
  }

  window.handleGoogleCredential = async function (response) {
    authError.hidden = true;
    try {
      const data = await fetch(BASE + "/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: response.credential }),
      });
      if (!data.ok) throw new Error(await data.text());
      const json = await data.json();
      sessionStorage.setItem(SESSION_KEY, json.token);
      sessionStorage.setItem(USER_KEY, JSON.stringify(json.user || {}));
      enterApp();
    } catch (err) {
      authError.textContent = "로그인 실패: " + err.message;
      authError.hidden = false;
    }
  };

  tabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabs.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const isRoom = btn.dataset.tab === "room";
      tabRoom.hidden = !isRoom;
      tabDirect.hidden = isRoom;
    });
  });

  modeSingleBtn.addEventListener("click", () => {
    sessionStorage.setItem(MODE_KEY, "single");
    syncModeUI();
  });
  modeMeetingBtn.addEventListener("click", () => {
    sessionStorage.setItem(MODE_KEY, "meeting");
    syncModeUI();
  });
  document.querySelectorAll(".turn-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      sessionStorage.setItem(TURNS_KEY, btn.dataset.turns);
      syncModeUI();
    });
  });

  clearViewBtn.addEventListener("click", () => {
    hiddenBeforeTs = new Date().toISOString();
    restoreViewBtn.hidden = false;
    renderFeed(lastFeedItems);
  });
  restoreViewBtn.addEventListener("click", () => {
    hiddenBeforeTs = null;
    restoreViewBtn.hidden = true;
    renderFeed(lastFeedItems);
  });

  roomForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = roomInput.value.trim();
    if (!text) return;
    const meetingTurns = getMode() === "meeting" ? getTurns() : 1;
    roomInput.value = "";
    roomStatus.textContent = "전송 중...";
    try {
      await api("/api/muse-chat/send", {
        method: "POST",
        body: JSON.stringify({ message: text, source: "agent-room", meeting_turns: meetingTurns, owner: getRoom() }),
      });
      await refreshFeed();
    } catch (err) {
      roomStatus.textContent = "전송 실패: " + err.message;
    }
  });

  targetPills.forEach((btn) => {
    btn.addEventListener("click", () => {
      targetPills.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      directTarget = btn.dataset.source;
    });
  });

  directForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = directInput.value.trim();
    if (!text) return;
    directInput.value = "";
    try {
      await api("/api/muse-chat/send", {
        method: "POST",
        body: JSON.stringify({ message: text, source: directTarget, meeting_turns: 1, owner: getRoom() }),
      });
    } catch (_) {}
  });

  async function toggleKit() {
    if (!kitPanel.hidden) {
      kitPanel.hidden = true;
      return;
    }
    kitBody.innerHTML = "";
    try {
      const kit = await api("/api/office/kit");
      const title = document.createElement("p");
      title.className = "kit-line";
      title.textContent = "릴레이: " + kit.relay_base_url + "  ·  헤더: " + kit.api_key_header;
      kitBody.appendChild(title);

      const keyRow = document.createElement("div");
      keyRow.className = "kit-key";
      const code = document.createElement("code");
      code.textContent = kit.shared_key;
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn-ghost";
      copyBtn.textContent = "복사";
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(kit.shared_key);
          copyBtn.textContent = "복사됨";
        } catch (_) {
          copyBtn.textContent = "복사 실패";
        }
      });
      keyRow.append(code, copyBtn);
      kitBody.appendChild(keyRow);

      for (const r of kit.rooms || []) {
        const box = document.createElement("div");
        box.className = "kit-room";
        box.textContent = [
          "[" + r.label + "] owner=" + r.owner,
          "피클 대기: " + r.pending_pickle_url,
          "뮤즈 대기: " + r.pending_muse_urls.join(" , "),
          "피드: " + r.feed_url,
          "답변: " + r.reply_url,
        ].join("\n");
        kitBody.appendChild(box);
      }
      kitPanel.hidden = false;
    } catch (e) {
      const err = document.createElement("p");
      err.className = "kit-line";
      err.textContent = "설정을 불러오지 못했어요: " + e.message;
      kitBody.appendChild(err);
      kitPanel.hidden = false;
    }
  }

  kitBtn.addEventListener("click", toggleKit);
  kitCloseBtn.addEventListener("click", () => { kitPanel.hidden = true; });

  roomSelect.addEventListener("change", () => {
    sessionStorage.setItem(ROOM_KEY, roomSelect.value);
    refreshFeed();
    refreshDirectReplies();
  });

  logoutBtn.addEventListener("click", () => logout());

  window.addEventListener("load", () => {
    if (getToken()) {
      enterApp();
    } else if (window.google && window.google.accounts) {
      window.google.accounts.id.initialize({
        client_id: cfg.GOOGLE_CLIENT_ID,
        callback: window.handleGoogleCredential,
      });
      window.google.accounts.id.renderButton(document.getElementById("googleBtnWrap"), {
        theme: "outline",
        size: "large",
        width: 280,
      });
    }
  });
})();
