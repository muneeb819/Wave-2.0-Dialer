'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, addUser, login, settle } = require('./helpers');

let ctx, engine, driver, knex, boss;

async function agentLoggedIn(user, campaign, { closers = [] } = {}) {
  const s = await login(ctx.app, user);
  const res = await s.post('/api/v1/agent/login').send({ campaign, phone: 'P' + user, closers });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  driver.agentAnswer(user);
  await settle(engine);
  return s;
}

const sentCalls = () => driver.log_.filter(x => x.action === 'originate').map(x => x.callId);

before(async () => {
  ctx = await setup();
  ({ engine, driver, knex } = ctx);
  await addUser(knex, 'boss', 9);
  for (const u of ['a1', 'a2', 'a3']) {
    await addUser(knex, u, 1);
    await knex('phones').insert({ id: 'P' + u, name: 'Phone ' + u, server: 'wave1', status: 'ACTIVE', protocol: 'PJSIP' });
  }
  boss = await login(ctx.app, 'boss');
  const post = (key, body) => boss.post('/api/v1/collections/' + key).send(body).then(r => { assert.ok(r.status < 300, key + ' ' + JSON.stringify(r.body)); return r.body.row; });
  await post('admin.carriers', { id: 'TRUNK1', name: 'Trunk', protocol: 'PJSIP', active: 'Y', dialString: 'PJSIP/{number}@trunk1', prefix: '9' });
  await post('scripts', { id: 'S1', name: 'Pitch', active: 'Y', group: '---ALL---', color: '#ffffff', text: 'Hello --A--first_name--B--, this is --A--user--B--.' });
  await post('campaigns', { id: 'OUT1', name: 'Outbound', active: 'Y', group: '---ALL---', dialMethod: 'RATIO', level: '2', leadOrder: 'DOWN', dialStatus: 'NEW NA', dp: '', carrier: 'TRUNK1', callerId: '15551230000', script: 'S1', dropSeconds: '3', callTime: '24HRS', hopperLevel: '20' });
  await post('campaigns', { id: 'MAN1', name: 'Manual', active: 'Y', group: '---ALL---', dialMethod: 'MANUAL', level: '1', leadOrder: 'DOWN', dialStatus: 'NEW', carrier: 'TRUNK1', callTime: '24HRS', manualList: '998' });
  await post('campaigns', { id: 'INB', name: 'Inbound only', active: 'Y', group: '---ALL---', dialMethod: 'INBOUND_MAN', level: '0', closers: 'SALESQ SUPPORT', xferGroups: 'SUPPORT', callTime: '24HRS' });
  await post('lists', { id: '100', name: 'Out list', active: 'Y', campaign: 'OUT1' });
  for (let i = 1; i <= 6; i++) await knex('leads').insert({ list_id: '100', status: 'NEW', phone_number: '1555000010' + i, first_name: 'Lead' + i, entry_date: new Date() });
  await post('inboundGroups', { id: 'SALESQ', name: 'Sales queue', active: 'Y', color: '#ff0000', nextAgent: 'longest_wait_time', dropSeconds: '30', dropAction: 'HANGUP', callTime: '24HRS', list: '999' });
  await post('inboundGroups', { id: 'SUPPORT', name: 'Support', active: 'Y', color: '#00ff00', nextAgent: 'NEXT', dropSeconds: '30', dropAction: 'HANGUP', callTime: '24HRS', list: '999' });
  await post('dids', { id: '442080000001', description: 'Main line', active: 'Y', group: 'SALESQ', route: 'GROUP' });
  await post('callMenus', { id: 'IVR1', name: 'Main IVR', active: 'Y', prompt: 'welcome', timeout: '5', routes: '1=GROUP:SALESQ; 2=GROUP:SUPPORT; t=HANGUP' });
  await post('dids', { id: '442080000002', description: 'IVR line', active: 'Y', group: '', route: 'IVR', menu: 'IVR1' });
});
after(async () => { await ctx.close(); });
beforeEach(() => { driver.log_.length = 0; });

