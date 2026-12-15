'use strict';
const net = require('node:net');
const { EventEmitter } = require('node:events');

// Minimal, dependency-free Asterisk Manager Interface client.
// - automatic login and reconnect
// - action() returns a promise resolved with the Response message
// - every Event is re-emitted as 'event' (and 'event:<Name>')
class AmiClient extends EventEmitter {
  constructor({ host, port, username, secret, reconnectMs = 3000, logger = console }) {
    super();
    this.opts = { host, port, username, secret, reconnectMs };
    this.log = logger;
    this.socket = null;
    this.buffer = '';
    this.pending = new Map();
    this.seq = 0;
    this.connected = false;
    this.stopped = false;
    this.greeted = false;
  }

  start() {
    this.stopped = false;
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    if (this.socket) this.socket.destroy();
  }

  connect() {
    const { host, port } = this.opts;
    this.buffer = '';
    this.greeted = false;
    const socket = net.createConnection({ host, port });
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.setKeepAlive(true, 10000);
    socket.on('data', chunk => this.onData(chunk));
    socket.on('error', err => this.log.warn?.(`[ami] socket error: ${err.code || err.message}`));
    socket.on('close', () => {
      const was = this.connected;
      this.connected = false;
      for (const [, p] of this.pending) p.reject(new Error('AMI connection closed'));
      this.pending.clear();
      if (was) this.emit('disconnected');
      if (!this.stopped) this.retryTimer = setTimeout(() => this.connect(), this.opts.reconnectMs);
    });
  }

  onData(chunk) {
    this.buffer += chunk;
    if (!this.greeted) {
      const nl = this.buffer.indexOf('\r\n');
      if (nl === -1) return;
      this.greeted = true; // "Asterisk Call Manager/x.y"
      this.buffer = this.buffer.slice(nl + 2);
      this.login();
    }
    let idx;
    while ((idx = this.buffer.indexOf('\r\n\r\n')) !== -1) {
      const raw = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 4);
      if (raw.trim()) this.onMessage(parseMessage(raw));
    }
  }

  onMessage(msg) {
    if (msg.Response !== undefined && msg.ActionID && this.pending.has(msg.ActionID)) {
      const p = this.pending.get(msg.ActionID);
      this.pending.delete(msg.ActionID);
      clearTimeout(p.timer);
      if (/^(success|goodbye|follows)$/i.test(msg.Response)) p.resolve(msg); else p.reject(Object.assign(new Error(msg.Message || 'AMI action failed'), { ami: msg }));
      return;
    }
    if (msg.Event) {
      this.emit('event', msg);
      this.emit('event:' + msg.Event, msg);
    }
  }

  async login() {
    try {
      await this.send({ Action: 'Login', Username: this.opts.username, Secret: this.opts.secret, Events: 'on' }, { force: true });
      this.connected = true;
      this.emit('connected');
    } catch (err) {
      this.log.error?.(`[ami] login failed: ${err.message}`);
      this.socket?.destroy();
    }
  }

  send(fields, { timeoutMs = 10000, force = false } = {}) {
    if (!this.socket || (!this.connected && !force)) return Promise.reject(new Error('AMI not connected'));
    const ActionID = fields.ActionID || `wave-${Date.now().toString(36)}-${++this.seq}`;
    const lines = [];
    for (const [k, v] of Object.entries({ ...fields, ActionID })) {
      if (v === undefined || v === null) continue;
      if (Array.isArray(v)) v.forEach(item => lines.push(`${k}: ${sanitize(item)}`));
      else lines.push(`${k}: ${sanitize(v)}`);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(ActionID); reject(new Error('AMI action timeout: ' + fields.Action)); }, timeoutMs);
      this.pending.set(ActionID, { resolve, reject, timer });
      this.socket.write(lines.join('\r\n') + '\r\n\r\n');
    });
  }
}

// Values must never carry CR/LF: that would let data inject extra AMI headers.
function sanitize(value) {
  return String(value).replace(/[\r\n]+/g, ' ');
}

function parseMessage(raw) {
  const msg = {};
  for (const line of raw.split('\r\n')) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim();
    if (key in msg) msg[key] = [].concat(msg[key], value); else msg[key] = value;
  }
  return msg;
}

module.exports = { AmiClient, parseMessage, sanitize };
