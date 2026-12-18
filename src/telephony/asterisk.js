'use strict';
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { AmiClient } = require('./ami');

// Asterisk driver. Works with the dialplan in deploy/asterisk/extensions_wave.conf.
// Customer calls use their Wave call id as the Asterisk channel uniqueid
// (Originate ChannelId), so every AMI event can be matched without lookups.
const REASON = { 0: 'ERI', 1: 'NA', 3: 'NA', 5: 'B', 8: 'CONG' };
// Q.850 hangup causes of a customer leg that never answered.
function causeReason(cause) {
  const c = Number(cause);
  if (c === 17) return 'B';
  if ([1, 22, 28].includes(c)) return 'DC';
  if ([34, 38, 41, 42, 44, 27, 3, 2, 21, 31, 47, 58, 88].includes(c)) return 'CONG';
  return 'NA';
}
const FAIL_GRACE_MS = 1500;

class AsteriskDriver extends EventEmitter {
  constructor(cfg, logger = console) {
    super();
    this.cfg = cfg;
    this.log = logger;
    this.ami = new AmiClient({ ...cfg.ami, logger });
    this.channels = new Map(); // uniqueid -> channel name
    this.agentLegs = new Map(); // uniqueid -> user
    this.agentByUser = new Map(); // user -> uniqueid
    this.live = new Set();
    this.recordings = new Map();
    this.pendingOut = new Map(); // callId -> unanswered outbound call
    this.answered = new Set();
    this.xferLegs = new Set(); // third-party legs of 3-way / consult transfers
    this.ami.on('event', e => this.onEvent(e));
    this.ami.on('connected', () => {
      this.log.info?.('[asterisk] AMI connected');
      this.emit('ready');
      this.reconcile().catch(err => this.log.warn?.(`[asterisk] reconcile failed: ${err.message}`));
    });
    this.ami.on('disconnected', () => { this.log.warn?.('[asterisk] AMI disconnected'); this.emit('down'); });
  }

  // Unique IDs of every channel Asterisk has right now.
  liveUniqueids(timeoutMs = 10000) {
    const id = `wave-chans-${Date.now().toString(36)}`;
    const ids = new Set();
    return new Promise((resolve, reject) => {
      const done = () => { clearTimeout(timer); this.ami.removeListener('event', on); };
      const timer = setTimeout(() => { done(); reject(new Error('CoreShowChannels timeout')); }, timeoutMs);
      const on = e => {
        if (e.ActionID !== id) return;
        if (e.Event === 'CoreShowChannel' && e.Uniqueid) ids.add(e.Uniqueid);
        else if (e.Event === 'CoreShowChannelsComplete') { done(); resolve(ids); }
      };
      this.ami.on('event', on);
      this.ami.send({ Action: 'CoreShowChannels', ActionID: id }, { timeoutMs }).catch(err => { done(); reject(err); });
    });
  }

  // After an AMI reconnect (Asterisk restarted or crashed, or the link dropped) the Hangup
  // events for lost channels never arrive. Compare what we track with what Asterisk has and
  // replay a Hangup for every channel that no longer exists, so calls and agents are closed.
  async reconcile() {
    if (!this.live.size && !this.pendingOut.size) return;
    const present = await this.liveUniqueids();
    const gone = [...new Set([...this.live, ...this.pendingOut.keys()])].filter(uid => !present.has(uid));
    for (const uid of gone) this.onEvent({ Event: 'Hangup', Uniqueid: uid, Channel: this.channels.get(uid) || '', Cause: '0', 'Cause-txt': 'PBX_LOST' });
    if (gone.length) this.log.warn?.(`[asterisk] reconnect: ${gone.length} channel(s) no longer exist in Asterisk, closed them`);
  }

  get name() { return 'asterisk'; }
  status() { return { driver: 'asterisk', connected: this.ami.connected, channels: this.live.size }; }
  start() { this.ami.start(); }
  stop() { this.ami.stop(); }

