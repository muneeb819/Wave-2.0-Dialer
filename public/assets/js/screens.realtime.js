(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};
  VI.actions = VI.actions || {};

  var timer = null;
  var filter = { campaign: "" };

  function statusPill(status) {
    var key = String(status || "").split(" ")[0].replace(/[^A-Z]/gi, "").toUpperCase();
    return '<span class="status-pill status-' + ui.escape(key) + '">' + ui.escape(status) + "</span>";
  }

  function liveHtml(live) {
    var agents = live.agents.filter(function (a) { return !filter.campaign || a.campaign === filter.campaign; });
    var calls = live.calls.filter(function (c) { return !filter.campaign || c.campaign === filter.campaign; });
    var s = live.summary;
    var summary = '<div class="metric-grid">' +
      ui.metric("Agents Logged In", s.agents) + ui.metric("Ready", s.ready) + ui.metric("In Call", s.incall) +
      ui.metric("Paused", s.paused) + ui.metric("Dispo", s.dispo) + ui.metric("Calls Ringing", s.ringing) + ui.metric("Calls Waiting", s.waiting) +
      "</div>";
    var campaigns = ui.table({
      id: "rtCampaigns", compact: true, rows: live.campaigns, emptyMessage: "No active campaigns.",
      columns: [
        { label: "Campaign", key: "id", render: function (r) { return '<span class="strong">' + ui.escape(r.id) + "</span> " + ui.escape(r.name); } },
        { label: "Method", key: "dialMethod" },
        { label: "Dial Level", key: "level", className: "num" },
        { label: "Hopper", key: "hopper", className: "num" },
        { label: "Agents", key: "agents", className: "num" },
        { label: "Calls Today", key: "calls", className: "num" },
        { label: "Answers", key: "answers", className: "num" },
        { label: "Drops", key: "drops", className: "num" },
        { label: "Drop %", key: "dropPct", className: "num" },
        { label: "", sort: false, render: function (r) {
          return '<button type="button" class="row-link" data-action="rt-hopper" data-id="' + ui.escape(r.id) + '">HOPPER</button>';
        } }
      ]
    });
    var agentTable = ui.table({
      id: "rtAgents", compact: true, rows: agents, emptyMessage: "No agents are logged in.",
      columns: [
        { label: "User", key: "user", render: function (r) { return '<span class="strong">' + ui.escape(r.user) + "</span> " + ui.escape(r.name); } },
        { label: "Campaign", key: "campaign" },
        { label: "Status", key: "status", render: function (r) { return statusPill(r.status + (r.pauseCode ? " " + r.pauseCode : "")); } },
        { label: "MM:SS", key: "time", className: "num" },
        { label: "Calls", key: "calls", className: "num" },
        { label: "Phone", key: "phone", render: function (r) { return ui.escape(r.phone + (r.phoneState ? " (" + r.phoneState + ")" : "")); } },
        { label: "Customer", key: "customer" },
        { label: "", sort: false, render: function (r) {
          return VI.data.me && VI.data.me.level >= 8 && r.status !== "INCALL" && r.phone !== "REMOTE"
            ? '<button type="button" class="row-link" data-action="rt-logout" data-user="' + ui.escape(r.user) + '">LOG OUT</button>' : "";
        } }
      ]
    });
    var callTable = ui.table({
      id: "rtCalls", compact: true, rows: calls, emptyMessage: "No calls in progress.",
      columns: [
        { label: "Status", key: "status", render: function (r) { return statusPill(r.status); } },
        { label: "Dir", key: "direction" },
        { label: "Campaign / In-Group", key: "campaign", render: function (r) { return ui.escape(r.ingroup || r.campaign || ""); } },
        { label: "Phone", key: "phone" },
        { label: "Agent", key: "user" },
        { label: "DID", key: "did" },
        { label: "Seconds", key: "seconds", className: "num" },
        { label: "Priority", key: "priority", className: "num" }
      ]
    });
    return '<div id="rtBody">' + summary +
      '<h2 class="section-title mt-12">Campaigns</h2>' + campaigns +
      '<h2 class="section-title mt-12">Agents (' + agents.length + ")</h2>" + agentTable +
      '<h2 class="section-title mt-12">Calls (' + calls.length + ")</h2>" + callTable +
      '<p class="section-note">Updated ' + ui.escape(new Date(live.at).toLocaleTimeString()) + ". Refreshes every 2 seconds.</p></div>";
  }

  function onPage() { return /^#\/realtime/.test(window.location.hash); }

  function poll() {
    if (!onPage()) { window.clearInterval(timer); timer = null; return; }
    if (document.hidden) return;
    VI.api.get("/realtime").then(function (live) {
      var body = document.getElementById("rtBody");
      if (body && onPage()) body.outerHTML = liveHtml(live);
    }).catch(function () { /* the next poll retries */ });
  }

  VI.pages.realtime = function () {
    if (!timer) timer = window.setInterval(poll, 2000);
    var campaigns = VI.data.state.campaigns.filter(function (c) { return c.active === "Y"; });
    window.setTimeout(function () {
      var select = document.getElementById("rtCampaignFilter");
      if (select) select.addEventListener("change", function () { filter.campaign = select.value; poll(); });
    }, 30);
    return ui.pageHead({
      icon: "reports",
      title: "Real-Time Main Report",
      sub: "Agents, calls and campaign pacing as they happen",
      actions: '<a class="btn btn-secondary" href="#/reports">' + ui.icon("arrow-left") + " Back to Reports</a>"
    }) +
      '<div class="toolbar"><label class="field-inline">Campaign <select id="rtCampaignFilter"><option value="">All campaigns</option>' +
        campaigns.map(function (c) { return '<option value="' + ui.escape(c.id) + '"' + (filter.campaign === c.id ? " selected" : "") + ">" + ui.escape(c.id + " - " + c.name) + "</option>"; }).join("") +
      "</select></label></div>" +
      ui.asyncBlock(VI.api.get("/realtime"), liveHtml);
  };

  VI.actions["rt-logout"] = function (button) {
    var user = button.getAttribute("data-user");
    if (!window.confirm("Log out agent " + user + "?")) return;
    VI.api.post("/realtime/agents/" + encodeURIComponent(user) + "/logout").then(function () {
      ui.showToast("Agent " + user + " logged out.");
      poll();
    }).catch(function (error) { ui.showToast(error.message, "error"); });
  };

  VI.actions["rt-hopper"] = function (button) {
    var id = button.getAttribute("data-id");
    VI.api.get("/hopper/" + encodeURIComponent(id)).then(function (res) {
      ui.openDialog({
        title: "Hopper for " + id,
        icon: "lists",
        wide: true,
        submitLabel: VI.data.me && VI.data.me.level >= 8 ? "Reset Hopper" : false,
        cancelLabel: "Close",
        body: '<p class="dialog-intro">Leads queued to be dialed next. The dialer refills the hopper every few seconds.</p>' + ui.table({
          id: "hopperTable", compact: true, rows: res.rows, emptyMessage: "The hopper is empty.",
          columns: [
            { label: "Lead", key: "lead_id" }, { label: "Phone", key: "phone_number" }, { label: "Lead Status", key: "lead_status" },
            { label: "Priority", key: "priority", className: "num" }, { label: "Source", key: "source" }, { label: "Hopper Status", key: "status" }
          ]
        }),
        onSubmit: function () {
          VI.api.post("/hopper/" + encodeURIComponent(id) + "/reset").then(function () { ui.showToast("Hopper for " + id + " cleared. It refills on the next cycle."); })
            .catch(function (error) { ui.showToast(error.message, "error"); });
        }
      });
    }).catch(function (error) { ui.showToast(error.message, "error"); });
  };

  // Admin change log (level 8+).
  VI.pages["admin-log"] = function () {
    return ui.pageHead({
      icon: "reports", title: "Admin Change Log", sub: "Every configuration change, who made it and when",
      actions: '<a class="btn btn-secondary" href="#/reports">' + ui.icon("arrow-left") + " Back to Reports</a>"
    }) + ui.asyncBlock(VI.api.get("/admin-log?limit=500"), function (res) {
      return ui.table({
        id: "adminLogTable", compact: true, rows: res.rows, emptyMessage: "No changes recorded yet.",
        columns: [
          { label: "Time", key: "event_time", className: "nowrap" }, { label: "User", key: "user" }, { label: "IP", key: "ip" },
          { label: "Section", key: "section" }, { label: "Action", key: "action" }, { label: "Record", key: "record_id" }, { label: "Details", key: "details" }
        ]
      });
    });
  };
})();
