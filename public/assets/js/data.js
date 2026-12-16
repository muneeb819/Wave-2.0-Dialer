(function () {
  "use strict";
  // Server-backed store. The screens keep reading and mutating VI.data.state
  // exactly as before; VI.data.save() now works out what changed since the last
  // sync and sends the create / update / delete calls to the Wave Dialer API.
  var VI = (window.VI = window.VI || {});

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  // [state path, UI key field, server collection, read-only fields]
  var COLLECTIONS = [
    ["users", "id", "users", []],
    ["groups", "id", "groups", ["users", "active"]],
    ["campaigns", "id", "campaigns", ["currentLevel"]],
    ["lists", "id", "lists", ["leadsCount", "lastCall"]],
    ["scripts", "id", "scripts", []],
    ["filters", "id", "filters", []],
    ["inboundGroups", "id", "inboundGroups", ["queue"]],
    ["dids", "id", "dids", []],
    ["callMenus", "id", "callMenus", ["options"]],
    ["fpgGroups", "id", "fpgGroups", ["numbers"]],
    ["remoteAgents", "user", "remoteAgents", []],
    ["extensionGroups", "id", "extensionGroups", []],
    ["punches", "id", "punches", []]
  ];
  ["callTimes", "shifts", "phones", "templates", "carriers", "servers", "conferences", "systemSettings", "screenLabels", "screenColors", "systemStatuses",
    "statusGroups", "cidGroups", "voicemail", "audioStore", "musicOnHold", "vmMessageGroups", "settingsContainers", "ipLists", "queueGroups"].forEach(function (key) {
    COLLECTIONS.push(["admin." + key, "id", "admin." + key, key === "servers" ? ["load"] : []]);
  });
  ["statuses", "hotkeys", "leadRecycle", "autoAltDial", "listMix", "pauseCodes", "presets", "acCid"].forEach(function (key) {
    COLLECTIONS.push(["campaignConfig." + key, "id", "campaignConfig." + key, []]);
  });

  function emptyState() {
    var s = { admin: {}, campaignConfig: {}, servers: [], leads: [], dnc: [] };
    COLLECTIONS.forEach(function (c) { setPath(s, c[0], []); });
    return s;
  }

  function getPath(obj, path) {
    return path.split(".").reduce(function (o, key) { return o ? o[key] : undefined; }, obj);
  }
  function setPath(obj, path, value) {
    var parts = path.split(".");
    var last = parts.pop();
    var target = parts.reduce(function (o, key) { if (!o[key]) o[key] = {}; return o[key]; }, obj);
    target[last] = value;
  }

  var state = emptyState();
  var snapshot = clone(state);
  var syncing = Promise.resolve();
  var meta = { me: null, counts: { dnc: 0, leads: 0 }, telephony: null, timezone: "UTC" };

  function applyBootstrap(data) {
    Object.keys(state).forEach(function (key) { delete state[key]; });
    var fresh = data.state || emptyState();
    Object.keys(fresh).forEach(function (key) { state[key] = fresh[key]; });
    snapshot = clone(state);
    meta.me = data.me;
    meta.counts = data.counts || meta.counts;
    meta.telephony = data.telephony;
    meta.timezone = data.timezone || "UTC";
    VI.data.me = meta.me;
    VI.data.counts = meta.counts;
    VI.data.telephony = meta.telephony;
    VI.data.timezone = meta.timezone;
  }

  function load() {
    return VI.api.get("/bootstrap").then(applyBootstrap);
  }

  function comparable(row, readOnly) {
    var copy = {};
    Object.keys(row || {}).sort().forEach(function (key) {
      if (readOnly.indexOf(key) === -1) copy[key] = row[key] === null || row[key] === undefined ? "" : String(row[key]);
    });
    return JSON.stringify(copy);
  }

  function diff() {
    var ops = [];
    COLLECTIONS.forEach(function (c) {
      var path = c[0], idKey = c[1], collection = c[2], readOnly = c[3];
      var before = getPath(snapshot, path) || [];
      var after = getPath(state, path) || [];
      var oldMap = {};
      before.forEach(function (row) { oldMap[String(row[idKey])] = row; });
      var seen = {};
      after.forEach(function (row) {
        var id = String(row[idKey] === undefined ? "" : row[idKey]);
        seen[id] = true;
        var old = oldMap[id];
        if (!old) ops.push({ method: "post", url: "/collections/" + collection, body: clone(row), label: id });
        else if (comparable(old, readOnly) !== comparable(row, readOnly) || row.password) ops.push({ method: "put", url: "/collections/" + collection + "/" + encodeURIComponent(id), body: clone(row), label: id });
      });
      before.forEach(function (row) {
        var id = String(row[idKey]);
        if (!seen[id]) ops.push({ method: "del", url: "/collections/" + collection + "/" + encodeURIComponent(id), label: id });
      });
    });
    return ops;
  }

  // Send pending changes, then reload so server-computed values (counts,
  // server timestamps) show up. On any error the screen is rebuilt from the
  // server so it never shows data that was not saved.
  function save() {
    var ops = diff();
    // Never keep plain-text passwords in memory longer than needed.
    (state.users || []).forEach(function (user) { delete user.password; });
    if (!ops.length) return syncing;
    snapshot = clone(state);
    syncing = syncing.then(function () {
      var failed = null;
      return ops.reduce(function (chain, op) {
        return chain.then(function () {
          if (failed) return null;
          return VI.api[op.method](op.url, op.body).catch(function (error) { failed = { op: op, error: error }; });
        });
      }, Promise.resolve()).then(function () {
        if (failed && VI.ui) VI.ui.showToast("Not saved (" + failed.op.label + "): " + failed.error.message, "error");
        return load().then(function () { if (VI.refresh) VI.refresh(); });
      });
    }).catch(function (error) {
      if (VI.ui) VI.ui.showToast("Could not reach the server: " + error.message, "error");
    });
    return syncing;
  }

  function reset() {
    return load().then(function () { if (VI.refresh) VI.refresh(); });
  }

  function nextNumericId(rows, start) {
    var highest = start || 1000;
    rows.forEach(function (row) {
      var n = parseInt(row.id, 10);
      if (!isNaN(n) && n > highest) highest = n;
    });
    return String(highest + 1);
  }

  VI.data = {
    state: state,
    save: save,
    reset: reset,
    load: load,
    seed: emptyState(),
    nextNumericId: nextNumericId,
    clone: clone,
    whenSynced: function () { return syncing; }
  };
})();
