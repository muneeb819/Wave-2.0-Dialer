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
      dataKey: "shifts", title: "Shifts", icon: "calendar", description: "Agent shifts, used by user group Shift Enforcement and timeclock reports.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "start", label: "Start", hint: "24-hour HH:MM" }, { key: "end", label: "Stop", hint: "24-hour HH:MM; earlier than Start for overnight shifts" },
        { key: "weekdays", label: "Days", value: "0123456", hint: "Days the shift starts on: 0=Sun 1=Mon ... 6=Sat. 12345 = Monday to Friday." }])
    },
    phones: {
      dataKey: "phones", title: "Phones", icon: "phone", description: "Registered agent phone extensions.",
      columns: cols([{ key: "id", label: "Extension" }, { key: "name", label: "Name" }, { key: "server", label: "Server" }, { key: "status", label: "Status", options: ["ACTIVE", "INACTIVE", "SUSPENDED"] },
        { key: "protocol", label: "Protocol", options: ["PJSIP", "SIP", "IAX2", "Local", "EXTERNAL"] },
        { key: "dialString", label: "Dial String", formOnly: true, hint: "Blank = PROTOCOL/extension. EXTERNAL phones use e.g. PJSIP/{number}@carrier." }])
    },
    templates: {
      dataKey: "templates", title: "Templates", icon: "scripts", description: "Reusable agent screen and campaign templates.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "type", label: "Type" }])
    },
    carriers: {
      dataKey: "carriers", title: "Carriers", icon: "carrier", description: "SIP carriers and outbound trunks.",
      columns: cols([{ key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "protocol", label: "Protocol", options: ["PJSIP", "SIP", "IAX2", "Local"] }, { key: "active", label: "Active" },
        { key: "dialString", label: "Dial String", hint: "Use {number} for the dialed number, e.g. PJSIP/{number}@mytrunk" }, { key: "prefix", label: "Dial Prefix" }])
    },
    servers: {
      dataKey: "servers", title: "Servers", icon: "server", description: "Asterisk and database server inventory.",
      columns: cols([{ key: "id", label: "Server" }, { key: "name", label: "Name" }, { key: "ip", label: "IP" }, { key: "active", label: "Active" }, { key: "load", label: "Load", readOnly: true }])
    },
    conferences: {
      dataKey: "conferences", title: "Conferences", icon: "conference", description: "Conference rooms used for remote agents and transfers.",
      columns: cols([{ key: "id", label: "Extension" }, { key: "name", label: "Name" }, { key: "server", label: "Server" }])
    },
    "system-settings": {
      dataKey: "systemSettings", title: "System Settings", icon: "settings", description: "Global values such as company_name, default_local_gmt and allow_manual_dial_dnc.",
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
      columns: cols([{ key: "id", label: "Status" }, { key: "name", label: "Description" }, { key: "selectable", label: "Selectable" },
        { key: "humanAnswered", label: "Human Answered" }, { key: "sale", label: "Sale" }, { key: "dnc", label: "DNC" }, { key: "callback", label: "Callback" }, { key: "completed", label: "Completed" }])
    },
    "status-groups": {
      dataKey: "statusGroups", title: "Status Groups", icon: "lists", description: "Grouped statuses used in reporting and call routing.",
      columns: cols([{ key: "id", label: "Status Group" }, { key: "name", label: "Name" }, { key: "statuses", label: "Statuses" }])
    },
    "cid-groups": {
      dataKey: "cidGroups", title: "CID Groups", icon: "phone", description: "Caller ID number groups.",
      columns: cols([{ key: "id", label: "CID Group" }, { key: "name", label: "Name" }, { key: "numbers", label: "Numbers", hint: "Comma separated caller ID numbers, rotated per call." }])
    },
    voicemail: {
      dataKey: "voicemail", title: "Voicemail", icon: "mail", description: "Voicemail boxes and their servers.",
      columns: cols([{ key: "id", label: "Voicemail ID" }, { key: "name", label: "Name" }, { key: "server", label: "Server" }, { key: "active", label: "Active" }, { key: "email", label: "Email" }])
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
      columns: cols([{ key: "id", label: "Container ID" }, { key: "name", label: "Name" }, { key: "entries", label: "Entries" }, { key: "content", label: "Content", formOnly: true, textarea: true }])
    },
    "ip-lists": {
      dataKey: "ipLists", title: "IP Lists", icon: "network", description: "Allowed and denied IP address lists.",
      columns: cols([{ key: "id", label: "List ID" }, { key: "name", label: "Name" }, { key: "entries", label: "Entries" }, { key: "ips", label: "IP Addresses", formOnly: true, hint: "Comma separated IPs or CIDR ranges." }])
    },
    "queue-groups": {
      dataKey: "queueGroups", title: "Queue Groups", icon: "queue", description: "Queue groupings used by inbound reports.",
      columns: cols([{ key: "id", label: "Queue Group" }, { key: "name", label: "Name" }, { key: "active", label: "Active" }, { key: "ingroups", label: "In-Groups", hint: "Space separated in-group IDs." }])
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
      '<p class="section-note mt-12">Changes are saved to the Wave Dialer database and reach the dialer within a few seconds. Carriers, servers and system settings need user level 9.</p>';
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
    var YN = ["active", "selectable", "humanAnswered", "sale", "dnc", "callback", "completed"];
    var fields = meta.columns.filter(function (column) { return !column.readOnly; }).map(function (column) {
      var isYesNo = YN.indexOf(column.key) !== -1;
      return ui.field({
        label: column.label,
        name: column.key,
        type: isYesNo || column.options ? "select" : column.textarea ? "textarea" : "text",
        options: isYesNo ? [{ value: "Y", label: "Yes" }, { value: "N", label: "No" }] : column.options || null,
        hint: column.hint,
        span: column.textarea || column.formOnly,
        value: editing ? record[column.key] : column.value !== undefined ? column.value : (isYesNo ? (column.key === "active" || column.key === "selectable" ? "Y" : "N") : column.options ? column.options[0] : ""),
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
          if (!column.readOnly) values[column.key] = String(data.get(column.key) || "").trim();
        });
        if (editing) values.id = record.id; // the ID input is disabled, so the form does not submit it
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
          if (index !== -1) rows[index] = Object.assign({}, record, values);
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
      columns: meta.columns.filter(function (column) { return !column.formOnly; }).map(function (column) {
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
      '<p class="section-note mt-12">Changes are saved to the Wave Dialer database and logged in the admin change log.</p>';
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
