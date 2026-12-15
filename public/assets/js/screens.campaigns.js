(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  var dialMethods = ["RATIO", "MANUAL", "ADAPT_HARD_LIMIT", "ADAPT_AVG", "ADAPT_TAPERED", "INBOUND_MAN"];
  var leadOrders = ["RANDOM", "DOWN", "UP", "OLDEST", "NEWEST"];

  function campaignGroupOptions(current) {
    var groups = ["---ALL---", "ADMIN", "wavecloser", "MVA_Verifiers", "FE_Verifiers"];
    if (current && groups.indexOf(current) === -1) groups.push(current);
    return groups.map(function (group) { return { value: group, label: group }; });
  }

  function openCampaignDialog(campaign) {
    var editing = Boolean(campaign);
    var body = '<p class="dialog-intro">' + (editing
      ? "Edit campaign settings. Changes apply only to this practice browser."
      : "Configure a new outbound campaign.") + "</p>" +
      '<div class="form-grid">' +
        ui.field({ label: "Campaign ID", name: "id", value: editing ? campaign.id : "", required: !editing, disabled: editing, pattern: "[A-Za-z0-9_-]{1,20}", placeholder: "e.g. 1011", hint: editing ? "The campaign ID cannot be changed." : "Letters, numbers, dash or underscore." }) +
        ui.field({ label: "Campaign Name", name: "name", value: editing ? campaign.name : "", required: true, placeholder: "Campaign name" }) +
        ui.field({ label: "Active", name: "active", type: "select", value: editing ? campaign.active : "Y", options: [{ value: "Y", label: "Yes" }, { value: "N", label: "No" }] }) +
        ui.field({ label: "Admin Group", name: "group", type: "select", value: editing ? campaign.group : "---ALL---", options: campaignGroupOptions(editing ? campaign.group : "---ALL---") }) +
        ui.field({ label: "Dial Method", name: "dialMethod", type: "select", value: editing ? campaign.dialMethod : "RATIO", options: dialMethods }) +
        ui.field({ label: "Dial Level", name: "level", type: "number", value: editing ? campaign.level : "1", min: 1, max: 20, required: true }) +
        ui.field({ label: "Lead Order", name: "leadOrder", type: "select", value: editing ? campaign.leadOrder : "RANDOM", options: leadOrders }) +
        ui.field({ label: "Dial Statuses", name: "dialStatus", value: editing ? campaign.dialStatus : "NEW-", placeholder: "NEW-", hint: "Statuses the dialer may call." }) +
        ui.field({ label: "Dial Plan / Prefix", name: "dp", value: editing ? campaign.dp : "1001-1002-5749", span: true }) +
      "</div>";
    ui.openDialog({
      title: editing ? "Modify Campaign " + campaign.id : "Add A New Campaign",
      icon: editing ? "edit" : "campaigns",
      body: body,
      submitLabel: editing ? "Save Campaign" : "Add Campaign",
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {
          id: editing ? campaign.id : String(data.get("id") || "").trim(),
          name: String(data.get("name") || "").trim(),
          active: String(data.get("active") || "Y"),
          group: String(data.get("group") || "---ALL---"),
          dialMethod: String(data.get("dialMethod") || "RATIO"),
          level: String(data.get("level") || "1"),
          leadOrder: String(data.get("leadOrder") || "RANDOM"),
          dialStatus: String(data.get("dialStatus") || "NEW-").trim(),
          dp: String(data.get("dp") || "").trim()
        };
        if (!record.id || !record.name) {
          ui.showToast("Campaign ID and name are required.", "error");
          return false;
        }
        if (!editing && VI.data.state.campaigns.some(function (item) { return item.id === record.id; })) {
          ui.showToast("That campaign ID already exists.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.campaigns.findIndex(function (item) { return item.id === campaign.id; });
          if (index !== -1) VI.data.state.campaigns[index] = record;
          ui.showToast("Campaign " + record.id + " updated.");
        } else {
          VI.data.state.campaigns.push(record);
          ui.showToast("Campaign " + record.id + " added.");
        }
        VI.data.save();
        VI.go("campaigns/show");
      }
    });
  }

  function openCampaignCopyDialog() {
    var options = VI.data.state.campaigns.map(function (campaign) {
      return { value: campaign.id, label: campaign.id + " - " + campaign.name + (campaign.active === "Y" ? "" : " (inactive)") };
    });
    ui.openDialog({
      title: "Copy Campaign",
      icon: "copy",
      body: '<p class="dialog-intro">Duplicate an existing campaign. The new campaign starts with the same dial settings.</p><div class="form-grid">' +
        ui.field({ label: "Source Campaign", name: "source", type: "select", value: options[0] ? options[0].value : "", options: options, span: true }) +
        ui.field({ label: "New Campaign ID", name: "id", required: true, pattern: "[A-Za-z0-9_-]{1,20}", placeholder: "e.g. 1011" }) +
        ui.field({ label: "New Campaign Name", name: "name", required: true, placeholder: "Campaign name" }) +
      "</div>",
      submitLabel: "Copy Campaign",
      onSubmit: function (form) {
        var data = new FormData(form);
        var sourceId = String(data.get("source") || "");
        var newId = String(data.get("id") || "").trim();
        var newName = String(data.get("name") || "").trim();
        var source = VI.data.state.campaigns.find(function (campaign) { return campaign.id === sourceId; });
        if (!source) {
          ui.showToast("Select a source campaign.", "error");
          return false;
        }
        if (!newId || !newName) {
          ui.showToast("New campaign ID and name are required.", "error");
          return false;
        }
        if (VI.data.state.campaigns.some(function (campaign) { return campaign.id === newId; })) {
          ui.showToast("That campaign ID already exists.", "error");
          return false;
        }
        VI.data.state.campaigns.push({
          id: newId,
          name: newName,
          active: "N",
          group: source.group,
          dialMethod: source.dialMethod,
          level: source.level,
          leadOrder: source.leadOrder,
          dialStatus: source.dialStatus,
          dp: source.dp
        });
        VI.data.save();
        ui.showToast("Campaign copied to " + newId + " (inactive).");
        VI.go("campaigns/show");
      }
    });
  }

  function campaignSearchText(campaign) {
    return [campaign.id, campaign.name, campaign.group, campaign.dialMethod, campaign.leadOrder, campaign.dialStatus, campaign.dp].join(" ");
  }

  function renderCampaignList() {
    var campaigns = VI.data.state.campaigns;
    var activeCount = campaigns.filter(function (campaign) { return campaign.active === "Y"; }).length;
    var table = ui.table({
      id: "campaignsTable",
      caption: "Campaign listings",
      rows: campaigns,
      rowAttributes: function (row) {
        return 'data-search="' + ui.escape(campaignSearchText(row)) + '" data-active="' + ui.escape(row.active) + '" data-group="' + ui.escape(row.group) + '"';
      },
      emptyMessage: "No campaigns are configured.",
      columns: [
        { label: "Campaign ID", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Name", key: "name" },
        { label: "Active", key: "active", render: function (row) { return ui.activeBadge(row.active); } },
        { label: "Group", key: "group" },
        { label: "Dial Method", key: "dialMethod" },
        { label: "Level", key: "level", className: "num", sortType: "num" },
        { label: "Lead Order", key: "leadOrder" },
        { label: "Dial Statuses", key: "dialStatus" },
        { label: "DP", key: "dp" },
        { label: "Modify", sort: false, render: function (row) { return '<button type="button" class="row-link" data-action="edit-campaign" data-id="' + ui.escape(row.id) + '">MODIFY</button>'; } }
      ],
      footNote: "<span>" + campaigns.length + " total campaigns &middot; " + activeCount + " active</span><span>Click a heading to sort.</span>"
    });

    return ui.pageHead({
      icon: "campaigns",
      title: "Campaign Listings",
      sub: "Outbound campaign configuration",
      actions: '<a class="btn" href="#/campaigns/new">' + ui.icon("plus") + ' Add A New Campaign</a>' +
        '<a class="btn btn-secondary" href="#/campaigns/copy">' + ui.icon("copy") + " Copy Campaign</a>"
    }) +
      '<div class="action-bar">' +
        '<a href="#/campaigns/show">Show Campaigns</a><span class="action-sep">|</span>' +
        '<a href="#/campaigns/new">Add A New Campaign</a><span class="action-sep">|</span>' +
        '<a href="#/campaigns/copy">Copy Campaign</a><span class="action-sep">|</span>' +
        '<button type="button" data-action="campaign-realtime">Real-Time Campaigns Summary</button>' +
      "</div>" +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="campaignsTable" placeholder="Search campaigns" aria-label="Search campaigns"></div>' +
        '<label class="check-label"><input type="checkbox" data-active-for="campaignsTable"> Show only active campaigns</label>' +
        '<span class="spacer"></span>' +
        '<span class="result-count"><span data-count-for="campaignsTable">' + campaigns.length + "</span> campaigns shown</span>" +
      "</div>" +
      table + '<p class="table-scroll-note">Swipe the table sideways to see all columns.</p>';
  }

  VI.campaignUi = {
    openAdd: function () { openCampaignDialog(); },
    openCopy: openCampaignCopyDialog,
    openEdit: function (id) {
      var campaign = VI.data.state.campaigns.find(function (item) { return item.id === id; });
      if (campaign) openCampaignDialog(campaign);
    }
  };

  VI.actions["edit-campaign"] = function (button) { VI.campaignUi.openEdit(button.getAttribute("data-id")); };
  VI.actions["campaign-realtime"] = function () {
    ui.openReport("Real-Time Campaigns Summary");
  };

  VI.campaignListPage = renderCampaignList;
  VI.campaignDialog = openCampaignDialog;

  var configCatalog = {
    statuses: {
      key: "statuses",
      slug: "statuses",
      title: "Campaign Statuses",
      icon: "filters",
      description: "Dispositions available to agents on campaign calls. Selectable statuses appear on the agent screen.",
      columns: [
        { key: "id", label: "Status" },
        { key: "name", label: "Description" },
        { key: "selectable", label: "Selectable", inputType: "select" },
        { key: "hotkey", label: "Hotkey" },
        { key: "humanAnswer", label: "Human Answer", inputType: "select" },
        { key: "callback", label: "Callback", inputType: "select" }
      ]
    },
    hotkeys: {
      key: "hotkeys",
      slug: "hotkeys",
      title: "Campaign HotKeys",
      icon: "settings",
      description: "Keyboard shortcuts that change agent status or set a disposition.",
      columns: [
        { key: "id", label: "Hotkey" },
        { key: "name", label: "Function" },
        { key: "status", label: "Status" }
      ]
    },
    leadRecycle: {
      key: "leadRecycle",
      slug: "lead-recycle",
      title: "Lead Recycle",
      icon: "refresh",
      description: "Retry rules for leads that do not reach a final disposition.",
      columns: [
        { key: "id", label: "Recycle ID" },
        { key: "name", label: "Name" },
        { key: "delay", label: "Delay (minutes)", inputType: "number" },
        { key: "active", label: "Active", inputType: "select" }
      ]
    },
    autoAltDial: {
      key: "autoAltDial",
      slug: "auto-alt-dial",
      title: "Auto-Alt Dial",
      icon: "campaigns",
      description: "Choose which lead statuses the auto-alt dialer can call.",
      columns: [
        { key: "id", label: "Status" },
        { key: "name", label: "Description" },
        { key: "status", label: "Dial Mode" }
      ]
    },
    listMix: {
      key: "listMix",
      slug: "list-mix",
      title: "List Mix",
      icon: "lists",
      description: "Combine multiple lead lists inside a campaign with a mix ratio.",
      columns: [
        { key: "id", label: "Mix ID" },
        { key: "campaign", label: "Campaign" },
        { key: "list", label: "List" },
        { key: "ratio", label: "Ratio", inputType: "number" }
      ]
    },
    pauseCodes: {
      key: "pauseCodes",
      slug: "pause-codes",
      title: "Pause Codes",
      icon: "clock",
      description: "Reason codes agents select when they pause.",
      columns: [
        { key: "id", label: "Code" },
        { key: "name", label: "Description" },
        { key: "billable", label: "Billable", inputType: "select" }
      ]
    },
    presets: {
      key: "presets",
      slug: "presets",
      title: "Campaign Presets",
      icon: "grid",
      description: "Reusable dial method and level presets for campaigns.",
      columns: [
        { key: "id", label: "Preset" },
        { key: "name", label: "Name" },
        { key: "dialMethod", label: "Dial Method" },
        { key: "level", label: "Level", inputType: "number" }
      ]
    },
    acCid: {
      key: "acCid",
      slug: "ac-cid",
      title: "AC-CID",
      icon: "phone",
      description: "Caller ID numbers used by auto-call campaigns.",
      columns: [
        { key: "id", label: "AC-CID ID" },
        { key: "campaign", label: "Campaign" },
        { key: "name", label: "Caller ID Name" },
        { key: "active", label: "Active", inputType: "select" }
      ]
    }
  };

  function configRecordDialog(config, record) {
    var editing = Boolean(record);
    var fields = config.columns.map(function (column) {
      var options = column.inputType === "select"
        ? (column.key === "active" ? ["Y", "N"] : ["Y", "N"])
        : null;
      return ui.field({
        label: column.label,
        name: column.key,
        type: column.inputType === "select" ? "select" : (column.inputType || "text"),
        value: editing ? record[column.key] : (column.inputType === "select" ? "Y" : ""),
        options: options ? options.map(function (value) { return { value: value, label: value === "Y" ? "Yes" : "No" }; }) : null,
        required: column.key === "id" || column.key === "name",
        disabled: editing && column.key === "id",
        span: config.columns.length <= 3
      });
    }).join("");
    ui.openDialog({
      title: (editing ? "Modify " : "Add ") + config.title.replace(/^Campaign /, ""),
      icon: editing ? "edit" : "plus",
      body: '<div class="form-grid">' + fields + "</div>",
      submitLabel: editing ? "Save Changes" : "Add Record",
      onSubmit: function (form) {
        var data = new FormData(form);
        var values = {};
        config.columns.forEach(function (column) {
          values[column.key] = String(data.get(column.key) || "").trim();
        });
        if (!values.id) {
          ui.showToast("An ID is required.", "error");
          return false;
        }
        var rows = VI.data.state.campaignConfig[config.key];
        if (!editing && rows.some(function (row) { return row.id === values.id; })) {
          ui.showToast("That ID already exists in this configuration.", "error");
          return false;
        }
        if (editing) {
          var index = rows.findIndex(function (row) { return row.id === record.id; });
          if (index !== -1) rows[index] = values;
          ui.showToast(config.title + " record updated.");
        } else {
          rows.push(values);
          ui.showToast(config.title + " record added.");
        }
        VI.data.save();
        VI.go("campaigns/" + config.slug);
      }
    });
  }

  function renderConfigPage(config) {
    var rows = VI.data.state.campaignConfig[config.key];
    var tableId = "campaignConfig" + config.key.charAt(0).toUpperCase() + config.key.slice(1) + "Table";
    var table = ui.table({
      id: tableId,
      caption: config.title,
      rows: rows,
      actionsHeader: "Modify",
      emptyMessage: "No records are configured yet. Add one to continue.",
      rowAttributes: function (row) {
        return 'data-search="' + ui.escape(config.columns.map(function (column) { return row[column.key]; }).join(" ")) + '"';
      },
      columns: config.columns.map(function (column) {
        return {
          label: column.label,
          key: column.key,
          sortType: column.inputType === "number" ? "num" : "text",
          className: column.inputType === "number" ? "num" : "",
          render: column.key === "active" ? function (row) { return ui.activeBadge(row[column.key]); } : undefined
        };
      }),
      actions: function (row) {
        return '<button type="button" class="row-link" data-action="edit-campaign-config" data-key="' + config.key + '" data-id="' + ui.escape(row.id) + '">MODIFY</button>';
      }
    });
    return ui.pageHead({
      icon: config.icon,
      title: config.title,
      sub: "Campaign configuration",
      actions: '<a class="btn btn-secondary" href="#/campaigns/show">' + ui.icon("arrow-left") + ' Back to Campaigns</a>' +
        '<button type="button" class="btn" data-action="add-campaign-config" data-key="' + config.key + '">' + ui.icon("plus") + " Add Record</button>"
    }) +
      '<p class="section-note">' + ui.escape(config.description) + "</p>" +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="' + tableId + '" placeholder="Search records" aria-label="Search records"></div>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="' + tableId + '">' + rows.length + "</span> records</span>" +
      "</div>" + table;
  }

  function findConfigBySlug(slug) {
    return Object.keys(configCatalog).map(function (key) { return configCatalog[key]; }).find(function (config) { return config.slug === slug; });
  }

  VI.actions["add-campaign-config"] = function (button) {
    configRecordDialog(configCatalog[button.getAttribute("data-key")]);
  };
  VI.actions["edit-campaign-config"] = function (button) {
    var config = configCatalog[button.getAttribute("data-key")];
    if (!config) return;
    var record = VI.data.state.campaignConfig[config.key].find(function (row) { return row.id === button.getAttribute("data-id"); });
    if (record) configRecordDialog(config, record);
  };

  VI.pages.campaigns = function (sub) {
    sub = sub || "show";
    if (sub === "new") {
      window.setTimeout(function () { openCampaignDialog(); }, 30);
      return renderCampaignList();
    }
    if (sub === "copy") {
      window.setTimeout(openCampaignCopyDialog, 30);
      return renderCampaignList();
    }
    var config = findConfigBySlug(sub);
    if (config) return renderConfigPage(config);
    return renderCampaignList();
  };
})();

