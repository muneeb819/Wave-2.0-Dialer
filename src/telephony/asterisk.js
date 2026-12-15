'use strict';
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { AmiClient } = require('./ami');

// Asterisk driver. Works with the dialplan in deploy/asterisk/extensions_wave.conf.
// Customer calls use their Wave call id as the Asterisk channel uniqueid
// (Originate ChannelId), so every AMI event can be matched without lookups.
const REASON = { 0: 'ERI', 1: 'NA', 3: 'NA', 5: 'B', 8: 'CONG' };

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
    this.ami.on('event', e => this.onEvent(e));
    this.ami.on('connected', () => { this.log.info?.('[asterisk] AMI connected'); this.emit('ready'); });
    this.ami.on('disconnected', () => { this.log.warn?.('[asterisk] AMI disconnected'); this.emit('down'); });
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
        if (e.ChannelStateDesc === 'Ringing' && !this.agentLegs.has(uid)) this.emit('customer:ringing', { callId: uid });
        if (e.ChannelStateDesc === 'Up' && this.agentLegs.has(uid)) this.emit('agent:answered', { user: this.agentLegs.get(uid), channel: e.Channel });
        break;
      case 'OriginateResponse': {
        const id = String(e.ActionID || '');
        if (id.startsWith('orig-') && e.Response !== 'Success') {
          this.emit('customer:failed', { callId: id.slice(5), reason: REASON[Number(e.Reason)] || 'ERI' });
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
        if (this.agentLegs.has(uid)) {
          const user = this.agentLegs.get(uid);
          this.agentLegs.delete(uid);
          if (this.agentByUser.get(user) === uid) this.agentByUser.delete(user);
          this.emit('agent:hangup', { user, cause: e['Cause-txt'] || e.Cause });
        } else {
          this.emit('customer:hangup', { callId: uid, cause: e['Cause-txt'] || e.Cause });
        }
        break;
      default:
    }
  }

  onUserEvent(e) {
    const name = e.UserEvent;
    const callId = e.CallID || e.Uniqueid;
    if (e.Channel && callId) this.channels.set(callId, e.Channel);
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
    await this.ami.send({
      Action: 'Originate', ActionID: 'orig-' + callId, Channel: dialString, ChannelId: callId,
      Context: 'wave-outbound', Exten: 's', Priority: 1, Timeout: timeoutSec * 1000, Async: 'true',
      CallerID: callerId || undefined,
      Variable: [`WAVE_CALLID=${callId}`, `WAVE_AMD=${amd ? 'Y' : 'N'}`]
    });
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

  async sendDtmf(callId, digits) {
    const Channel = this.channelOf(callId);
    for (const d of String(digits).replace(/[^0-9*#]/g, '')) await this.ami.send({ Action: 'PlayDTMF', Channel, Digit: d });
  }
}

module.exports = { AsteriskDriver };