test('ratio dialing: hopper fill, pacing, routing to the agent, no-answer, hangup, disposition and agent time', async () => {
  const s = await agentLoggedIn('a1', 'OUT1');
  let st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.agent.status, 'PAUSED');
  assert.equal(st.agent.phoneState, 'UP');
  st = (await s.post('/api/v1/agent/ready')).body;
  assert.equal(st.agent.status, 'READY');

  await engine.tick(new Date());
  await settle(engine);
  const hopper = await knex('hopper').where('campaign_id', 'OUT1');
  const calls = sentCalls();
  assert.equal(calls.length, 2, 'level 2 with one ready agent dials two lines');
  assert.equal(hopper.length, 4, 'six leads, two dialed, four waiting in the hopper');
  const orig = driver.log_.find(x => x.action === 'originate');
  assert.match(orig.dialString, /^PJSIP\/91555000010\d@trunk1$/, 'carrier prefix and template applied');

  // second tick must not over-dial while two calls are pending
  await engine.tick(new Date());
  assert.equal(sentCalls().length, 2);

  driver.fail(calls[1], 'NA');
  driver.answer(calls[0], 'HUMAN');
  await settle(engine);
  st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.agent.status, 'INCALL');
  assert.equal(st.call.callId, calls[0]);
  assert.ok(st.lead.first.startsWith('Lead'));
  assert.match(st.script.text, /^Hello Lead\d, this is a1\.$/);
  assert.ok(st.statuses.some(x => x.id === 'SALE'));
  const naLead = await knex('auto_calls').where('call_id', calls[1]).first();
  assert.equal(naLead, undefined);
  const naLog = await knex('call_log').where('call_id', calls[1]).first();
  assert.equal(naLog.status, 'NA');

  driver.customerHangup(calls[0]);
  await settle(engine);
  st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.agent.status, 'DISPO');

  const bad = await s.post('/api/v1/agent/dispo').send({ status: 'NOPE' });
  assert.equal(bad.status, 400);
  st = (await s.post('/api/v1/agent/dispo').send({ status: 'SALE', comments: 'Bought it' })).body;
  assert.equal(st.agent.status, 'READY');
  const log = await knex('call_log').where('call_id', calls[0]).first();
  assert.equal(log.status, 'SALE');
  assert.equal(log.user, 'a1');
  assert.equal(log.term_reason, 'CALLER');
  const lead = await knex('leads').where('lead_id', log.lead_id).first();
  assert.equal(lead.status, 'SALE');
  assert.equal(lead.comments, 'Bought it');
  const alog = await knex('agent_log').where({ user: 'a1', status: 'SALE' }).first();
  assert.ok(alog && alog.talk_epoch, 'agent_log cycle recorded with talk segment');

  await s.post('/api/v1/agent/pause').send({ code: 'BRK' });
  st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.agent.status, 'PAUSED');
  assert.equal(st.agent.pauseCode, 'BRK');
  assert.equal((await s.post('/api/v1/agent/logout')).status, 200);
  await settle(engine);
  // clean the remaining hopper for the next tests
  await knex('hopper').delete();
});

test('answered calls with no available agent are dropped after drop_call_seconds', async () => {
  const s = await agentLoggedIn('a2', 'OUT1');
  await s.post('/api/v1/agent/ready');
  await engine.tick(new Date());
  await settle(engine);
  const [c1, c2] = sentCalls();
  driver.answer(c1);
  await settle(engine);
  driver.answer(c2); // agent is busy with c1
  await settle(engine);
  assert.equal((await knex('auto_calls').where('call_id', c2).first()).status, 'LIVE');
  await engine.tick(new Date(Date.now() + 5000));
  await settle(engine);
  const log = await knex('call_log').where('call_id', c2).first();
  assert.equal(log.status, 'DROP');
  assert.ok(driver.log_.some(x => x.action === 'hangup' && x.callId === c2));
  const stats = await knex('dial_stats').where('campaign_id', 'OUT1').first();
  assert.ok(Number(stats.drops) >= 1);
  await s.post('/api/v1/agent/hangup');
  await s.post('/api/v1/agent/dispo').send({ status: 'NI', pauseAfter: true });
  await s.post('/api/v1/agent/logout');
  await knex('hopper').delete();
});