  onEvent(e) {
    const uid = e.Uniqueid;
    switch (e.Event) {
      case 'Newchannel':
        if (uid) { this.channels.set(uid, e.Channel); this.live.add(uid); }
        break;
      case 'Newstate':
        if (uid && e.Channel) this.channels.set(uid, e.Channel);
        if (e.ChannelStateDesc === 'Up' && this.xferLegs.has(uid)) this.emit('xfer:answered', { xferId: uid });
        if (this.xferLegs.has(uid)) break;
        if (e.ChannelStateDesc === 'Ringing' && !this.agentLegs.has(uid)) this.emit('customer:ringing', { callId: uid });
        if (e.ChannelStateDesc === 'Up' && this.agentLegs.has(uid)) this.emit('agent:answered', { user: this.agentLegs.get(uid), channel: e.Channel });
        if (e.ChannelStateDesc === 'Up' && this.pendingOut.has(uid)) { this.pendingOut.delete(uid); this.answered.add(uid); }
        break;
      case 'OriginateResponse': {
        const id = String(e.ActionID || '');
        if (id.startsWith('orig-') && e.Response !== 'Success') {
          this.failOnce(id.slice(5), REASON[Number(e.Reason)] || 'ERI');
        } else if (id.startsWith('xfer-') && e.Response !== 'Success') {
          const xferId = id.slice(5);
          if (this.xferLegs.delete(xferId)) this.emit('xfer:hangup', { xferId, reason: REASON[Number(e.Reason)] || 'ERI' });
        } else if (id.startsWith('agent-') && e.Response !== 'Success') {
          const user = id.split('-')[1];
          this.emit('agent:hangup', { user, cause: 'ORIGINATE_' + e.Reason });
        }
        break;
      }
      case 'UserEvent':
        this.onUserEvent(e);
        break;
      case 'Hangup':
        if (!uid) break;
        this.live.delete(uid);
        this.channels.delete(uid);
        if (this.xferLegs.has(uid)) {
          this.xferLegs.delete(uid);
          this.emit('xfer:hangup', { xferId: uid, reason: causeReason(e.Cause) });
        } else if (this.agentLegs.has(uid)) {
          const user = this.agentLegs.get(uid);
          this.agentLegs.delete(uid);
          if (this.agentByUser.get(user) === uid) this.agentByUser.delete(user);
          this.emit('agent:hangup', { user, cause: e['Cause-txt'] || e.Cause });
        } else if (this.pendingOut.has(uid)) {
          // Never answered. Asterisk may send the Hangup before the
          // OriginateResponse, so wait briefly and prefer its reason.
          const reason = causeReason(e.Cause);
          setTimeout(() => this.failOnce(uid, reason), FAIL_GRACE_MS).unref?.();
        } else {
          this.answered.delete(uid);
          this.emit('customer:hangup', { callId: uid, cause: e['Cause-txt'] || e.Cause });
        }
        break;
      default:
    }
  }

  failOnce(callId, reason) {
    if (!this.pendingOut.has(callId)) return;
    this.pendingOut.delete(callId);
    this.live.delete(callId);
    this.channels.delete(callId);
    this.emit('customer:failed', { callId, reason });
  }

  onUserEvent(e) {
    const name = e.UserEvent;
    const callId = e.CallID || e.Uniqueid;
    if (e.Channel && callId) this.channels.set(callId, e.Channel);
    if (name === 'WaveAnswered') { this.pendingOut.delete(callId); this.answered.add(callId); }
    if (name === 'WaveAnswered') this.emit('customer:answered', { callId, amd: (e.AMD || 'HUMAN').toUpperCase(), channel: e.Channel });
    else if (name === 'WaveInbound') this.emit('inbound:new', { callId, did: e.DID || '', cid: e.CID || '', channel: e.Channel });
    else if (name === 'WaveMenuDigit') this.emit('menu:digit', { callId, digit: e.Digit || 't' });
  }

  channelOf(callId) {
    const ch = this.channels.get(callId);
    if (!ch) throw new Error('No live channel for call ' + callId);
    return ch;
  }

  async originateCustomer({ callId, dialString, callerId, timeoutSec, amd }) {
    const now = Date.now();
    for (const [id, t] of this.pendingOut) if (now - t > 600000) this.pendingOut.delete(id);
    this.pendingOut.set(callId, now);
    try {
      await this.ami.send({
        Action: 'Originate', ActionID: 'orig-' + callId, Channel: dialString, ChannelId: callId,
        Context: 'wave-outbound', Exten: 's', Priority: 1, Timeout: timeoutSec * 1000, Async: 'true',
        CallerID: callerId || undefined,
        Variable: [`WAVE_CALLID=${callId}`, `WAVE_AMD=${amd ? 'Y' : 'N'}`]
      });
    } catch (err) {
      this.pendingOut.delete(callId);
      throw err;
    }
  }

  async originateAgent({ user, dialString, conf, callerId }) {
    const uid = `agent-${user}-${Date.now().toString(36)}`;
    this.agentLegs.set(uid, user);
    this.agentByUser.set(user, uid);
    try {
      await this.ami.send({
        Action: 'Originate', ActionID: uid, Channel: dialString, ChannelId: uid,
        Context: 'wave-agent', Exten: conf, Priority: 1, Timeout: 45000, Async: 'true',
        CallerID: callerId || `"Wave ${conf}" <${conf}>`, Variable: [`WAVE_AGENT=${user}`]
      });
    } catch (err) {
      this.agentLegs.delete(uid);
      this.agentByUser.delete(user);
      throw err;
    }
  }

  async bridge(callId, conf) {
    await this.ami.send({ Action: 'Redirect', Channel: this.channelOf(callId), Context: 'wave-conf', Exten: conf, Priority: 1 });
  }

  async hold(callId, moh = 'default') {
    const Channel = this.channelOf(callId);
    await this.ami.send({ Action: 'Setvar', Channel, Variable: 'WAVE_MOH', Value: moh });
    await this.ami.send({ Action: 'Redirect', Channel, Context: 'wave-hold', Exten: 's', Priority: 1 });
  }

