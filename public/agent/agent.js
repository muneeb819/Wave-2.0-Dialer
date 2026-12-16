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
          // The dialer calls this phone to join the agent's conference: answer automatically.
          session.answer({ mediaConstraints: { audio: true, video: false }, pcConfig: { iceServers: options.sip.iceServers || [] } });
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
  }
  function stopAgent() {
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
    $("btnXfer").disabled = !inCall;
    $("btnDtmf").disabled = !inCall;
    var camp = options.campaigns.find(function (c) { return c.id === a.campaign; });
    var xfer = camp ? camp.xferGroups : [];
    $("xferGroup").innerHTML = xfer.length ? xfer.map(function (g) { return "<option>" + escapeHtml(g) + "</option>"; }).join("") : '<option value="">No transfer groups</option>';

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
    action("dispo", body).then(function () { toast("Saved " + selectedStatus + "."); editingLead = false; loadCallbacks(); }).catch(function (e) { $("btnDispo").disabled = false; fail(e); });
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