test('manual dial: DNC is blocked, a call back is scheduled and re-enters the hopper when due', async () => {
  const s = await agentLoggedIn('a3', 'MAN1');
  await boss.post('/api/v1/dnc').send({ phone: '15559990000' });
  const blocked = await s.post('/api/v1/agent/manual-dial').send({ phone: '15559990000' });
  assert.equal(blocked.status, 403);

  let st = (await s.post('/api/v1/agent/manual-dial').send({ phone: '1 (555) 777-0001' })).body;
  assert.equal(st.agent.status, 'INCALL');
  const [callId] = sentCalls();
  driver.answer(callId);
  await settle(engine);
  assert.ok(driver.log_.some(x => x.action === 'bridge' && x.callId === callId), 'manual call bridged to the agent conference');
  st = (await s.post('/api/v1/agent/hangup')).body;
  assert.equal(st.agent.status, 'DISPO');
  const noTime = await s.post('/api/v1/agent/dispo').send({ status: 'CALLBK' });
  assert.equal(noTime.status, 400);
  const when = new Date(Date.now() + 60 * 60000).toISOString();
  st = (await s.post('/api/v1/agent/dispo').send({ status: 'CALLBK', callbackAt: when })).body;
  assert.equal(st.agent.status, 'PAUSED', 'manual-only campaigns return to PAUSED after a disposition');
  const cb = await knex('callbacks').where('status', 'ACTIVE').first();
  assert.ok(cb);
  // make it due and let the hopper pick it up for an auto campaign
  await knex('callbacks').where('callback_id', cb.callback_id).update({ callback_time: new Date(Date.now() - 1000), campaign_id: 'OUT1' });
  const res = await engine.hopper.fill(await knex('campaigns').where('campaign_id', 'OUT1').first());
  assert.ok(res.added >= 1);
  const h = await knex('hopper').where({ lead_id: cb.lead_id }).first();
  assert.equal(h.priority, 50);
  assert.equal(h.source, 'C');
  await knex('hopper').delete();

  // manual no-answer goes straight to the disposition screen
  await s.post('/api/v1/agent/manual-dial').send({ phone: '15557770002' });
  const [c2] = sentCalls().slice(-1);
  driver.fail(c2, 'B');
  await settle(engine);
  st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.agent.status, 'DISPO');
  assert.equal(st.agent.lastResult, 'B');
  await s.post('/api/v1/agent/dispo').send({ status: 'B' });
  await s.post('/api/v1/agent/logout');
});

test('inbound: DID to in-group, queue routing to a closer agent, transfer, and queue timeout', async () => {
  const s = await agentLoggedIn('a1', 'INB', { closers: ['SALESQ'] });
  await s.post('/api/v1/agent/ready');
  const callId = driver.inbound({ did: '442080000001', cid: '447700900123' });
  await settle(engine);
  let st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.agent.status, 'INCALL');
  assert.equal(st.call.ingroup, 'SALESQ');
  assert.equal(st.lead.phone, '447700900123');

  // blind transfer to SUPPORT: nobody takes SUPPORT, so it waits in queue
  st = (await s.post('/api/v1/agent/transfer').send({ ingroup: 'SUPPORT' })).body;
  assert.equal(st.agent.status, 'DISPO');
  let q = await knex('auto_calls').where('call_id', callId).first();
  assert.equal(q.status, 'QUEUE');
  assert.equal(q.ingroup_id, 'SUPPORT');
  await s.post('/api/v1/agent/dispo').send({ status: 'XFER' });

  await engine.tick(new Date(Date.now() + 31000));
  await settle(engine);
  q = await knex('auto_calls').where('call_id', callId).first();
  assert.equal(q, undefined, 'queue timeout dropped the call');
  const logs = await knex('call_log').where('channel_id', callId).orderBy('call_date');
  assert.equal(logs.length, 2, 'closer leg logged separately');
  assert.equal(logs.find(l => l.ingroup_id === 'SUPPORT').status, 'DROP');
  await s.post('/api/v1/agent/logout');
});

test('inbound IVR: a digit press routes the caller to the chosen in-group', async () => {
  const s = await agentLoggedIn('a2', 'INB', { closers: ['SUPPORT'] });
  await s.post('/api/v1/agent/ready');
  const callId = driver.inbound({ did: '442080000002', cid: '447700900555' });
  await settle(engine);
  assert.ok(driver.log_.some(x => x.action === 'menu' && x.callId === callId));
  driver.pressDigit(callId, '2');
  await settle(engine);
  const st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.agent.status, 'INCALL');
  assert.equal(st.call.ingroup, 'SUPPORT');
  await s.post('/api/v1/agent/dispo').send({ status: 'NI' });
  await s.post('/api/v1/agent/logout');
});

