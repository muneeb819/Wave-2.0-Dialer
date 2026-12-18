(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var icon = VI.icon;

  function escape(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  function pageHead(options) {
    var actions = options.actions || "";
    return (
      '<div class="page-head">' +
        '<div class="page-icon" aria-hidden="true">' + icon(options.icon || "reports") + "</div>" +
        '<div class="page-head-copy"><h1>' + escape(options.title) + "</h1>" +
          (options.sub ? '<div class="page-sub">' + escape(options.sub) + "</div>" : "") +
        "</div>" +
        (actions ? '<div class="head-actions">' + actions + "</div>" : "") +
      "</div>"
    );
  }

  function badge(value, options) {
    var opts = options || {};
    var normalized = String(value || "").toUpperCase();
    var variant = "badge-neutral";
    if (normalized === "Y" || normalized === "YES" || normalized === "ACTIVE" || normalized === "ONLINE") variant = "badge-yes";
    else if (normalized === "N" || normalized === "NO" || normalized === "INACTIVE") variant = "badge-no";
    else if (opts.variant) variant = "badge-" + opts.variant;
    return '<span class="badge ' + variant + '">' + escape(opts.label || value) + "</span>";
  }

  function activeBadge(value) {
    return badge(value === "Y" || value === "YES" ? "Y" : "N", { label: value === "Y" || value === "YES" ? "Yes" : "No" });
  }

  function breadcrumb(items) {
    return '<nav class="breadcrumb" aria-label="Breadcrumb">' + items.map(function (item, index) {
      var node = item.href
        ? '<a href="' + escape(item.href) + '">' + escape(item.label) + "</a>"
        : "<span>" + escape(item.label) + "</span>";
      return (index ? icon("chevron-right") : "") + node;
    }).join("") + "</nav>";
  }

  function table(options) {
    var columns = options.columns || [];
    var rows = options.rows || [];
    var actionCount = options.actions ? 1 : 0;
    var tableId = options.id || "dataTable";
    var colCount = columns.length + actionCount;
    var visibleRows = rows.length;

    var headers = columns.map(function (column, index) {
      var sortable = column.sort !== false;
      var attrs = sortable
        ? ' class="sortable" data-sort-index="' + index + '" data-sort-type="' + (column.sortType || "text") + '" aria-sort="none" tabindex="0"'
        : "";
      return "<th" + attrs + ' scope="col">' + escape(column.label) +
        (sortable ? '<span class="sort-glyph" aria-hidden="true">&#8597;</span>' : "") + "</th>";
    }).join("");
    if (actionCount) headers += '<th scope="col">' + escape(options.actionsHeader || "Actions") + "</th>";

    var bodyRows = rows.map(function (row) {
      var rowAttrs = options.rowAttributes ? " " + options.rowAttributes(row) : "";
      var cells = columns.map(function (column, index) {
        var raw = column.value ? column.value(row) : row[column.key];
        var display = column.render
          ? column.render(row)
          : (raw === undefined || raw === null || raw === "" ? '<span class="cell-muted">&mdash;</span>' : escape(raw));
        return '<td data-sort-value="' + escape(raw === undefined || raw === null ? "" : raw) + '"' +
          (column.className ? ' class="' + escape(column.className) + '"' : "") + ">" + display + "</td>";
      }).join("");
      return '<tr class="data-row"' + rowAttrs + ">" + cells +
        (actionCount ? '<td class="actions-cell">' + options.actions(row) + "</td>" : "") + "</tr>";
    }).join("");

    var emptyRow = visibleRows === 0
      ? '<tr class="empty-row"><td class="empty-cell" colspan="' + colCount + '">' + escape(options.emptyMessage || "No records found.") + "</td></tr>"
      : "";
    var noResultsRow = '<tr class="no-results-row"><td class="no-results-cell" colspan="' + colCount + '">No records match the current filters.</td></tr>';

    return (
      '<div class="table-wrap">' +
        '<table class="data-table' + (options.compact ? " compact" : "") + '" id="' + escape(tableId) + '">' +
          (options.caption ? '<caption class="sr-only">' + escape(options.caption) + "</caption>" : "") +
          "<thead><tr>" + headers + "</tr></thead>" +
          "<tbody>" + bodyRows + emptyRow + noResultsRow + "</tbody>" +
        "</table>" +
      "</div>" +
      (options.footNote ? '<div class="table-meta">' + options.footNote + "</div>" : "")
    );
  }

  function field(options) {
    var name = options.name;
    var id = "field-" + name.replace(/[^a-zA-Z0-9_-]/g, "-");
    var required = options.required ? " required" : "";
    var requiredMark = options.required ? ' <span class="req" aria-hidden="true">*</span>' : "";
    var span = options.span ? " span-2" : "";
    var hint = options.hint ? "<small>" + escape(options.hint) + "</small>" : "";
    var common = ' id="' + id + '" name="' + escape(name) + '"' + required +
      (options.placeholder ? ' placeholder="' + escape(options.placeholder) + '"' : "") +
      (options.pattern ? ' pattern="' + escape(options.pattern) + '"' : "") +
      (options.min !== undefined ? ' min="' + escape(options.min) + '"' : "") +
      (options.max !== undefined ? ' max="' + escape(options.max) + '"' : "") +
      (options.autocomplete ? ' autocomplete="' + escape(options.autocomplete) + '"' : "") +
      (options.disabled ? " disabled" : "");
    var control;
    if (options.type === "checks") {
      // Multi-select as a checkbox list; value is a space (or options.joiner) separated string.
      var joiner = options.joiner || " ";
      var chosen = String(options.value || "").split(joiner === " " ? /\s+/ : joiner).map(function (x) { return x.trim(); }).filter(Boolean);
      var boxes = (options.options || []).map(function (option, i) {
        var value = typeof option === "string" ? option : option.value;
        var label = typeof option === "string" ? option : option.label;
        var checked = chosen.indexOf(String(value)) !== -1 ? " checked" : "";
        return '<label class="check-item"><input type="checkbox" name="' + escape(name) + '" value="' + escape(value) + '"' + checked +
          (options.disabled ? " disabled" : "") + ' id="' + id + "-" + i + '"> ' + escape(label) + "</label>";
      }).join("");
      return '<fieldset class="field check-field' + span + '" id="' + id + '"><legend>' + escape(options.label) + requiredMark + "</legend>" +
        '<div class="check-list">' + (boxes || '<span class="muted">Nothing to choose from yet.</span>') + "</div>" + hint + "</fieldset>";
    }
    if (options.type === "select") {
      var opts = (options.options || []).map(function (option) {
        var value = typeof option === "string" ? option : option.value;
        var label = typeof option === "string" ? option : option.label;
        var selected = String(value) === String(options.value) ? " selected" : "";
        return '<option value="' + escape(value) + '"' + selected + ">" + escape(label) + "</option>";
      }).join("");
      control = '<select' + common + ">" + opts + "</select>";
    } else if (options.type === "textarea") {
      control = '<textarea' + common + ' rows="' + (options.rows || 5) + '">' + escape(options.value || "") + "</textarea>";
    } else {
      var type = options.type || "text";
      control = '<input type="' + escape(type) + '"' + common + ' value="' + escape(options.value || "") + '">';
    }
    return '<label class="field' + span + '" for="' + id + '">' +
      "<span>" + escape(options.label) + requiredMark + "</span>" + control + hint + "</label>";
  }


  // ---- field specs shared by the configuration dialogs ----
  // spec: [{ name, label, type, options, hint, value(default), pattern, span, section }]
  function specFields(spec, record) {
    var html = "";
    spec.forEach(function (item) {
      if (item.section) { html += '<h3 class="form-section span-2">' + escape(item.section) + "</h3>"; return; }
      var value = record && record[item.name] !== undefined && record[item.name] !== null ? record[item.name] : (item.value !== undefined ? item.value : "");
      var opts = typeof item.options === "function" ? item.options() : item.options;
      if (item.type === "select" && opts) {
        var known = opts.some(function (o) { return String(typeof o === "string" ? o : o.value) === String(value); });
        if (!known && value !== "") opts = opts.concat([{ value: value, label: value + " (current)" }]);
      }
      html += field(Object.assign({}, item, { value: value, options: opts }));
    });
    return html;
  }

  function readSpec(spec, form) {
    var data = new FormData(form);
    var out = {};
    spec.forEach(function (item) {
      if (item.section || item.disabled) return;
      if (item.type === "checks") { out[item.name] = data.getAll(item.name).map(String).join(item.joiner || " "); return; }
      out[item.name] = String(data.get(item.name) === null ? "" : data.get(item.name)).trim();
    });
    return out;
  }

  // Options from a state collection, with an optional blank first entry.
  function optionsFrom(rows, blank, labelKey) {
    var list = (rows || []).map(function (row) { return { value: row.id, label: row.id + (row[labelKey || "name"] ? " - " + row[labelKey || "name"] : "") }; });
    return blank ? [{ value: "", label: blank }].concat(list) : list;
  }

  var YES_NO = [{ value: "Y", label: "Yes" }, { value: "N", label: "No" }];

  function metric(label, value, hint) {
    return '<div class="metric"><span class="metric-label">' + escape(label) + "</span>" +
      '<span class="metric-value">' + value + (hint ? " <small>" + escape(hint) + "</small>" : "") + "</span></div>";
  }

  function formatDate(value, withTime) {
    var date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return String(value || "");
    var datePart = date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    if (!withTime) return datePart;
    return datePart + " " + date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" });
  }

  function formatShortDate(value) {
    var date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return String(value || "");
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function formatTime(value, seconds) {
    var date = value instanceof Date ? value : new Date(value);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: seconds ? "2-digit" : undefined });
  }

  function formatDuration(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    var seconds = total % 60;
    return [hours, minutes, seconds].map(function (part) { return String(part).padStart(2, "0"); }).join(":");
  }

  function applyFilters(tableId) {
    var table = document.getElementById(tableId);
    if (!table) return;
    var searches = Array.prototype.slice.call(document.querySelectorAll('[data-search-for="' + tableId + '"]'));
    var groups = Array.prototype.slice.call(document.querySelectorAll('[data-group-for="' + tableId + '"]'));
    var actives = Array.prototype.slice.call(document.querySelectorAll('[data-active-for="' + tableId + '"]'));
    var searchText = searches.map(function (input) { return input.value.trim().toLowerCase(); }).filter(Boolean)[0] || "";
    var terms = searchText.split(/\s+/).filter(Boolean);
    var group = groups.map(function (select) { return select.value; }).filter(Boolean)[0] || "";
    var activeOnly = actives.some(function (box) { return box.checked; });
    var rows = Array.prototype.slice.call(table.querySelectorAll("tbody tr.data-row"));
    var visible = 0;
    rows.forEach(function (row) {
      var haystack = (row.getAttribute("data-search") || "").toLowerCase();
      var matchesTerms = terms.every(function (term) { return haystack.indexOf(term) !== -1; });
      var matchesGroup = !group || row.getAttribute("data-group") === group;
      var matchesActive = !activeOnly || row.getAttribute("data-active") === "Y";
      var show = matchesTerms && matchesGroup && matchesActive;
      row.hidden = !show;
      if (show) visible += 1;
    });
    var noResults = table.querySelector("tbody tr.no-results-row");
    if (noResults) noResults.classList.toggle("visible", visible === 0 && rows.length > 0);
    Array.prototype.forEach.call(document.querySelectorAll('[data-count-for="' + tableId + '"]'), function (node) {
      node.textContent = String(visible);
    });
    var empty = table.querySelector("tbody tr.empty-row");
    if (empty) empty.hidden = false;
  }

  function sortTable(header) {
    var table = header.closest("table");
    if (!table) return;
    var index = Number(header.getAttribute("data-sort-index"));
    var type = header.getAttribute("data-sort-type") || "text";
    var direction = header.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
    var tbody = table.tBodies[0];
    var rows = Array.prototype.slice.call(tbody.querySelectorAll("tr.data-row"));
    if (!rows.length) return;
    Array.prototype.forEach.call(table.querySelectorAll('thead th[aria-sort]'), function (th) {
      th.setAttribute("aria-sort", "none");
      var glyph = th.querySelector(".sort-glyph");
      if (glyph) glyph.textContent = "\u2195";
    });
    header.setAttribute("aria-sort", direction);
    var glyph = header.querySelector(".sort-glyph");
    if (glyph) glyph.textContent = direction === "ascending" ? "\u2191" : "\u2193";
    rows.sort(function (a, b) {
      var aRaw = (a.cells[index] && a.cells[index].getAttribute("data-sort-value")) || "";
      var bRaw = (b.cells[index] && b.cells[index].getAttribute("data-sort-value")) || "";
      if (aRaw === "" && bRaw !== "") return 1;
      if (bRaw === "" && aRaw !== "") return -1;
      var result;
      if (type === "num") {
        result = parseFloat(aRaw.replace(/[^0-9.-]/g, "")) - parseFloat(bRaw.replace(/[^0-9.-]/g, ""));
        if (isNaN(result)) result = 0;
      } else {
        result = aRaw.localeCompare(bRaw, "en", { numeric: true, sensitivity: "base" });
      }
      return direction === "ascending" ? result : -result;
    });
    rows.forEach(function (row) { tbody.appendChild(row); });
    var noResults = tbody.querySelector("tr.no-results-row");
    if (noResults) tbody.appendChild(noResults);
  }

  document.addEventListener("click", function (event) {
    var header = event.target.closest("th.sortable");
    if (header) sortTable(header);
  });
  document.addEventListener("keydown", function (event) {
    var header = event.target.closest("th.sortable");
    if (header && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      sortTable(header);
    }
  });
  document.addEventListener("input", function (event) {
    var control = event.target.closest("[data-search-for], [data-group-for], [data-active-for]");
    if (!control) return;
    var table = control.getAttribute("data-search-for") || control.getAttribute("data-group-for") || control.getAttribute("data-active-for");
    if (table) applyFilters(table);
  });
  document.addEventListener("change", function (event) {
    var control = event.target.closest("[data-search-for], [data-group-for], [data-active-for]");
    if (!control) return;
    var table = control.getAttribute("data-search-for") || control.getAttribute("data-group-for") || control.getAttribute("data-active-for");
    if (table) applyFilters(table);
  });

  function openDialog(options) {
    var dialog = document.createElement("dialog");
    var classes = "dialog";
    if (options.wide) classes += " dialog-wide";
    if (options.narrow) classes += " dialog-narrow";
    dialog.className = classes;
    var head = '<div class="dialog-head">' + icon(options.icon || "edit") + "<h2>" + escape(options.title || "Dialog") + "</h2>" +
      '<button type="button" class="dialog-close" data-close-dialog aria-label="Close dialog">' + icon("close") + "</button></div>";
    var footer = "";
    var extraFooter = options.extraFooter || "";
    if (extraFooter || options.submitLabel !== false || options.cancelLabel !== false) {
      footer = '<div class="dialog-foot">' + extraFooter +
        (options.cancelLabel !== false ? '<button type="button" class="btn btn-secondary" data-close-dialog>' + escape(options.cancelLabel || "Cancel") + "</button>" : "") +
        (options.submitLabel !== false ? '<button type="submit" class="btn ' + (options.danger ? "btn-danger" : "") + '">' + escape(options.submitLabel || "Save") + "</button>" : "") +
        "</div>";
    }
    dialog.innerHTML = "<form>" + head + '<div class="dialog-body">' + (options.body || "") + "</div>" + footer + "</form>";
    (document.getElementById("modalRoot") || document.body).appendChild(dialog);
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "open");

    Array.prototype.forEach.call(dialog.querySelectorAll("[data-close-dialog]"), function (button) {
      button.addEventListener("click", function () { dialog.close(); });
    });
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", function () { dialog.remove(); });
    var form = dialog.querySelector("form");
    if (form) {
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var result;
        try {
          result = options.onSubmit ? options.onSubmit(form, dialog) : undefined;
        } catch (error) {
          showToast(error.message || "Something went wrong.", "error");
          return;
        }
        if (result !== false && dialog.open) dialog.close();
      });
    }
    window.requestAnimationFrame(function () {
      var focusTarget = options.focusSelector ? dialog.querySelector(options.focusSelector) : dialog.querySelector("input:not([type=hidden]), select, textarea, button");
      if (focusTarget) focusTarget.focus();
    });
    if (typeof options.onMount === "function") options.onMount(dialog);
    return dialog;
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (dialog.open) dialog.close();
    else dialog.remove();
  }

  function showToast(message, type) {
    var root = document.getElementById("toasts");
    if (!root) return;
    var toast = document.createElement("div");
    var toastType = type || "success";
    toast.className = "toast " + (toastType === "success" ? "" : toastType);
    toast.innerHTML = icon(toastType === "error" ? "alert" : toastType === "info" ? "help" : "check") +
      "<span>" + escape(message) + "</span>";
    root.appendChild(toast);
    window.setTimeout(function () {
      toast.classList.add("leaving");
      window.setTimeout(function () { toast.remove(); }, 220);
    }, 3800);
  }

  function confirmDialog(options) {
    return openDialog({
      title: options.title,
      icon: options.icon || "alert",
      narrow: true,
      danger: options.danger,
      body: '<p class="dialog-intro">' + escape(options.message) + "</p>" +
        (options.detail ? '<div class="note-box">' + options.detail + "</div>" : ""),
      submitLabel: options.confirmLabel || "Confirm",
      cancelLabel: options.cancelLabel || "Cancel",
      onSubmit: function () {
        if (typeof options.onConfirm === "function") options.onConfirm();
      }
    });
  }

  function downloadCSV(columns, rows, fileName) {
    var escapeCell = function (value) {
      var text = String(value == null ? "" : value);
      return '"' + text.replace(/"/g, '""') + '"';
    };
    var lines = [columns.map(function (column) { return escapeCell(column.label); }).join(",")];
    rows.forEach(function (row) {
      lines.push(columns.map(function (column) {
        var value = column.value ? column.value(row) : row[column.key];
        return escapeCell(value);
      }).join(","));
    });
    var blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = (fileName || "wave-report").replace(/[^a-z0-9._-]/gi, "_") + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 800);
  }

  function isoDay(date) {
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  }

  // Render a server report ({columns, rows, metrics, chart}) as HTML.
  function reportHtml(data, tableId) {
    var max = data.chart && data.chart.values.length ? Math.max.apply(null, data.chart.values.concat([1])) : 1;
    var chart = data.chart && data.chart.values.length ? '<div class="report-chart" aria-hidden="true">' + data.chart.values.map(function (value, index) {
      return '<span style="height:' + Math.max(2, Math.round((value / max) * 100)) + '%" title="' + escape(data.chart.labels[index] + ": " + value) + '"></span>';
    }).join("") + '</div><div class="report-chart-label"><span>' + escape(data.chart.labels[0]) + "</span><span>" + escape(data.chart.labels[data.chart.labels.length - 1]) + "</span></div>" : "";
    return '<div class="metric-grid">' + (data.metrics || []).map(function (m) { return metric(m.label, escape(m.value)); }).join("") + "</div>" + chart +
      table({
        id: tableId || "reportTable",
        compact: false,
        columns: data.columns.map(function (c) { return { label: c.label, key: c.key, className: c.num ? "num" : "", sortType: c.num ? "num" : "text" }; }),
        rows: data.rows,
        emptyMessage: "No activity in this date range."
      });
  }

  function openReport(name, params) {
    params = params || {};
    if (/real-?time|whiteboard/i.test(name)) { window.location.hash = "#/realtime"; return; }
    if (/change log/i.test(name)) { window.location.hash = "#/admin-log"; return; }
    var today = new Date();
    var weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 6);
    var from = params.from || isoDay(weekAgo);
    var to = params.to || isoDay(today);
    var lastData = null;
    openDialog({
      title: name,
      icon: "reports",
      wide: true,
      submitLabel: false,
      cancelLabel: "Close",
      body:
        '<form class="report-controls" data-report-form>' +
          '<label>From <input type="date" name="from" value="' + escape(from) + '" required></label>' +
          '<label>To <input type="date" name="to" value="' + escape(to) + '" required></label>' +
          '<button type="submit" class="btn btn-secondary btn-sm">' + icon("refresh") + " Run</button>" +
          '<span class="spacer"></span>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-download-report>' + icon("download") + " Download CSV</button>" +
        "</form>" +
        '<div data-report-body><div class="async-loading">Running report...</div></div>',
      onMount: function (dialog) {
        var form = dialog.querySelector("[data-report-form]");
        var body = dialog.querySelector("[data-report-body]");
        var run = function () {
          var fd = new FormData(form);
          var query = { name: name, from: fd.get("from"), to: fd.get("to") };
          Object.keys(params).forEach(function (key) { if (key !== "from" && key !== "to") query[key] = params[key]; });
          body.innerHTML = '<div class="async-loading">Running report...</div>';
          VI.api.get("/reports/run" + VI.api.query(query)).then(function (data) {
            lastData = data;
            body.innerHTML = reportHtml(data, "reportPreviewTable");
          }).catch(function (error) {
            body.innerHTML = '<div class="empty-state"><h2>Report failed</h2><p>' + escape(error.message) + "</p></div>";
          });
        };
        form.addEventListener("submit", function (event) { event.preventDefault(); run(); });
        dialog.querySelector("[data-download-report]").addEventListener("click", function () {
          if (!lastData) return;
          downloadCSV(lastData.columns.map(function (c) { return { label: c.label, key: c.key }; }), lastData.rows, name);
          showToast("Report CSV downloaded.");
        });
        run();
      }
    });
  }

  // Render a placeholder now and fill it when a promise resolves. Used by the
  // pages whose data now comes from the server instead of local samples.
  var asyncSeq = 0;
  function asyncBlock(promise, render) {
    var id = "async-" + (++asyncSeq);
    promise.then(function (data) {
      var el = document.getElementById(id);
      if (el) el.outerHTML = render(data);
    }).catch(function (error) {
      var el = document.getElementById(id);
      if (el) el.outerHTML = '<div class="empty-state"><h2>Could not load data</h2><p>' + escape(error.message) + "</p></div>";
    });
    return '<div id="' + id + '" class="async-loading">Loading...</div>';
  }

  VI.ui = {
    escape: escape,
    icon: icon,
    pageHead: pageHead,
    badge: badge,
    activeBadge: activeBadge,
    breadcrumb: breadcrumb,
    table: table,
    field: field,
    metric: metric,
    formatDate: formatDate,
    formatShortDate: formatShortDate,
    formatTime: formatTime,
    formatDuration: formatDuration,
    applyFilters: applyFilters,
    openDialog: openDialog,
    closeDialog: closeDialog,
    showToast: showToast,
    confirmDialog: confirmDialog,
    downloadCSV: downloadCSV,
    openReport: openReport,
    reportHtml: reportHtml,
    asyncBlock: asyncBlock,
    specFields: specFields,
    readSpec: readSpec,
    optionsFrom: optionsFrom,
    YES_NO: YES_NO
  };
})();
