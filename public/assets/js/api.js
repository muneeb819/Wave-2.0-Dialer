(function () {
  "use strict";
  var VI = (window.VI = window.VI || {});
  var BASE = "/api/v1";

  function ApiError(status, message, body) {
    this.name = "ApiError";
    this.status = status;
    this.message = message;
    this.body = body;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function request(method, path, body, options) {
    options = options || {};
    var headers = { "X-Wave-CSRF": "1", Accept: "application/json" };
    var init = { method: method, headers: headers, credentials: "same-origin" };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) { headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
    return fetch(BASE + path, init).then(function (res) {
      var type = res.headers.get("content-type") || "";
      var parse = type.indexOf("application/json") !== -1 ? res.json() : res.text().then(function (t) { return { error: t }; });
      return parse.then(function (data) {
        if (!res.ok) {
          if (res.status === 401 && !options.allow401 && VI.onUnauthorized) VI.onUnauthorized();
          throw new ApiError(res.status, (data && data.error) || ("Request failed (" + res.status + ")"), data);
        }
        return data;
      });
    });
  }

  VI.api = {
    get: function (path, options) { return request("GET", path, undefined, options); },
    post: function (path, body, options) { return request("POST", path, body === undefined ? {} : body, options); },
    put: function (path, body) { return request("PUT", path, body); },
    del: function (path) { return request("DELETE", path); },
    upload: function (path, formData) { return request("POST", path, formData); },
    query: function (params) {
      var parts = [];
      Object.keys(params || {}).forEach(function (key) {
        var value = params[key];
        if (value !== undefined && value !== null && value !== "") parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(value));
      });
      return parts.length ? "?" + parts.join("&") : "";
    },
    ApiError: ApiError
  };

  // Server-sent events with automatic reconnect (EventSource does this natively).
  VI.events = function (path, handlers) {
    var source = new EventSource(BASE + path, { withCredentials: true });
    Object.keys(handlers || {}).forEach(function (name) {
      source.addEventListener(name, function (event) {
        try { handlers[name](JSON.parse(event.data)); } catch (error) { if (window.console) console.error(error); }
      });
    });
    return source;
  };
})();
