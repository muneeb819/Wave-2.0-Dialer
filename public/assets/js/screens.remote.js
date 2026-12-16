(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  function campaignOptions() {
    return VI.data.state.campaigns.map(function (campaign) {
      return { value: campaign.id, label: campaign.id + " - " + campaign.name };
    });
  }

  function remoteGroupOptions(current) {
    var groups = ["---ALL---"].concat(VI.data.state.groups.map(function (group) { return group.id; }));
    if (current && groups.indexOf(current) === -1) groups.push(current);
    return groups.map(function (group) { return { value: group, label: group }; });
  }

  function openRemoteAgentDialog(agent) {
    var editing = Boolean(agent);
    ui.openDialog({
      title: editing ? "Modify Remote Agent " + agent.user : "Add New Remote Agents",
      icon: "remote",
      body: '<p class="dialog-intro">A remote agent is an outside phone (mobile, landline or another PBX) that the dialer calls for each answered lead. While ACTIVE it counts as a ready agent in its campaign and every call is logged as status RA unless the campaign has a different default.</p><div class="form-grid">' +
        ui.field({ label: "User", name: "user", value: editing ? agent.user : "", required: true, pattern: "[A-Za-z0-9_.-]{2,20}", disabled: editing, placeholder: "e.g. 1040", hint: "An existing user ID." }) +
        ui.field({ label: "Lines", name: "lines", type: "number", value: editing ? agent.lines : "1", min: 1, max: 50, hint: "Simultaneous calls. Each line counts as one agent." }) +
        ui.field({ label: "Server", name: "server", type: "select", value: editing ? agent.server : ((VI.data.state.admin.servers[0] || {}).id || ""), options: ui.optionsFrom(VI.data.state.admin.servers) }) +
        ui.field({ label: "Number To Call", name: "conf", value: editing ? agent.conf : "", pattern: "[0-9]{0,20}", placeholder: "4155550123", hint: "Dialed through the default carrier." }) +
        ui.field({ label: "Dial String (optional)", name: "dialString", value: editing ? agent.dialString || "" : "", placeholder: "PJSIP/{number}@mytrunk", hint: "Overrides the carrier. {number} is replaced with the number above." }) +
        ui.field({ label: "Group", name: "group", type: "select", value: editing ? agent.group : "---ALL---", options: remoteGroupOptions(editing ? agent.group : "---ALL---") }) +
        ui.field({ label: "Status", name: "status", type: "select", value: editing ? agent.status : "ACTIVE", options: ["ACTIVE", "INACTIVE"] }) +
        ui.field({ label: "Campaign", name: "campaign", type: "select", value: editing ? agent.campaign : (VI.data.state.campaigns[0] ? VI.data.state.campaigns[0].id : ""), options: campaignOptions(), span: true }) +
      "</div>",
      submitLabel: editing ? "Save Agent" : "Add Remote Agent",
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {
          user: editing ? agent.user : String(data.get("user") || "").trim(),
          lines: String(data.get("lines") || "1"),
          server: String(data.get("server") || ""),
          dialString: String(data.get("dialString") || "").trim(),
          conf: String(data.get("conf") || ""),
          group: String(data.get("group") || "---ALL---"),
          status: String(data.get("status") || "ACTIVE"),
          campaign: String(data.get("campaign") || "")
        };
        if (!record.user) {
          ui.showToast("User ID is required.", "error");
          return false;
        }
        if (!editing && VI.data.state.remoteAgents.some(function (item) { return item.user === record.user; })) {
          ui.showToast("That remote agent already exists.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.remoteAgents.findIndex(function (item) { return item.user === agent.user; });
          if (index !== -1) VI.data.state.remoteAgents[index] = Object.assign({}, agent, record);
          ui.showToast("Remote agent " + record.user + " updated.");
        } else {
          VI.data.state.remoteAgents.push(record);
          ui.showToast("Remote agent " + record.user + " added.");
        }
        VI.data.save();
        VI.go("remote-agents/show");
      }
    });
  }

  function openExtensionGroupDialog(group) {
    var editing = Boolean(group);
    ui.openDialog({
      title: editing ? "Modify Extension Group " + group.id : "Add Extension Group",
      icon: "phone",
      body: '<div class="form-grid">' +
        ui.field({ label: "Extension Group ID", name: "id", value: editing ? group.id : "", required: !editing, disabled: editing, pattern: "[A-Za-z0-9_-]{2,30}" }) +
        ui.field({ label: "Group Name", name: "name", value: editing ? group.name : "", required: true }) +
        ui.field({ label: "Extensions", name: "extensions", type: "number", value: editing ? group.extensions : "0", min: 0, hint: "Number of extensions in this group." }) +
      "</div>",
      submitLabel: editing ? "Save Group" : "Add Extension Group",
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {
          id: editing ? group.id : String(data.get("id") || "").trim(),
          name: String(data.get("name") || "").trim(),
          extensions: String(data.get("extensions") || "0")
        };
        if (!record.id || !record.name) {
          ui.showToast("Extension group ID and name are required.", "error");
          return false;
        }
        if (!editing && VI.data.state.extensionGroups.some(function (item) { return item.id === record.id; })) {
          ui.showToast("That extension group already exists.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.extensionGroups.findIndex(function (item) { return item.id === group.id; });
          if (index !== -1) VI.data.state.extensionGroups[index] = record;
          ui.showToast("Extension group updated.");
        } else {
          VI.data.state.extensionGroups.push(record);
          ui.showToast("Extension group " + record.id + " added.");
        }
        VI.data.save();
        VI.go("remote-agents/extensions");
      }
    });
  }

  function renderRemoteAgentsPage() {
    var agents = VI.data.state.remoteAgents;
    var table = ui.table({
      id: "remoteAgentsTable",
      caption: "Remote agent listings",
      rows: agents,
      rowAttributes: function (row) { return 'data-search="' + ui.escape([row.user, row.group, row.server, row.status, row.campaign].join(" ")) + '"'; },
      emptyMessage: "No remote agents are defined. Use Add New Remote Agents to create one.",
      columns: [
        { label: "User", key: "user" },
        { label: "Lines", key: "lines", className: "num", sortType: "num" },
        { label: "Server", key: "server" },
        { label: "Number", key: "conf" },
        { label: "Group", key: "group" },
        { label: "Status", key: "status", render: function (row) { return ui.badge(row.status, { label: row.status }); } },
        { label: "Campaign", key: "campaign" },
        { label: "Modify", sort: false, render: function (row) {
          return '<button type="button" class="row-link" data-action="edit-remote-agent" data-user="' + ui.escape(row.user) + '">MODIFY</button>';
        } }
      ]
    });
    return ui.pageHead({
      icon: "remote",
      title: "Remote Agent Listings",
      sub: "Remote agents and conference extensions",
      actions: '<a class="btn" href="#/remote-agents/new">' + ui.icon("plus") + ' Add New Remote Agents</a>'
    }) +
      '<div class="action-bar">' +
        '<a href="#/remote-agents/show">Show Remote Agents</a><span class="action-sep">|</span>' +
        '<a href="#/remote-agents/new">Add New Remote Agents</a><span class="action-sep">|</span>' +
        '<a href="#/remote-agents/extensions">Show Extension Groups</a><span class="action-sep">|</span>' +
        '<a href="#/remote-agents/extensions/new">Add Extension Group</a>' +
      "</div>" +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="remoteAgentsTable" placeholder="Search remote agents" aria-label="Search remote agents"></div>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="remoteAgentsTable">' + agents.length + "</span> agents</span>" +
      "</div>" + table;
  }

  function renderExtensionGroupsPage() {
    var groups = VI.data.state.extensionGroups;
    var table = ui.table({
      id: "extensionGroupsTable",
      compact: true,
      caption: "Extension group listings",
      rows: groups,
      rowAttributes: function (row) { return 'data-search="' + ui.escape([row.id, row.name].join(" ")) + '"'; },
      emptyMessage: "No extension groups are defined.",
      columns: [
        { label: "Extension Group", key: "id" },
        { label: "Group Name", key: "name" },
        { label: "Extensions", key: "extensions", className: "num", sortType: "num" },
        { label: "Modify", sort: false, render: function (row) {
          return '<button type="button" class="row-link" data-action="edit-extension-group" data-id="' + ui.escape(row.id) + '">MODIFY</button>';
        } }
      ]
    });
    return ui.pageHead({
      icon: "remote",
      title: "Extension Group Listings",
      sub: "Grouped remote extensions",
      actions: '<a class="btn btn-secondary" href="#/remote-agents/show">' + ui.icon("arrow-left") + ' Back to Remote Agents</a>' +
        '<a class="btn" href="#/remote-agents/extensions/new">' + ui.icon("plus") + " Add Extension Group</a>"
    }) +
      '<div class="action-bar"><a href="#/remote-agents/extensions">Show Extension Groups</a><span class="action-sep">|</span><a href="#/remote-agents/extensions/new">Add Extension Group</a></div>' +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="extensionGroupsTable" placeholder="Search extension groups" aria-label="Search extension groups"></div>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="extensionGroupsTable">' + groups.length + "</span> groups</span>" +
      "</div>" + table;
  }

  VI.actions["edit-remote-agent"] = function (button) {
    var agent = VI.data.state.remoteAgents.find(function (item) { return item.user === button.getAttribute("data-user"); });
    if (agent) openRemoteAgentDialog(agent);
  };
  VI.actions["edit-extension-group"] = function (button) {
    var group = VI.data.state.extensionGroups.find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (group) openExtensionGroupDialog(group);
  };

  VI.pages["remote-agents"] = function (sub) {
    if (sub === "extensions") return renderExtensionGroupsPage();
    if (sub === "extensions/new") {
      window.setTimeout(function () { openExtensionGroupDialog(); }, 30);
      return renderExtensionGroupsPage();
    }
    if (sub === "new") {
      window.setTimeout(function () { openRemoteAgentDialog(); }, 30);
      return renderRemoteAgentsPage();
    }
    return renderRemoteAgentsPage();
  };
})();
