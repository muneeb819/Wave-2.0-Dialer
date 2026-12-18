(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var ui = VI.ui;
  VI.pages = VI.pages || {};

  var reportGroupsLeft = [
    {
      title: "Real-Time Reports",
      links: ["VERM - Enhanced Reporting Module", "Real-Time Main Report", "Real-Time Campaign Summary", "Real-Time Whiteboard Report"]
    },
    {
      title: "Inbound and Outbound Calling Reports",
      links: [
        "VERM - Enhanced Reporting Module", "Inbound Report - v2", "Inbound Report by DID", "Inbound Service Level Report",
        "Inbound Summary Hourly Report", "Inbound Daily Report", "Inbound DID Report - DID Summary - Agent DID",
        "Inbound IVR Report", "Inbound Forecasting Report - Advanced", "Outbound Calling Report",
        "Outbound Summary Interval Report", "Outbound IVR Report - Callmenu Agent", "Outbound Lead Source Report",
        "Fronter - Closer Report - Detail", "Lists Pass Report", "Lists Campaign Statuses Report",
        "Called Counts List IDs Report", "Campaign Status List Report"
      ]
    }
  ];
  var reportGroupsRight = [
    {
      title: "Agent Reports",
      links: [
        "VERM - Enhanced Reporting Module", "Agent Time Detail", "Agent Status Detail - Inbound Summary",
        "Agent Performance Detail", "Team Performance Detail", "Performance Comparison Report",
        "Single Agent Daily - Time", "User Group Login Report", "User Group Hourly Report - v2",
        "User Stats", "User Time Sheet"
      ]
    },
    {
      title: "Time Clock Reports",
      links: ["User Timeclock Report", "User Group Timeclock Status Report", "User Timeclock Detail Report"]
    },
    {
      title: "Other Reports and Links",
      links: ["Server Performance Report", "Maximum System Stats", "Admin Change Log"]
    }
  ];
  // Report names, used by the user group "Allowed Reports" setting.
  VI.reportNames = reportGroupsLeft.concat(reportGroupsRight).reduce(function (all, g) { return all.concat(g.links); }, []);

  function reportSection(group) {
    return '<section aria-labelledby="report-' + group.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() + '">' +
      '<h2 class="report-heading" id="report-' + group.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() + '">' + ui.escape(group.title) + "</h2>" +
      '<ul class="report-links">' + group.links.map(function (link) {
        return '<li><a href="#/reports" data-action="open-report" data-report="' + ui.escape(link) + '">' + ui.escape(link) + "</a></li>";
      }).join("") + "</ul></section>";
  }

  function loadCell(value) {
    var level = Number(value);
    var tone = level >= 60 ? "hot" : level >= 35 ? "warn" : "";
    return '<span class="server-load-cell"><span class="load-meter" aria-hidden="true"><span class="' + tone + '" style="width:' + Math.min(100, level) + '%"></span></span>' +
      '<span class="load-value">' + ui.escape(value) + "</span></span>";
  }

  function linkCell(server, direction, value) {
    return '<button type="button" class="row-link" data-action="server-link" data-server="' + ui.escape(server) + '" data-direction="' + direction + '">' +
      ui.escape(value) + "</button>";
  }

  VI.pages.reports = function () {
    var state = VI.data.state;
    var left = reportGroupsLeft.map(reportSection).join("");
    var right = reportGroupsRight.map(reportSection).join("");
    var table = ui.table({
      id: "serverTable",
      caption: "Server statistics",
      rows: state.servers,
      emptyMessage: "No servers are configured.",
      columns: [
        { label: "Server", key: "id", render: function (row) { return '<span class="strong">' + ui.escape(row.id) + "</span>"; } },
        { label: "Description", key: "description" },
        { label: "IP", key: "ip", className: "nowrap" },
        { label: "Act", key: "act", className: "nowrap", render: function (row) { return '<span class="nowrap">' + ui.escape(row.act) + "</span>"; } },
        { label: "Load", key: "load", sortType: "num", className: "num", render: function (row) { return loadCell(row.load); } },
        { label: "Chan", key: "chan", sortType: "num", className: "num" },
        { label: "Agent", key: "agent", sortType: "num", className: "num" },
        { label: "Disk", key: "disk", className: "num" },
        { label: "Outbound", key: "outbound", className: "nowrap", render: function (row) { return linkCell(row.id, "OUTBOUND", row.outbound); } },
        { label: "Inbound", key: "inbound", className: "nowrap", render: function (row) { return linkCell(row.id, "INBOUND", row.inbound); } }
      ],
      footNote: "<span>Server totals: " + state.servers.length + " node" + (state.servers.length === 1 ? "" : "s") + " &middot; " +
        state.servers.reduce(function (sum, row) { return sum + Number(row.chan || 0); }, 0) + " active channels &middot; " +
        state.servers.reduce(function (sum, row) { return sum + Number(row.agent || 0); }, 0) + " agents logged in</span><span>Telephony: " +
        ui.escape(VI.data.telephony ? (VI.data.telephony.driver + " " + (VI.data.telephony.connected ? "connected" : "not connected")) : "unknown") + "</span>"
    });

    return ui.pageHead({
      icon: "reports",
      title: "Server Stats and Reports",
      sub: "(System Summary)",
      actions: '<a class="btn" href="#/realtime">' + ui.icon("reports") + ' Real-Time Report</a>' +
        '<button type="button" class="btn btn-secondary" data-action="refresh-servers">' + ui.icon("refresh") + " Refresh</button>"
    }) +
      '<div class="reports-grid"><div class="reports-col">' + left + '</div><div class="reports-col">' + right + "</div></div>" +
      '<section class="server-section" aria-labelledby="server-stats-heading">' +
        '<div class="server-section-head"><h2 class="section-title" id="server-stats-heading">Server Statistics</h2>' +
          '<a class="live-dot" href="#/realtime">Live &middot; Open Real-Time</a></div>' +
        table +
      "</section>";
  };
})();
