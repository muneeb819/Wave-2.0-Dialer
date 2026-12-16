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

  function leadTableHtml(rows, id, empty) {
    return ui.table({
      id: id,
      compact: true,
      rows: rows,
      emptyMessage: empty || "No leads found.",
      columns: [
        { label: "Lead ID", key: "id", sortType: "num", render: function (row) { return '<button type="button" class="row-link" data-action="view-lead" data-id="' + ui.escape(row.id) + '">' + ui.escape(row.id) + "</button>"; } },
        { label: "Phone", key: "phone", className: "nowrap" },
        { label: "Name", key: "last", render: function (row) { return ui.escape([row.first, row.last].filter(Boolean).join(" ") || "—"); } },
        { label: "List", key: "list", sortType: "num" },
        { label: "Campaign", key: "campaign" },
        { label: "Status", key: "status", render: function (row) { return leadStatusBadge(row.status); } },
        { label: "Calls", key: "calledCount", className: "num", sortType: "num" },
        { label: "Last Call", key: "lastCall", className: "nowrap", render: function (row) { return row.lastCall ? ui.escape(row.lastCall) : '<span class="cell-muted">&mdash;</span>'; } }
      ]
    });
  }

  function statusOptions() {
    var seen = {};
    var out = [];
    (VI.data.state.admin.systemStatuses || []).concat(VI.data.state.campaignConfig.statuses || []).forEach(function (row) {
      var code = row.status || row.id;
      if (code && !seen[code]) { seen[code] = true; out.push({ value: code, label: code + (row.name ? " - " + row.name : "") }); }
    });
    if (!seen.NEW) out.unshift({ value: "NEW", label: "NEW - New Lead" });
    return out;
  }

  function openLeadDialog(existing) {
    var listValues = listOptions();
    var editing = Boolean(existing);
    var lead = existing || {};
    ui.openDialog({
      title: editing ? "Modify Lead " + lead.id : "Add A New Lead",
      icon: "user-plus",
      wide: true,
      body: '<p class="dialog-intro">' + (editing ? "Update this lead. Changes apply immediately to the dialer." : "Add a lead to a list. The server assigns the lead ID.") + "</p>" +
        '<div class="form-grid">' +
          ui.field({ label: "Phone Number", name: "phone", value: lead.phone || "", required: true, pattern: "[0-9]{3,18}", placeholder: "4155550113", hint: "Digits only." }) +
          ui.field({ label: "Phone Code", name: "phoneCode", value: lead.phoneCode || "", pattern: "[0-9]{0,10}", placeholder: "1" }) +
          ui.field({ label: "First Name", name: "first", value: lead.first || "", placeholder: "First name" }) +
          ui.field({ label: "Last Name", name: "last", value: lead.last || "", placeholder: "Last name" }) +
          ui.field({ label: "List", name: "list", type: "select", value: lead.list || (listValues[0] ? listValues[0].value : ""), options: listValues }) +
          ui.field({ label: "Status", name: "status", type: "select", value: lead.status || "NEW", options: statusOptions() }) +
          ui.field({ label: "Email", name: "email", value: lead.email || "", type: "email" }) +
          ui.field({ label: "Alt Phone", name: "altPhone", value: lead.altPhone || "", pattern: "[0-9]{0,18}" }) +
          ui.field({ label: "Address", name: "address1", value: lead.address1 || "" }) +
          ui.field({ label: "City", name: "city", value: lead.city || "" }) +
          ui.field({ label: "State", name: "state", value: lead.state || "" }) +
          ui.field({ label: "Postal Code", name: "postalCode", value: lead.postalCode || "" }) +
          ui.field({ label: "Vendor Lead Code", name: "vendorLeadCode", value: lead.vendorLeadCode || "" }) +
          ui.field({ label: "GMT Offset", name: "gmtOffset", value: lead.gmtOffset || "", placeholder: "-5.00", hint: "Blank uses the dialer time zone." }) +
          ui.field({ label: "Comments", name: "comments", value: lead.comments || "", span: true }) +
        "</div>",
      submitLabel: editing ? "Save Lead" : "Add Lead",
      onSubmit: function (form) {
        var data = new FormData(form);
        var body = {};
        ["phone", "phoneCode", "first", "last", "list", "status", "email", "altPhone", "address1", "city", "state", "postalCode", "vendorLeadCode", "gmtOffset", "comments"].forEach(function (key) {
          body[key] = String(data.get(key) || "").trim();
        });
        if (!body.phone) { ui.showToast("A phone number is required.", "error"); return false; }
        var call = editing ? VI.api.put("/leads/" + encodeURIComponent(lead.id), body) : VI.api.post("/leads", body);
        call.then(function (res) {
          ui.showToast((editing ? "Lead " : "Lead ") + res.lead.id + (editing ? " saved." : " added."));
          VI.data.counts.leads += editing ? 0 : 1;
          VI.data.reset().then(function () { VI.go("lists/search-lead"); });
        }).catch(function (error) { ui.showToast(error.message, "error"); });
      }
    });
  }

  function openLeadDetail(id) {
    VI.api.get("/leads/" + encodeURIComponent(id)).then(function (res) {
      var lead = res.lead;
      var calls = ui.table({
        id: "leadCallsTable", compact: true, rows: res.calls, emptyMessage: "No calls yet.",
        columns: [
          { label: "Date", key: "date", className: "nowrap" }, { label: "Dir", key: "direction" }, { label: "Campaign / Group", key: "campaign", render: function (r) { return ui.escape(r.ingroup || r.campaign || ""); } },
          { label: "Agent", key: "user" }, { label: "Status", key: "status" }, { label: "Length", key: "length", className: "num" }, { label: "Term", key: "term" }
        ]
      });
      var recs = res.recordings.length ? '<h3>Recordings</h3><ul class="plain-list">' + res.recordings.map(function (r) {
        return '<li>' + ui.escape(r.date + " · " + (r.user || "") + " · " + r.length + "s") + ' <audio controls preload="none" src="/api/v1/recordings/' + encodeURIComponent(r.id) + '/audio"></audio></li>';
      }).join("") + "</ul>" : "";
      var cbs = res.callbacks.length ? '<h3>Callbacks</h3><ul class="plain-list">' + res.callbacks.map(function (c) {
        return "<li>" + ui.escape(c.when + " · " + c.status + " · " + c.recipient + " " + (c.user || "") + " " + (c.comments || "")) + "</li>";
      }).join("") + "</ul>" : "";
      ui.openDialog({
        title: "Lead " + lead.id,
        icon: "user",
        wide: true,
        submitLabel: "Modify Lead",
        cancelLabel: "Close",
        body: '<div class="metric-grid">' + ui.metric("Phone", ui.escape(lead.phone)) + ui.metric("Name", ui.escape([lead.first, lead.last].join(" ").trim() || "—")) +
          ui.metric("Status", ui.escape(lead.status)) + ui.metric("List", ui.escape(lead.list)) + ui.metric("Called", lead.calledCount) + "</div>" +
          "<h3>Call History</h3>" + calls + recs + cbs,
        onSubmit: function () { window.setTimeout(function () { openLeadDialog(lead); }, 30); }
      });
    }).catch(function (error) { ui.showToast(error.message, "error"); });
  }

  function openDncDialog() {
    ui.openDialog({
      title: "Add DNC Number",
      icon: "phone-off",
      body: '<p class="dialog-intro">Add a number to the internal Do Not Call list. It is removed from every hopper at once and never dialed again.</p>' +
        '<div class="form-grid">' +
          ui.field({ label: "Phone Number", name: "phone", required: true, pattern: "[0-9]{3,18}", placeholder: "4155550113", span: true, hint: "Digits only." }) +
          ui.field({ label: "Scope", name: "campaign", type: "select", value: "", options: [{ value: "", label: "System-wide (all campaigns)" }].concat(campaignOptions()) }) +
          ui.field({ label: "Reason", name: "reason", type: "select", value: "Customer request", options: ["Customer request", "Federal DNC", "Complaint", "Internal"] }) +
          ui.field({ label: "Comments", name: "comments", placeholder: "Optional note", span: true }) +
        "</div>",
      submitLabel: "Add To DNC",
      onSubmit: function (form) {
        var data = new FormData(form);
        var body = { phone: String(data.get("phone") || "").trim(), campaign: String(data.get("campaign") || ""), reason: String(data.get("reason") || ""), comments: String(data.get("comments") || "") };
        if (!body.phone) { ui.showToast("Enter a phone number.", "error"); return false; }
        VI.api.post("/dnc", body).then(function () {
          VI.data.counts.dnc += 1;
          ui.showToast("Number " + body.phone + " added to DNC.");
          VI.go("lists/dnc-list");
        }).catch(function (error) { ui.showToast(error.message, "error"); });
      }
    });
  }

  function renderDncPage() {
    return ui.pageHead({
      icon: "phone-off", title: "DNC Numbers", sub: "Internal Do Not Call list",
      actions: '<button type="button" class="btn" data-action="open-dnc">' + ui.icon("plus") + " Add DNC Number</button>"
    }) + ui.asyncBlock(VI.api.get("/dnc?limit=500"), function (res) {
      return ui.table({
        id: "dncTable", rows: res.rows, emptyMessage: "The DNC list is empty.",
        columns: [
          { label: "Phone", key: "phone" }, { label: "Scope", key: "campaign", render: function (r) { return ui.escape(r.campaign || "System"); } },
          { label: "Reason", key: "reason" }, { label: "Comments", key: "comments" }, { label: "Added", key: "added", className: "nowrap" }, { label: "By", key: "addedBy" },
          { label: "Remove", sort: false, render: function (r) { return '<button type="button" class="row-link" data-action="remove-dnc" data-phone="' + ui.escape(r.phone) + '" data-campaign="' + ui.escape(r.campaign || "") + '">REMOVE</button>'; } }
        ],
        footNote: "<span>" + res.total + " numbers on the DNC list</span>"
      });
    });
  }

  VI.actions["remove-dnc"] = function (button) {
    var phone = button.getAttribute("data-phone");
    var campaign = button.getAttribute("data-campaign");
    VI.api.del("/dnc/" + encodeURIComponent(phone) + VI.api.query({ campaign: campaign })).then(function () {
      VI.data.counts.dnc = Math.max(0, VI.data.counts.dnc - 1);
      ui.showToast(phone + " removed from DNC.");
      VI.refresh();
    }).catch(function (error) { ui.showToast(error.message, "error"); });
  };
  VI.actions["view-lead"] = function (button) { openLeadDetail(button.getAttribute("data-id")); };

  function openListLeadsDialog(list) {
    VI.api.get("/leads" + VI.api.query({ list: list.id, limit: 200 })).then(function (res) {
      ui.openDialog({
        title: "List " + list.id + " Leads",
        icon: "lists",
        wide: true,
        submitLabel: false,
        cancelLabel: "Close",
        body: '<div class="metric-grid">' + ui.metric("List", ui.escape(list.name)) + ui.metric("Lead Count", res.total) + ui.metric("Campaign", ui.escape(list.campaign || "—")) + "</div>" +
          leadTableHtml(res.rows, "listLeadsDialogTable", "This list has no leads.") +
          (res.total > res.rows.length ? '<p class="section-note">Showing the newest ' + res.rows.length + " of " + res.total + ' leads. Use Search For A Lead to filter.</p>' : "")
      });
    }).catch(function (error) { ui.showToast(error.message, "error"); });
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
        { label: "Modify", sort: false, render: function (row) { return '<button type="button" class="row-link" data-action="edit-list" data-id="' + ui.escape(row.id) + '">MODIFY</button> <button type="button" class="row-link" data-action="reset-list" data-id="' + ui.escape(row.id) + '">RESET</button>'; } }
      ],
      footNote: "<span>" + lists.length + " lead lists &middot; " + lists.reduce(function (sum, list) { return sum + Number(list.leadsCount || 0); }, 0) + " total leads</span><span>Click LEADS COUNT to inspect a list. RESET sets non-final leads back to NEW.</span>"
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
        '<a href="#/lists/dnc-list">DNC List</a><span class="action-sep">|</span>' +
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
  VI.actions["reset-list"] = function (button) {
    var id = button.getAttribute("data-id");
    if (!window.confirm("Reset list " + id + "? All leads that are not in a final status go back to NEW.")) return;
    VI.api.post("/lists/" + encodeURIComponent(id) + "/reset").then(function (res) {
      ui.showToast("List " + id + " reset: " + (res.reset || 0) + " leads.");
    }).catch(function (error) { ui.showToast(error.message, "error"); });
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
    var lists = VI.data.state.lists;
    var q = VI.leadQuery || { search: "", list: "", status: "" };
    window.setTimeout(function () {
      var form = document.getElementById("leadSearchForm");
      if (!form) return;
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var data = new FormData(form);
        VI.leadQuery = { search: String(data.get("search") || ""), list: String(data.get("list") || ""), status: String(data.get("status") || "") };
        VI.refresh();
      });
    }, 30);
    return ui.pageHead({
      icon: "search",
      title: "Search For A Lead",
      sub: "Find a lead by phone, name, lead ID, vendor code or email",
      actions: '<a class="btn btn-secondary" href="#/lists/show">' + ui.icon("arrow-left") + ' Back to Lists</a>' +
        '<a class="btn" href="#/lists/add-lead">' + ui.icon("plus") + " Add A Lead</a>"
    }) +
      '<form class="toolbar" id="leadSearchForm">' +
        '<div class="search-box">' + ui.icon("search") + '<input type="search" name="search" value="' + ui.escape(q.search) + '" placeholder="Phone, name, lead ID" aria-label="Search leads"></div>' +
        '<label class="field-inline">List <select name="list" aria-label="Filter by list"><option value="">All lists</option>' +
          lists.map(function (list) { return '<option value="' + ui.escape(list.id) + '"' + (q.list === list.id ? " selected" : "") + ">" + ui.escape(list.id + " - " + list.name) + "</option>"; }).join("") +
        "</select></label>" +
        '<label class="field-inline">Status <input name="status" size="8" value="' + ui.escape(q.status) + '" placeholder="Any"></label>' +
        '<button type="submit" class="btn">' + ui.icon("search") + " Search</button>" +
      "</form>" +
      ui.asyncBlock(VI.api.get("/leads" + VI.api.query({ search: q.search, list: q.list, status: q.status, limit: 200 })), function (res) {
        return leadTableHtml(res.rows, "leadsTable", "No leads match this search.") +
          '<p class="section-note">' + res.rows.length + " of " + res.total + " matching leads shown &middot; " + VI.data.counts.leads + " leads and " + VI.data.counts.dnc + " DNC numbers in the system. Click a lead ID for history and recordings.</p>";
      });
  }

  function renderLoadLeadsPage() {
    var lists = VI.data.state.lists;
    var page = ui.pageHead({
      icon: "upload",
      title: "Load New Leads",
      sub: "Import a lead file into a list",
      actions: '<a class="btn btn-secondary" href="#/lists/show">' + ui.icon("arrow-left") + ' Back to Lists</a>'
    }) +
      '<form class="form-card" id="loadLeadsForm">' +
        '<h2>Lead File Import</h2><p class="form-card-note">CSV, tab or pipe delimited. A header row with names such as phone_number, first_name, last_name, email is mapped automatically; without a header the standard column order is used (vendor_lead_code, source_id, list_id, phone_code, phone_number, title, first_name, middle, last_name, address1, address2, address3, city, state, province, postal_code, country_code, gender, date_of_birth, alt_phone, email, security_phrase, comments).</p>' +
        '<div class="form-grid">' +
          ui.field({ label: "Destination List", name: "list", type: "select", value: lists[0] ? lists[0].id : "", options: listOptions(), required: true }) +
          ui.field({ label: "File Delimiter", name: "delimiter", type: "select", value: "auto", options: [{ value: "auto", label: "Detect automatically" }, { value: "comma", label: "Comma separated" }, { value: "tab", label: "Tab separated" }, { value: "pipe", label: "Pipe separated" }] }) +
          ui.field({ label: "Duplicate Handling", name: "duplicates", type: "select", value: "skip", options: [{ value: "skip", label: "Skip duplicates" }, { value: "update", label: "Update existing" }] }) +
          ui.field({ label: "Duplicate Check Scope", name: "dupScope", type: "select", value: "list", options: [{ value: "list", label: "Same list" }, { value: "campaign", label: "Any list in the campaign" }, { value: "system", label: "Entire system" }, { value: "none", label: "No duplicate check" }] }) +
          ui.field({ label: "Lead Status", name: "status", type: "select", value: "NEW", options: ["NEW", "CALLBK", "NA"] }) +
          ui.field({ label: "Phone Code", name: "phoneCode", value: "1", pattern: "[0-9]{0,10}", hint: "Used when the file has no phone_code column." }) +
          ui.field({ label: "DNC Check", name: "dncCheck", type: "select", value: "Y", options: [{ value: "Y", label: "Skip numbers on the system DNC list" }, { value: "N", label: "Do not check" }] }) +
        "</div>" +
        '<label class="upload-zone" for="leadFile">' + ui.icon("upload") +
          "<strong>Choose a CSV or TXT lead file</strong>" +
          '<span id="leadFileName">Up to ' + ui.escape(String((VI.data.limits && VI.data.limits.leadFileMb) || 50)) + " MB.</span>" +
          '<input type="file" id="leadFile" name="file" accept=".csv,.txt,.tsv" required>' +
        "</label>" +
        '<div class="form-actions"><button type="submit" class="btn" id="leadImportBtn">' + ui.icon("upload") + ' Import Leads</button>' +
          '<a class="btn btn-secondary" href="#/lists/search-lead">View Lead Search</a></div>' +
        '<div id="leadImportResult"></div>' +
      "</form>";
    window.setTimeout(function () {
      var form = document.getElementById("loadLeadsForm");
      if (!form) return;
      var file = document.getElementById("leadFile");
      file.addEventListener("change", function () {
        document.getElementById("leadFileName").textContent = file.files[0] ? file.files[0].name : "";
      });
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var data = new FormData(form);
        if (!data.get("list")) { ui.showToast("Select a destination list.", "error"); return; }
        if (!file.files[0]) { ui.showToast("Choose a lead file.", "error"); return; }
        var button = document.getElementById("leadImportBtn");
        button.disabled = true;
        button.textContent = "Importing...";
        VI.api.upload("/leads/import", data).then(function (r) {
          document.getElementById("leadImportResult").innerHTML = '<div class="metric-grid">' +
            ui.metric("Rows read", r.total) + ui.metric("Inserted", r.inserted) + ui.metric("Updated", r.updated) +
            ui.metric("Duplicates skipped", r.duplicates) + ui.metric("DNC skipped", r.dnc) + ui.metric("Invalid", r.invalid) + "</div>" +
            (r.errors && r.errors.length ? '<ul class="plain-list">' + r.errors.map(function (e) { return "<li>" + ui.escape(e) + "</li>"; }).join("") + "</ul>" : "");
          VI.data.counts.leads += r.inserted;
          ui.showToast(r.inserted + " leads imported into list " + data.get("list") + ".");
          VI.data.reset();
        }).catch(function (error) {
          ui.showToast(error.message, "error");
        }).then(function () {
          button.disabled = false;
          button.textContent = "Import Leads";
        });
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
    if (sub === "dnc-list") return renderDncPage();
    if (sub === "search-lead" || sub === "leads") return renderLeadSearchPage();
    return renderListsPage();
  };
})();

