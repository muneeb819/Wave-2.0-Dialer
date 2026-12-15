(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};
  var currentUser = "";

  function users() {
    return VI.data.state.users;
  }

  function getSafeUser() {
    var list = users();
    if (currentUser && list.some(function (user) { return user.id === currentUser; })) return currentUser;
    currentUser = list[0] ? list[0].id : "";
    return currentUser;
  }

  function activePunchFor(userId) {
    return VI.data.state.punches.find(function (punch) { return punch.user === userId && !punch.out; }) || null;
  }

  function renderPunchTable(userId) {
    var punches = VI.data.state.punches.filter(function (punch) { return punch.user === userId; })
      .slice().sort(function (a, b) { return new Date(b.in) - new Date(a.in); }).slice(0, 8);
    if (!punches.length) {
      return '<div class="punch-empty">No punches recorded for this user yet.</div>';
    }
    var rows = punches.map(function (punch) {
      var start = new Date(punch.in);
      var end = punch.out ? new Date(punch.out) : null;
      return {
        date: ui.formatShortDate(start),
        clockIn: ui.formatTime(start, true),
        clockOut: end ? ui.formatTime(end, true) : "\u2014",
        duration: end ? ui.formatDuration(end - start) : "Open",
        status: end ? "Complete" : "Clocked In"
      };
    });
    return ui.table({
      id: "punchTable",
      compact: true,
      rows: rows,
      columns: [
        { label: "Date", key: "date", sort: false },
        { label: "Clock In", key: "clockIn", sort: false },
        { label: "Clock Out", key: "clockOut", sort: false },
        { label: "Duration", key: "duration", className: "num", sort: false },
        { label: "Status", key: "status", sort: false, render: function (row) {
          return '<span class="badge ' + (row.status === "Clocked In" ? "badge-info" : "badge-yes") + '">' + ui.escape(row.status) + "</span>";
        } }
      ]
    });
  }

  function renderClockState(user) {
    var punch = activePunchFor(user.id);
    var openCount = VI.data.state.punches.filter(function (item) { return !item.out; }).length;
    var state;
    if (punch) {
      state = '<div class="clock-state">' +
        '<span class="status-dot" aria-hidden="true"></span>' +
        '<div class="state-copy"><strong>Clocked in</strong><span>Since ' + ui.escape(ui.formatTime(new Date(punch.in), true)) + "</span></div>" +
        '<span class="elapsed" id="agentElapsed" data-clock-in="' + ui.escape(punch.in) + '">00:00:00</span>' +
      "</div>" +
      '<div class="clock-actions"><button type="button" class="btn btn-danger" data-action="clock-out">' + ui.icon("stop") + ' Clock Out</button></div>';
    } else {
      state = '<div class="clock-state">' +
        '<div class="state-copy"><strong>Not clocked in</strong><span>Start a practice shift for ' + ui.escape(user.id) + ".</span></div>" +
        '<span class="badge badge-neutral">Clocked Out</span>' +
      "</div>" +
      '<div class="clock-actions"><button type="button" class="btn" data-action="clock-in">' + ui.icon("play") + ' Clock In</button></div>';
    }
    return '<div id="clockStateWrap">' + state +
      '<div class="toolbar mt-12 mb-0"><span class="toolbar-label">Recent punches for ' + ui.escape(user.id) + "</span>" +
        '<span class="spacer"></span><span class="result-count">' + openCount + " open shift" + (openCount === 1 ? "" : "s") + " system-wide</span></div>" +
      '<div class="table-wrap mt-12">' + renderPunchTable(user.id).replace(/^<div class="table-wrap">|<\/div>$/g, "") + "</div>" +
    "</div>";
  }

  VI.pages.timeclock = function () {
    var list = users();
    var user = list.find(function (item) { return item.id === getSafeUser(); });
    if (!user && list[0]) user = list[0];
    if (!user) {
      return ui.pageHead({ icon: "clock", title: "Timeclock", sub: "Agent clock in/out practice" }) +
        '<div class="empty-state">' + ui.icon("clock") + "<h2>No users available</h2><p>Create a user before using the practice timeclock.</p></div>";
    }
    currentUser = user.id;
    var active = activePunchFor(user.id);
    var selectOptions = list.map(function (item) {
      return { value: item.id, label: item.id + " - " + item.name + " (" + item.group + ")" };
    });
    return ui.pageHead({
      icon: "clock",
      title: "Timeclock",
      sub: "Agent clock in / clock out practice",
      actions: '<a class="btn btn-secondary" href="#/reports">' + ui.icon("arrow-left") + " Back to Reports</a>"
    }) +
      '<div class="clock-layout">' +
        '<div class="clock-panel">' +
          '<div class="clock-banner">' +
            '<div class="banner-label">Current Time</div>' +
            '<div class="live-clock" id="liveClock">' + ui.formatTime(new Date(), true) + "</div>" +
            '<div class="live-date" id="liveDate">' + ui.formatDate(new Date()) + "</div>" +
          "</div>" +
          '<div class="clock-body">' +
            '<label class="field" for="timeclockAgent">Agent' +
              '<select id="timeclockAgent">' + selectOptions.map(function (option) {
                return '<option value="' + ui.escape(option.value) + '"' + (option.value === user.id ? " selected" : "") + ">" + ui.escape(option.label) + "</option>";
              }).join("") + "</select>" +
              '<small>User group: ' + ui.escape(user.group) + "</small>" +
            "</label>" +
            renderClockState(user) +
          "</div>" +
        "</div>" +
        '<div class="punch-panel">' +
          '<h2>About practice timeclock</h2>' +
          '<p class="section-note">Clock in as an agent, watch the timer update, then clock out to create a completed punch. Punch records are saved in this browser for your next session.</p>' +
          '<div class="metric-grid">' +
            ui.metric("Users", list.length) +
            ui.metric("Punches", VI.data.state.punches.length) +
            ui.metric("Open", VI.data.state.punches.filter(function (punch) { return !punch.out; }).length) +
          "</div>" +
          '<div class="note-box"><strong>Tip:</strong> Use the top navigation Timeclock link any time. Sidebar administration screens stay available while you practice.</div>' +
          (active ? '<div class="note-box callout-success"><strong>This agent is clocked in.</strong> The elapsed timer updates every second.</div>' : "") +
        "</div>" +
      "</div>";
  };

  document.addEventListener("change", function (event) {
    if (event.target && event.target.id === "timeclockAgent") {
      currentUser = event.target.value;
      VI.go("timeclock");
    }
  });

  VI.actions["clock-in"] = function () {
    var user = users().find(function (item) { return item.id === currentUser; });
    if (!user) {
      ui.showToast("Select an agent first.", "error");
      return;
    }
    if (activePunchFor(user.id)) {
      ui.showToast("This agent is already clocked in.", "error");
      return;
    }
    VI.data.state.punches.push({ id: "P-" + Date.now(), user: user.id, in: new Date().toISOString(), out: null });
    VI.data.save();
    ui.showToast("Clocked in as user " + user.id + ".");
    VI.go("timeclock");
  };

  VI.actions["clock-out"] = function () {
    var user = users().find(function (item) { return item.id === currentUser; });
    var punch = user ? activePunchFor(user.id) : null;
    if (!user || !punch) {
      ui.showToast("No open shift to clock out from.", "error");
      return;
    }
    punch.out = new Date().toISOString();
    VI.data.save();
    ui.showToast("Clocked out user " + user.id + ". Duration: " + ui.formatDuration(new Date(punch.out) - new Date(punch.in)) + ".");
    VI.go("timeclock");
  };
})();
