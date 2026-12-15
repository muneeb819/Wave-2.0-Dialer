(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  function openGroupDialog(group) {
    var editing = Boolean(group);
    ui.openDialog({
      title: editing ? "Modify User Group " + group.id : "Add A New User Group",
      icon: editing ? "edit" : "groups",
      body: '<div class="form-grid">' +
        ui.field({ label: "User Group", name: "id", value: editing ? group.id : "", required: !editing, disabled: editing, pattern: "[A-Za-z0-9_-]{2,30}", placeholder: "e.g. Support_Team" }) +
        ui.field({ label: "Group Name", name: "name", value: editing ? group.name : "", required: true, placeholder: "Group display name" }) +
        ui.field({ label: "Users", name: "users", type: "number", value: editing ? group.users : "0", min: 0 }) +
        ui.field({ label: "Active", name: "active", type: "number", value: editing ? group.active : "0", min: 0 }) +
        ui.field({ label: "Second Dial", name: "second", type: "number", value: editing ? group.second : "0", min: 0 }) +
        ui.field({ label: "Force Timeclock", name: "force", type: "select", value: editing ? group.force : "N", options: [{ value: "Y", label: "Yes" }, { value: "N", label: "No" }] }) +
      "</div>",
      submitLabel: editing ? "Save Group" : "Add Group",
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {
          id: editing ? group.id : String(data.get("id") || "").trim(),
          name: String(data.get("name") || "").trim(),
          users: String(data.get("users") || "0"),
          active: String(data.get("active") || "0"),
          second: String(data.get("second") || "0"),
          force: String(data.get("force") || "N")
        };
        if (!record.id || !record.name) {
          ui.showToast("User group ID and name are required.", "error");
          return false;
        }
        if (!editing && VI.data.state.groups.some(function (item) { return item.id === record.id; })) {
          ui.showToast("That user group already exists.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.groups.findIndex(function (item) { return item.id === group.id; });
          if (index !== -1) VI.data.state.groups[index] = record;
          ui.showToast("User group " + record.id + " updated.");
        } else {
          VI.data.state.groups.push(record);
          ui.showToast("User group " + record.id + " added.");
        }
        VI.data.save();
        VI.go("groups/show");
      }
    });
  }

  function openBulkGroupDialog() {
    var options = VI.data.state.groups.map(function (group) { return { value: group.id, label: group.id + " - " + group.name }; });
    ui.openDialog({
      title: "Bulk Group Change",
      icon: "groups",
      body: '<p class="dialog-intro">Move every practice user from one user group to another.</p><div class="form-grid">' +
        ui.field({ label: "From Group", name: "from", type: "select", value: options[0] ? options[0].value : "", options: options }) +
        ui.field({ label: "To Group", name: "to", type: "select", value: options[1] ? options[1].value : (options[0] ? options[0].value : ""), options: options }) +
      "</div>",
      submitLabel: "Apply Group Change",
      onSubmit: function (form) {
        var data = new FormData(form);
        var from = String(data.get("from") || "");
        var to = String(data.get("to") || "");
        if (!from || !to) {
          ui.showToast("Select both source and destination groups.", "error");
          return false;
        }
        if (from === to) {
          ui.showToast("Choose two different groups.", "error");
          return false;
        }
        var moved = 0;
        VI.data.state.users.forEach(function (user) {
          if (user.group === from) { user.group = to; moved += 1; }
        });
        var source = VI.data.state.groups.find(function (group) { return group.id === from; });
        var target = VI.data.state.groups.find(function (group) { return group.id === to; });
        if (source) source.users = Math.max(0, Number(source.users || 0) - moved);
        if (target) target.users = Number(target.users || 0) + moved;
        VI.data.save();
        ui.showToast(moved + " user" + (moved === 1 ? "" : "s") + " moved from " + from + " to " + to + ".");
        VI.go("groups/show");
      }
    });
  }

  function renderGroupsPage() {
    var groups = VI.data.state.groups;
    var table = ui.table({
      id: "userGroupsTable",
      caption: "User group listings",
      rows: groups,
      rowAttributes: function (row) { return 'data-search="' + ui.escape([row.id, row.name, row.users, row.active].join(" ")) + '"'; },
      emptyMessage: "No user groups exist.",
      columns: [
        { label: "User Group", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Group Name", key: "name" },
        { label: "Users", key: "users", className: "num", sortType: "num" },
        { label: "Active", key: "active", className: "num", sortType: "num" },
        { label: "2nd", key: "second", className: "num", sortType: "num" },
        { label: "Force Timeclock", key: "force", render: function (row) { return ui.activeBadge(row.force); } },
        { label: "Modify", sort: false, render: function (row) {
          return '<button type="button" class="row-link" data-action="edit-user-group" data-id="' + ui.escape(row.id) + '">MODIFY</button>';
        } }
      ]
    });
    return ui.pageHead({
      icon: "groups",
      title: "User Group Listings",
      sub: "Agent groups, permissions and timeclock rules",
      actions: '<a class="btn" href="#/groups/new">' + ui.icon("plus") + ' Add A New User Group</a>' +
        '<a class="btn btn-secondary" href="#/groups/bulk">' + ui.icon("users") + " Bulk Group Change</a>"
    }) +
      '<div class="action-bar">' +
        '<a href="#/groups/show">Show User Groups</a><span class="action-sep">|</span>' +
        '<a href="#/groups/new">Add A New User Group</a><span class="action-sep">|</span>' +
        '<a href="#/groups/hourly">Group Hourly Report</a><span class="action-sep">|</span>' +
        '<a href="#/groups/bulk">Bulk Group Change</a>' +
      "</div>" +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="userGroupsTable" placeholder="Search user groups" aria-label="Search user groups"></div>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="userGroupsTable">' + groups.length + "</span> groups shown</span>" +
      "</div>" + table;
  }

  function renderGroupHourlyReport() {
    var hours = [];
    for (var hour = 8; hour <= 18; hour += 1) {
      var seed = hour * 17;
      var calls = 18 + (seed % 60);
      hours.push({
        hour: String(hour).padStart(2, "0") + ":00 - " + String(hour + 1).padStart(2, "0") + ":00",
        calls: calls,
        answered: Math.max(8, calls - (seed % 9)),
        dropped: seed % 5,
        sales: seed % 4,
        wait: 4 + (seed % 28)
      });
    }
    var totalCalls = hours.reduce(function (sum, row) { return sum + row.calls; }, 0);
    var totalSales = hours.reduce(function (sum, row) { return sum + row.sales; }, 0);
    var table = ui.table({
      id: "groupHourlyTable",
      caption: "Group hourly report",
      rows: hours,
      columns: [
        { label: "Hour", key: "hour" },
        { label: "Calls", key: "calls", className: "num", sortType: "num" },
        { label: "Answered", key: "answered", className: "num", sortType: "num" },
        { label: "Dropped", key: "dropped", className: "num", sortType: "num" },
        { label: "Sales", key: "sales", className: "num", sortType: "num" },
        { label: "Avg Wait", key: "wait", className: "num", sortType: "num", render: function (row) { return ui.escape(row.wait) + "s"; } }
      ]
    });
    return ui.pageHead({
      icon: "reports",
      title: "Group Hourly Report",
      sub: "Hourly inbound activity for all user groups",
      actions: '<a class="btn btn-secondary" href="#/groups/show">' + ui.icon("arrow-left") + " Back to User Groups</a>"
    }) +
      '<div class="metric-grid">' + ui.metric("Calls", totalCalls) + ui.metric("Sales", totalSales) + ui.metric("Answer Rate", "91%") + ui.metric("Avg Wait", "14s") + "</div>" +
      table +
      '<p class="section-note mt-12">Sample hourly report for practice. Pick a different report from the Reports menu to explore more layouts.</p>';
  }

  VI.actions["edit-user-group"] = function (button) {
    var group = VI.data.state.groups.find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (group) openGroupDialog(group);
  };

  VI.pages.groups = function (sub) {
    if (sub === "new") {
      window.setTimeout(function () { openGroupDialog(); }, 30);
      return renderGroupsPage();
    }
    if (sub === "bulk") {
      window.setTimeout(openBulkGroupDialog, 30);
      return renderGroupsPage();
    }
    if (sub === "hourly") return renderGroupHourlyReport();
    return renderGroupsPage();
  };
})();
