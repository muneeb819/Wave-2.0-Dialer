(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  var inboundKinds = {
    groups: {
      key: "groups",
      path: "groups",
      rowsKey: "inboundGroups",
      pageTitle: "Inbound Groups",
      singular: "In-Group",
      icon: "inbound",
      description: "Route inbound calls to an agent group, queue or menu.",
      nameKey: "name",
      fields: [
        { key: "id", label: "Group ID", required: true, pattern: "[A-Za-z0-9_-]{2,30}" },
        { key: "name", label: "Group Name", required: true },
        { key: "active", label: "Active", type: "select", options: ["Y", "N"] },
        { key: "color", label: "Color", type: "color" },
        { key: "nextAgent", label: "Next Agent", type: "select", options: ["NEXT", "NONE"] },
        { key: "queue", label: "Queue Depth", type: "number", min: 0 }
      ],
      defaults: { active: "Y", color: "#2f80c1", nextAgent: "NEXT", queue: "0" },
      columns: [
        { label: "Group ID", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Group Name", key: "name" },
        { label: "Active", key: "active", render: function (row) { return ui.activeBadge(row.active); } },
        { label: "Color", key: "color", sort: false, render: function (row) { return '<span class="color-swatch" style="background:' + ui.escape(row.color) + '"></span>' + ui.escape(row.color); } },
        { label: "Next Agent", key: "nextAgent" },
        { label: "Queue", key: "queue", className: "num", sortType: "num" }
      ]
    },
    dids: {
      key: "dids",
      path: "dids",
      rowsKey: "dids",
      pageTitle: "Inbound DIDs",
      singular: "DID",
      icon: "phone",
      description: "Direct inward dial numbers mapped to inbound groups or routes.",
      nameKey: "description",
      fields: [
        { key: "id", label: "DID Number", required: true, pattern: "[0-9]{7,15}" },
        { key: "description", label: "Description", required: true },
        { key: "active", label: "Active", type: "select", options: ["Y", "N"] },
        { key: "group", label: "In-Group", type: "select", optionsFrom: "inboundGroups" },
        { key: "route", label: "Route", type: "select", options: ["GROUP", "AGENT", "IVR"] }
      ],
      defaults: { active: "Y", route: "GROUP" },
      columns: [
        { label: "DID", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Description", key: "description" },
        { label: "Active", key: "active", render: function (row) { return ui.activeBadge(row.active); } },
        { label: "In-Group", key: "group" },
        { label: "Route", key: "route" }
      ]
    },
    menus: {
      key: "menus",
      path: "menus",
      rowsKey: "callMenus",
      pageTitle: "Call Menus",
      singular: "Call Menu",
      icon: "screen",
      description: "IVR menus and call-routing options for inbound callers.",
      nameKey: "name",
      fields: [
        { key: "id", label: "Menu ID", required: true, pattern: "[A-Za-z0-9_-]{2,30}" },
        { key: "name", label: "Menu Name", required: true },
        { key: "active", label: "Active", type: "select", options: ["Y", "N"] },
        { key: "options", label: "Options", type: "number", min: 1, max: 20 }
      ],
      defaults: { active: "Y", options: "3" },
      columns: [
        { label: "Menu ID", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Menu Name", key: "name" },
        { label: "Active", key: "active", render: function (row) { return ui.activeBadge(row.active); } },
        { label: "Options", key: "options", className: "num", sortType: "num" }
      ]
    },
    fpg: {
      key: "fpg",
      path: "fpg",
      rowsKey: "fpgGroups",
      pageTitle: "Filter Phone Groups",
      singular: "Filter Phone Group",
      icon: "filters",
      description: "Groups of phone numbers that control which calls reach an in-group.",
      nameKey: "name",
      fields: [
        { key: "id", label: "Group ID", required: true, pattern: "[A-Za-z0-9_-]{2,30}" },
        { key: "name", label: "Group Name", required: true },
        { key: "numbers", label: "Number Count", type: "number", min: 0 }
      ],
      defaults: { numbers: "0" },
      columns: [
        { label: "Group ID", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Group Name", key: "name" },
        { label: "Numbers", key: "numbers", className: "num", sortType: "num" }
      ]
    }
  };

  function findKind(key) {
    return inboundKinds[key] || null;
  }

  function inboundTableId(meta) {
    return "inbound" + meta.key.charAt(0).toUpperCase() + meta.key.slice(1) + "Table";
  }

  function renderInboundListing(meta) {
    var rows = VI.data.state[meta.rowsKey];
    var tableId = inboundTableId(meta);
    var table = ui.table({
      id: tableId,
      caption: meta.pageTitle,
      rows: rows,
      rowAttributes: function (row) {
        return 'data-search="' + ui.escape(meta.columns.map(function (column) { return row[column.key]; }).join(" ")) + '" data-active="' + ui.escape(row.active || "Y") + '"';
      },
      emptyMessage: "No " + meta.pageTitle.toLowerCase() + " are configured.",
      actionsHeader: "Modify",
      columns: meta.columns,
      actions: function (row) {
        return '<button type="button" class="row-link" data-action="edit-inbound-record" data-kind="' + meta.key + '" data-id="' + ui.escape(row.id) + '">MODIFY</button>';
      }
    });
    var addHref = "#/inbound/" + meta.path + "/new";
    var copyHref = "#/inbound/" + meta.path + "/copy";
    return ui.pageHead({
      icon: meta.icon,
      title: meta.pageTitle,
      sub: "Inbound configuration",
      actions: '<a class="btn btn-secondary" href="#/inbound">' + ui.icon("arrow-left") + ' Inbound</a>' +
        '<button type="button" class="btn" data-action="add-inbound-record" data-kind="' + meta.key + '">' + ui.icon("plus") + " Add " + ui.escape(meta.singular) + "</button>"
    }) +
      '<p class="section-note">' + ui.escape(meta.description) + "</p>" +
      '<div class="action-bar"><a href="' + addHref + '">Add A New ' + ui.escape(meta.singular) + '</a><span class="action-sep">|</span><a href="' + copyHref + '">Copy ' + ui.escape(meta.singular) + "</a></div>" +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="' + tableId + '" placeholder="Search ' + ui.escape(meta.pageTitle.toLowerCase()) + '" aria-label="Search ' + ui.escape(meta.pageTitle) + '"></div>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="' + tableId + '">' + rows.length + "</span> records</span>" +
      "</div>" + table;
  }

  function renderInboundMenu() {
    return ui.pageHead({
      icon: "inbound",
      title: "Inbound",
      sub: "Inbound groups, DIDs, menus and filter phone groups"
    }) +
      '<div class="tile-grid">' +
        '<div class="tile"><div class="tile-icon">' + ui.icon("inbound") + "</div>" +
          '<div class="tile-body"><h2 class="tile-title">Inbound Groups</h2><div class="tile-actions">' +
            '<a href="#/inbound/groups">' + ui.icon("chevron-right") + " Show In-Groups</a>" +
            '<a href="#/inbound/groups/new">' + ui.icon("chevron-right") + " Add A New In-Group</a>" +
            '<a href="#/inbound/groups/copy">' + ui.icon("chevron-right") + " Copy In-Group</a>" +
          "</div></div></div>" +
        '<div class="tile"><div class="tile-icon">' + ui.icon("lists") + "</div>" +
          '<div class="tile-body"><h2 class="tile-title">Inbound DIDs</h2><div class="tile-actions">' +
            '<a href="#/inbound/dids">' + ui.icon("chevron-right") + " Show DIDs</a>" +
            '<a href="#/inbound/dids/new">' + ui.icon("chevron-right") + " Add A New DID</a>" +
            '<a href="#/inbound/dids/copy">' + ui.icon("chevron-right") + " Copy DID</a>" +
          "</div></div></div>" +
        '<div class="tile"><div class="tile-icon">' + ui.icon("screen") + "</div>" +
          '<div class="tile-body"><h2 class="tile-title">Call Menus</h2><div class="tile-actions">' +
            '<a href="#/inbound/menus">' + ui.icon("chevron-right") + " Show Call Menus</a>" +
            '<a href="#/inbound/menus/new">' + ui.icon("chevron-right") + " Add A New Call Menu</a>" +
            '<a href="#/inbound/menus/copy">' + ui.icon("chevron-right") + " Copy Call Menu</a>" +
          "</div></div></div>" +
        '<div class="tile"><div class="tile-icon">' + ui.icon("filters") + "</div>" +
          '<div class="tile-body"><h2 class="tile-title">Filter Phone Groups</h2><div class="tile-actions">' +
            '<a href="#/inbound/fpg">' + ui.icon("chevron-right") + " Filter Phone Groups</a>" +
            '<a href="#/inbound/fpg/new">' + ui.icon("chevron-right") + " Add Filter Phone Group</a>" +
            '<a href="#/inbound/fpg/add-number">' + ui.icon("chevron-right") + " Add FPG Number</a>" +
          "</div></div></div>" +
      "</div>";
  }

  VI.inboundUi = {
    renderMenu: renderInboundMenu,
    renderListing: renderInboundListing,
    kinds: inboundKinds
  };

  VI.actions["edit-inbound-record"] = function (button) {
    var meta = findKind(button.getAttribute("data-kind"));
    if (!meta) return;
    var row = VI.data.state[meta.rowsKey].find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (row) VI.inboundRecordDialog(meta, row);
  };
  VI.actions["add-inbound-record"] = function (button) {
    var meta = findKind(button.getAttribute("data-kind"));
    if (meta) VI.inboundRecordDialog(meta);
  };

  function optionsForField(spec) {
    if (spec.optionsFrom === "inboundGroups") {
      return VI.data.state.inboundGroups.map(function (group) {
        return { value: group.id, label: group.id + " - " + group.name };
      });
    }
    return (spec.options || []).map(function (option) {
      return { value: option, label: option };
    });
  }

  function openInboundRecordDialog(meta, row) {
    var editing = Boolean(row);
    var fieldsHtml = meta.fields.map(function (spec) {
      var value;
      if (editing) value = row[spec.key];
      else if (spec.key === "id") value = "";
      else if (spec.key === meta.nameKey) value = "";
      else if (spec.optionsFrom === "inboundGroups") value = VI.data.state.inboundGroups[0] ? VI.data.state.inboundGroups[0].id : "";
      else value = meta.defaults[spec.key] !== undefined ? meta.defaults[spec.key] : "";
      return ui.field({
        label: spec.label,
        name: spec.key,
        type: spec.type || "text",
        value: value,
        options: spec.type === "select" ? optionsForField(spec) : null,
        required: Boolean(spec.required),
        disabled: editing && spec.key === "id",
        pattern: spec.pattern,
        min: spec.min,
        max: spec.max,
        placeholder: spec.placeholder,
        span: spec.key === "description"
      });
    }).join("");
    ui.openDialog({
      title: (editing ? "Modify " : "Add A New ") + meta.singular + (editing ? " " + row.id : ""),
      icon: editing ? "edit" : meta.icon,
      body: '<div class="form-grid">' + fieldsHtml + "</div>",
      submitLabel: editing ? "Save Changes" : "Add " + meta.singular,
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {};
        meta.fields.forEach(function (spec) {
          if (editing && spec.key === "id") record[spec.key] = row.id;
          else record[spec.key] = String(data.get(spec.key) || "").trim();
        });
        if (!record.id || !record[meta.nameKey]) {
          ui.showToast(meta.singular + " ID and name are required.", "error");
          return false;
        }
        var rows = VI.data.state[meta.rowsKey];
        if (!editing && rows.some(function (item) { return item.id === record.id; })) {
          ui.showToast("That " + meta.singular + " ID already exists.", "error");
          return false;
        }
        if (editing) {
          var index = rows.findIndex(function (item) { return item.id === row.id; });
          if (index !== -1) rows[index] = record;
          ui.showToast(meta.singular + " " + record.id + " updated.");
        } else {
          rows.push(record);
          ui.showToast(meta.singular + " " + record.id + " added.");
        }
        VI.data.save();
        VI.go("inbound/" + meta.path);
      }
    });
  }

  function openInboundCopyDialog(meta) {
    var rows = VI.data.state[meta.rowsKey];
    var options = rows.map(function (row) {
      return { value: row.id, label: row.id + " - " + row[meta.nameKey] };
    });
    ui.openDialog({
      title: "Copy " + meta.singular,
      icon: "copy",
      body: '<p class="dialog-intro">Copy a ' + ui.escape(meta.singular.toLowerCase()) + " and assign a new ID. The copied record starts inactive when the record type supports an active flag.</p><div class=\"form-grid\">" +
        ui.field({ label: "Source " + meta.singular, name: "source", type: "select", value: options[0] ? options[0].value : "", options: options, span: true }) +
        ui.field({ label: "New ID", name: "id", required: true, pattern: meta.fields[0].pattern, placeholder: "New ID" }) +
        ui.field({ label: "New Name", name: "name", required: true, placeholder: "New name" }) +
      "</div>",
      submitLabel: "Copy " + meta.singular,
      onSubmit: function (form) {
        var data = new FormData(form);
        var sourceId = String(data.get("source") || "");
        var newId = String(data.get("id") || "").trim();
        var newName = String(data.get("name") || "").trim();
        var source = rows.find(function (row) { return row.id === sourceId; });
        if (!source) {
          ui.showToast("Select a source record.", "error");
          return false;
        }
        if (!newId || !newName) {
          ui.showToast("New ID and name are required.", "error");
          return false;
        }
        if (rows.some(function (row) { return row.id === newId; })) {
          ui.showToast("That ID already exists.", "error");
          return false;
        }
        var copy = VI.data.clone(source);
        copy.id = newId;
        copy[meta.nameKey] = newName;
        if (copy.active !== undefined) copy.active = "N";
        rows.push(copy);
        VI.data.save();
        ui.showToast(meta.singular + " copied to " + newId + ".");
        VI.go("inbound/" + meta.path);
      }
    });
  }

  function openFpgNumberDialog() {
    var groups = VI.data.state.fpgGroups;
    var options = groups.map(function (group) {
      return { value: group.id, label: group.id + " - " + group.name };
    });
    ui.openDialog({
      title: "Add FPG Number",
      icon: "phone",
      body: '<p class="dialog-intro">Add a number to a filter phone group. In this practice app the group count is incremented.</p><div class="form-grid">' +
        ui.field({ label: "Filter Phone Group", name: "group", type: "select", value: options[0] ? options[0].value : "", options: options, span: true }) +
        ui.field({ label: "Phone Number", name: "number", required: true, pattern: "[0-9]{7,15}", placeholder: "14155550113" }) +
        ui.field({ label: "Description", name: "description", placeholder: "Optional description" }) +
      "</div>",
      submitLabel: "Add Number",
      onSubmit: function (form) {
        var data = new FormData(form);
        var groupId = String(data.get("group") || "");
        var group = groups.find(function (item) { return item.id === groupId; });
        var number = String(data.get("number") || "").trim();
        if (!group || !number) {
          ui.showToast("Select a group and enter a number.", "error");
          return false;
        }
        group.numbers = Number(group.numbers || 0) + 1;
        VI.data.save();
        ui.showToast("Number " + number + " added to " + group.id + ".");
        VI.go("inbound/fpg");
      }
    });
  }

  VI.inboundRecordDialog = openInboundRecordDialog;

  VI.pages.inbound = function (sub, action) {
    if (!sub) return renderInboundMenu();
    var meta = findKind(sub);
    if (!meta) return renderInboundMenu();
    if (action === "new") {
      window.setTimeout(function () { openInboundRecordDialog(meta); }, 30);
      return renderInboundListing(meta);
    }
    if (action === "copy") {
      window.setTimeout(function () { openInboundCopyDialog(meta); }, 30);
      return renderInboundListing(meta);
    }
    if (meta.key === "fpg" && action === "add-number") {
      window.setTimeout(openFpgNumberDialog, 30);
      return renderInboundListing(meta);
    }
    return renderInboundListing(meta);
  };
})();

