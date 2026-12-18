'use strict';
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');

// Telephony simulator: same interface and events as the Asterisk driver.
// Lets the whole dialer run end to end without a PBX (demos, training, tests).
// With autoEvents on, outbound calls ring and then answer / go to voicemail /
// get busy at the configured rates. Tests drive it explicitly instead.
class SimDriver extends EventEmitter {
  constructor(cfg = {}, logger = console) {
    super();
    this.cfg = { answerRate: 0.6, machineRate: 0.15, busyRate: 0.1, ringMinMs: 1500, ringMaxMs: 6000, talkMinSec: 0, talkMaxSec: 0, autoEvents: true, ...cfg };
    this.log = logger;
    this.calls = new Map(); // callId -> { state, conf, number }
    this.agents = new Map(); // user -> { state, conf }
    this.timers = new Set();
    this.log_ = [];
  }

  get name() { return 'sim'; }
  status() { return { driver: 'sim', connected: true, channels: this.calls.size + this.agents.size }; }
  start() { setImmediate(() => this.emit('ready')); }
  stop() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }

  later(ms, fn) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    t.unref?.();
    this.timers.add(t);
  }

  record(action, data) { this.log_.push({ action, ...data, at: Date.now() }); if (this.log_.length > 500) this.log_.shift(); }

  // ---- commands ----------------------------------------------------------
  async originateCustomer({ callId, dialString, timeoutSec }) {
    this.calls.set(callId, { state: 'RINGING', number: dialString });
    this.record('originate', { callId, dialString });
    if (!this.cfg.autoEvents) return;
    const c = this.cfg;
    this.later(200, () => this.calls.has(callId) && this.emit('customer:ringing', { callId }));
    const ring = c.ringMinMs + Math.random() * Math.max(0, c.ringMaxMs - c.ringMinMs);
    this.later(Math.min(ring, timeoutSec * 1000), () => {
      if (!this.calls.has(callId)) return;
      const roll = Math.random();
      if (roll < c.busyRate) return this.fail(callId, 'B');
      if (roll < c.busyRate + c.answerRate) return this.answer(callId, Math.random() < c.machineRate ? 'MACHINE' : 'HUMAN');
      return this.fail(callId, 'NA');
    });
  }

  async originateAgent({ user, conf }) {
    this.agents.set(user, { state: 'RINGING', conf });
    this.record('originateAgent', { user, conf });
    if (this.cfg.autoEvents) this.later(300, () => this.agentAnswer(user));
  }

  async bridge(callId, conf) {
    const call = this.calls.get(callId);
    if (!call) throw new Error('No live channel for call ' + callId);
    call.state = 'BRIDGED';
    call.conf = conf;
    this.record('bridge', { callId, conf });
    const c = this.cfg;
    if (this.cfg.autoEvents && c.talkMaxSec > 0) {
      const talk = c.talkMinSec + Math.random() * Math.max(0, c.talkMaxSec - c.talkMinSec);
      this.later(talk * 1000, () => this.customerHangup(callId));
    }
  }

  async hold(callId) {
    const call = this.calls.get(callId);
    if (!call) throw new Error('No live channel for call ' + callId);
    call.state = 'HOLD';
    call.conf = '';
    this.record('hold', { callId });
  }

  async menu(callId, { options = [] } = {}) {
    const call = this.calls.get(callId);
    if (!call) throw new Error('No live channel for call ' + callId);
    call.state = 'MENU';
    this.record('menu', { callId });
    if (this.cfg.autoEvents) this.later(800, () => this.pressDigit(callId, options[0]?.digit || 't'));
  }

  async voicemail(callId, mailbox) {
    this.record('voicemail', { callId, mailbox });
    this.later(50, () => this.customerHangup(callId, 'VOICEMAIL'));
  }

  async hangup(callId) {
    if (!this.calls.has(callId)) return;
    this.record('hangup', { callId });
    this.calls.delete(callId);
    setImmediate(() => this.emit('customer:hangup', { callId, cause: 'NORMAL_CLEARING' }));
  }

  async hangupAgent(user) {
    if (!this.agents.has(user)) return;
    this.agents.delete(user);
    this.record('hangupAgent', { user });
    setImmediate(() => this.emit('agent:hangup', { user, cause: 'NORMAL_CLEARING' }));
  }

  // ---- transfers ---------------------------------------------------------
  async blindTransfer(callId, dialString) {
    if (!this.calls.has(callId)) throw new Error('No live channel for call ' + callId);
    this.record('blindTransfer', { callId, dialString });
  }
  async playMessage(callId, sound) {
    if (!this.calls.has(callId)) throw new Error('No live channel for call ' + callId);
    this.record('playMessage', { callId, sound });
  }
  async originateThird({ xferId, dialString, conf }) {
    this.xfers = this.xfers || new Map();
    this.xfers.set(xferId, { conf, dialString });
    this.record('originateThird', { xferId, dialString, conf });
    if (this.cfg.autoEvents) this.later(500, () => this.xferAnswer(xferId));
  }
  async hangupThird(xferId) {
    if (!this.xfers?.has(xferId)) return;
    this.xfers.delete(xferId);
    this.record('hangupThird', { xferId });
    setImmediate(() => this.emit('xfer:hangup', { xferId, reason: 'AGENT' }));
  }
  async moveToConference(callId, xferId, conf) {
    this.record('moveToConference', { callId, xferId, conf });
    this.calls.delete(callId);
    this.xfers?.delete(xferId);
  }
  release(callId) { this.calls.delete(callId); }
  xferAnswer(xferId) { if (this.xfers?.has(xferId)) this.emit('xfer:answered', { xferId }); }
  xferHangup(xferId, reason = 'NA') { if (this.xfers?.delete(xferId)) this.emit('xfer:hangup', { xferId, reason }); }

  async startRecording(callId, filename) { this.record('record', { callId, filename }); return `sim://${filename}.wav`; }
  async stopRecording(callId) { this.record('stopRecord', { callId }); }
  async sendDtmf(callId, digits) { this.record('dtmf', { callId, digits }); }

  // ---- simulated network events (used by autoEvents and by tests) -------
  answer(callId, amd = 'HUMAN') {
    const call = this.calls.get(callId);
    if (!call) return;
    call.state = 'UP';
    this.emit('customer:answered', { callId, amd, channel: 'SIM/' + callId });
    if (amd === 'MACHINE') { /* engine decides to hang up */ }
  }

  fail(callId, reason = 'NA') {
    if (!this.calls.has(callId)) return;
    this.calls.delete(callId);
    this.emit('customer:failed', { callId, reason });
  }

  customerHangup(callId, cause = 'NORMAL_CLEARING') {
    if (!this.calls.has(callId)) return;
    this.calls.delete(callId);
    this.emit('customer:hangup', { callId, cause });
  }

  inbound({ did, cid }) {
    const callId = 'in' + crypto.randomUUID().replace(/-/g, '').slice(0, 22);
    this.calls.set(callId, { state: 'UP', number: cid });
    this.emit('inbound:new', { callId, did: String(did), cid: String(cid || ''), channel: 'SIM/' + callId });
    return callId;
  }

  pressDigit(callId, digit) {
    if (!this.calls.has(callId)) return;
    this.calls.get(callId).state = 'HOLD';
    this.emit('menu:digit', { callId, digit: String(digit) });
  }

  agentAnswer(user) {
    const a = this.agents.get(user);
    if (!a) return;
    a.state = 'UP';
    this.emit('agent:answered', { user, channel: 'SIM/agent-' + user });
  }

  agentDrop(user) {
    if (!this.agents.delete(user)) return;
    this.emit('agent:hangup', { user, cause: 'NETWORK' });
  }
}

module.exports = { SimDriver };
