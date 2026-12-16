(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  function userGroups() {
    return VI.data.state.groups.map(function (group) { return group.id; });
  }

  function groupSelectOptions(current) {
    var groups = userGroups();
    if (current && groups.indexOf(current) === -1) groups.unshift(current);
    return groups.map(function (group) { return { value: group, label: group }; });
  }

  function openUserDialog(user) {
    var editing = Boolean(user);
    var levelOptions = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
    var body = '<p class="dialog-intro">' + (editing
      ? "Update the user account details below."
      : "Create an agent or administrator account. Levels 1-6 are agents, 7 managers, 8 administrators, 9 system administrators.") + "</p>" +
      '<div class="form-grid">' +
        ui.field({ label: "User ID", name: "id", value: editing ? user.id : "", required: !editing, disabled: editing, pattern: "[0-9]{3,10}", placeholder: "e.g. 1031", hint: editing ? "The user ID cannot be changed." : "3 to 10 digits." }) +
        ui.field({ label: "Full Name", name: "name", value: editing ? user.name : "", required: true, placeholder: "Agent name" }) +
        ui.field({ label: "Password", name: "password", type: "password", value: "", required: !editing, hint: editing ? "Leave blank to keep the current password." : "At least 8 characters.", autocomplete: "new-password" }) +
        ui.field({ label: "Phone Login", name: "phone", value: editing ? (user.phone || "") : "", placeholder: "e.g. 1001", hint: "Default phone extension for the agent console." }) +
        ui.field({ label: "User Level", name: "level", type: "select", value: editing ? user.level : "1", options: levelOptions }) +
        ui.field({ label: "User Group", name: "group", type: "select", value: editing ? user.group : "wavecloser", options: groupSelectOptions(editing ? user.group : "wavecloser") }) +
        ui.field({ label: "Active", name: "active", type: "select", value: editing ? user.active : "Y", options: [{ value: "Y", label: "Yes" }, { value: "N", label: "No" }] }) +
      "</div>";
    ui.openDialog({
      title: editing ? "Modify User " + user.id : "Add A New User",
      icon: editing ? "edit" : "user-plus",
      body: body,
      submitLabel: editing ? "Save Changes" : "Add User",
      onSubmit: function (form) {
        var formData = new FormData(form);
        var data = {
          id: editing ? user.id : String(formData.get("id") || "").trim(),
          name: String(formData.get("name") || "").trim(),
          level: String(formData.get("level") || "1"),
          group: String(formData.get("group") || "wavecloser"),
          active: String(formData.get("active") || "Y"),
          phone: String(formData.get("phone") || "").trim()
        };
        var password = String(formData.get("password") || "");
        if (password) data.password = password;
        if (!editing && password.length < 8) {
          ui.showToast("Passwords must be at least 8 characters.", "error");
          return false;
        }
        if (!data.id || !data.name) {
          ui.showToast("User ID and full name are required.", "error");
          return false;
        }
        if (!editing && VI.data.state.users.some(function (item) { return item.id === data.id; })) {
          ui.showToast("That user ID already exists. Choose a different ID.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.users.findIndex(function (item) { return item.id === user.id; });
          if (index !== -1) VI.data.state.users[index] = data;
          ui.showToast("User " + data.id + " updated.");
        } else {
          VI.data.state.users.push(data);
          ui.showToast("User " + data.id + " added.");
        }
        VI.data.save();
        VI.go("users/show");
      }
    });
  }

  function openCopyUserDialog() {
    var activeUsers = VI.data.state.users;
    var options = activeUsers.map(function (user) {
      return { value: user.id, label: user.id + " - " + user.name + " (" + user.group + ")" };
    });
    ui.openDialog({
      title: "Copy User",
      icon: "copy",
      body: '<p class="dialog-intro">Copy an existing user account and give the new account a unique ID.</p><div class="form-grid">' +
        ui.field({ label: "Source User", name: "source", type: "select", value: activeUsers[0] ? activeUsers[0].id : "", options: options, span: true }) +
        ui.field({ label: "New User ID", name: "id", required: true, pattern: "[0-9]{3,10}", placeholder: "e.g. 1031" }) +
        ui.field({ label: "New Full Name", name: "name", required: true, placeholder: "Copied agent name" }) +
        ui.field({ label: "Password", name: "password", type: "password", required: true, hint: "At least 8 characters." }) +
      "</div>",
      submitLabel: "Copy User",
      onSubmit: function (form) {
        var data = new FormData(form);
        var sourceId = String(data.get("source") || "");
        var source = VI.data.state.users.find(function (user) { return user.id === sourceId; });
        var newId = String(data.get("id") || "").trim();
        var newName = String(data.get("name") || "").trim();
        if (!source) {
          ui.showToast("Select a source user.", "error");
          return false;
        }
        if (!newId || !newName) {
          ui.showToast("New user ID and name are required.", "error");
          return false;
        }
        if (VI.data.state.users.some(function (user) { return user.id === newId; })) {
          ui.showToast("That user ID already exists. Choose a different ID.", "error");
          return false;
        }
        var newPassword = String(data.get("password") || "");
        if (newPassword.length < 8) {
          ui.showToast("Passwords must be at least 8 characters.", "error");
          return false;
        }
        VI.data.state.users.push({
          id: newId,
          name: newName,
          level: source.level,
          group: source.group,
          active: "Y",
          phone: "",
          password: newPassword
        });
        VI.data.save();
        ui.showToast("Copied user " + sourceId + " to " + newId + ".");
        VI.go("users/show");
      }
    });
  }

  function liveFor(userId, live) {
    return (live.agents || []).find(function (agent) { return agent.user === userId; }) || null;
  }

  function openStatusDialog(user) {
    VI.api.get("/realtime").then(function (live) {
      var info = liveFor(user.id, live);
      var body = '<div class="metric-grid">' +
        ui.metric("User", ui.escape(user.id)) +
        ui.metric("Status", '<span class="status-pill ' + ui.escape(info ? info.status : "") + '">' + ui.escape(info ? info.status + (info.pauseCode ? " " + info.pauseCode : "") : "LOGGED OUT") + "</span>") +
        ui.metric("Phone", ui.escape(info ? info.phone + " (" + info.phoneState + ")" : (user.phone || "\u2014"))) +
        "</div>" +
        '<div class="table-wrap"><table class="data-table compact"><tbody>' +
          "<tr><th>Campaign</th><td>" + ui.escape(info ? info.campaign : "\u2014") + "</td></tr>" +
          "<tr><th>Time In Status</th><td>" + ui.escape(info ? info.time : "\u2014") + "</td></tr>" +
          "<tr><th>Calls Today</th><td>" + ui.escape(info ? info.calls : 0) + "</td></tr>" +
          "<tr><th>Customer</th><td>" + ui.escape(info && info.customer ? info.customer : "\u2014") + "</td></tr>" +
          "<tr><th>User Group</th><td>" + ui.escape(user.group) + "</td></tr>" +
          "<tr><th>Active</th><td>" + ui.activeBadge(user.active) + "</td></tr>" +
          "<tr><th>User Level</th><td>" + ui.escape(user.level) + "</td></tr>" +
        "</tbody></table></div>" +
        (info && VI.data.me && VI.data.me.level >= 8 && info.status !== "INCALL" ? '<p class="mt-12"><button type="button" class="btn btn-secondary btn-sm" data-action="force-logout" data-id="' + ui.escape(user.id) + '">Log agent out</button></p>' : "");
      ui.openDialog({ title: "User Status - " + user.id, icon: "users", body: body, submitLabel: false, cancelLabel: "Close" });
    }).catch(function (error) { ui.showToast(error.message, "error"); });
  }

  VI.actions["force-logout"] = function (button) {
    var id = button.getAttribute("data-id");
    VI.api.post("/realtime/agents/" + encodeURIComponent(id) + "/logout").then(function () {
      ui.showToast("Agent " + id + " logged out.");
      var dialog = button.closest("dialog");
      if (dialog) dialog.close();
    }).catch(function (error) { ui.showToast(error.message, "error"); });
  };

  function openTimeDialog(user) {
    ui.openReport("User Timeclock Detail Report - " + user.id, { user: user.id, detail: "1" });
  }

  VI.userUi = {
    openAdd: function () { openUserDialog(); },
    openEdit: function (id) {
      var user = VI.data.state.users.find(function (item) { return item.id === id; });
      if (user) openUserDialog(user);
    },
    openCopy: openCopyUserDialog,
    openStatus: function (id) {
      var user = VI.data.state.users.find(function (item) { return item.id === id; });
      if (user) openStatusDialog(user);
    },
    openTime: function (id) {
      var user = VI.data.state.users.find(function (item) { return item.id === id; });
      if (user) openTimeDialog(user);
    }
  };

  VI.actions["edit-user"] = function (button) { VI.userUi.openEdit(button.getAttribute("data-id")); };
  VI.actions["open-user-status"] = function (button) { VI.userUi.openStatus(button.getAttribute("data-id")); };
  VI.actions["open-user-time"] = function (button) { VI.userUi.openTime(button.getAttribute("data-id")); };
  VI.actions["open-user-stats"] = function (button) {
    var user = VI.data.state.users.find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (user) ui.openReport("User Stats - " + user.id + " - " + user.name, { user: user.id });
  };
  VI.actions["copy-user"] = function () { openCopyUserDialog(); };

  function allUserGroups() {
    var seen = {};
    var groups = [];
    VI.data.state.users.forEach(function (user) {
      if (!seen[user.group]) { seen[user.group] = true; groups.push(user.group); }
    });
    return groups.sort(function (a, b) { return a.localeCompare(b); });
  }

  function usersToolbar() {
    var groups = allUserGroups();
    return '<div class="toolbar">' +
      '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="usersTable" placeholder="Search user ID, name or group" aria-label="Search users"></div>' +
      '<label class="field-inline">Group <select data-group-for="usersTable" aria-label="Filter by user group"><option value="">All groups</option>' +
        groups.map(function (group) { return '<option value="' + ui.escape(group) + '">' + ui.escape(group) + "</option>"; }).join("") +
      "</select></label>" +
      '<label class="check-label"><input type="checkbox" data-active-for="usersTable"> Active only</label>' +
      '<span class="spacer"></span>' +
      '<span class="result-count"><span data-count-for="usersTable">' + VI.data.state.users.length + "</span> users shown</span>" +
    "</div>";
  }

  function userRowAttributes(user) {
    return 'data-search="' + ui.escape([user.id, user.name, user.group, user.level].join(" ")) + '" data-group="' + ui.escape(user.group) + '" data-active="' + ui.escape(user.active) + '"';
  }

  function renderUsersPage(highlightSearch) {
    var users = VI.data.state.users;
    var table = ui.table({
      id: "usersTable",
      caption: "Wave Dialer users",
      rows: users,
      rowAttributes: userRowAttributes,
      emptyMessage: "No users are defined yet.",
      columns: [
        { label: "User ID -F-", key: "id", sortType: "num", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Full Name", key: "name" },
        { label: "Level", key: "level", className: "num", sortType: "num" },
        { label: "Group", key: "group" },
        { label: "Active", key: "active", render: function (row) { return ui.activeBadge(row.active); } },
        { label: "Modify", sort: false, render: function (row) { return '<button type="button" class="row-link" data-action="edit-user" data-id="' + ui.escape(row.id) + '">MODIFY</button>'; } },
        { label: "Stats", sort: false, render: function (row) { return '<button type="button" class="row-link" data-action="open-user-stats" data-id="' + ui.escape(row.id) + '">STATS</button>'; } },
        { label: "Status", sort: false, render: function (row) { return '<button type="button" class="row-link" data-action="open-user-status" data-id="' + ui.escape(row.id) + '">STATUS</button>'; } },
        { label: "Time", sort: false, render: function (row) { return '<button type="button" class="row-link" data-action="open-user-time" data-id="' + ui.escape(row.id) + '">TIME</button>'; } }
      ],
      footNote: "<span>" + users.length + " users</span><span>Click a column heading to sort.</span>"
    });
    var head = ui.pageHead({
      icon: "users",
      title: "User Listings",
      sub: highlightSearch ? "Search for a user by ID, name or group" : "User accounts and group membership",
      actions: '<a class="btn" href="#/users/new">' + ui.icon("user-plus") + ' Add A New User</a>' +
        '<a class="btn btn-secondary" href="#/users/copy">' + ui.icon("copy") + " Copy User</a>"
    });
    return head + usersToolbar() + table + '<p class="table-scroll-note">Swipe the table sideways to see all columns.</p>';
  }

  function reportToolbar(tableId, placeholder) {
    return '<div class="toolbar">' +
      '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="' + tableId + '" placeholder="' + ui.escape(placeholder) + '" aria-label="' + ui.escape(placeholder) + '"></div>' +
      '<span class="spacer"></span><span class="result-count"><span data-count-for="' + tableId + '">' + VI.data.state.users.length + "</span> users</span>" +
    "</div>";
  }

  function renderUserReport(kind) {
    var users = VI.data.state.users;
    var back = '<a class="btn btn-secondary" href="#/users/show">' + ui.icon("arrow-left") + " Back to Users</a>";
    if (kind === "stats") {
      return ui.pageHead({ icon: "reports", title: "User Stats", sub: "Calls, sales and agent time over the last 7 days", actions: back }) +
        ui.asyncBlock(VI.api.get("/reports/run" + VI.api.query({ name: "User Stats" })), function (data) { return ui.reportHtml(data, "userStatsTable"); });
    }
    if (kind === "status") {
      return ui.pageHead({ icon: "users", title: "User Status", sub: "Live agent status", actions: back + '<a class="btn" href="#/realtime">' + ui.icon("reports") + " Real-Time Report</a>" }) +
        ui.asyncBlock(VI.api.get("/realtime"), function (live) {
          var statusRows = users.map(function (user) {
            var info = liveFor(user.id, live);
            return { user: user.id, name: user.name, group: user.group, status: info ? info.status : "LOGGED OUT", code: info ? info.pauseCode : "", campaign: info ? info.campaign : "", extension: info ? info.phone : (user.phone || ""), time: info ? info.time : "", calls: info ? info.calls : 0 };
          });
          return '<div class="metric-grid">' + ui.metric("Logged In", live.summary.agents) + ui.metric("Ready", live.summary.ready) + ui.metric("In Call", live.summary.incall) + ui.metric("Paused", live.summary.paused) + "</div>" +
            reportToolbar("userStatusTable", "Search user status") +
            ui.table({
              id: "userStatusTable",
              caption: "User status",
              rows: statusRows,
              rowAttributes: function (row) { return 'data-search="' + ui.escape([row.user, row.name, row.group, row.status, row.campaign].join(" ")) + '" data-group="' + ui.escape(row.group) + '" data-active="Y"'; },
              columns: [
                { label: "User", key: "user", sortType: "num" },
                { label: "Full Name", key: "name" },
                { label: "Group", key: "group" },
                { label: "Status", key: "status", render: function (row) { return '<span class="status-pill ' + ui.escape(row.status) + '">' + ui.escape(row.status + (row.code ? " " + row.code : "")) + "</span>"; } },
                { label: "Campaign", key: "campaign" },
                { label: "Phone", key: "extension" },
                { label: "Time", key: "time", className: "num" },
                { label: "Calls", key: "calls", className: "num", sortType: "num" }
              ],
              emptyMessage: "No users."
            });
        });
    }
    return ui.pageHead({ icon: "clock", title: "Time Sheet", sub: "Timeclock hours over the last 7 days", actions: back }) +
      ui.asyncBlock(VI.api.get("/reports/run" + VI.api.query({ name: "User Time Sheet" })), function (data) { return ui.reportHtml(data, "userTimeTable"); });
  }

  function focusUserSearch() {
    window.setTimeout(function () {
      var input = document.querySelector('[data-search-for="usersTable"]');
      if (input) input.focus();
    }, 40);
  }

  VI.pages.users = function (sub) {
    sub = sub || "show";
    if (sub === "stats" || sub === "status" || sub === "timesheet") return renderUserReport(sub);
    if (sub === "new") {
      window.setTimeout(function () { openUserDialog(); }, 30);
      return renderUsersPage(false);
    }
    if (sub === "copy") {
      window.setTimeout(openCopyUserDialog, 30);
      return renderUsersPage(false);
    }
    if (sub === "search") {
      focusUserSearch();
      return renderUsersPage(true);
    }
    return renderUsersPage(false);
  };
})();

