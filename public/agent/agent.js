(function () {
  "use strict";
  var api = window.VI.api;
  var $ = function (id) { return document.getElementById(id); };

  var me = null;          // signed-in user
  var options = null;     // /agent/options
  var snap = { loggedIn: false };
  var selectedStatus = "";
  var pollTimer = null;
  var events = null;
  var sip = { ua: null, session: null, registered: false };
  var editingLead = false;
  var statusCache = [];
  var sideTimer = null;

  // ---------- helpers ----------
  function toast(text, isError) {
    var el = $("toast");
    el.textContent = text;
    el.className = "toast show" + (isError ? " err" : "");
    window.clearTimeout(toast.t);
    toast.t = window.setTimeout(function () { el.className = "toast"; }, isError ? 5000 : 2500);
  }
  function fail(error) { toast(error && error.message ? error.message : String(error), true); }
  function show(view) {
    ["viewSignIn", "viewLogin", "viewAgent"].forEach(function (id) { $(id).hidden = id !== view; });
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function fmt(seconds) {
    seconds = Math.max(0, Math.floor(seconds));
    var h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
    return (h ? h + ":" + pad(m) : pad(m)) + ":" + pad(s);
  }
  function escapeHtml(v) {
    return String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function action(path, body) {
    return api.post("/agent/" + path, body || {}).then(function (state) {
      if (state && state.loggedIn !== undefined) render(state);
      return state;
    });
  }

  window.VI.onUnauthorized = function () { stopAgent(); show("viewSignIn"); };

  // ---------- sign in ----------
  $("formSignIn").addEventListener("submit", function (event) {
    event.preventDefault();
    var data = new FormData(event.target);
    $("signInError").textContent = "";
    api.post("/auth/login", { username: data.get("user"), password: data.get("password") }, { allow401: true }).then(function (res) {
      event.target.reset();
      start(res.user);
    }).catch(function (error) { $("signInError").textContent = error.message; });
  });

  $("btnSignOut").addEventListener("click", function () {
    var done = function () { api.post("/auth/logout").catch(function () {}).then(function () { stopAgent(); me = null; $("barInfo").textContent = ""; show("viewSignIn"); }); };
    if (snap.loggedIn) action("logout").catch(function () {}).then(done); else done();
  });

  function start(user) {
    me = user;
    $("barInfo").textContent = user.user + " - " + user.name;
    $("adminLink").hidden = user.level < 7;
    api.get("/agent/options").then(function (opts) {
      options = opts;
      fillLoginForm();
      return api.get("/agent/state");
    }).then(function (state) {
      if (state.loggedIn) { enterAgent(); render(state); } else show("viewLogin");
    }).catch(fail);
  }

  // ---------- campaign login ----------
  function fillLoginForm() {
    $("loginPhone").value = options.phone || me.phone || "";
    $("loginCampaign").innerHTML = options.campaigns.map(function (c) {
      return '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(c.id + " - " + c.name) + "</option>";
    }).join("") || '<option value="">No campaigns available</option>';
    $("pauseCode").innerHTML = '<option value="">Pause (no code)</option>' + (options.pauseCodes || []).map(function (p) {
      return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.id + " - " + p.name) + "</option>";
    }).join("");
    $("webPhoneBox").hidden = !(options.sip && options.sip.wss && options.sip.domain && window.JsSIP);
    var g = options.group || {};
    $("btnFullscreen").hidden = !document.documentElement.requestFullscreen;
    $("teamCard").hidden = !g.statusView;
    $("callLogCard").hidden = !g.callLogView;
    $("chatCard").hidden = !(g.chatGroups && g.chatGroups.length);
    $("chatGroup").innerHTML = (g.chatGroups || []).map(function (c) { return '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(c.id + " - " + c.name) + "</option>"; }).join("");
    applyDialpadMode();
    updateClosers();
    updateClock();
  }

  function updateClosers() {
    var camp = options.campaigns.find(function (c) { return c.id === $("loginCampaign").value; });
    var closers = camp ? camp.closers : [];
    $("loginClosers").hidden = !closers.length;
    $("closerList").innerHTML = closers.map(function (id) {
      var g = options.ingroups.find(function (x) { return x.id === id; });
      return '<label class="check"><input type="checkbox" name="closer" value="' + escapeHtml(id) + '" checked> ' + escapeHtml(id + (g ? " - " + g.name : "")) + "</label>";
    }).join("");
  }
  $("loginCampaign").addEventListener("change", updateClosers);
  $("loginPhone").addEventListener("input", function () { $("sipExt").textContent = $("loginPhone").value; });

  function updateClock() {
    api.get("/agent/timeclock").then(function (t) {
      $("clockState").textContent = t.clockedIn ? "Clocked in since " + new Date(t.since).toLocaleTimeString() + "." : "Not clocked in.";
      $("btnPunch").textContent = t.clockedIn ? "Clock Out" : "Clock In";
    }).catch(function () {});
  }
  $("btnPunch").addEventListener("click", function () {
    api.post("/timeclock/punch", {}).then(function (r) { toast(r.state === "IN" ? "Clocked in." : "Clocked out."); updateClock(); }).catch(fail);
  });

  $("formLogin").addEventListener("submit", function (event) {
    event.preventDefault();
    $("loginError").textContent = "";
    var closers = Array.prototype.map.call(document.querySelectorAll('input[name="closer"]:checked'), function (el) { return el.value; });
    var phone = $("loginPhone").value.trim();
    var useWeb = !$("webPhoneBox").hidden && $("useWebPhone").checked;
    if (options.group && options.group.fullscreen) goFullscreen();
    var ready = useWeb ? startWebPhone(phone, $("sipPassword").value) : Promise.resolve();
    $("sipPassword").value = "";
    ready.then(function () {
      return api.post("/agent/login", { campaign: $("loginCampaign").value, phone: phone, closers: closers });
    }).then(function (state) {
      enterAgent();
      render(state);
    }).catch(function (error) { $("loginError").textContent = error.message; stopWebPhone(); });
  });

  // ---------- web phone (JsSIP) ----------
  function startWebPhone(ext, password) {
    return new Promise(function (resolve, reject) {
      if (!password) { reject(new Error("Enter your SIP password for the web phone.")); return; }
      stopWebPhone();
      var settled = false;
      try {
        var ua = new window.JsSIP.UA({
          sockets: [new window.JsSIP.WebSocketInterface(options.sip.wss)],
          uri: "sip:" + ext + "@" + options.sip.domain,
          password: password,
          register: true,
          session_timers: false
        });
        sip.ua = ua;
        ua.on("registered", function () { sip.registered = true; renderSip(); if (!settled) { settled = true; resolve(); } });
        ua.on("registrationFailed", function (e) { sip.registered = false; renderSip(); if (!settled) { settled = true; reject(new Error("Web phone registration failed (" + (e.cause || "check extension and password") + ").")); } });
        ua.on("unregistered", function () { sip.registered = false; renderSip(); });
        ua.on("disconnected", function () { sip.registered = false; renderSip(); });
        ua.on("newRTCSession", function (e) {
          var session = e.session;
          if (e.originator !== "remote" || sip.session) { if (e.originator === "remote") session.terminate({ status_code: 486, reason_phrase: "Busy Here" }); return; }
          sip.session = session;
          var attach = function (pc) {
            pc.addEventListener("track", function (ev) {
              if (ev.track.kind !== "audio") return;
              $("remoteAudio").srcObject = new MediaStream([ev.track]);
              $("remoteAudio").play().catch(function () { toast("Click anywhere to enable call audio.", true); });
            });
          };
          if (session.connection) attach(session.connection); else session.on("peerconnection", function (p) { attach(p.peerconnection); });
          var clear = function () { if (sip.session === session) { sip.session = null; $("remoteAudio").srcObject = null; renderSip(); } };
          session.on("ended", clear);
          session.on("failed", clear);
          // The dialer calls this phone to join the agent's conference: answer automatically,
          // unless the user group's Webphone Auto-Answer Override is N.
          var answer = function () {
            $("btnAnswer").hidden = true;
            session.answer({ mediaConstraints: { audio: true, video: false }, pcConfig: { iceServers: options.sip.iceServers || [] } });
          };
          if (options.sip.autoAnswer === "N") { $("btnAnswer").hidden = false; $("btnAnswer").onclick = answer; session.on("failed", function () { $("btnAnswer").hidden = true; }); }
          else answer();
          renderSip();
        });
        ua.start();
        window.setTimeout(function () { if (!settled) { settled = true; reject(new Error("Web phone did not register within 15 seconds.")); } }, 15000);
      } catch (error) { reject(error); }
    });
  }
  function stopWebPhone() {
    if (sip.session) try { sip.session.terminate(); } catch (e) { /* already ended */ }
    if (sip.ua) try { sip.ua.stop(); } catch (e) { /* ignore */ }
    sip.ua = null; sip.session = null; sip.registered = false;
    renderSip();
  }
  function renderSip() {
    $("stSip").textContent = sip.ua ? (sip.registered ? (sip.session ? "Web phone: connected" : "Web phone: registered") : "Web phone: offline") : "";
  }
  document.addEventListener("click", function () { var a = $("remoteAudio"); if (a.srcObject && a.paused) a.play().catch(function () {}); });

  // ---------- agent screen ----------
  function enterAgent() {
    show("viewAgent");
    if (!pollTimer) pollTimer = window.setInterval(poll, 1500);
    if (!events && window.EventSource) {
      events = window.VI.events("/agent/events", { message: onEvent, state: onEvent });
    }
    loadCallbacks();
    loadSidePanels();
    if (!sideTimer) sideTimer = window.setInterval(loadSidePanels, 5000);
  }
  function stopAgent() {
    if (sideTimer) window.clearInterval(sideTimer);
    sideTimer = null;
    if (pollTimer) window.clearInterval(pollTimer);
    pollTimer = null;
    if (events) events.close();
    events = null;
    stopWebPhone();
  }
  function onEvent(msg) { if (msg && msg.state) render(msg.state); }
  function poll() {
    if ($("viewAgent").hidden) return;
    api.get("/agent/state").then(render).catch(function () { /* retry on next poll */ });
  }
  window.setInterval(function () {
    if (snap.loggedIn && snap.agent && snap.agent.since) $("stTimer").textContent = fmt((Date.now() - new Date(snap.agent.since).getTime()) / 1000);
  }, 1000);

  function render(state) {
    var prevStatus = snap.agent && snap.agent.status;
    var prevLead = snap.lead && snap.lead.leadId;
    snap = state;
    if (!state.loggedIn) {
      if (!$("viewAgent").hidden) { stopAgent(); show("viewLogin"); updateClock(); toast("You were logged out."); }
      return;
    }
    var a = state.agent;
    var status = a.status;
    $("stStatus").textContent = status + (status === "PAUSED" && a.pauseCode ? " " + a.pauseCode : "");
    $("stStatus").className = "pill " + status;
    $("stCampaign").textContent = a.campaign + " - " + a.campaignName + " (" + a.dialMethod + ")" + " · calls today: " + a.callsToday;
    $("stPhone").textContent = "Phone " + a.phone + ": " + a.phoneState;
    var inCall = status === "INCALL";
    var manual = a.dialMethod === "MANUAL" || a.dialMethod === "INBOUND_MAN";
    var phoneUp = a.phoneState === "UP";
    $("btnReady").disabled = !(status === "PAUSED" && phoneUp);
    $("btnReady").title = phoneUp ? "" : "Waiting for your phone to connect";
    $("btnPause").disabled = !(status === "READY" || status === "CLOSER");
    $("btnLogout").disabled = inCall;
    $("btnDialNext").disabled = !(status === "PAUSED" && manual && phoneUp);
    $("formManual").querySelector("button").disabled = status !== "PAUSED";
    $("btnHangup").disabled = !inCall && !(state.call && !state.call.ended);
    $("btnRecord").disabled = !inCall || a.recordingMode === "NEVER";
    $("btnRecord").textContent = state.call && state.call.recording ? "Stop Recording" : "Record";
    $("btnDtmf").disabled = !inCall;
    renderXfer(state);

    var c = state.call;
    $("callInfo").textContent = c && !c.ended ? (c.direction + " " + c.status + " · " + (c.phone || "") + (c.ingroup ? " · in-group " + c.ingroup : "") + (c.did ? " · DID " + c.did : "")) :
      (status === "DISPO" ? "Call ended: choose a disposition" : (a.lastResult ? "Last call: " + a.lastResult : "No active call"));

    // lead panel
    var lead = state.lead;
    var form = $("formLead");
    if (!lead) { if (!editingLead) form.reset(); $("leadMeta").textContent = ""; }
    else if (lead.leadId !== prevLead || !editingLead) {
      form.leadId.value = lead.leadId;
      form.leadIdShow.value = lead.leadId;
      ["phone", "title", "first", "last", "email", "address1", "city", "state", "postalCode", "altPhone", "vendorLeadCode", "comments"].forEach(function (k) { form[k].value = lead[k] || ""; });
      $("leadMeta").textContent = "List " + lead.listId + " · status " + lead.status + " · called " + lead.calledCount + " times";
      if (lead.leadId !== prevLead) editingLead = false;
    }
    $("btnSaveLead").disabled = !lead;

    // script
    $("scriptName").textContent = state.script ? state.script.name : "";
    $("scriptBody").textContent = state.script ? state.script.text : "No script for this call.";
    $("scriptBody").style.background = state.script && state.script.color ? state.script.color : "";

    // disposition
    var dispo = status === "DISPO";
    $("dispoCard").hidden = !dispo;
    if (state.statuses) statusCache = state.statuses;
    if (dispo && prevStatus !== "DISPO") {
      selectedStatus = "";
      $("dispoComments").value = "";
      $("dispoCallback").hidden = true;
      $("btnDispo").disabled = true;
      $("dispoGrid").innerHTML = "";
      $("dispoCard").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    // Pushed updates carry no status list; the polled state does.
    if (dispo && !$("dispoGrid").children.length) {
      if (statusCache.length) renderDispo(statusCache); else poll();
    }
    if (state.callbacksDue && state.callbacksDue !== render.lastDue) { render.lastDue = state.callbacksDue; loadCallbacks(); toast(state.callbacksDue + " callback(s) due now."); }
  }

  function renderDispo(statuses) {
    $("dispoGrid").innerHTML = statuses.map(function (s) {
      return '<button type="button" data-status="' + escapeHtml(s.id) + '" data-callback="' + escapeHtml(s.callback) + '"><b>' + escapeHtml(s.id) + "</b> " + escapeHtml(s.name) +
        (s.hotkey ? " <small>[" + escapeHtml(s.hotkey) + "]</small>" : "") + "</button>";
    }).join("");
  }
  $("dispoGrid").addEventListener("click", function (event) {
    var btn = event.target.closest("button[data-status]");
    if (!btn) return;
    selectStatus(btn);
  });
  function selectStatus(btn) {
    Array.prototype.forEach.call($("dispoGrid").querySelectorAll("button"), function (b) { b.classList.toggle("sel", b === btn); });
    selectedStatus = btn.getAttribute("data-status");
    var cb = btn.getAttribute("data-callback") === "Y";
    $("dispoCallback").hidden = !cb;
    if (cb && !$("cbWhen").value) {
      var d = new Date(Date.now() + 24 * 3600 * 1000);
      d.setMinutes(0, 0, 0);
      $("cbWhen").value = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":00";
    }
    $("btnDispo").disabled = false;
  }
  document.addEventListener("keydown", function (event) {
    if ($("dispoCard").hidden || event.target.matches("input, textarea, select")) return;
    var hot = statusCache.find(function (s) { return s.hotkey && s.hotkey === event.key; });
    if (hot) {
      var btn = $("dispoGrid").querySelector('button[data-status="' + hot.id + '"]');
      if (btn) { selectStatus(btn); event.preventDefault(); }
    }
  });
  $("btnDispo").addEventListener("click", function () {
    if (!selectedStatus) return;
    var body = { status: selectedStatus, comments: $("dispoComments").value, pauseAfter: $("dispoPause").checked };
    if (!$("dispoCallback").hidden) {
      var when = new Date($("cbWhen").value);
      if (isNaN(when.getTime())) { toast("Pick a callback date and time.", true); return; }
      body.callbackAt = when.toISOString();
      body.callbackUserOnly = $("cbMine").checked;
    }
    $("btnDispo").disabled = true;
    action("dispo", body).then(function () { toast("Saved " + selectedStatus + "."); editingLead = false; loadCallbacks(); loadCallLog(); }).catch(function (e) { $("btnDispo").disabled = false; fail(e); });
  });

  // status bar actions
  $("btnReady").addEventListener("click", function () { action("ready").catch(fail); });
  $("btnPause").addEventListener("click", function () { action("pause", { code: $("pauseCode").value }).catch(fail); });
  $("btnReconnect").addEventListener("click", function () { action("reconnect-phone").then(function () { toast("Calling your phone..."); }).catch(fail); });
  $("btnLogout").addEventListener("click", function () {
    action("logout").then(function () { stopAgent(); show("viewLogin"); updateClock(); }).catch(fail);
  });

  // call actions
  $("formManual").addEventListener("submit", function (event) {
    event.preventDefault();
    var phone = $("manualPhone").value.replace(/[^0-9]/g, "");
    if (phone.length < 3) { toast("Enter a number to dial.", true); return; }
    action("manual-dial", { phone: phone }).then(function () { $("manualPhone").value = ""; }).catch(fail);
  });
  $("btnDialNext").addEventListener("click", function () { action("dial-next").catch(fail); });
  $("btnHangup").addEventListener("click", function () { action("hangup").catch(fail); });
  $("btnRecord").addEventListener("click", function () { action("record", { on: !(snap.call && snap.call.recording) }).catch(fail); });
  $("btnXfer").addEventListener("click", function () {
    var g = $("xferGroup").value;
    if (!g) return;
    action("transfer", { ingroup: g }).then(function () { toast("Call transferred to " + g + "."); }).catch(fail);
  });
  $("btnDtmf").addEventListener("click", function () {
    var d = $("dtmf").value.replace(/[^0-9*#]/g, "");
    if (!d) return;
    api.post("/agent/dtmf", { digits: d }).then(function () { $("dtmf").value = ""; }).catch(fail);
  });

  // lead edit
  $("formLead").addEventListener("input", function () { editingLead = true; });
  $("formLead").addEventListener("submit", function (event) {
    event.preventDefault();
    var f = event.target;
    if (!f.leadId.value) return;
    var body = { title: f.title.value, first_name: f.first.value, last_name: f.last.value, email: f.email.value, address1: f.address1.value, city: f.city.value,
      state: f.state.value, postal_code: f.postalCode.value, alt_phone: f.altPhone.value, comments: f.comments.value };
    api.put("/agent/lead/" + encodeURIComponent(f.leadId.value), body).then(function (state) { editingLead = false; render(state); toast("Lead saved."); }).catch(fail);
  });

  // ---------- transfer - conference (permissions come from the user group) ----------
  var xferCampaign = null;
  function renderXfer(state) {
    var a = state.agent;
    var perm = (options.group && options.group.xfer) || {};
    var x = state.xfer || { state: "", number: "" };
    var inCall = a.status === "INCALL";
    var camp = options.campaigns.find(function (c) { return c.id === a.campaign; }) || { xferGroups: [], presets: [] };
    if (xferCampaign !== a.campaign) {
      xferCampaign = a.campaign;
      $("xferGroup").innerHTML = camp.xferGroups.length ? camp.xferGroups.map(function (g) { return '<option value="' + escapeHtml(g) + '">' + escapeHtml(g) + "</option>"; }).join("") : '<option value="">No transfer groups</option>';
      $("xferPreset").innerHTML = (perm.dialOverride ? '<option value="">Type a number</option>' : '<option value="">Choose a preset</option>') +
        (camp.presets || []).map(function (p) { return '<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.id + (p.number ? " - " + p.number : "")) + "</option>"; }).join("");
    }
    $("xferNumber").hidden = !perm.dialOverride;
    $("xferNumberRow").hidden = !(perm.blind || perm.dialWithCustomer || perm.parkCustomerDial);
    var parked = x.state.indexOf("PARKED") === 0;
    var third = x.state === "UP" || x.state === "DIALING" || x.state === "PARKED_UP" || x.state === "PARKED_DIALING";
    var show = function (id, allowed, enabled) { $(id).hidden = !allowed; $(id).disabled = !enabled; };
    show("btnXfer", camp.xferGroups.length > 0, inCall && !x.state);
    show("btnBlind", perm.blind, inCall && !x.state);
    show("btnDial3", perm.dialWithCustomer, inCall && !x.state);
    show("btnParkDial", perm.parkCustomerDial, inCall && !x.state);
    show("btnVm", perm.voicemail, inCall && !x.state);
    show("btnPark", perm.park3way, inCall && !parked);
    show("btnGrab", perm.park3way || perm.parkCustomerDial, inCall && parked);
    show("btnHang3", perm.dialWithCustomer || perm.parkCustomerDial, third);
    show("btnLeave3", perm.consultative, inCall && x.state === "UP");
    var label = { DIALING: "Dialing", UP: "3-way call with", PARKED_DIALING: "Customer parked, dialing", PARKED_UP: "Customer parked, talking to", PARKED: "Customer parked" }[x.state];
    $("xferState").textContent = label ? label + (x.number ? " " + x.number : "") : "";
    $("xferState").className = label ? "xfer-state-on" : "muted";
    $("xferBox").hidden = !(camp.xferGroups.length || perm.blind || perm.dialWithCustomer || perm.parkCustomerDial || perm.voicemail || perm.park3way);
  }
  function xferTarget() {
    var preset = $("xferPreset").value;
    if (preset) return { preset: preset };
    var number = $("xferNumber").value.replace(/[^0-9]/g, "");
    if (number.length < 3) { toast(options.group.xfer.dialOverride ? "Choose a preset or type a number." : "Choose a transfer preset.", true); return null; }
    return { number: number };
  }
  $("btnBlind").addEventListener("click", function () {
    var t = xferTarget(); if (!t) return;
    action("xfer/blind", t).then(function () { toast("Call transferred."); $("xferNumber").value = ""; }).catch(fail);
  });
  $("btnDial3").addEventListener("click", function () {
    var t = xferTarget(); if (!t) return;
    action("xfer/dial", t).then(function () { toast("Dialing the third party..."); $("xferNumber").value = ""; }).catch(fail);
  });
  $("btnParkDial").addEventListener("click", function () {
    var t = xferTarget(); if (!t) return;
    t.park = true;
    action("xfer/dial", t).then(function () { toast("Customer parked. Dialing..."); $("xferNumber").value = ""; }).catch(fail);
  });
  $("btnVm").addEventListener("click", function () { action("xfer/voicemail").then(function () { toast("Voicemail message is playing to the customer."); }).catch(fail); });
  $("btnPark").addEventListener("click", function () { action("xfer/park").catch(fail); });
  $("btnGrab").addEventListener("click", function () { action("xfer/grab").catch(fail); });
  $("btnHang3").addEventListener("click", function () { action("xfer/hangup-third").catch(fail); });
  $("btnLeave3").addEventListener("click", function () { action("xfer/leave").then(function () { toast("You left the 3-way call."); }).catch(fail); });

  // ---------- dialpad (Webphone Dialpad Override) ----------
  function applyDialpadMode() {
    var mode = (options.sip && options.sip.dialpad) || "";
    $("dtmfBox").hidden = mode === "N";
    $("btnPadToggle").hidden = !(mode === "TOGGLE" || mode === "TOGGLE_OFF");
    $("dialpad").hidden = !(mode === "Y" || mode === "TOGGLE");
    if (!$("dialpad").children.length) {
      $("dialpad").innerHTML = "123456789*0#".split("").map(function (d) { return '<button type="button" data-digit="' + d + '">' + d + "</button>"; }).join("");
    }
  }
  $("btnPadToggle").addEventListener("click", function () { $("dialpad").hidden = !$("dialpad").hidden; });
  $("dialpad").addEventListener("click", function (event) {
    var b = event.target.closest("button[data-digit]");
    if (!b || !snap.agent || snap.agent.status !== "INCALL") return;
    api.post("/agent/dtmf", { digits: b.getAttribute("data-digit") }).catch(fail);
  });

  // ---------- full screen (Agent Fullscreen) ----------
  function goFullscreen() {
    var el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(function () { /* browser refused */ });
  }
  $("btnFullscreen").addEventListener("click", function () {
    if (document.fullscreenElement) document.exitFullscreen(); else goFullscreen();
  });

  // ---------- agents view, call log, chat ----------
  function loadSidePanels() {
    if ($("viewAgent").hidden) return;
    if (!$("teamCard").hidden) loadTeam();
    if (!$("chatCard").hidden) loadChat();
    if (!$("callLogCard").hidden && !loadSidePanels.logLoaded) { loadSidePanels.logLoaded = true; loadCallLog(); }
  }
  function loadTeam() {
    api.get("/agent/team").then(function (res) {
      $("teamMeta").textContent = res.rows.length + " shown";
      if (!res.rows.length) { $("team").textContent = "No agents to show."; return; }
      $("team").innerHTML = '<table class="cb"><thead><tr><th>Agent</th><th>Name</th><th>Group</th><th>Campaign</th><th>Status</th>' + (res.showTime ? "<th>Time</th>" : "") + "</tr></thead><tbody>" +
        res.rows.map(function (r) {
          var st = r.status + (r.status === "PAUSED" && r.pauseCode ? " " + r.pauseCode : "");
          return "<tr><td>" + escapeHtml(r.user) + "</td><td>" + escapeHtml(r.name) + "</td><td>" + escapeHtml(r.group) + "</td><td>" + escapeHtml(r.campaign) +
            '</td><td class="st-' + escapeHtml(r.status.split(" ")[0]) + '">' + escapeHtml(st) + "</td>" + (res.showTime ? "<td>" + (r.seconds === null ? "" : fmt(r.seconds)) + "</td>" : "") + "</tr>";
        }).join("") + "</tbody></table>";
    }).catch(function (e) { $("team").textContent = e.message; });
  }
  function loadCallLog() {
    api.get("/agent/call-log").then(function (res) {
      if (!res.rows.length) { $("callLog").textContent = "No calls yet today."; return; }
      $("callLog").innerHTML = '<table class="cb"><thead><tr><th>Time</th><th>Dir</th><th>Phone</th><th>Campaign / In-group</th><th>Status</th><th>Length</th><th>Lead</th></tr></thead><tbody>' +
        res.rows.map(function (r) {
          return "<tr><td>" + escapeHtml(r.when) + "</td><td>" + escapeHtml(r.direction) + "</td><td>" + escapeHtml(r.phone) + "</td><td>" + escapeHtml(r.ingroup || r.campaign) +
            "</td><td>" + escapeHtml(r.status) + "</td><td>" + fmt(r.seconds) + "</td><td>" + escapeHtml(r.lead) + "</td></tr>";
        }).join("") + "</tbody></table>";
    }).catch(function (e) { $("callLog").textContent = e.message; });
  }
  $("btnCallLog").addEventListener("click", loadCallLog);
  function loadChat() {
    var group = $("chatGroup").value;
    if (!group) return;
    api.get("/agent/chat?group=" + encodeURIComponent(group)).then(function (res) {
      var log = $("chatLog");
      var atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
      log.innerHTML = res.rows.length ? res.rows.map(function (m) {
        return '<div class="msg' + (me && m.user === me.user ? " self" : "") + '"><b>' + escapeHtml(m.user) + "</b>" + escapeHtml(m.message) + "</div>";
      }).join("") : '<div class="muted">No messages yet.</div>';
      if (atBottom) log.scrollTop = log.scrollHeight;
    }).catch(function () { /* retry later */ });
  }
  $("chatGroup").addEventListener("change", loadChat);
  $("formChat").addEventListener("submit", function (event) {
    event.preventDefault();
    var message = $("chatInput").value.trim();
    if (!message) return;
    api.post("/agent/chat", { group: $("chatGroup").value, message: message }).then(function () { $("chatInput").value = ""; loadChat(); }).catch(fail);
  });

  // callbacks
  function loadCallbacks() {
    api.get("/agent/callbacks").then(function (res) {
      if (!res.rows.length) { $("callbacks").textContent = "No callbacks scheduled for you."; return; }
      $("callbacks").innerHTML = '<table class="cb"><thead><tr><th>When</th><th>Lead</th><th>Name</th><th>Phone</th><th>Comments</th><th></th></tr></thead><tbody>' +
        res.rows.map(function (r) {
          return '<tr class="' + (r.due ? "due" : "") + '"><td>' + escapeHtml(r.when) + "</td><td>" + escapeHtml(r.lead) + "</td><td>" + escapeHtml(r.name) + "</td><td>" + escapeHtml(r.phone) +
            "</td><td>" + escapeHtml(r.comments) + '</td><td><button type="button" class="btn secondary" data-cb-lead="' + escapeHtml(r.lead) + '">Call</button></td></tr>';
        }).join("") + "</tbody></table>";
    }).catch(function () { $("callbacks").textContent = "Could not load callbacks."; });
  }
  $("btnCallbacks").addEventListener("click", loadCallbacks);
  $("callbacks").addEventListener("click", function (event) {
    var btn = event.target.closest("button[data-cb-lead]");
    if (!btn) return;
    if (!snap.agent || snap.agent.status !== "PAUSED") { toast("Pause first, then call the callback.", true); return; }
    action("manual-dial", { leadId: btn.getAttribute("data-cb-lead") }).then(loadCallbacks).catch(fail);
  });

  // ---------- boot ----------
  api.get("/auth/me", { allow401: true }).then(function (res) { start(res.user); }).catch(function () { show("viewSignIn"); });
})();
