(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  function adminGroupOptions(current) {
    var groups = ["---ALL---"].concat(VI.data.state.groups.map(function (group) { return group.id; }));
    if (current && groups.indexOf(current) === -1) groups.push(current);
    return groups.map(function (group) { return { value: group, label: group }; });
  }

  function openScriptDialog(script) {
    var editing = Boolean(script);
    ui.openDialog({
      title: editing ? "Modify Script " + script.id : "Add A New Script",
      icon: editing ? "edit" : "scripts",
      wide: true,
      body: '<p class="dialog-intro">Scripts appear beside the agent call screen and can include call notes or appointment-setting steps.</p><div class="form-grid">' +
        ui.field({ label: "Script ID", name: "id", value: editing ? script.id : "", required: !editing, disabled: editing, pattern: "[A-Za-z0-9_-]{2,30}", placeholder: "e.g. CALLNOTES" }) +
        ui.field({ label: "Script Name", name: "name", value: editing ? script.name : "", required: true, placeholder: "Script name" }) +
        ui.field({ label: "Active", name: "active", type: "select", value: editing ? script.active : "Y", options: [{ value: "Y", label: "Yes" }, { value: "N", label: "No" }] }) +
        ui.field({ label: "Admin Group", name: "group", type: "select", value: editing ? script.group : "---ALL---", options: adminGroupOptions(editing ? script.group : "---ALL---") }) +
        ui.field({ label: "Color", name: "color", type: "color", value: editing ? script.color : "#ffffff", hint: "Background color for the script panel." }) +
        ui.field({ label: "Script Text", name: "text", type: "textarea", value: editing ? script.text : "", required: true, rows: 9, span: true }) +
      "</div>",
      submitLabel: editing ? "Save Script" : "Add Script",
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {
          id: editing ? script.id : String(data.get("id") || "").trim(),
          name: String(data.get("name") || "").trim(),
          active: String(data.get("active") || "Y"),
          group: String(data.get("group") || "---ALL---"),
          color: String(data.get("color") || "#ffffff"),
          text: String(data.get("text") || "").trim()
        };
        if (!record.id || !record.name || !record.text) {
          ui.showToast("Script ID, name and text are required.", "error");
          return false;
        }
        if (!editing && VI.data.state.scripts.some(function (item) { return item.id === record.id; })) {
          ui.showToast("That script ID already exists.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.scripts.findIndex(function (item) { return item.id === script.id; });
          if (index !== -1) VI.data.state.scripts[index] = record;
          ui.showToast("Script " + record.id + " updated.");
        } else {
          VI.data.state.scripts.push(record);
          ui.showToast("Script " + record.id + " added.");
        }
        VI.data.save();
        VI.go("scripts/show");
      }
    });
  }

  function openScriptPreview(script) {
    ui.openDialog({
      title: "Script Preview - " + script.id,
      icon: "scripts",
      wide: true,
      submitLabel: false,
      cancelLabel: "Close",
      body: '<div class="metric-grid">' +
          ui.metric("Script", ui.escape(script.name)) +
          ui.metric("Admin Group", ui.escape(script.group)) +
          ui.metric("Active", ui.activeBadge(script.active)) +
        "</div>" +
        '<div class="script-preview" style="background:' + ui.escape(script.color) + '">' + ui.escape(script.text) + "</div>"
    });
  }

  function renderScriptsPage() {
    var scripts = VI.data.state.scripts;
    var table = ui.table({
      id: "scriptsTable",
      caption: "Script listings",
      rows: scripts,
      rowAttributes: function (row) {
        return 'data-search="' + ui.escape([row.id, row.name, row.group].join(" ")) + '" data-active="' + ui.escape(row.active) + '"';
      },
      emptyMessage: "No scripts are configured.",
      columns: [
        { label: "Script ID", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Script Name", key: "name", render: function (row) {
          return '<button type="button" class="row-link" data-action="view-script" data-id="' + ui.escape(row.id) + '">' + ui.escape(row.name) + "</button>";
        } },
        { label: "Active", key: "active", render: function (row) { return ui.activeBadge(row.active); } },
        { label: "Admin Group", key: "group" },
        { label: "Color", key: "color", sort: false, render: function (row) {
          return '<span class="color-swatch" style="background:' + ui.escape(row.color) + '"></span>' + ui.escape(row.color);
        } },
        { label: "Modify", sort: false, render: function (row) {
          return '<button type="button" class="row-link" data-action="edit-script" data-id="' + ui.escape(row.id) + '">MODIFY</button>';
        } }
      ],
      footNote: "<span>" + scripts.length + " scripts</span><span>Select a script name to preview it.</span>"
    });
    return ui.pageHead({
      icon: "scripts",
      title: "Script Listings",
      sub: "Agent scripts and call notes",
      actions: '<a class="btn" href="#/scripts/new">' + ui.icon("plus") + ' Add A New Script</a>'
    }) +
      '<div class="action-bar"><a href="#/scripts/show">Show Scripts</a><span class="action-sep">|</span><a href="#/scripts/new">Add A New Script</a></div>' +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="scriptsTable" placeholder="Search scripts" aria-label="Search scripts"></div>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="scriptsTable">' + scripts.length + "</span> scripts shown</span>" +
      "</div>" + table;
  }

  function openFilterDialog(filter) {
    var editing = Boolean(filter);
    ui.openDialog({
      title: editing ? "Modify Filter " + filter.id : "Add A New Filter",
      icon: editing ? "edit" : "filters",
      body: '<p class="dialog-intro">A lead filter limits which leads the hopper loads for a campaign. Pick it on the campaign\'s Lead Filter setting.</p><div class="form-grid">' +
        ui.field({ label: "Filter ID", name: "id", value: editing ? filter.id : "", required: !editing, disabled: editing, pattern: "[A-Za-z0-9_-]{2,30}", placeholder: "e.g. DROP72HOUR" }) +
        ui.field({ label: "Filter Name", name: "name", value: editing ? filter.name : "", required: true, placeholder: "Filter name" }) +
        ui.field({ label: "Admin Group", name: "group", type: "select", value: editing ? filter.group : "---ALL---", options: adminGroupOptions(editing ? filter.group : "---ALL---"), span: true }) +
        ui.field({ label: "Filter Rule", name: "rule", type: "textarea", rows: 6, value: editing ? filter.rule || "" : "", span: true, placeholder: "state IN CA,NV,AZ\ncalled_count < 5\nlast_called_hours > 72",
          hint: "One condition per line, all must match. Fields: status, state, city, postal_code, country_code, vendor_lead_code, source_id, called_count, phone_code, list_id, email, first_name, last_name, gmt_offset, last_called_hours. Operators: = != < <= > >= IN, NOT IN, LIKE, NOT LIKE (% wildcard)." }) +
      "</div>",
      submitLabel: editing ? "Save Filter" : "Add Filter",
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {
          id: editing ? filter.id : String(data.get("id") || "").trim(),
          name: String(data.get("name") || "").trim(),
          group: String(data.get("group") || "---ALL---"),
          rule: String(data.get("rule") || "").trim()
        };
        if (!record.id || !record.name) {
          ui.showToast("Filter ID and name are required.", "error");
          return false;
        }
        if (!editing && VI.data.state.filters.some(function (item) { return item.id === record.id; })) {
          ui.showToast("That filter ID already exists.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.filters.findIndex(function (item) { return item.id === filter.id; });
          if (index !== -1) VI.data.state.filters[index] = record;
          ui.showToast("Filter " + record.id + " updated.");
        } else {
          VI.data.state.filters.push(record);
          ui.showToast("Filter " + record.id + " added.");
        }
        VI.data.save();
        VI.go("filters/show");
      }
    });
  }

  function renderFiltersPage() {
    var filters = VI.data.state.filters;
    var table = ui.table({
      id: "filtersTable",
      compact: true,
      caption: "Lead filter listings",
      rows: filters,
      rowAttributes: function (row) { return 'data-search="' + ui.escape([row.id, row.name, row.group].join(" ")) + '"'; },
      emptyMessage: "No lead filters are configured.",
      columns: [
        { label: "Filter ID", key: "id" },
        { label: "Filter Name", key: "name" },
        { label: "Admin Group", key: "group" },
        { label: "Rule", key: "rule", render: function (row) { return '<code>' + ui.escape(String(row.rule || "").replace(/\n/g, " AND ")) + "</code>"; } },
        { label: "Modify", sort: false, render: function (row) {
          return '<button type="button" class="row-link" data-action="edit-filter" data-id="' + ui.escape(row.id) + '">MODIFY</button>';
        } }
      ]
    });
    return ui.pageHead({
      icon: "filters",
      title: "Lead Filter Listings",
      sub: "Lead routing and exclusion filters",
      actions: '<a class="btn" href="#/filters/new">' + ui.icon("plus") + ' Add A New Filter</a>'
    }) +
      '<div class="action-bar"><a href="#/filters/show">Show Filters</a><span class="action-sep">|</span><a href="#/filters/new">Add A New Filter</a></div>' +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="filtersTable" placeholder="Search filters" aria-label="Search filters"></div>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="filtersTable">' + filters.length + "</span> filters shown</span>" +
      "</div>" + table +
      '<p class="section-note mt-12">Filters are checked when the hopper loads leads. A rule with a mistake is refused when you save it.</p>';
  }

  VI.actions["edit-script"] = function (button) {
    var script = VI.data.state.scripts.find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (script) openScriptDialog(script);
  };
  VI.actions["view-script"] = function (button) {
    var script = VI.data.state.scripts.find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (script) openScriptPreview(script);
  };
  VI.actions["edit-filter"] = function (button) {
    var filter = VI.data.state.filters.find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (filter) openFilterDialog(filter);
  };

  VI.pages.scripts = function (sub) {
    if (sub === "new") {
      window.setTimeout(function () { openScriptDialog(); }, 30);
      return renderScriptsPage();
    }
    return renderScriptsPage();
  };
  VI.pages.filters = function (sub) {
    if (sub === "new") {
      window.setTimeout(function () { openFilterDialog(); }, 30);
      return renderFiltersPage();
    }
    return renderFiltersPage();
  };
})();
