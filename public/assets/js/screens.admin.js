(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  function cols(list) {
    return list.map(function (item) {
      if (typeof item === "string") return { key: item.toLowerCase().replace(/[^a-z0-9]+/g, ""), label: item };
      return item;
    });
  }

  var adminCatalog = {
    "call-times": {
      dataKey: "callTimes", title: "Call Times", icon: "clock", description: "Define the hours when agents can receive calls.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "start", label: "Start" }, { key: "end", label: "Stop" }, { key: "active", label: "Active" }])
    },
    shifts: {
      dataKey: "shifts", title: "Shifts", icon: "calendar", description: "Agent shifts used by timeclock reports.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "start", label: "Start" }, { key: "end", label: "Stop" }])
    },
    phones: {
      dataKey: "phones", title: "Phones", icon: "phone", description: "Registered agent phone extensions.",
      columns: cols([{ key: "id", label: "Extension" }, { key: "name", label: "Name" }, { key: "server", label: "Server" }, { key: "status", label: "Status" }])
    },
    templates: {
      dataKey: "templates", title: "Templates", icon: "scripts", description: "Reusable agent screen and campaign templates.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "type", label: "Type" }])
    },
    carriers: {
      dataKey: "carriers", title: "Carriers", icon: "carrier", description: "SIP carriers and outbound trunks.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "protocol", label: "Protocol" }, { key: "active", label: "Active" }])
    },
    servers: {
      dataKey: "servers", title: "Servers", icon: "server", description: "Asterisk and database server inventory.",
      columns: cols([{ key: "id", label: "Server" }, { key: "name", label: "Name" }, { key: "ip", label: "IP" }, { key: "active", label: "Active" }, { key: "load", label: "Load" }])
    },
    conferences: {
      dataKey: "conferences", title: "Conferences", icon: "conference", description: "Conference rooms used for remote agents and transfers.",
      columns: cols([{ key: "id", label: "Extension" }, { key: "name", label: "Name" }, { key: "server", label: "Server" }])
    },
    "system-settings": {
      dataKey: "systemSettings", title: "System Settings", icon: "settings", description: "Global system values used throughout this practice install.",
      columns: cols([{ key: "id", label: "Setting ID" }, { key: "name", label: "Setting" }, { key: "value", label: "Value" }])
    },
    "screen-labels": {
      dataKey: "screenLabels", title: "Screen Labels", icon: "screen", description: "Label sets applied to agent and admin screens.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "value", label: "Value" }])
    },
    "screen-colors": {
      dataKey: "screenColors", title: "Screen Colors", icon: "palette", description: "Color palettes for agent and admin screens.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "value", label: "Value" }])
    },
    "system-statuses": {
      dataKey: "systemStatuses", title: "System Statuses", icon: "check", description: "System-wide dispositions and selectable call outcomes.",
      columns: cols([{ key: "id", label: "Status" }, { key: "name", label: "Description" }, { key: "selectable", label: "Selectable" }])
    },
    "status-groups": {
      dataKey: "statusGroups", title: "Status Groups", icon: "lists", description: "Grouped statuses used in reporting and call routing.",
      columns: cols([{ key: "id", label: "Status Group" }, { key: "name", label: "Name" }, { key: "statuses", label: "Statuses" }])
    },
    "cid-groups": {
      dataKey: "cidGroups", title: "CID Groups", icon: "phone", description: "Caller ID number groups.",
      columns: cols([{ key: "id", label: "CID Group" }, { key: "name", label: "Name" }, { key: "numbers", label: "Numbers" }])
    },
    voicemail: {
      dataKey: "voicemail", title: "Voicemail", icon: "mail", description: "Voicemail boxes and their servers.",
      columns: cols([{ key: "id", label: "Voicemail ID" }, { key: "name", label: "Name" }, { key: "server", label: "Server" }, { key: "active", label: "Active" }])
    },
    "audio-store": {
      dataKey: "audioStore", title: "Audio Store", icon: "audio", description: "Prompts and audio files available on the server.",
      columns: cols([{ key: "id", label: "Audio ID" }, { key: "name", label: "File Name" }, { key: "date", label: "Added" }])
    },
    "music-on-hold": {
      dataKey: "musicOnHold", title: "Music On Hold", icon: "audio", description: "Music-on-hold selections for inbound calls.",
      columns: cols([{ key: "id", label: "MOH ID" }, { key: "name", label: "Name" }, { key: "active", label: "Active" }])
    },
    "vm-message-groups": {
      dataKey: "vmMessageGroups", title: "VM Message Groups", icon: "mail", description: "Voicemail message groups.",
      columns: cols([{ key: "id", label: "Message Group" }, { key: "name", label: "Name" }, { key: "messages", label: "Messages" }])
    },
    "settings-containers": {
      dataKey: "settingsContainers", title: "Settings Containers", icon: "box", description: "Containers that bundle related system settings.",
      columns: cols([{ key: "id", label: "Container ID" }, { key: "name", label: "Name" }, { key: "entries", label: "Entries" }])
    },
    "ip-lists": {
      dataKey: "ipLists", title: "IP Lists", icon: "network", description: "Allowed and denied IP address lists.",
      columns: cols([{ key: "id", label: "List ID" }, { key: "name", label: "Name" }, { key: "entries", label: "Entries" }])
    },
    "queue-groups": {
      dataKey: "queueGroups", title: "Queue Groups", icon: "queue", description: "Queue groupings used by inbound reports.",
      columns: cols([{ key: "id", label: "Queue Group" }, { key: "name", label: "Name" }, { key: "active", label: "Active" }])
    }
  };

  var adminTileOrder = [
    { key: "call-times" }, { key: "conferences" }, { key: "voicemail" }, { key: "settings-containers" },
    { key: "shifts" }, { key: "system-settings" }, { key: "audio-store" }, { key: "ip-lists" },
    { key: "phones" }, { key: "screen-labels", label: "Agent Screen Labels" }, { key: "music-on-hold" }, { key: "queue-groups" },
    { key: "templates" }, { key: "screen-colors" }, { key: "vm-message-groups" },
    { key: "carriers" }, { key: "system-statuses" },
    { key: "servers" }, { key: "status-groups" },
    { key: "cid-groups" }
  ];

  var adminNav = [
    { key: "call-times", label: "Call Times" },
    { key: "shifts", label: "Shifts" },
    { key: "phones", label: "Phones" },
    { key: "templates", label: "Templates" },
    { key: "carriers", label: "Carriers" },
    { key: "servers", label: "Servers" },
    { key: "conferences", label: "Conferences" },
    { key: "system-settings", label: "System Settings" },
    { key: "screen-labels", label: "Screen Labels" },
    { key: "screen-colors", label: "Screen Colors" },
    { key: "system-statuses", label: "System Statuses" },
    { key: "status-groups", label: "Status Groups" },
    { key: "cid-groups", label: "CID Groups" },
    { key: "voicemail", label: "Voicemail" },
    { key: "audio-store", label: "Audio Store" },
    { key: "music-on-hold", label: "Music On Hold" },
    { key: "vm-message-groups", label: "VM Message Groups" },
    { key: "settings-containers", label: "Settings Containers" },
    { key: "ip-lists", label: "IP Lists" },
    { key: "queue-groups", label: "Queue Groups" }
  ];

  function renderAdminTiles() {
    var tiles = adminTileOrder.map(function (tile) {
      var meta = adminCatalog[tile.key];
      return '<a class="admin-tile" href="#/admin/' + tile.key + '">' +
        '<span class="admin-tile-icon">' + ui.icon(meta.icon) + "</span>" +
        '<span><span class="admin-tile-label">' + ui.escape(tile.label || meta.title) + "</span>" +
        '<span class="admin-tile-note">' + ui.escape(meta.description) + "</span></span>" +
      "</a>";
    }).join("");
    return ui.pageHead({
      icon: "admin",
      title: "Administration",
      sub: "Server, dial plan and system configuration"
    }) +
      '<div class="admin-grid">' + tiles + "</div>" +
      '<p class="section-note mt-12">All administration modules are practice screens. Changes are stored in this browser and can be reset from the sidebar.</p>';
  }

  VI.adminCatalog = adminCatalog;
  VI.adminNav = adminNav;
  VI.adminTiles = adminTileOrder;
  VI.renderAdminTiles = renderAdminTiles;

  function adminTableId(key) {
    return "admin" + key.replace(/[^a-z0-9]/gi, "") + "Table";
  }

  function openAdminRecordDialog(key, record) {
    var meta = adminCatalog[key];
    var editing = Boolean(record);
    if (!meta) return;
    var fields = meta.columns.map(function (column) {
      var isYesNo = column.key === "active" || column.key === "selectable";
      return ui.field({
        label: column.label,
        name: column.key,
        type: isYesNo ? "select" : "text",
        options: isYesNo ? [{ value: "Y", label: "Yes" }, { value: "N", label: "No" }] : null,
        value: editing ? record[column.key] : (isYesNo ? "Y" : ""),
        required: column.key === "id" || (column.key === "name" && meta.columns.some(function (item) { return item.key === "name"; })),
        disabled: editing && column.key === "id"
      });
    }).join("");
    ui.openDialog({
      title: (editing ? "Modify " : "Add ") + meta.title.replace(/s$/, "") + " Record",
      icon: editing ? "edit" : meta.icon,
      body: '<p class="dialog-intro">' + ui.escape(meta.description) + "</p><div class=\"form-grid\">" + fields + "</div>",
      submitLabel: editing ? "Save Changes" : "Add Record",
      onSubmit: function (form) {
        var data = new FormData(form);
        var values = {};
        meta.columns.forEach(function (column) {
          values[column.key] = String(data.get(column.key) || "").trim();
        });
        if (!values.id) {
          ui.showToast("An ID is required.", "error");
          return false;
        }
        var rows = VI.data.state.admin[meta.dataKey];
        if (!editing && rows.some(function (item) { return item.id === values.id; })) {
          ui.showToast("That ID already exists.", "error");
          return false;
        }
        if (editing) {
          var index = rows.findIndex(function (item) { return item.id === record.id; });
          if (index !== -1) rows[index] = values;
          ui.showToast(meta.title + " record updated.");
        } else {
          rows.push(values);
          ui.showToast(meta.title + " record added.");
        }
        VI.data.save();
        VI.go("admin/" + key);
      }
    });
  }

  function renderAdminRecordPage(key) {
    var meta = adminCatalog[key];
    if (!meta) return renderAdminTiles();
    var rows = VI.data.state.admin[meta.dataKey];
    var tableId = adminTableId(key);
    var table = ui.table({
      id: tableId,
      caption: meta.title,
      rows: rows,
      emptyMessage: "No records are configured in " + meta.title + ".",
      rowAttributes: function (row) {
        return 'data-search="' + ui.escape(meta.columns.map(function (column) { return row[column.key]; }).join(" ")) + '"';
      },
      actionsHeader: "Modify",
      columns: meta.columns.map(function (column) {
        return {
          label: column.label,
          key: column.key,
          className: column.key === "load" || column.key === "entries" || column.key === "messages" ? "num" : "",
          sortType: "text",
          render: column.key === "active" || column.key === "selectable"
            ? function (row) { return ui.activeBadge(row[column.key]); }
            : undefined
        };
      }),
      actions: function (row) {
        return '<button type="button" class="row-link" data-action="edit-admin-record" data-key="' + key + '" data-id="' + ui.escape(row.id) + '">MODIFY</button>';
      }
    });
    return ui.pageHead({
      icon: meta.icon,
      title: meta.title,
      sub: "Administration",
      actions: '<a class="btn btn-secondary" href="#/admin">' + ui.icon("arrow-left") + ' Administration</a>' +
        '<button type="button" class="btn" data-action="add-admin-record" data-key="' + key + '">' + ui.icon("plus") + " Add Record</button>"
    }) +
      '<p class="section-note">' + ui.escape(meta.description) + "</p>" +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="' + tableId + '" placeholder="Search ' + ui.escape(meta.title.toLowerCase()) + '" aria-label="Search records"></div>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="' + tableId + '">' + rows.length + "</span> records</span>" +
      "</div>" + table +
      '<p class="section-note mt-12">Changes are saved locally for practice. This screen is not connected to a live ViciDial server.</p>';
  }

  VI.actions["edit-admin-record"] = function (button) {
    var key = button.getAttribute("data-key");
    var meta = adminCatalog[key];
    if (!meta) return;
    var record = VI.data.state.admin[meta.dataKey].find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (record) openAdminRecordDialog(key, record);
  };
  VI.actions["add-admin-record"] = function (button) {
    openAdminRecordDialog(button.getAttribute("data-key"));
  };

  VI.pages.admin = function (sub) {
    if (!sub) return renderAdminTiles();
    if (!adminCatalog[sub]) return renderAdminTiles();
    return renderAdminRecordPage(sub);
  };
})();
