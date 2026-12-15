(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  function listOptions(selected) {
    var lists = VI.data.state.lists;
    return lists.map(function (list) {
      return { value: list.id, label: list.id + " - " + list.name };
    });
  }

  function campaignOptions(selected) {
    return VI.data.state.campaigns.map(function (campaign) {
      return { value: campaign.id, label: campaign.id + " - " + campaign.name };
    });
  }

  function nowStamp() {
    return new Date().toISOString().slice(0, 19).replace("T", " ");
  }

  function openListDialog(list) {
    var editing = Boolean(list);
    ui.openDialog({
      title: editing ? "Modify List " + list.id : "Add A New List",
      icon: editing ? "edit" : "lists",
      body: '<p class="dialog-intro">' + (editing
        ? "Update list settings. Leads already assigned to the list are kept."
        : "Create a new lead list for a campaign.") + "</p>" +
        '<div class="form-grid">' +
          ui.field({ label: "List ID", name: "id", value: editing ? list.id : "", required: !editing, disabled: editing, pattern: "[0-9]{1,8}", placeholder: "e.g. 1002", hint: editing ? "The list ID cannot be changed." : "Numeric list ID." }) +
          ui.field({ label: "List Name", name: "name", value: editing ? list.name : "", required: true, placeholder: "List name" }) +
          ui.field({ label: "Description", name: "description", value: editing ? list.description : "", placeholder: "Short description", span: true }) +
          ui.field({ label: "Reset Time", name: "rtime", type: "select", value: editing ? list.rtime : "X", options: [{ value: "X", label: "X - Do not reset" }, { value: "Y", label: "Y - Reset daily" }] }) +
          ui.field({ label: "Call Time", name: "callTime", type: "select", value: editing ? list.callTime : "campaign", options: [{ value: "campaign", label: "Campaign default" }, { value: "9am-6pm", label: "9am - 6pm" }, { value: "24hours", label: "24 hours" }] }) +
          ui.field({ label: "Active", name: "active", type: "select", value: editing ? list.active : "Y", options: [{ value: "Y", label: "Yes" }, { value: "N", label: "No" }] }) +
          ui.field({ label: "Campaign", name: "campaign", type: "select", value: editing ? list.campaign : (VI.data.state.campaigns[0] ? VI.data.state.campaigns[0].id : "TESTCAMP"), options: campaignOptions() }) +
        "</div>",
      submitLabel: editing ? "Save Changes" : "Add List",
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {
          id: editing ? list.id : String(data.get("id") || "").trim(),
          name: String(data.get("name") || "").trim(),
          description: String(data.get("description") || "").trim(),
          rtime: String(data.get("rtime") || "X"),
          leadsCount: editing ? list.leadsCount : 0,
          callTime: String(data.get("callTime") || "campaign"),
          active: String(data.get("active") || "Y"),
          lastCall: editing ? list.lastCall : "",
          campaign: String(data.get("campaign") || "")
        };
        if (!record.id || !record.name) {
          ui.showToast("List ID and name are required.", "error");
          return false;
        }
        if (!editing && VI.data.state.lists.some(function (item) { return item.id === record.id; })) {
          ui.showToast("That list ID already exists.", "error");
          return false;
        }
        if (editing) {
          var index = VI.data.state.lists.findIndex(function (item) { return item.id === list.id; });
          if (index !== -1) VI.data.state.lists[index] = record;
          ui.showToast("List " + record.id + " updated.");
        } else {
          VI.data.state.lists.push(record);
          ui.showToast("List " + record.id + " created.");
        }
        VI.data.save();
        VI.go("lists/show");
      }
    });
  }

  function nextLeadId() {
    var highest = 10000;
    VI.data.state.leads.forEach(function (lead) {
      var n = parseInt(String(lead.id).replace(/[^0-9]/g, ""), 10);
      if (!isNaN(n) && n > highest) highest = n;
    });
    return "L-" + (highest + 1);
  }

  function openLeadDialog() {
    var listValues = listOptions();
    ui.openDialog({
      title: "Add A New Lead",
      icon: "user-plus",
      wide: true,
      body: '<p class="dialog-intro">Add a lead to one of the practice lists. The lead will be available in lead search.</p>' +
        '<div class="form-grid">' +
          ui.field({ label: "Lead ID", name: "id", value: nextLeadId(), required: true, pattern: "[A-Za-z0-9-]{3,20}" }) +
          ui.field({ label: "Phone Number", name: "phone", required: true, pattern: "[0-9]{7,15}", placeholder: "14155550113", hint: "Digits only, 7 to 15 characters." }) +
          ui.field({ label: "First Name", name: "first", placeholder: "First name" }) +
          ui.field({ label: "Last Name", name: "last", placeholder: "Last name" }) +
          ui.field({ label: "List", name: "list", type: "select", value: listValues[0] ? listValues[0].value : "", options: listValues }) +
          ui.field({ label: "Status", name: "status", type: "select", value: "NEW", options: ["NEW", "CALLBK", "SALE", "NA", "DROP"] }) +
          ui.field({ label: "Campaign", name: "campaign", type: "select", value: VI.data.state.campaigns[0] ? VI.data.state.campaigns[0].id : "", options: campaignOptions() }) +
          ui.field({ label: "Comments", name: "comments", placeholder: "Optional note" }) +
        "</div>",
      submitLabel: "Add Lead",
      onSubmit: function (form) {
        var data = new FormData(form);
        var record = {
          id: String(data.get("id") || "").trim(),
          phone: String(data.get("phone") || "").trim(),
          first: String(data.get("first") || "").trim(),
          last: String(data.get("last") || "").trim(),
          list: String(data.get("list") || ""),
          status: String(data.get("status") || "NEW"),
          lastCall: "",
          campaign: String(data.get("campaign") || "")
        };
        if (!record.id || !record.phone) {
          ui.showToast("Lead ID and phone number are required.", "error");
          return false;
        }
        if (VI.data.state.leads.some(function (lead) { return lead.id === record.id; })) {
          ui.showToast("That lead ID already exists.", "error");
          return false;
        }
        VI.data.state.leads.push(record);
        var list = VI.data.state.lists.find(function (item) { return item.id === record.list; });
        if (list) list.leadsCount = Number(list.leadsCount || 0) + 1;
        VI.data.save();
        ui.showToast("Lead " + record.id + " added.");
        VI.go("lists/search-lead");
      }
    });
  }

  function openDncDialog() {
    ui.openDialog({
      title: "Add DNC Number",
      icon: "phone-off",
      body: '<p class="dialog-intro">Add a number to the local Do Not Call practice list.</p>' +
        '<div class="form-grid">' +
          ui.field({ label: "Phone Number", name: "phone", required: true, pattern: "[0-9]{7,15}", placeholder: "14155550113", span: true, hint: "Digits only. The number is stored in this browser." }) +
          ui.field({ label: "List", name: "list", type: "select", value: "", options: [{ value: "", label: "All lists" }].concat(listOptions()) }) +
          ui.field({ label: "Reason", name: "reason", type: "select", value: "Customer request", options: ["Customer request", "Federal DNC", "Complaint", "Internal"] }) +
          ui.field({ label: "Comments", name: "comments", placeholder: "Optional note", span: true }) +
        "</div>",
      submitLabel: "Add To DNC",
      onSubmit: function (form) {
        var data = new FormData(form);
        var phone = String(data.get("phone") || "").trim();
        if (!phone) {
          ui.showToast("Enter a phone number.", "error");
          return false;
        }
        if (VI.data.state.dnc.some(function (record) { return record.phone === phone; })) {
          ui.showToast("That number is already on the DNC list.", "error");
          return false;
        }
        VI.data.state.dnc.push({
          phone: phone,
          list: String(data.get("list") || ""),
          reason: String(data.get("reason") || ""),
          comments: String(data.get("comments") || ""),
          added: nowStamp()
        });
        VI.data.save();
        ui.showToast("Number " + phone + " added to DNC.");
        VI.go("lists/show");
      }
    });
  }

  function openListLeadsDialog(list) {
    var leads = VI.data.state.leads.filter(function (lead) { return lead.list === list.id; });
    var table = ui.table({
      id: "listLeadsDialogTable",
      compact: true,
      rows: leads,
      emptyMessage: "This list has no leads in the practice database.",
      columns: [
        { label: "Lead ID", key: "id", sort: false },
        { label: "Phone", key: "phone", sort: false },
        { label: "Name", key: "first", sort: false, render: function (row) { return ui.escape([row.first, row.last].filter(Boolean).join(" ") || "&mdash;"); } },
        { label: "Campaign", key: "campaign", sort: false },
        { label: "Status", key: "status", sort: false, render: function (row) { return '<span class="badge badge-info">' + ui.escape(row.status) + "</span>"; } }
      ]
    });
    ui.openDialog({
      title: "List " + list.id + " Leads",
      icon: "lists",
      wide: true,
      submitLabel: false,
      cancelLabel: "Close",
      body: '<div class="metric-grid">' + ui.metric("List", ui.escape(list.name)) + ui.metric("Lead Count", leads.length) + ui.metric("Campaign", ui.escape(list.campaign || "&mdash;")) + "</div>" + table
    });
  }

  function renderListsPage() {
    var lists = VI.data.state.lists;
    var table = ui.table({
      id: "listsTable",
      caption: "List listings",
      rows: lists,
      rowAttributes: function (row) {
        return 'data-search="' + ui.escape([row.id, row.name, row.description, row.campaign].join(" ")) + '" data-active="' + ui.escape(row.active) + '"';
      },
      emptyMessage: "No lead lists exist yet.",
      columns: [
        { label: "List ID", key: "id", sortType: "num", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "List Name", key: "name" },
        { label: "Description", key: "description" },
        { label: "RTime", key: "rtime" },
        { label: "Leads Count", key: "leadsCount", className: "num", sortType: "num", render: function (row) {
          return '<button type="button" class="row-link" data-action="view-list-leads" data-id="' + ui.escape(row.id) + '">' + ui.escape(row.leadsCount) + "</button>";
        } },
        { label: "Call Time", key: "callTime" },
        { label: "Active", key: "active", render: function (row) { return ui.activeBadge(row.active); } },
        { label: "Last Call Date", key: "lastCall", className: "nowrap", render: function (row) { return row.lastCall ? ui.escape(row.lastCall) : '<span class="cell-muted">&mdash;</span>'; } },
        { label: "Campaign", key: "campaign" },
        { label: "Modify", sort: false, render: function (row) { return '<button type="button" class="row-link" data-action="edit-list" data-id="' + ui.escape(row.id) + '">MODIFY</button>'; } }
      ],
      footNote: "<span>" + lists.length + " lead lists &middot; " + lists.reduce(function (sum, list) { return sum + Number(list.leadsCount || 0); }, 0) + " total leads</span><span>Click LEADS COUNT to inspect a list.</span>"
    });

    return ui.pageHead({
      icon: "lists",
      title: "List Listings",
      sub: "Lead lists and campaign assignment",
      actions: '<a class="btn" href="#/lists/new">' + ui.icon("plus") + ' Add A New List</a>' +
        '<a class="btn btn-secondary" href="#/lists/load">' + ui.icon("upload") + " Load New Leads</a>"
    }) +
      '<div class="action-bar">' +
        '<a href="#/lists/show">Show Lists</a><span class="action-sep">|</span>' +
        '<a href="#/lists/new">Add A New List</a><span class="action-sep">|</span>' +
        '<a href="#/lists/search-lead">Search For A Lead</a><span class="action-sep">|</span>' +
        '<a href="#/lists/add-lead">Add A New Lead</a><span class="action-sep">|</span>' +
        '<a href="#/lists/dnc">Add DNC Number</a><span class="action-sep">|</span>' +
        '<a href="#/lists/load">Load New Leads</a>' +
      "</div>" +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="listsTable" placeholder="Search list ID, name or campaign" aria-label="Search lead lists"></div>' +
        '<label class="check-label"><input type="checkbox" data-active-for="listsTable"> Active lists only</label>' +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="listsTable">' + lists.length + "</span> lists shown</span>" +
      "</div>" +
      table + '<p class="table-scroll-note">Swipe the table sideways to see all columns.</p>';
  }

  VI.actions["edit-list"] = function (button) {
    var list = VI.data.state.lists.find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (list) openListDialog(list);
  };
  VI.actions["view-list-leads"] = function (button) {
    var list = VI.data.state.lists.find(function (item) { return item.id === button.getAttribute("data-id"); });
    if (list) openListLeadsDialog(list);
  };
  VI.actions["open-add-list"] = function () { openListDialog(); };
  VI.actions["open-add-lead"] = openLeadDialog;
  VI.actions["open-dnc"] = openDncDialog;

  VI.listUi = {
    openAdd: function () { openListDialog(); },
    openLead: openLeadDialog,
    openDnc: openDncDialog
  };
  VI.listsPage = renderListsPage;

  function leadStatusBadge(status) {
    var value = String(status || "").toUpperCase();
    var variant = value === "SALE" ? "badge-yes" : value === "DNC" || value === "DROP" ? "badge-no" : value === "CALLBK" ? "badge-warn" : value === "NEW" ? "badge-info" : "badge-neutral";
    return '<span class="badge ' + variant + '">' + ui.escape(value || "NEW") + "</span>";
  }

  function leadRowAttributes(lead) {
    return 'data-search="' + ui.escape([lead.id, lead.phone, lead.first, lead.last, lead.campaign, lead.status].join(" ")) + '" data-group="' + ui.escape(lead.list) + '"';
  }

  function renderLeadSearchPage() {
    var leads = VI.data.state.leads;
    var lists = VI.data.state.lists;
    var table = ui.table({
      id: "leadsTable",
      caption: "Lead search results",
      rows: leads,
      rowAttributes: leadRowAttributes,
      emptyMessage: "No leads are available in the practice database.",
      columns: [
        { label: "Lead ID", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Phone", key: "phone", className: "nowrap" },
        { label: "Name", key: "last", render: function (row) { return ui.escape([row.first, row.last].filter(Boolean).join(" ") || "\u2014"); } },
        { label: "List", key: "list", sortType: "num" },
        { label: "Campaign", key: "campaign" },
        { label: "Status", key: "status", render: function (row) { return leadStatusBadge(row.status); } },
        { label: "Last Call", key: "lastCall", className: "nowrap", render: function (row) { return row.lastCall ? ui.escape(row.lastCall) : '<span class="cell-muted">&mdash;</span>'; } }
      ],
      footNote: "<span>" + leads.length + " leads &middot; " + VI.data.state.dnc.length + " DNC numbers</span><span>Search updates as you type.</span>"
    });
    return ui.pageHead({
      icon: "search",
      title: "Search For A Lead",
      sub: "Find a lead by phone, name, ID or list",
      actions: '<a class="btn btn-secondary" href="#/lists/show">' + ui.icon("arrow-left") + ' Back to Lists</a>' +
        '<a class="btn" href="#/lists/add-lead">' + ui.icon("plus") + " Add A Lead</a>"
    }) +
      '<div class="toolbar">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" data-search-for="leadsTable" placeholder="Search phone, name or lead ID" aria-label="Search leads"></div>' +
        '<label class="field-inline">List <select data-group-for="leadsTable" aria-label="Filter by list"><option value="">All lists</option>' +
          lists.map(function (list) { return '<option value="' + ui.escape(list.id) + '">' + ui.escape(list.id + " - " + list.name) + "</option>"; }).join("") +
        "</select></label>" +
        '<span class="spacer"></span><span class="result-count"><span data-count-for="leadsTable">' + leads.length + "</span> leads shown</span>" +
      "</div>" +
      table + '<p class="table-scroll-note">Swipe the table sideways to see all columns.</p>';
  }

  function renderLoadLeadsPage() {
    var lists = VI.data.state.lists;
    var page = ui.pageHead({
      icon: "upload",
      title: "Load New Leads",
      sub: "Import a lead file into a list",
      actions: '<a class="btn btn-secondary" href="#/lists/show">' + ui.icon("arrow-left") + ' Back to Lists</a>'
    }) +
      '<div class="note-box"><strong>Practice import:</strong> no file leaves your browser. Submitting this form simulates importing three leads into the selected list so you can practice the workflow.</div>' +
      '<form class="form-card" id="loadLeadsForm">' +
        '<h2>Lead File Import</h2><p class="form-card-note">Select a destination list, choose a file, and run the import.</p>' +
        '<div class="form-grid">' +
          ui.field({ label: "Destination List", name: "list", type: "select", value: lists[0] ? lists[0].id : "", options: listOptions(), required: true }) +
          ui.field({ label: "File Delimiter", name: "delimiter", type: "select", value: "comma", options: [{ value: "comma", label: "Comma separated" }, { value: "tab", label: "Tab separated" }, { value: "pipe", label: "Pipe separated" }] }) +
          ui.field({ label: "Duplicate Handling", name: "duplicates", type: "select", value: "skip", options: [{ value: "skip", label: "Skip duplicates" }, { value: "update", label: "Update existing" }] }) +
          ui.field({ label: "Lead Status", name: "status", type: "select", value: "NEW", options: ["NEW", "CALLBK", "NA"] }) +
        "</div>" +
        '<label class="upload-zone" for="leadFile">' + ui.icon("upload") +
          "<strong>Choose a CSV or TXT lead file</strong>" +
          "<span>The sample import accepts any file; only the filename is read locally.</span>" +
          '<input type="file" id="leadFile" name="file" accept=".csv,.txt,.tsv">' +
        "</label>" +
        '<div class="form-actions"><button type="submit" class="btn">' + ui.icon("upload") + ' Import Leads</button>' +
          '<a class="btn btn-secondary" href="#/lists/search-lead">View Lead Search</a></div>' +
      "</form>" +
      '<p class="section-note">Standard ViciDial lead files usually include phone number, first name, last name, and optional lead ID columns.</p>';
    window.setTimeout(function () {
      var form = document.getElementById("loadLeadsForm");
      if (!form) return;
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var data = new FormData(form);
        var listId = String(data.get("list") || "");
        var list = VI.data.state.lists.find(function (item) { return item.id === listId; });
        if (!list) {
          ui.showToast("Select a destination list.", "error");
          return;
        }
        var status = String(data.get("status") || "NEW");
        var count = 3;
        for (var index = 0; index < count; index += 1) {
          var leadId = nextLeadId();
          VI.data.state.leads.push({
            id: leadId,
            phone: "1415555" + String(2000 + VI.data.state.leads.length + index),
            first: "Imported",
            last: "Lead " + (index + 1),
            list: listId,
            status: status,
            lastCall: "",
            campaign: list.campaign || ""
          });
        }
        list.leadsCount = Number(list.leadsCount || 0) + count;
        VI.data.save();
        var fileName = data.get("file") && data.get("file").name ? " from " + data.get("file").name : "";
        ui.showToast(count + " leads imported" + fileName + " into list " + list.id + ".");
        VI.go("lists/search-lead");
      });
    }, 30);
    return page;
  }

  VI.pages.lists = function (sub) {
    sub = sub || "show";
    if (sub === "new") {
      window.setTimeout(function () { openListDialog(); }, 30);
      return renderListsPage();
    }
    if (sub === "add-lead") {
      window.setTimeout(openLeadDialog, 30);
      return renderLeadSearchPage();
    }
    if (sub === "dnc") {
      window.setTimeout(openDncDialog, 30);
      return renderListsPage();
    }
    if (sub === "load") return renderLoadLeadsPage();
    if (sub === "search-lead" || sub === "leads") return renderLeadSearchPage();
    return renderListsPage();
  };
})();

