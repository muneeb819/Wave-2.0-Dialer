(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  var YN = [{ value: "Y", label: "Y" }, { value: "N", label: "N" }];

  function idOptions(rows, labelKey) {
    return (rows || []).map(function (row) { return { value: row.id, label: row.id + (row[labelKey || "name"] ? " - " + row[labelKey || "name"] : "") }; });
  }
  function reportNames() {
    var seen = {};
    return (VI.reportNames || []).concat(["User Group Hourly Report"]).filter(function (n) { if (seen[n]) return false; seen[n] = true; return true; });
  }

  // The VICIdial "Modify a Users Group" page, field for field. Every setting is enforced by the server.
  function groupSpec(editing) {
    var st = VI.data.state;
    var admin = st.admin || {};
    var groups = idOptions(st.groups);
    var ipLists = [{ value: "---DISABLED---", label: "---DISABLED---" }].concat(idOptions(admin.ipLists));
    return [
      { section: "User Group" },
      { name: "id", label: "User Group", required: !editing, disabled: editing, pattern: "[A-Za-z0-9_-]{2,30}", placeholder: "e.g. Support_Team" },
      { name: "name", label: "Description", required: true, placeholder: "Group description" },
      { name: "force", label: "Force Timeclock Login", type: "select", value: "N", options: ["N", "Y", "ADMIN_EXEMPT"], hint: "Users must clock in on the Timeclock before they can log in to a campaign. ADMIN_EXEMPT lets level 8 and 9 users skip it." },
      { name: "shiftEnforcement", label: "Shift Enforcement", type: "select", value: "OFF", options: ["OFF", "START", "ALL", "ADMIN_EXEMPT"], hint: "START: agents can only log in during a group shift. ALL: also logged out when the shift ends. ADMIN_EXEMPT: ALL, but level 8 and 9 are exempt." },
      { name: "second", label: "Second Dial", type: "number", value: "0", min: 0 },
      { name: "campaigns", label: "Allowed Campaigns", type: "checks", span: true, value: "---ALL---",
        options: [{ value: "---ALL---", label: "ALL-CAMPAIGNS - USERS CAN VIEW ANY CAMPAIGN" }].concat(idOptions(st.campaigns)),
        hint: "Campaigns users in this group can log in to and administer." },
      { name: "shifts", label: "Group Shifts", type: "checks", span: true, value: "", options: idOptions(admin.shifts), hint: "Shifts used by Shift Enforcement. Set them up under Admin > Shifts." },
      { section: "Agent Screen" },
      { name: "statusGroups", label: "Agent Status Viewable Groups", type: "checks", span: true, value: "---ALL---",
        options: [{ value: "---ALL---", label: "ALL-GROUPS - Users can view any user group" }, { value: "CAMPAIGN-AGENTS", label: "CAMPAIGN-AGENTS - Agents in the same campaign" },
          { value: "NOT-LOGGED-IN-AGENTS", label: "NOT-LOGGED-IN-AGENTS - Also show agents who are logged out" }].concat(groups),
        hint: "Which agents show in the agent screen's Agents view. Leave all unchecked to turn the view off." },
      { name: "statusViewTime", label: "Agent Status View Time", type: "select", value: "N", options: YN, hint: "Show how long each agent has been in their status." },
      { name: "callLogView", label: "Agent Call Log View", type: "select", value: "N", options: YN, hint: "Agents can see their own calls from today." },
      { name: "fullscreen", label: "Agent Fullscreen", type: "select", value: "N", options: YN, hint: "The agent screen opens full screen." },
      { name: "chatGroups", label: "Agent Allowed Chat Groups", type: "checks", span: true, value: "---ALL---",
        options: [{ value: "---ALL---", label: "ALL-GROUPS - Chat with any user group" }].concat(groups) },
      { section: "Agent Allowed Transfers" },
      { name: "xferConsultative", label: "Agent Transfer Consultative", type: "select", value: "Y", options: YN, hint: "Leave a 3-way call so the customer and the third party keep talking." },
      { name: "xferDialOverride", label: "Agent Transfer Dial Override", type: "select", value: "Y", options: YN, hint: "Type any number. With N, agents can only use the campaign's transfer presets." },
      { name: "xferVoicemail", label: "Agent Transfer Voicemail Message", type: "select", value: "Y", options: YN, hint: "Play the campaign's answering machine message to the customer and hang up." },
      { name: "xferBlind", label: "Agent Transfer Blind", type: "select", value: "Y", options: YN },
      { name: "xferDialWithCustomer", label: "Agent Transfer Dial With Customer", type: "select", value: "Y", options: YN, hint: "Dial a third party with the customer on the line (3-way)." },
      { name: "xferParkCustomerDial", label: "Agent Transfer Park Customer Dial", type: "select", value: "Y", options: YN, hint: "Put the customer on hold, then dial a third party." },
      { name: "xferPark3way", label: "Agent 3-Way Park Customer", type: "select", value: "Y", options: YN, hint: "Park and grab the customer during a call." },
      { section: "Administration" },
      { name: "reports", label: "Allowed Reports", type: "checks", joiner: ",", span: true, value: "ALL REPORTS",
        options: [{ value: "ALL REPORTS", label: "ALL REPORTS" }].concat(reportNames()) },
      { name: "adminGroups", label: "Admin Viewable Groups", type: "checks", span: true, value: "---ALL---",
        options: [{ value: "---ALL---", label: "---ALL--- - Manage any user group" }].concat(groups), hint: "User groups that managers in this group can see and edit." },
      { name: "adminCallTimes", label: "Admin Viewable Call Times", type: "checks", span: true, value: "---ALL---",
        options: [{ value: "---ALL---", label: "---ALL--- - Any call time" }].concat(idOptions(admin.callTimes)) },
      { name: "adminIpList", label: "Admin IP List", type: "select", value: "---DISABLED---", options: ipLists, hint: "Admin screens only from these addresses (Admin > IP Lists)." },
      { name: "agentIpList", label: "Agent IP List", type: "select", value: "---DISABLED---", options: ipLists, hint: "Agent login only from these addresses." },
      { name: "apiIpList", label: "API IP List", type: "select", value: "---DISABLED---", options: ipLists, hint: "Any API use only from these addresses." },
      { section: "Web Phone" },
      { name: "webphoneUrl", label: "Webphone URL Override", span: true, value: "", placeholder: "wss://pbx.example.com:8089/ws", pattern: "wss?://[A-Za-z0-9.:/_-]+", hint: "Leave blank to use the system web phone address." },
      { name: "webphoneDialpad", label: "Webphone Dialpad Override", type: "select", value: "DISABLED", options: ["DISABLED", "Y", "N", "TOGGLE", "TOGGLE_OFF"] },
      { name: "webphoneAutoAnswer", label: "Webphone Auto-Answer Override", type: "select", value: "DISABLED", options: ["DISABLED", "Y", "N"] }
    ];
  }

  function openGroupDialog(group) {
    var editing = Boolean(group);
    var spec = groupSpec(editing);
    ui.openDialog({
      title: editing ? "Modify A Users Group Entry: " + group.id : "Add A New User Group",
      icon: editing ? "edit" : "groups",
      wide: true,
      body: '<div class="form-grid">' + ui.specFields(spec, group || null) + "</div>",
      submitLabel: editing ? "Save Group" : "Add Group",
      onSubmit: function (form) {
        var record = ui.readSpec(spec, form);
        if (editing) record = Object.assign({}, group, record, { id: group.id });
        else record.id = String(record.id || "").trim();
        ["campaigns", "statusGroups", "chatGroups", "adminGroups", "adminCallTimes"].forEach(function (key) {
          // ALL wins over a list of individual entries
          if ((" " + record[key] + " ").indexOf(" ---ALL--- ") !== -1) record[key] = "---ALL---";
        });
        if (/(^|,)ALL REPORTS(,|$)/.test(record.reports)) record.reports = "ALL REPORTS";
        if (!record.id || !record.name) {
          ui.showToast("User group ID and description are required.", "error");
          return false;
        }
        if (!editing && VI.data.state.groups.some(function (item) { return item.id === record.id; })) {
          ui.showToast("That user group already exists.", "error");
          return false;
        }
        if (record.shiftEnforcement !== "OFF" && !record.shifts) {
          ui.showToast("Choose at least one Group Shift for Shift Enforcement.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.groups.findIndex(function (item) { return item.id === group.id; });
          if (index !== -1) VI.data.state.groups[index] = record;
          ui.showToast("User group " + record.id + " saved.");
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
      body: '<p class="dialog-intro">Move every user in one user group to another group.</p><div class="form-grid">' +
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
        VI.api.post("/groups/bulk-change", { from: from, to: to }).then(function (res) {
          ui.showToast((res.moved || 0) + " user" + (res.moved === 1 ? "" : "s") + " moved from " + from + " to " + to + ".");
          VI.data.reset();
        }).catch(function (error) { ui.showToast(error.message, "error"); });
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
        { label: "Active Users", key: "active", className: "num", sortType: "num" },
        { label: "Force Timeclock", key: "force", render: function (row) { return row.force === "N" ? ui.activeBadge("N") : ui.escape(row.force === "Y" ? "Y" : row.force); } },
        { label: "Shift Enforcement", key: "shiftEnforcement" },
        { label: "Allowed Campaigns", key: "campaigns", render: function (row) { var c = String(row.campaigns || ""); return ui.escape(c === "---ALL---" ? "ALL" : (c.length > 40 ? c.slice(0, 40) + "..." : c || "(none)")); } },
        { label: "Transfers", sort: false, render: function (row) {
          var t = [["Blind", row.xferBlind], ["3-Way", row.xferDialWithCustomer], ["Park", row.xferParkCustomerDial], ["VM", row.xferVoicemail]]
            .filter(function (x) { return x[1] !== "N"; }).map(function (x) { return x[0]; });
          return ui.escape(t.join(", ") || "none");
        } },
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
    return ui.pageHead({
      icon: "reports",
      title: "Group Hourly Report",
      sub: "Calls handled per hour by each user group (today)",
      actions: '<a class="btn btn-secondary" href="#/groups/show">' + ui.icon("arrow-left") + " Back to User Groups</a>" +
        '<button type="button" class="btn" data-action="open-report" data-report="User Group Hourly Report">' + ui.icon("reports") + " Other dates</button>"
    }) + ui.asyncBlock(VI.api.get("/reports/run" + VI.api.query({ name: "User Group Hourly Report" })), function (data) { return ui.reportHtml(data, "groupHourlyTable"); });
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
