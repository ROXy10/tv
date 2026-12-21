/* UAKino Lite: pure functions (no Lampa.*). ES5 only. */
var UAKCore = (function () {
  'use strict';

  // --- config ---

  var DEFAULT_HOST = 'https://uakino.best';
  var REQUEST_TIMEOUT = 20000;
  var KEYS = {
    host: 'uak_host',
    anihub: 'uak_anihub',
    debug: 'uak_debug',
    devProxy: 'uak_dev_proxy',
    choices: 'uak_choices'
  };
  var PROXY_HEADER_PREFIX = 'X-Uak-H-';

  // --- net ---

  function hasHeader(headers, name) {
    var low = name.toLowerCase();
    for (var k in headers) {
      if (headers.hasOwnProperty(k) && k.toLowerCase() === low) return true;
    }
    return false;
  }

  function proxyUrl(proxy, url) {
    var base = proxy.charAt(proxy.length - 1) === '/' ? proxy : proxy + '/';
    return base + '?url=' + encodeURIComponent(url);
  }

  function proxyHeaders(headers) {
    var out = {};
    for (var k in headers) {
      if (headers.hasOwnProperty(k)) out[PROXY_HEADER_PREFIX + k] = headers[k];
    }
    return out;
  }

  /** Turns request() opts into Lampa.Reguest arguments; proxy is the dev proxy address or ''. */
  function buildRequest(url, opts, proxy) {
    opts = opts || {};
    var headers = {};
    var src = opts.headers || {};
    for (var k in src) {
      if (src.hasOwnProperty(k)) headers[k] = src[k];
    }
    if (opts.referer) headers['Referer'] = opts.referer;
    if (opts.origin) headers['Origin'] = opts.origin;
    if (opts.ajax) headers['X-Requested-With'] = 'XMLHttpRequest';
    if (opts.post && !hasHeader(headers, 'Content-Type')) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    if (proxy) {
      url = proxyUrl(proxy, url);
      headers = proxyHeaders(headers);
    }
    return {
      url: url,
      post: opts.post || false,
      params: { dataType: 'text', timeout: opts.timeout || REQUEST_TIMEOUT, headers: headers }
    };
  }

  /** Normalizes native {status, message}, {responseText} (old APK) and jqXHR + exception into {status, message}. */
  function classifyError(e, exception) {
    e = e || {};
    var status = typeof e.status === 'number' ? e.status : 0;
    var message = exception || e.message || e.responseText || '';
    return { status: status, message: String(message) };
  }

  // Native substitutes this marker via the success callback when Content-Length > 2 MiB.
  var TOO_LARGE_MARKER = '[Response too large, skipped]';
  var ERR_TOO_LARGE = -1;

  /** Returns an error for a success body that is really a failure, else null. */
  function bodyError(body) {
    if (body === TOO_LARGE_MARKER) return { status: ERR_TOO_LARGE, message: 'response too large' };
    return null;
  }

  var api = {
    DEFAULT_HOST: DEFAULT_HOST,
    REQUEST_TIMEOUT: REQUEST_TIMEOUT,
    KEYS: KEYS,
    ERR_TOO_LARGE: ERR_TOO_LARGE,
    buildRequest: buildRequest,
    classifyError: classifyError,
    bodyError: bodyError
  };
  return api;
})();

if (typeof module !== 'undefined' && module.exports) module.exports = UAKCore;