test('after-hours calls follow the in-group after-hours action', async () => {
  await knex('call_times').insert({ id: 'NEVER', name: 'Closed', start: '00:00', end: '00:00', active: 'Y' });
  await knex('inbound_groups').where('group_id', 'SALESQ').update({ call_time_id: 'NEVER' });
  // 00:00-00:00 is only open during minute zero; pick a time that is surely closed
  const now = new Date();
  if (now.getUTCHours() === 0 && now.getUTCMinutes() === 0) return;
  const callId = driver.inbound({ did: '442080000001', cid: '447700900999' });
  await settle(engine);
  const log = await knex('call_log').where('call_id', callId).first();
  assert.equal(log.status, 'AFTHRS');
  await knex('inbound_groups').where('group_id', 'SALESQ').update({ call_time_id: '24HRS' });
});

test('adaptive dialing lowers the level when the drop rate is over target', async () => {
  await knex('campaigns').insert({ campaign_id: 'ADP', campaign_name: 'Adaptive', active: 'Y', dial_method: 'ADAPT_AVG', auto_dial_level: 2, adaptive_max_level: 4, adaptive_dropped_pct: 3, current_dial_level: 3, call_time_id: '24HRS' });
  const { dayKey } = require('../src/lib/util');
  await knex('dial_stats').insert({ campaign_id: 'ADP', day: dayKey(new Date(), 'UTC'), calls: 100, answers: 50, drops: 10 });
  await engine.adapt(new Date());
  const c = await knex('campaigns').where('campaign_id', 'ADP').first();
  assert.ok(Number(c.current_dial_level) < 3, 'level decreased from 3 to ' + c.current_dial_level);
});

test('reports aggregate the calls made above', async () => {
  const out = (await boss.get('/api/v1/reports/run?name=' + encodeURIComponent('Outbound Calling Report'))).body;
  assert.equal(out.report, 'outbound');
  const row = out.rows.find(r => r.name === 'OUT1');
  assert.ok(row.calls >= 4 && row.sales >= 1, JSON.stringify(row));
  const inb = (await boss.get('/api/v1/reports/run?name=' + encodeURIComponent('Inbound Report - v2'))).body;
  assert.ok(inb.rows.some(r => r.name === 'SALESQ' && r.answered >= 1));
  const agents = (await boss.get('/api/v1/reports/run?name=' + encodeURIComponent('Agent Performance Detail'))).body;
  assert.ok(agents.rows.find(r => r.name === 'a1').calls >= 1);
  const rt = (await boss.get('/api/v1/realtime')).body;
  assert.ok(Array.isArray(rt.agents) && Array.isArray(rt.calls) && rt.summary);
  const srv = (await boss.get('/api/v1/reports/run?name=' + encodeURIComponent('Server Performance Report'))).body;
  assert.equal(srv.report, 'servers');
});

test('remote agents are logged in automatically and auto-dispositioned', async () => {
  await addUser(knex, 'r1', 1);
  await boss.post('/api/v1/collections/remoteAgents').send({ user: 'r1', lines: '1', server: 'wave1', conf: '8600900', group: '---ALL---', status: 'ACTIVE', campaign: 'INB', dialString: 'PJSIP/r1ext' });
  await knex('campaigns').where('campaign_id', 'INB').update({ closer_campaigns: 'SALESQ SUPPORT' });
  engine.lastRemote = 0;
  await engine.tick(new Date());
  const live = await knex('live_agents').where('user', 'r1').first();
  assert.equal(live.status, 'READY');
  const callId = driver.inbound({ did: '442080000001', cid: '447700901111' });
  await settle(engine);
  assert.ok(driver.log_.some(x => x.action === 'originateAgent' && x.user === 'r1'));
  driver.customerHangup(callId);
  await settle(engine);
  const after = await knex('live_agents').where('user', 'r1').first();
  assert.equal(after.status, 'READY');
  assert.equal((await knex('call_log').where('call_id', callId).first()).status, 'RA');
  await boss.put('/api/v1/collections/remoteAgents/r1').send({ status: 'INACTIVE' });
  engine.lastRemote = 0;
  await engine.tick(new Date());
  assert.equal(await knex('live_agents').where('user', 'r1').first(), undefined);
});

