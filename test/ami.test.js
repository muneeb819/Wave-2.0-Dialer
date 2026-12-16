'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { AsteriskDriver } = require('../src/telephony/asterisk');
const { parseMessage, sanitize } = require('../src/telephony/ami');
const { quiet } = require('./helpers');

// A tiny fake Asterisk Manager: answers Login/Originate/Redirect/Hangup and
// lets the test push events.
function fakeAmi() {
  const actions = [];
  let sock;
  const server = net.createServer(s => {
    sock = s;
    s.write('Asterisk Call Manager/9.0.0\r\n');
    let buf = '';
    s.on('data', d => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\r\n\r\n')) !== -1) {
        const msg = parseMessage(buf.slice(0, i));
        buf = buf.slice(i + 4);
        actions.push(msg);
        const ok = msg.Action === 'Login' ? (msg.Secret === 'pw' ? 'Success' : 'Error') : 'Success';
        s.write(`Response: ${ok}\r\nActionID: ${msg.ActionID}\r\nMessage: ok\r\n\r\n`);
      }
    });
  });
  const send = fields => sock.write(Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
  return { server, actions, send };
}

const wait = (emitter, evt) => new Promise(r => emitter.once(evt, r));

test('AMI values cannot inject extra headers', () => {
  assert.equal(sanitize('PJSIP/1\r\nAction: Command'), 'PJSIP/1 Action: Command');
});

test('Asterisk driver: login, originate, AMD answer, redirect to agent conference, hangup', async () => {
  const fake = fakeAmi();
  await new Promise(r => fake.server.listen(0, '127.0.0.1', r));
  const port = fake.server.address().port;
  const d = new AsteriskDriver({ ami: { host: '127.0.0.1', port, username: 'wave', secret: 'pw', reconnectMs: 50 }, recordingDir: '/var/spool/asterisk/monitor/wave' }, quiet);
  const ready = wait(d, 'ready');
  d.start();
  await ready;
  assert.equal(d.status().connected, true);

  const callId = 'abc123';
  await d.originateCustomer({ callId, dialString: 'PJSIP/15551234567@trunk', callerId: '15550000000', timeoutSec: 20, amd: true });
  const orig = fake.actions.find(a => a.Action === 'Originate');
  assert.equal(orig.ChannelId, callId);
  assert.equal(orig.Context, 'wave-outbound');
  assert.deepEqual(orig.Variable, ['WAVE_CALLID=abc123', 'WAVE_AMD=Y']);

  const ringing = wait(d, 'customer:ringing');
  fake.send({ Event: 'Newchannel', Channel: 'PJSIP/trunk-0001', Uniqueid: callId });
  fake.send({ Event: 'Newstate', Channel: 'PJSIP/trunk-0001', Uniqueid: callId, ChannelStateDesc: 'Ringing' });
  assert.deepEqual(await ringing, { callId });

  const answered = wait(d, 'customer:answered');
  fake.send({ Event: 'UserEvent', UserEvent: 'WaveAnswered', CallID: callId, AMD: 'HUMAN', Channel: 'PJSIP/trunk-0001', Uniqueid: callId });
  assert.equal((await answered).amd, 'HUMAN');

  await d.bridge(callId, '8600051');
  const redirect = fake.actions.find(a => a.Action === 'Redirect');
  assert.equal(redirect.Channel, 'PJSIP/trunk-0001');
  assert.equal(redirect.Context, 'wave-conf');
  assert.equal(redirect.Exten, '8600051');

  await d.startRecording(callId, 'rec1');
  assert.equal(fake.actions.find(a => a.Action === 'MixMonitor').File, '/var/spool/asterisk/monitor/wave/rec1.wav');

  const hung = wait(d, 'customer:hangup');
  fake.send({ Event: 'Hangup', Channel: 'PJSIP/trunk-0001', Uniqueid: callId, Cause: '16', 'Cause-txt': 'Normal Clearing' });
  assert.equal((await hung).cause, 'Normal Clearing');

  await d.originateCustomer({ callId: 'zzz', dialString: 'PJSIP/1@t', callerId: '', timeoutSec: 20, amd: false });
  const failed = wait(d, 'customer:failed');
  fake.send({ Event: 'OriginateResponse', ActionID: 'orig-zzz', Response: 'Failure', Reason: '5' });
  assert.deepEqual(await failed, { callId: 'zzz', reason: 'B' });

  // Hangup can arrive before OriginateResponse: one failure, with the originate reason.
  await d.originateCustomer({ callId: 'yyy', dialString: 'PJSIP/2@t', callerId: '', timeoutSec: 20, amd: false });
  const events = [];
  const onFail = e => events.push(e);
  d.on('customer:failed', onFail);
  fake.send({ Event: 'Hangup', Channel: 'PJSIP/t-2', Uniqueid: 'yyy', Cause: '0' });
  fake.send({ Event: 'OriginateResponse', ActionID: 'orig-yyy', Response: 'Failure', Reason: '8' });
  // An unanswered call that only reports a Hangup gets its reason from the cause.
  await d.originateCustomer({ callId: 'xxx', dialString: 'PJSIP/3@t', callerId: '', timeoutSec: 20, amd: false });
  fake.send({ Event: 'Hangup', Channel: 'PJSIP/t-3', Uniqueid: 'xxx', Cause: '17' });
  await new Promise(r => setTimeout(r, 1800));
  d.off('customer:failed', onFail);
  assert.deepEqual(events, [{ callId: 'yyy', reason: 'CONG' }, { callId: 'xxx', reason: 'B' }]);

  const inbound = wait(d, 'inbound:new');
  fake.send({ Event: 'UserEvent', UserEvent: 'WaveInbound', CallID: '1700000.1', DID: '442080000001', CID: '447700900123', Channel: 'PJSIP/carrier-02' });
  assert.deepEqual(await inbound, { callId: '1700000.1', did: '442080000001', cid: '447700900123', channel: 'PJSIP/carrier-02' });

  d.stop();
  fake.server.close();
});
