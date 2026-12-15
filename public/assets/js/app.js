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
      { id: "reports", label: "Reports", icon: "reports", route: "reports", items: [] },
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
    document.title = (heading ? heading.textContent : "VICIdial Administration") + " | VICIdial Practice";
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
  if (loginForm) {
    loginForm.addEventListener("submit", function (event) {
      event.preventDefault();
      if (loginScreen) loginScreen.hidden = true;
      ui.showToast("Signed in as wave2admin. Practice data is ready.");
      if (menuToggle) menuToggle.focus();
    });
  }

  function openChatDialog() {
    ui.openDialog({
      title: "VICIdial Chat",
      icon: "chat",
      narrow: true,
      submitLabel: false,
      cancelLabel: "Close",
      body: '<div class="chat-log" id="chatLog" aria-live="polite">' +
          '<div class="chat-message system">Connected to the practice admin chat room.</div>' +
          '<div class="chat-message"><span class="chat-sender">wave1admin</span>Welcome to the admin room. Looking through the campaign screens?</div>' +
          '<div class="chat-message self"><span class="chat-sender">You</span>Yes, just practicing the ViciDial admin layout.</div>' +
          '<div class="chat-message"><span class="chat-sender">wave1admin</span>Copy that. Navigation, filters and forms are all interactive in this demo.</div>' +
        "</div>" +
        '<div class="chat-form"><input type="text" id="chatInput" placeholder="Type a message and press Enter" aria-label="Chat message"><button type="button" class="btn" id="chatSend">Send</button></div>' +
        '<p class="section-note mt-12">Local practice chat. Replies are simulated and nothing is sent to a server.</p>',
      onMount: function (dialog) {
        var log = dialog.querySelector("#chatLog");
        var input = dialog.querySelector("#chatInput");
        var sendButton = dialog.querySelector("#chatSend");
        var addMessage = function (text, type, sender) {
          var bubble = document.createElement("div");
          bubble.className = "chat-message" + (type ? " " + type : "");
          bubble.innerHTML = type === "system"
            ? ui.escape(text)
            : '<span class="chat-sender">' + ui.escape(sender || "wave1admin") + "</span>" + ui.escape(text);
          log.appendChild(bubble);
          log.scrollTop = log.scrollHeight;
        };
        var send = function () {
          var message = input.value.trim();
          if (!message) return;
          addMessage(message, "self", "You");
          input.value = "";
          input.focus();
          window.setTimeout(function () {
            if (!dialog.open) return;
            addMessage("Copy that. This is a practice reply from wave1admin.", "", "wave1admin");
          }, 720);
        };
        sendButton.addEventListener("click", send);
        input.addEventListener("keydown", function (event) {
          if (event.key === "Enter") {
            event.preventDefault();
            send();
          }
        });
        window.setTimeout(function () { input.focus(); }, 40);
      }
    });
  }

  function openGuideDialog() {
    ui.openDialog({
      title: "Practice Guide",
      icon: "help",
      wide: true,
      submitLabel: false,
      cancelLabel: "Close",
      body:
        '<p class="dialog-intro">This interface recreates the ViciDial administration screens in a responsive browser app. Nothing connects to a live dialer.</p>' +
        '<ul class="guide-list">' +
          "<li><strong>Navigate:</strong> use the dark sidebar to open Reports, Users, Campaigns, Lists, Scripts, Filters, Inbound, User Groups, Remote Agents and Admin screens.</li>" +
          "<li><strong>Practice actions:</strong> open add forms, modify rows, search and sort tables, and download sample report CSVs.</li>" +
          "<li><strong>Mobile layout:</strong> use the <span class=\"guide-kbd\">Menu</span> button beside the logo to open the sidebar. Tables scroll sideways.</li>" +
          "<li><strong>Timeclock:</strong> the top Timeclock link lets you clock agents in and out and keeps the punches in this browser.</li>" +
          "<li><strong>Saved data:</strong> added users, lists, leads, campaigns, scripts and configuration records are stored locally so they survive a refresh.</li>" +
          "<li><strong>Start over:</strong> choose <em>Reset practice data</em> at the bottom of the sidebar to restore the original sample records.</li>" +
        "</ul>" +
        '<div class="note-box mt-12"><strong>Keyboard tip:</strong> press <span class="guide-kbd">Esc</span> to close a dialog or the mobile sidebar. Sort table columns by clicking or pressing Enter on a heading.</div>'
    });
  }

  function openServerLinkDialog(button) {
    var server = VI.data.state.servers.find(function (item) { return item.id === button.getAttribute("data-server"); });
    var direction = button.getAttribute("data-direction") || "OUTBOUND";
    if (!server) return;
    var rows = direction === "OUTBOUND" ? [
      { route: "SIP/WAVE_UK", rate: "31 calls/min", state: "Registered", loss: "0.1%" },
      { route: "SIP/WAVE_US", rate: "17 calls/min", state: "Registered", loss: "0.3%" },
      { route: server.id + " dialer", rate: "\u2014", state: "Connected", loss: "0.0%" }
    ] : [
      { route: "FE_IN", rate: "14 calls/min", state: "In service", loss: "0.2%" },
      { route: "MVA_IN", rate: "9 calls/min", state: "In service", loss: "0.1%" },
      { route: "DID 442081234567", rate: "6 calls/min", state: "In service", loss: "0.0%" }
    ];
    var table = ui.table({
      id: "serverLinkTable",
      compact: true,
      rows: rows,
      columns: [
        { label: "Channel / Route", key: "route", sort: false },
        { label: "Traffic", key: "rate", sort: false },
        { label: "State", key: "state", sort: false },
        { label: "Packet Loss", key: "loss", sort: false }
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
          ui.metric("Load", server.load + "%") +
        "</div>" +
        '<div class="table-wrap">' + table.replace(/^<div class="table-wrap">|<\/table><\/div>$/g, "").replace(/^<div class="table-wrap">/, "") + "</div>" +
        '<p class="section-note mt-12">Sample link statistics for the ' + ui.escape(direction) + " path. Latency and packet loss are generated for practice.</p>"
    });
  }

  function handleLogout() {
    ui.confirmDialog({
      title: "Log Out",
      message: "Log out of the VICIdial practice session?",
      detail: "Your practice records are stored in this browser and will still be here when you log back in.",
      confirmLabel: "Log Out",
      danger: true,
      icon: "logout",
      onConfirm: function () {
        if (loginScreen) {
          loginScreen.hidden = false;
          window.setTimeout(function () {
            var user = loginScreen.querySelector('input[name="username"]');
            if (user) user.focus();
          }, 50);
        }
        ui.showToast("You have been logged out.", "info");
      }
    });
  }

  function handleReset() {
    ui.confirmDialog({
      title: "Reset Practice Data",
      message: "Restore the original demo data and remove everything you added?",
      detail: "This clears added users, lists, leads, campaigns, scripts, configuration changes and timeclock punches from this browser.",
      confirmLabel: "Reset Data",
      danger: true,
      icon: "refresh",
      onConfirm: function () {
        VI.data.reset();
        window.setTimeout(function () {
          window.location.hash = "#/reports";
          window.location.reload();
        }, 250);
      }
    });
  }

  VI.actions["open-report"] = function (button) { ui.openReport(button.getAttribute("data-report")); };
  VI.actions["server-link"] = function (button) { openServerLinkDialog(button); };
  VI.actions["refresh-servers"] = function () { ui.showToast("Server statistics refreshed (sample data).", "info"); };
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
  buildSidebar();
  updateTopNav(pathParts());
  tickClocks();
  window.setInterval(tickClocks, 1000);
  route();
})();
