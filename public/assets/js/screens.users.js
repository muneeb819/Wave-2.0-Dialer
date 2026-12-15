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
      : "Create a practice agent or administrator account. The user will be stored in this browser only.") + "</p>" +
      '<div class="form-grid">' +
        ui.field({ label: "User ID", name: "id", value: editing ? user.id : "", required: !editing, disabled: editing, pattern: "[0-9]{3,10}", placeholder: "e.g. 1031", hint: editing ? "The user ID cannot be changed." : "3 to 10 digits." }) +
        ui.field({ label: "Full Name", name: "name", value: editing ? user.name : "", required: true, placeholder: "Agent name" }) +
        ui.field({ label: "Password", name: "password", type: "password", value: "", required: !editing, hint: editing ? "Leave blank to keep the demo password." : "At least 4 characters." }) +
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
          active: String(formData.get("active") || "Y")
        };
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
          ui.showToast("User " + data.id + " added to the practice database.");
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
        VI.data.state.users.push({
          id: newId,
          name: newName,
          level: source.level,
          group: source.group,
          active: "Y"
        });
        VI.data.save();
        ui.showToast("Copied user " + sourceId + " to " + newId + ".");
        VI.go("users/show");
      }
    });
  }

  function userStatus(user) {
    var statuses = ["READY", "INCALL", "PAUSED", "CLOSER", "WAIT"];
    var hash = parseInt(user.id, 10) || 1;
    var status = statuses[hash % statuses.length];
    var campaigns = ["wave MVA campaign", "FE Verifiers", "fe closers", "Mva_Vetting"];
    return {
      status: status,
      campaign: campaigns[hash % campaigns.length],
      extension: user.id,
      lastCall: (hash % 3 === 0) ? "No calls today" : formatCallTime(hash)
    };
  }

  function formatCallTime(seed) {
    var hour = 8 + (seed % 9);
    var minute = String((seed * 7) % 60).padStart(2, "0");
    return hour + ":" + minute + ":" + String((seed * 13) % 60).padStart(2, "0");
  }

  function openStatusDialog(user) {
    var info = userStatus(user);
    var body = '<div class="metric-grid">' +
      ui.metric("User", ui.escape(user.id)) +
      ui.metric("Status", '<span class="badge badge-info">' + ui.escape(info.status) + "</span>") +
      ui.metric("Extension", ui.escape(info.extension)) +
      "</div>" +
      '<div class="table-wrap"><table class="data-table compact"><tbody>' +
        "<tr><th>Campaign</th><td>" + ui.escape(info.campaign) + "</td></tr>" +
        "<tr><th>User Group</th><td>" + ui.escape(user.group) + "</td></tr>" +
        "<tr><th>Last Call</th><td>" + ui.escape(info.lastCall) + "</td></tr>" +
        "<tr><th>Active</th><td>" + ui.activeBadge(user.active) + "</td></tr>" +
        "<tr><th>User Level</th><td>" + ui.escape(user.level) + "</td></tr>" +
      "</tbody></table></div>" +
      '<p class="section-note mt-12">Practice user status. A live ViciDial screen would refresh automatically.</p>';
    ui.openDialog({ title: "User Status - " + user.id, icon: "users", body: body, submitLabel: false, cancelLabel: "Close" });
  }

  function openTimeDialog(user) {
    var seed = parseInt(user.id, 10) || 1;
    var rows = [];
    for (var day = 1; day <= 4; day += 1) {
      var start = 8 + (seed % 2);
      var hours = 7 + (seed % 3);
      var date = new Date();
      date.setDate(date.getDate() - day);
      rows.push({
        date: ui.formatShortDate(date),
        start: String(start).padStart(2, "0") + ":0" + (seed % 6),
        end: String(start + hours).padStart(2, "0") + ":1" + (seed % 6),
        hours: hours + "." + (15 + (seed % 4)),
        status: day === 1 ? "Complete" : "Complete"
      });
    }
    var html = ui.table({
      id: "userTimeDialogTable",
      compact: true,
      rows: rows,
      columns: [
        { label: "Date", key: "date", sort: false },
        { label: "Start", key: "start", sort: false },
        { label: "End", key: "end", sort: false },
        { label: "Hours", key: "hours", className: "num", sort: false },
        { label: "Status", key: "status", sort: false }
      ]
    });
    ui.openDialog({
      title: "Time Sheet - " + user.id,
      icon: "clock",
      wide: true,
      submitLabel: false,
      cancelLabel: "Close",
      body: '<div class="metric-grid">' + ui.metric("User", ui.escape(user.id)) + ui.metric("Group", ui.escape(user.group)) + ui.metric("This Week", "31.5 <small>hrs</small>") + "</div>" + html
    });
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
    if (user) ui.openReport("User Stats - " + user.id + " - " + user.name);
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
      caption: "ViciDial users",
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
      footNote: "<span>Showing user records from the local practice database.</span><span>Click a column heading to sort.</span>"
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

  function userStatRows() {
    return VI.data.state.users.map(function (user, index) {
      var seed = (parseInt(user.id, 10) || 1) + index;
      var calls = 12 + (seed % 74);
      var answered = Math.max(5, calls - (seed % 6));
      var talkSeconds = 180 + (seed % 900);
      return {
        user: user.id,
        name: user.name,
        group: user.group,
        calls: calls,
        answered: answered,
        sales: seed % 9,
        talk: Math.floor(talkSeconds / 60) + ":" + String(talkSeconds % 60).padStart(2, "0"),
        pause: Math.floor((seed % 40)) + ":" + String(seed % 60).padStart(2, "0"),
        login: (6 + (seed % 4)) + ":" + String(seed % 60).padStart(2, "0")
      };
    });
  }

  function userTimeRows() {
    return VI.data.state.users.map(function (user, index) {
      var seed = (parseInt(user.id, 10) || 1) + index;
      var startHour = 8 + (seed % 3);
      var hours = 6 + (seed % 4);
      return {
        user: user.id,
        name: user.name,
        start: String(startHour).padStart(2, "0") + ":" + String(seed % 60).padStart(2, "0"),
        end: String(startHour + hours).padStart(2, "0") + ":" + String((seed * 3) % 60).padStart(2, "0"),
        hours: hours + "." + (10 + (seed % 8)) + " hrs",
        pause: (seed % 46) + " min",
        status: "Complete"
      };
    });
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
    var note = '<p class="section-note">Generated sample data for interface practice. Use the search box to narrow the list.</p>';
    if (kind === "stats") {
      var rows = userStatRows();
      var totalCalls = rows.reduce(function (sum, row) { return sum + row.calls; }, 0);
      var totalSales = rows.reduce(function (sum, row) { return sum + row.sales; }, 0);
      return ui.pageHead({ icon: "reports", title: "User Stats", sub: "Calls, sales and talk time by user", actions: back }) +
        '<div class="metric-grid">' + ui.metric("Users", users.length) + ui.metric("Calls", totalCalls) + ui.metric("Sales", totalSales) + ui.metric("Avg Talk", "3:42") + "</div>" +
        reportToolbar("userStatsTable", "Search user stats") +
        ui.table({
          id: "userStatsTable",
          caption: "User statistics",
          rows: rows,
          rowAttributes: function (row) { return 'data-search="' + ui.escape([row.user, row.name, row.group].join(" ")) + '" data-group="' + ui.escape(row.group) + '" data-active="Y"'; },
          columns: [
            { label: "User", key: "user", sortType: "num" },
            { label: "Full Name", key: "name" },
            { label: "Group", key: "group" },
            { label: "Calls", key: "calls", className: "num", sortType: "num" },
            { label: "Answered", key: "answered", className: "num", sortType: "num" },
            { label: "Sales", key: "sales", className: "num", sortType: "num" },
            { label: "Talk Time", key: "talk", className: "num" },
            { label: "Pause Time", key: "pause", className: "num" },
            { label: "Login Time", key: "login", className: "num" }
          ],
          emptyMessage: "No statistics are available."
        }) + note;
    }
    if (kind === "status") {
      var statusRows = users.map(function (user) {
        var info = userStatus(user);
        return { user: user.id, name: user.name, group: user.group, status: info.status, campaign: info.campaign, extension: info.extension, last: info.lastCall };
      });
      return ui.pageHead({ icon: "users", title: "User Status", sub: "Real-time status snapshot", actions: back }) +
        '<div class="metric-grid">' + ui.metric("Ready", statusRows.filter(function (r) { return r.status === "READY"; }).length) +
          ui.metric("In Call", statusRows.filter(function (r) { return r.status === "INCALL"; }).length) +
          ui.metric("Paused", statusRows.filter(function (r) { return r.status === "PAUSED"; }).length) +
          ui.metric("Users", users.length) + "</div>" +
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
            { label: "Status", key: "status", render: function (row) { return '<span class="badge ' + (row.status === "READY" ? "badge-yes" : row.status === "PAUSED" ? "badge-warn" : "badge-info") + '">' + ui.escape(row.status) + "</span>"; } },
            { label: "Campaign", key: "campaign" },
            { label: "Extension", key: "extension", className: "num" },
            { label: "Last Call", key: "last", className: "num" }
          ],
          emptyMessage: "No user status records."
        }) + note;
    }
    var timeRows = userTimeRows();
    return ui.pageHead({ icon: "clock", title: "Time Sheet", sub: "Recorded shifts for practice users", actions: back }) +
      '<div class="metric-grid">' + ui.metric("Users", users.length) + ui.metric("Hours", "31.5", "average") + ui.metric("Complete", users.length) + ui.metric("Open Shifts", "0") + "</div>" +
      reportToolbar("userTimeTable", "Search time sheets") +
      ui.table({
        id: "userTimeTable",
        caption: "User time sheets",
        rows: timeRows,
        rowAttributes: function (row) { return 'data-search="' + ui.escape([row.user, row.name].join(" ")) + '" data-active="Y"'; },
        columns: [
          { label: "User", key: "user", sortType: "num" },
          { label: "Full Name", key: "name" },
          { label: "Shift Start", key: "start", className: "num" },
          { label: "Shift End", key: "end", className: "num" },
          { label: "Total", key: "hours", className: "num" },
          { label: "Pause", key: "pause", className: "num" },
          { label: "Status", key: "status", render: function (row) { return '<span class="badge badge-yes">' + ui.escape(row.status) + "</span>"; } }
        ],
        emptyMessage: "No time sheet records found."
      }) + note;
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