  async menu(callId, { prompt, timeout }) {
    const Channel = this.channelOf(callId);
    await this.ami.send({ Action: 'Setvar', Channel, Variable: 'WAVE_MENU_PROMPT', Value: prompt || 'vm-enter-num-to-call' });
    await this.ami.send({ Action: 'Setvar', Channel, Variable: 'WAVE_MENU_TIMEOUT', Value: String(timeout || 10) });
    await this.ami.send({ Action: 'Redirect', Channel, Context: 'wave-menu', Exten: 's', Priority: 1 });
  }

  async voicemail(callId, mailbox) {
    await this.ami.send({ Action: 'Redirect', Channel: this.channelOf(callId), Context: 'wave-voicemail', Exten: mailbox, Priority: 1 });
  }

  async hangup(callId) {
    const ch = this.channels.get(callId);
    if (ch) await this.ami.send({ Action: 'Hangup', Channel: ch, Cause: 16 });
  }

  async hangupAgent(user) {
    const uid = this.agentByUser.get(user);
    const ch = uid && this.channels.get(uid);
    if (ch) await this.ami.send({ Action: 'Hangup', Channel: ch, Cause: 16 });
  }

  async startRecording(callId, filename) {
    const file = path.posix.join(this.cfg.recordingDir, filename + '.wav');
    await this.ami.send({ Action: 'MixMonitor', Channel: this.channelOf(callId), File: file, Options: 'b' });
    this.recordings.set(callId, file);
    return file;
  }

  async stopRecording(callId) {
    const ch = this.channels.get(callId);
    if (ch && this.recordings.has(callId)) await this.ami.send({ Action: 'StopMixMonitor', Channel: ch });
    this.recordings.delete(callId);
  }

  // ---- transfers -----------------------------------------------------------
  // Blind transfer: the customer leg leaves the dialer and is dialed through to dialString.
  async blindTransfer(callId, dialString, callerId) {
    const Channel = this.channelOf(callId);
    await this.ami.send({ Action: 'Setvar', Channel, Variable: 'WAVE_XFER_DIAL', Value: dialString });
    if (callerId) await this.ami.send({ Action: 'Setvar', Channel, Variable: 'WAVE_XFER_CID', Value: callerId });
    await this.ami.send({ Action: 'Redirect', Channel, Context: 'wave-xfer', Exten: 's', Priority: 1 });
  }

  // Agent "leave voicemail": plays the campaign's message to the customer, then hangs up.
  async playMessage(callId, sound) {
    const Channel = this.channelOf(callId);
    await this.ami.send({ Action: 'Setvar', Channel, Variable: 'WAVE_VM_MSG', Value: sound });
    await this.ami.send({ Action: 'Redirect', Channel, Context: 'wave-vmdrop', Exten: 's', Priority: 1 });
  }

  // Third-party leg dialed straight into the agent's conference (3-way / consult).
  async originateThird({ xferId, dialString, conf, callerId, timeoutSec = 45 }) {
    this.xferLegs.add(xferId);
    try {
      await this.ami.send({
        Action: 'Originate', ActionID: 'xfer-' + xferId, Channel: dialString, ChannelId: xferId,
        Context: 'wave-conf', Exten: conf, Priority: 1, Timeout: timeoutSec * 1000, Async: 'true', CallerID: callerId || undefined
      });
    } catch (err) {
      this.xferLegs.delete(xferId);
      throw err;
    }
  }

  async hangupThird(xferId) {
    const ch = this.channels.get(xferId);
    if (ch) await this.ami.send({ Action: 'Hangup', Channel: ch, Cause: 16 });
    else if (this.xferLegs.delete(xferId)) this.emit('xfer:hangup', { xferId, reason: 'AGENT' });
  }

  // Agent leaves a 3-way: customer and third party continue in a new conference of their own.
  async moveToConference(callId, xferId, conf) {
    const cust = this.channelOf(callId);
    const third = this.channels.get(xferId);
    const msg = { Action: 'Redirect', Channel: cust, Context: 'wave-conf', Exten: conf, Priority: 1 };
    if (third) Object.assign(msg, { ExtraChannel: third, ExtraContext: 'wave-conf', ExtraExten: conf, ExtraPriority: 1 });
    await this.ami.send(msg);
    this.xferLegs.delete(xferId);
    this.channels.delete(callId); this.live.delete(callId); this.answered.delete(callId);
  }

  // Forget a customer leg the dialer has handed off (blind transfer, voicemail drop).
  release(callId) {
    this.channels.delete(callId); this.live.delete(callId); this.answered.delete(callId); this.pendingOut.delete(callId);
  }

  async sendDtmf(callId, digits) {
    const Channel = this.channelOf(callId);
    for (const d of String(digits).replace(/[^0-9*#]/g, '')) await this.ami.send({ Action: 'PlayDTMF', Channel, Digit: d });
  }
}

module.exports = { AsteriskDriver };
