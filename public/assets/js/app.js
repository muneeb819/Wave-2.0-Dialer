(function () {
  "use strict";
  var VI = window.VI || {};
  var ui = VI.ui;
  var icon = ui.icon;
  var view = document.getElementById("view");
  var main = document.getElementById("main");
  var sideNav = document.getElementById("sideNav");
  var sidebar = document.getElementById("sidebar");
  var overlay = document.getElementById("sidebarOverlay");
  var menuToggle = document.getElementById("menuToggle");
  var topClock = document.getElementById("topClock");
  var currentPath = "";
  var sidebarOpen = false;

  var pages = {
    users: "show",
    campaigns: "show",
    lists: "show",
    scripts: "show",
    filters: "show",
    groups: "show",
    "remote-agents": "show"
  };

  function navGroups() {
    var adminItems = (VI.adminNav || []).map(function (item) {
      return { label: item.label, route: "admin/" + item.key };
    });
    return [
      { id: "reports", label: "Reports", icon: "reports", route: "reports", items: [
        { label: "Reports Home", route: "reports" },
        { label: "Real-Time Report", route: "realtime" },
        { label: "Admin Change Log", route: "admin-log" }
      ] },
      { id: "users", label: "Users", icon: "users", route: "users/show", items: [
        { label: "Show Users", route: "users/show" },
        { label: "Add A New User", route: "users/new" },
        { label: "Copy User", route: "users/copy" },
        { label: "Search For A User", route: "users/search" },
        { label: "User Stats", route: "users/stats" },
        { label: "User Status", route: "users/status" },
        { label: "Time Sheet", route: "users/timesheet" }
      ] },
      { id: "campaigns", label: "Campaigns", icon: "campaigns", route: "campaigns/show", items: [
        { label: "Campaigns Main", route: "campaigns/show" },
        { label: "Statuses", route: "campaigns/statuses" },
        { label: "HotKeys", route: "campaigns/hotkeys" },
        { label: "Lead Recycle", route: "campaigns/lead-recycle" },
        { label: "Auto-Alt Dial", route: "campaigns/auto-alt-dial" },
        { label: "List Mix", route: "campaigns/list-mix" },
        { label: "Pause Codes", route: "campaigns/pause-codes" },
        { label: "Presets", route: "campaigns/presets" },
        { label: "AC-CID", route: "campaigns/ac-cid" }
      ] },
      { id: "lists", label: "Lists", icon: "lists", route: "lists/show", items: [
        { label: "Show Lists", route: "lists/show" },
        { label: "Add A New List", route: "lists/new" },
        { label: "Search For A Lead", route: "lists/search-lead" },
        { label: "Add A New Lead", route: "lists/add-lead" },
        { label: "Add DNC Number", route: "lists/dnc" },
        { label: "Load New Leads", route: "lists/load" }
      ] },
      { id: "scripts", label: "Scripts", icon: "scripts", route: "scripts/show", items: [
        { label: "Show Scripts", route: "scripts/show" },
        { label: "Add A New Script", route: "scripts/new" }
      ] },
      { id: "filters", label: "Filters", icon: "filters", route: "filters/show", items: [
        { label: "Show Filters", route: "filters/show" },
        { label: "Add A New Filter", route: "filters/new" }
      ] },
      { id: "inbound", label: "Inbound", icon: "inbound", route: "inbound", items: [
        { label: "Show In-Groups", route: "inbound/groups" },
        { label: "Add A New In-Group", route: "inbound/groups/new" },
        { label: "Copy In-Group", route: "inbound/groups/copy" },
        { label: "Show DIDs", route: "inbound/dids" },
        { label: "Add A New DID", route: "inbound/dids/new" },
        { label: "Copy DID", route: "inbound/dids/copy" },
        { label: "Show Call Menus", route: "inbound/menus" },
        { label: "Add A New Call Menu", route: "inbound/menus/new" },
        { label: "Copy Call Menu", route: "inbound/menus/copy" },
        { label: "Filter Phone Groups", route: "inbound/fpg" },
        { label: "Add Filter Phone Group", route: "inbound/fpg/new" },
        { label: "Add FPG Number", route: "inbound/fpg/add-number" }
      ] },
      { id: "groups", label: "User Groups", icon: "groups", route: "groups/show", items: [
        { label: "Show User Groups", route: "groups/show" },
        { label: "Add A New User Group", route: "groups/new" },
        { label: "Group Hourly Report", route: "groups/hourly" },
        { label: "Bulk Group Change", route: "groups/bulk" }
      ] },
      { id: "remote-agents", label: "Remote Agents", icon: "remote", route: "remote-agents/show", items: [
        { label: "Show Remote Agents", route: "remote-agents/show" },
        { label: "Add New Remote Agents", route: "remote-agents/new" },
        { label: "Show Extension Groups", route: "remote-agents/extensions" },
        { label: "Add Extension Group", route: "remote-agents/extensions/new" }
      ] },
      { id: "admin", label: "Admin", icon: "admin", route: "admin", items: adminItems }
    ];
  }

  function pathParts() {
    var raw = (window.location.hash || "#/reports").replace(/^#\/?/, "");
    var clean = raw.split("?")[0];
    return clean.split("/").filter(Boolean);
  }

  function normalizeNavPath(parts) {
    var section = parts[0] || "reports";
    if (pages[section] && !parts[1]) return section + "/" + pages[section];
    return parts.length ? parts.join("/") : "reports";
  }

  function buildSidebar() {
    var parts = pathParts();
    var section = parts[0] || "reports";
    if (section === "realtime" || section === "admin-log") section = "reports";
    var navPath = normalizeNavPath(parts);
    sideNav.innerHTML = navGroups().map(function (group) {
      var open = group.id === section;
      var items = group.items.map(function (item) {
        return '<a href="#/' + item.route + '" data-route="' + item.route + '"' + (navPath === item.route ? ' class="active" aria-current="page"' : "") + ">" + ui.escape(item.label) + "</a>";
      }).join("");
      return '<div class="side-group' + (open ? " open" : "") + '">' +
        '<a class="side-link' + (section === group.id ? " active" : "") + '" href="#/' + group.route + '">' + icon(group.icon) + "<span>" + ui.escape(group.label) + "</span></a>" +
        (items ? '<div class="submenu">' + items + "</div>" : "") +
      "</div>";
    }).join("");
  }

  function updateTopNav(parts) {
    var section = parts[0] || "reports";
    Array.prototype.forEach.call(document.querySelectorAll(".topnav a"), function (link) {
      var href = link.getAttribute("href");
      var isCurrent = (section === "reports" && href === "#/reports") || (section === "timeclock" && href === "#/timeclock");
      if (isCurrent) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function route() {
    var parts = pathParts();
    var section = parts[0] || "reports";
    if (!VI.pages[section]) section = "reports";
    var pathChanged = currentPath !== parts.join("/");
    currentPath = parts.join("/");
    closeDialogs();
    buildSidebar();
    updateTopNav(parts);
    closeSidebar();
    var html = "";
    try {
      html = VI.pages[section](parts[1], parts[2], parts);
    } catch (error) {
      html = '<div class="empty-state">' + icon("alert") + "<h2>Unable to render this screen</h2><p>" + ui.escape(error.message) + "</p>" +
        '<button type="button" class="btn" onclick="window.location.hash=\'#/reports\'">Back to Reports</button></div>';
      if (window.console) console.error(error);
    }
    view.innerHTML = html || "";
    var heading = view.querySelector("h1");
    document.title = (heading ? heading.textContent : "Administration") + " | Wave Dialer";
    if (pathChanged) {
      window.scrollTo(0, 0);
      window.setTimeout(function () { if (main) main.focus({ preventScroll: true }); }, 0);
    }
    syncSidebarAccessibility();
  }

  function closeDialogs() {
    Array.prototype.forEach.call(document.querySelectorAll('#modalRoot dialog[open]'), function (dialog) {
      dialog.close();
    });
  }

  function go(path) {
    var target = "#/" + String(path || "reports").replace(/^#?\/?/, "");
    if (window.location.hash === target) route();
    else window.location.hash = target;
  }

  function openSidebar() {
    sidebarOpen = true;
    document.body.classList.add("sidebar-open");
    overlay.hidden = false;
    menuToggle.setAttribute("aria-expanded", "true");
    syncSidebarAccessibility();
    var firstLink = sidebar.querySelector(".side-link");
    if (firstLink) firstLink.focus();
  }

  function closeSidebar() {
    if (!sidebarOpen) {
      document.body.classList.remove("sidebar-open");
      overlay.hidden = true;
      menuToggle.setAttribute("aria-expanded", "false");
      syncSidebarAccessibility();
      return;
    }
    sidebarOpen = false;
    document.body.classList.remove("sidebar-open");
    overlay.hidden = true;
    menuToggle.setAttribute("aria-expanded", "false");
    syncSidebarAccessibility();
    menuToggle.focus();
  }

  function syncSidebarAccessibility() {
    var mobile = window.matchMedia("(max-width: 980px)").matches;
    if (mobile && !sidebarOpen) sidebar.setAttribute("inert", "");
    else sidebar.removeAttribute("inert");
  }

  function two(value) { return String(value).padStart(2, "0"); }

  function fullClockText(date) {
    return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }) +
      " " + date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" });
  }

  function tickClocks() {
    var now = new Date();
    if (topClock) topClock.textContent = fullClockText(now);
    var liveClock = document.getElementById("liveClock");
    var liveDate = document.getElementById("liveDate");
    if (liveClock) liveClock.textContent = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" });
    if (liveDate) liveDate.textContent = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    var elapsed = document.getElementById("agentElapsed");
    if (elapsed) {
      var started = new Date(elapsed.getAttribute("data-clock-in"));
      if (!isNaN(started.getTime())) {
        var total = Math.max(0, Math.floor((now - started) / 1000));
        elapsed.textContent = two(Math.floor(total / 3600)) + ":" + two(Math.floor((total % 3600) / 60)) + ":" + two(total % 60);
      }
    }
  }

  menuToggle.addEventListener("click", function () {
    if (sidebarOpen) closeSidebar();
    else openSidebar();
  });
  overlay.addEventListener("click", closeSidebar);
  window.addEventListener("resize", function () {
    if (window.innerWidth > 980 && sidebarOpen) closeSidebar();
    syncSidebarAccessibility();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && sidebarOpen) closeSidebar();
  });

  document.addEventListener("click", function (event) {
    var actionElement = event.target.closest("[data-action]");
    if (actionElement) {
      var handler = VI.actions[actionElement.getAttribute("data-action")];
      if (handler) {
        event.preventDefault();
        handler(actionElement, event);
        return;
      }
    }
    var anchor = event.target.closest('a[href^="#/"]');
    if (anchor) {
      var href = anchor.getAttribute("href");
      if (href === window.location.hash) {
        event.preventDefault();
        route();
      }
    }
  });

  window.addEventListener("hashchange", route);

  var skip = document.querySelector(".skip-link");
  if (skip) skip.addEventListener("click", function (event) {
    event.preventDefault();
    if (main) main.focus();
  });

  var loginForm = document.getElementById("loginForm");
  var loginScreen = document.getElementById("loginScreen");
  var loginError = document.getElementById("loginError");
  var liveSource = null;

  function showLogin(message) {
    if (liveSource) { liveSource.close(); liveSource = null; }
    if (loginScreen) loginScreen.hidden = false;
    if (loginError) { loginError.textContent = message || ""; loginError.hidden = !message; }
    window.setTimeout(function () {
      var user = loginScreen && loginScreen.querySelector('input[name="username"]');
      if (user) user.focus();
    }, 50);
  }
  VI.onUnauthorized = function () { showLogin("Your session has ended. Please sign in again."); };

  function updateUserLabel() {
    var label = document.querySelector(".topnav-user");
    if (label && VI.data.me) label.textContent = "(" + VI.data.me.user + ")";
  }

  function startLive() {
    if (liveSource || !window.EventSource) return;
    liveSource = VI.events("/events", {
      chat: function (msg) { if (VI.onChat) VI.onChat(msg); },
      live: function (msg) { if (VI.onLive) VI.onLive(msg); },
      collection: function () { /* other admins changed data; picked up on next save or reload */ }
    });
  }

  function boot() {
    return VI.data.load().then(function () {
      if (loginScreen) loginScreen.hidden = true;
      updateUserLabel();
      buildSidebar();
      route();
      startLive();
    });
  }

  if (loginForm) {
    loginForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var data = new FormData(loginForm);
      var button = loginForm.querySelector('button[type="submit"]');
      if (button) button.disabled = true;
      VI.api.post("/auth/login", { username: String(data.get("username") || ""), password: String(data.get("password") || "") }, { allow401: true })
        .then(function (res) {
          loginForm.reset();
          if (res.user.level < 7) { window.location.href = "/agent/"; return null; }
          return boot().then(function () { ui.showToast("Signed in as " + res.user.user + "."); if (menuToggle) menuToggle.focus(); });
        })
        .catch(function (error) { showLogin(error.message); })
        .then(function () { if (button) button.disabled = false; });
    });
  }

  function openChatDialog() {
    ui.openDialog({
      title: "Admin Chat",
      icon: "chat",
      narrow: true,
      submitLabel: false,
      cancelLabel: "Close",
      body: '<div class="chat-log" id="chatLog" aria-live="polite"><div class="chat-message system">Loading messages...</div></div>' +
        '<div class="chat-form"><input type="text" id="chatInput" maxlength="1000" placeholder="Type a message and press Enter" aria-label="Chat message"><button type="button" class="btn" id="chatSend">Send</button></div>' +
        '<p class="section-note mt-12">Messages go to every manager signed in to Wave Dialer.</p>',
      onMount: function (dialog) {
        var log = dialog.querySelector("#chatLog");
        var input = dialog.querySelector("#chatInput");
        var sendButton = dialog.querySelector("#chatSend");
        var me = VI.data.me ? VI.data.me.user : "";
        var addMessage = function (text, sender) {
          var bubble = document.createElement("div");
          bubble.className = "chat-message" + (sender === me ? " self" : "");
          bubble.innerHTML = '<span class="chat-sender">' + ui.escape(sender) + "</span>" + ui.escape(text);
          log.appendChild(bubble);
          log.scrollTop = log.scrollHeight;
        };
        VI.api.get("/chat").then(function (res) {
          log.innerHTML = res.rows.length ? "" : '<div class="chat-message system">No messages yet.</div>';
          res.rows.forEach(function (row) { addMessage(row.message, row.user); });
        }).catch(function (error) { log.innerHTML = '<div class="chat-message system">' + ui.escape(error.message) + "</div>"; });
        VI.onChat = function (msg) { if (dialog.open) addMessage(msg.message, msg.user); };
        var send = function () {
          var message = input.value.trim();
          if (!message) return;
          sendButton.disabled = true;
          VI.api.post("/chat", { message: message }).then(function () { input.value = ""; input.focus(); })
            .catch(function (error) { ui.showToast(error.message, "error"); })
            .then(function () { sendButton.disabled = false; });
        };
        sendButton.addEventListener("click", send);
        input.addEventListener("keydown", function (event) {
          if (event.key === "Enter") { event.preventDefault(); send(); }
        });
        window.setTimeout(function () { input.focus(); }, 40);
      }
    });
  }

  function openGuideDialog() {
    ui.openDialog({
      title: "Wave Dialer Guide",
      icon: "help",
      wide: true,
      submitLabel: false,
      cancelLabel: "Close",
      body:
        '<p class="dialog-intro">Wave Dialer administration. Every change here is saved to the dialer database and used by the live dialer.</p>' +
        '<ul class="guide-list">' +
          "<li><strong>Set up calling:</strong> add a carrier and phones under Admin, create a campaign, then a list, and load leads into it.</li>" +
          "<li><strong>Agents:</strong> users with level 1 to 6 sign in at <a href=\"/agent/\">/agent/</a>, pick a campaign and their phone, and take calls.</li>" +
          "<li><strong>Inbound:</strong> point DIDs at in-groups or call menus; agents choose which in-groups they take when they log in.</li>" +
          "<li><strong>Real time:</strong> Reports, then Real-Time Main Report, shows agents and calls as they happen.</li>" +
          "<li><strong>User levels:</strong> 7 can view reports, 8 can change configuration, 9 can change carriers, servers and system settings.</li>" +
        "</ul>" +
        '<div class="note-box mt-12"><strong>Keyboard tip:</strong> press <span class="guide-kbd">Esc</span> to close a dialog or the mobile sidebar. Sort table columns by clicking or pressing Enter on a heading.</div>'
    });
  }

  function openServerLinkDialog(button) {
    var server = VI.data.state.servers.find(function (item) { return item.id === button.getAttribute("data-server"); });
    var direction = button.getAttribute("data-direction") || "OUTBOUND";
    if (!server) return;
    VI.api.get("/realtime").then(function (live) {
      var rows = live.calls.filter(function (call) { return direction === "OUTBOUND" ? call.direction === "OUT" : call.direction === "IN"; }).map(function (call) {
        return { route: call.direction === "OUT" ? call.campaign : (call.ingroup || call.did), phone: call.phone, state: call.status, agent: call.user || "\u2014", time: ui.formatDuration(call.seconds * 1000) };
      });
      var table = ui.table({
        id: "serverLinkTable",
        compact: true,
        rows: rows,
        emptyMessage: "No " + direction.toLowerCase() + " calls right now.",
        columns: [
          { label: direction === "OUTBOUND" ? "Campaign" : "In-Group / DID", key: "route", sort: false },
          { label: "Phone", key: "phone", sort: false },
          { label: "State", key: "state", sort: false },
          { label: "Agent", key: "agent", sort: false },
          { label: "Time", key: "time", sort: false }
        ]
      });
      ui.openDialog({
        title: "Server Link - " + server.id + " " + direction,
        icon: "server",
        wide: true,
        submitLabel: false,
        cancelLabel: "Close",
        body: '<div class="metric-grid">' +
            ui.metric("Server", ui.escape(server.id)) +
            ui.metric("Direction", direction) +
            ui.metric("Active Channels", server.chan) +
            ui.metric("Telephony", server.outbound === "LINK" ? "Connected" : "Down") +
          "</div>" + table
      });
    }).catch(function (error) { ui.showToast(error.message, "error"); });
  }

  function handleLogout() {
    ui.confirmDialog({
      title: "Log Out",
      message: "Log out of Wave Dialer administration?",
      detail: "Your changes are already saved on the server.",
      confirmLabel: "Log Out",
      danger: true,
      icon: "logout",
      onConfirm: function () {
        VI.api.post("/auth/logout").catch(function () { /* already signed out */ }).then(function () {
          showLogin();
          ui.showToast("You have been logged out.", "info");
        });
      }
    });
  }

  function handleReset() {
    VI.data.reset().then(function () { ui.showToast("Data reloaded from the server.", "info"); })
      .catch(function (error) { ui.showToast(error.message, "error"); });
  }

  function refreshServers() {
    VI.api.get("/servers").then(function (res) {
      VI.data.state.servers = res.rows;
      route();
      ui.showToast("Server statistics refreshed.", "info");
    }).catch(function (error) { ui.showToast(error.message, "error"); });
  }

  VI.actions["open-report"] = function (button) { ui.openReport(button.getAttribute("data-report")); };
  VI.actions["server-link"] = function (button) { openServerLinkDialog(button); };
  VI.actions["refresh-servers"] = refreshServers;
  VI.actions["open-chat"] = openChatDialog;
  VI.actions["open-guide"] = openGuideDialog;
  VI.actions["logout"] = handleLogout;
  VI.actions["reset-demo"] = handleReset;

  VI.route = route;
  VI.go = go;
  VI.refresh = route;
  VI.navGroups = navGroups;

  if (!window.location.hash || window.location.hash === "#") {
    try {
      window.history.replaceState(null, "", window.location.pathname + window.location.search + "#/reports");
    } catch (error) {
      window.location.hash = "#/reports";
    }
  }
  updateTopNav(pathParts());
  tickClocks();
  window.setInterval(tickClocks, 1000);
  VI.api.get("/auth/me", { allow401: true }).then(function (res) {
    if (res.user.level < 7) { window.location.href = "/agent/"; return null; }
    return boot();
  }).catch(function () { showLogin(); });
})();