test('when the last agent logs out, still-ringing outbound calls are cancelled as no-answer, not dropped', async () => {
  for (const a of await knex('live_agents').where('campaign_id', 'OUT1')) await engine.logout(a.user).catch(() => {});
  await settle(engine);
  await knex('hopper').where('campaign_id', 'OUT1').delete();
  await knex('leads').where('list_id', '100').update({ status: 'SALE' });
  const ids = [];
  for (let i = 1; i <= 2; i++) ids.push((await knex('leads').insert({ list_id: '100', status: 'NEW', phone_number: '1555000090' + i, first_name: 'Orphan' + i, entry_date: new Date() }))[0]);
  const s = await agentLoggedIn('a3', 'OUT1');
  assert.equal((await s.post('/api/v1/agent/ready')).body.agent.status, 'READY');
  await engine.tick(new Date());
  await settle(engine);
  const calls = sentCalls();
  assert.equal(calls.length, 2, 'two lines dialed for the one ready agent');
  const lo = await s.post('/api/v1/agent/logout');
  assert.equal(lo.status, 200, JSON.stringify(lo.body));
  await settle(engine);
  const hung = driver.log_.filter(x => x.action === 'hangup').map(x => x.callId).sort();
  assert.deepEqual(hung, [...calls].sort(), 'both ringing calls were hung up');
  assert.equal((await knex('auto_calls').whereIn('call_id', calls)).length, 0);
  const statuses = (await knex('leads').whereIn('phone_number', ['15550000901', '15550000902'])).map(l => l.status);
  assert.deepEqual(statuses, ['NA', 'NA']);
});

test('an agent who disappears before dispositioning releases the lead as NODISP', async () => {
  for (const a of await knex('live_agents')) await engine.logout(a.user).catch(() => {});
  await settle(engine);
  await knex('hopper').where('campaign_id', 'OUT1').delete();
  await knex('leads').where('list_id', '100').update({ status: 'SALE' });
  await knex('leads').insert({ list_id: '100', status: 'NEW', phone_number: '15550000951', first_name: 'Gone', entry_date: new Date() });
  await knex('campaigns').where('campaign_id', 'OUT1').update({ auto_dial_level: 1 });
  const s = await agentLoggedIn('a2', 'OUT1');
  await s.post('/api/v1/agent/ready');
  await engine.tick(new Date());
  await settle(engine);
  const [callId] = sentCalls();
  assert.ok(callId, 'a call was placed');
  driver.answer(callId);
  await settle(engine);
  assert.equal((await s.get('/api/v1/agent/state')).body.agent.status, 'INCALL');
  driver.customerHangup(callId);
  await settle(engine);
  assert.equal((await s.get('/api/v1/agent/state')).body.agent.status, 'DISPO');
  // browser closed: no more heartbeats, the sweep logs the agent out
  await knex('live_agents').where('user', 'a2').update({ last_update: new Date(Date.now() - 10 * 60000) });
  await engine.tick(new Date());
  await settle(engine);
  assert.equal((await knex('live_agents').where('user', 'a2')).length, 0, 'agent was timed out');
  const lead = await knex('leads').where('phone_number', '15550000951').first();
  assert.equal(lead.status, 'NODISP');
  const log = await knex('call_log').where('lead_id', lead.lead_id).first();
  assert.equal(log.status, 'NODISP');
  await knex('campaigns').where('campaign_id', 'OUT1').update({ auto_dial_level: 2 });
});

test('manual dial by lead ID is limited to the agent campaign', async () => {
  for (const a of await knex('live_agents')) await engine.logout(a.user).catch(() => {});
  await settle(engine);
  const other = await knex('leads').where('list_id', '100').first();
  const s = await agentLoggedIn('a1', 'MAN1');
  const res = await s.post('/api/v1/agent/manual-dial').send({ leadId: other.lead_id });
  assert.equal(res.status, 403, JSON.stringify(res.body));
  await s.post('/api/v1/agent/logout');
});
