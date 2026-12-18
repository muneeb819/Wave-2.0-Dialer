'use strict';
// User group settings (VICIdial "Modify a Users Group"): every setting is enforced.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup, addUser, login, settle } = require('./helpers');

let ctx, engine, driver, knex, boss;
const post = (key, body) => boss.post('/api/v1/collections/' + key).send(body).then(r => { assert.ok(r.status < 300, key + ' ' + JSON.stringify(r.body)); return r.body.row; });
const put = (key, id, body) => boss.put('/api/v1/collections/' + key + '/' + encodeURIComponent(id)).send(body).then(r => { assert.ok(r.status < 300, key + ' ' + JSON.stringify(r.body)); return r.body.row; });

const GROUP = {
  name: 'Agents', second: 0, force: 'N', shiftEnforcement: 'OFF', campaigns: '---ALL---', shifts: '', statusGroups: '---ALL---', statusViewTime: 'N', callLogView: 'N',
  xferConsultative: 'Y', xferDialOverride: 'Y', xferVoicemail: 'Y', xferBlind: 'Y', xferDialWithCustomer: 'Y', xferParkCustomerDial: 'Y', xferPark3way: 'Y',
  fullscreen: 'N', chatGroups: '---ALL---', reports: 'ALL REPORTS', adminGroups: '---ALL---', adminCallTimes: '---ALL---',
  adminIpList: '---DISABLED---', agentIpList: '---DISABLED---', apiIpList: '---DISABLED---', webphoneUrl: '', webphoneDialpad: 'DISABLED', webphoneAutoAnswer: 'DISABLED'
};
const setGroup = (id, changes) => put('groups', id, { ...GROUP, id, ...changes });

async function onCall(s) {
  let st = (await s.post('/api/v1/agent/manual-dial').send({ phone: '15557770001' })).body;
  assert.equal(st.agent.status, 'INCALL', JSON.stringify(st));
  const callId = st.agent && st.call ? st.call.callId : driver.log_.filter(x => x.action === 'originate').pop().callId;
  driver.answer(callId);
  await settle(engine);
  return callId;
}

async function agentIn(user, campaign = 'MAN1') {
  const s = await login(ctx.app, user);
  const res = await s.post('/api/v1/agent/login').send({ campaign, phone: 'P' + user });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  driver.agentAnswer(user);
  await settle(engine);
  return s;
}

before(async () => {
  ctx = await setup();
  ({ engine, driver, knex } = ctx);
  await addUser(knex, 'boss', 9);
  boss = await login(ctx.app, 'boss');
  await post('groups', { ...GROUP, id: 'AGENTS' });
  await post('groups', { ...GROUP, id: 'TEAMB', name: 'Team B' });
  for (const [u, g] of [['g1', 'AGENTS'], ['g2', 'AGENTS'], ['g3', 'TEAMB']]) {
    await addUser(knex, u, 1, { group: g });
    await knex('phones').insert({ id: 'P' + u, name: 'Phone ' + u, server: 'wave1', status: 'ACTIVE', protocol: 'PJSIP' });
  }
  await addUser(knex, 'mgr', 8, { group: 'AGENTS' });
  await post('admin.carriers', { id: 'TRUNK1', name: 'Trunk', protocol: 'PJSIP', active: 'Y', dialString: 'PJSIP/{number}@trunk1', prefix: '9' });
  await post('campaigns', { id: 'MAN1', name: 'Manual', active: 'Y', group: '---ALL---', dialMethod: 'MANUAL', level: '1', leadOrder: 'DOWN', dialStatus: 'NEW', carrier: 'TRUNK1', callTime: '24HRS', manualList: '998', callerId: '15551230000', amMessage: 'custom-vm-msg' });
  await post('campaigns', { id: 'MAN2', name: 'Manual 2', active: 'Y', group: '---ALL---', dialMethod: 'MANUAL', level: '1', leadOrder: 'DOWN', dialStatus: 'NEW', carrier: 'TRUNK1', callTime: '24HRS', manualList: '998' });
  await post('campaignConfig.presets', { id: 'Billing', name: 'Billing desk', campaign: 'MAN1', number: '15550001111', dtmf: '12', hide: 'Y' });
  await post('campaignConfig.presets', { id: 'Other', name: 'Other campaign', campaign: 'MAN2', number: '15550002222' });
});
after(async () => { await ctx.close(); });
beforeEach(async () => { driver.log_.length = 0; await setGroup('AGENTS', {}); await knex('timeclock').delete(); });

test('user group admin dialog fields save and read back', async () => {
  const row = await setGroup('AGENTS', { campaigns: 'MAN1 MAN2', statusGroups: 'CAMPAIGN-AGENTS TEAMB', xferBlind: 'N', webphoneUrl: 'wss://pbx.example.com:8089/ws', webphoneAutoAnswer: 'Y' });
  assert.equal(row.campaigns, 'MAN1 MAN2');
  assert.equal(row.xferBlind, 'N');
  assert.equal(row.webphoneAutoAnswer, 'Y');
  const bad = await boss.put('/api/v1/collections/groups/AGENTS').send({ ...GROUP, id: 'AGENTS', shiftEnforcement: 'SOMETIMES' });
  assert.equal(bad.status, 400);
  const badUrl = await boss.put('/api/v1/collections/groups/AGENTS').send({ ...GROUP, id: 'AGENTS', webphoneUrl: 'javascript:alert(1)' });
  assert.equal(badUrl.status, 400);
});

test('login: allowed campaigns, forced timeclock (with admin exemption), agent IP list and shifts', async () => {
  await setGroup('AGENTS', { campaigns: 'MAN2' });
  let s = await login(ctx.app, 'g1');
  let r = await s.post('/api/v1/agent/login').send({ campaign: 'MAN1', phone: 'Pg1' });
  assert.equal(r.status, 403);
  const opts = (await s.get('/api/v1/agent/options')).body;
  assert.deepEqual(opts.campaigns.map(c => c.id), ['MAN2']);

  await setGroup('AGENTS', { force: 'Y' });
  r = await s.post('/api/v1/agent/login').send({ campaign: 'MAN1', phone: 'Pg1' });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /Clock in/);
  await knex('phones').insert({ id: 'Pmgr', name: 'Phone mgr', server: 'wave1', status: 'ACTIVE', protocol: 'PJSIP' }).catch(() => {});
  await setGroup('AGENTS', { force: 'ADMIN_EXEMPT' });
  const m = await login(ctx.app, 'mgr');
  r = await m.post('/api/v1/agent/login').send({ campaign: 'MAN1', phone: 'Pmgr' });
  assert.equal(r.status, 200, 'level 8 is exempt from ADMIN_EXEMPT timeclock');
  await m.post('/api/v1/agent/logout');
  r = await s.post('/api/v1/agent/login').send({ campaign: 'MAN1', phone: 'Pg1' });
  assert.equal(r.status, 403, 'agents are not exempt');

  await post('admin.ipLists', { id: 'OFFICE', name: 'Office', entries: 1, ips: '10.9.0.0/16' });
  await setGroup('AGENTS', { agentIpList: 'OFFICE' });
  r = await s.post('/api/v1/agent/login').send({ campaign: 'MAN1', phone: 'Pg1' });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /network/);

  // a shift that never covers "now": closed every day of the week
  await post('admin.shifts', { id: 'NEVER', name: 'Never', start: '00:00', end: '00:00', weekdays: '' });
  await setGroup('AGENTS', { shiftEnforcement: 'START', shifts: 'NEVER' });
  r = await s.post('/api/v1/agent/login').send({ campaign: 'MAN1', phone: 'Pg1' });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /shift/);
  await post('admin.shifts', { id: 'ALWAYS', name: 'Always', start: '00:00', end: '23:59', weekdays: '0123456' });
  await setGroup('AGENTS', { shiftEnforcement: 'ALL', shifts: 'NEVER ALWAYS' });
  s = await agentIn('g1');
  // shift closes while logged in: ALL enforcement logs the agent out on the next sweep
  await setGroup('AGENTS', { shiftEnforcement: 'ALL', shifts: 'NEVER' });
  await engine.tick(new Date());
  await settle(engine);
  assert.equal(await knex('live_agents').where('user', 'g1').first(), undefined, 'logged out at shift end');
  const ev = await knex('agent_log').where('user', 'g1').orderBy('agent_log_id', 'desc').first();
  assert.equal(ev.sub_status, 'SHIFT');
});

test('admin scope: viewable user groups, call times and allowed reports; admin IP list', async () => {
  await addUser(knex, 'sup', 8, { group: 'TEAMB' });
  await setGroup('TEAMB', { adminGroups: 'TEAMB', adminCallTimes: '24HRS', reports: 'Agent Performance' });
  const s = await login(ctx.app, 'sup');
  const users = (await s.get('/api/v1/collections/users')).body.rows.map(u => u.id);
  assert.ok(users.includes('g3') && !users.includes('g1'), 'only TEAMB users are visible');
  const grps = (await s.get('/api/v1/collections/groups')).body.rows.map(g => g.id);
  assert.deepEqual(grps, ['TEAMB']);
  const edit = await s.put('/api/v1/collections/users/g1').send({ id: 'g1', name: 'x', level: 1, group: 'AGENTS', active: 'Y' });
  assert.equal(edit.status, 403);
  const rep = await s.get('/api/v1/reports/run?name=' + encodeURIComponent('Outbound Calling Report'));
  assert.equal(rep.status, 403);
  const ok = await s.get('/api/v1/reports/run?name=' + encodeURIComponent('Agent Performance'));
  assert.notEqual(ok.status, 403, 'allowed report runs');
  await post('admin.ipLists', { id: 'HQ', name: 'HQ', entries: 1, ips: '192.0.2.10' });
  await setGroup('TEAMB', { adminIpList: 'HQ' });
  const blocked = await s.get('/api/v1/collections/users');
  assert.equal(blocked.status, 403);
  await setGroup('TEAMB', {});
});

test('agent console options carry the group settings and presets', async () => {
  await setGroup('AGENTS', { fullscreen: 'Y', callLogView: 'Y', xferVoicemail: 'N', chatGroups: 'TEAMB', webphoneUrl: 'wss://pbx.example.com:8089/ws', webphoneAutoAnswer: 'Y' });
  const s = await login(ctx.app, 'g1');
  const o = (await s.get('/api/v1/agent/options')).body;
  assert.equal(o.group.fullscreen, true);
  assert.equal(o.group.callLogView, true);
  assert.equal(o.group.xfer.voicemail, false);
  assert.equal(o.group.xfer.blind, true);
  assert.deepEqual(o.group.chatGroups.map(g => g.id), ['TEAMB']);
  assert.equal(o.sip.wss, 'wss://pbx.example.com:8089/ws');
  assert.equal(o.sip.autoAnswer, 'Y');
  const man1 = o.campaigns.find(c => c.id === 'MAN1');
  assert.deepEqual(man1.presets, [{ id: 'Billing', number: '' }], 'hidden preset number is not sent to the agent');
  // chat restricted to allowed groups
  assert.equal((await s.post('/api/v1/agent/chat').send({ group: 'AGENTS', message: 'hi' })).status, 403);
  assert.equal((await s.post('/api/v1/agent/chat').send({ group: 'TEAMB', message: 'hello team b' })).status, 201);
  const msgs = (await s.get('/api/v1/agent/chat?group=TEAMB')).body.rows;
  assert.equal(msgs[0].message, 'hello team b');
});

test('agent status view and call log view follow the group', async () => {
  const s1 = await agentIn('g1');
  const s3 = await agentIn('g3');
  await setGroup('AGENTS', { statusGroups: 'TEAMB', statusViewTime: 'Y' });
  let team = (await s1.get('/api/v1/agent/team')).body;
  assert.deepEqual(team.rows.map(r => r.user), ['g3']);
  assert.equal(typeof team.rows[0].seconds, 'number');
  await setGroup('AGENTS', { statusGroups: 'AGENTS NOT-LOGGED-IN-AGENTS' });
  team = (await s1.get('/api/v1/agent/team')).body;
  assert.deepEqual(team.rows.map(r => [r.user, r.status]), [['g1', 'PAUSED'], ['g2', 'LOGGED OUT'], ['mgr', 'LOGGED OUT']]);
  assert.equal(team.rows[0].seconds, null, 'time hidden when view time is N');
  await setGroup('AGENTS', { statusGroups: '' });
  assert.equal((await s1.get('/api/v1/agent/team')).status, 403);
  assert.equal((await s1.get('/api/v1/agent/call-log')).status, 403);
  await setGroup('AGENTS', { callLogView: 'Y' });
  assert.equal((await s1.get('/api/v1/agent/call-log')).status, 200);
  await s1.post('/api/v1/agent/logout');
  await s3.post('/api/v1/agent/logout');
});

test('transfers: blind to preset, dial override, leave voicemail', async () => {
  const s = await agentIn('g1');
  let callId = await onCall(s);
  await setGroup('AGENTS', { xferDialOverride: 'N' });
  let r = await s.post('/api/v1/agent/xfer/blind').send({ number: '15559998888' });
  assert.equal(r.status, 403, 'typed numbers need dial override');
  r = await s.post('/api/v1/agent/xfer/blind').send({ preset: 'Other' });
  assert.equal(r.status, 400, 'presets of other campaigns are not usable');
  r = await s.post('/api/v1/agent/xfer/blind').send({ preset: 'Billing' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.agent.status, 'DISPO');
  const bx = driver.log_.find(x => x.action === 'blindTransfer');
  assert.equal(bx.callId, callId);
  assert.equal(bx.dialString, 'PJSIP/915550001111@trunk1');
  assert.equal((await knex('call_log').where('call_id', callId).first()).term_reason, 'BLINDXFER');
  assert.equal(await knex('auto_calls').where('call_id', callId).first(), undefined);
  await s.post('/api/v1/agent/dispo').send({ status: 'XFER' }).then(x => x.status === 200 || s.post('/api/v1/agent/dispo').send({ status: 'A' }));
  if ((await knex('live_agents').where('user', 'g1').first()).status === 'DISPO') await s.post('/api/v1/agent/dispo').send({ status: 'A' });

  await setGroup('AGENTS', { xferBlind: 'N' });
  callId = await onCall(s);
  r = await s.post('/api/v1/agent/xfer/blind').send({ number: '15559998888' });
  assert.equal(r.status, 403, 'blind transfer turned off');
  await setGroup('AGENTS', { xferVoicemail: 'N' });
  assert.equal((await s.post('/api/v1/agent/xfer/voicemail')).status, 403);
  await setGroup('AGENTS', {});
  r = await s.post('/api/v1/agent/xfer/voicemail');
  assert.equal(r.status, 200);
  assert.equal(r.body.agent.lastResult, 'AL');
  const vm = driver.log_.find(x => x.action === 'playMessage');
  assert.equal(vm.sound, 'custom-vm-msg', 'campaign answering machine message is played');
  await s.post('/api/v1/agent/dispo').send({ status: 'A' });
  await s.post('/api/v1/agent/logout');
});

test('transfers: 3-way with customer, preset DTMF, park/grab, hang up third, leave 3-way', async () => {
  const s = await agentIn('g2');
  const callId = await onCall(s);
  await setGroup('AGENTS', { xferDialWithCustomer: 'N' });
  assert.equal((await s.post('/api/v1/agent/xfer/dial').send({ number: '15553334444' })).status, 403);
  await setGroup('AGENTS', {});
  let st = (await s.post('/api/v1/agent/xfer/dial').send({ preset: 'Billing' })).body;
  assert.equal(st.xfer.state, 'DIALING');
  assert.equal(st.xfer.number, 'Billing', 'hidden preset shows its name, not the number');
  const third = driver.log_.find(x => x.action === 'originateThird');
  const a = await knex('live_agents').where('user', 'g2').first();
  assert.equal(third.conf, a.conf_exten, 'third party is dialed into the agent conference');
  driver.xferAnswer(third.xferId);
  await settle(engine);
  st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.xfer.state, 'UP');
  await new Promise(r => setTimeout(r, 2200));
  assert.deepEqual(driver.log_.filter(x => x.action === 'dtmf' && x.callId === third.xferId).map(x => x.digits), ['12'], 'preset DTMF sent after answer');

  // a second 3-way is refused while one is up
  assert.equal((await s.post('/api/v1/agent/xfer/dial').send({ number: '15553334444' })).status, 409);
  await setGroup('AGENTS', { xferPark3way: 'N' });
  assert.equal((await s.post('/api/v1/agent/xfer/park')).status, 403);
  await setGroup('AGENTS', {});
  st = (await s.post('/api/v1/agent/xfer/park')).body;
  assert.equal(st.xfer.state, 'PARKED_UP');
  assert.ok(driver.log_.some(x => x.action === 'hold' && x.callId === callId));
  assert.equal((await s.post('/api/v1/agent/xfer/leave')).status, 409, 'cannot leave while the customer is parked');
  st = (await s.post('/api/v1/agent/xfer/grab')).body;
  assert.equal(st.xfer.state, 'UP');
  await setGroup('AGENTS', { xferConsultative: 'N' });
  assert.equal((await s.post('/api/v1/agent/xfer/leave')).status, 403);
  await setGroup('AGENTS', {});
  st = (await s.post('/api/v1/agent/xfer/leave')).body;
  assert.equal(st.agent.status, 'DISPO');
  const mv = driver.log_.find(x => x.action === 'moveToConference');
  assert.equal(mv.callId, callId);
  assert.equal(mv.xferId, third.xferId);
  assert.notEqual(mv.conf, a.conf_exten);
  assert.equal((await knex('call_log').where('call_id', callId).first()).term_reason, 'LEAVE3WAY');
  await s.post('/api/v1/agent/dispo').send({ status: 'A' });

  // park customer and dial; third party does not answer; customer stays parked until grabbed
  const c2 = await onCall(s);
  await setGroup('AGENTS', { xferParkCustomerDial: 'N' });
  assert.equal((await s.post('/api/v1/agent/xfer/dial').send({ number: '15553334444', park: true })).status, 403);
  await setGroup('AGENTS', {});
  st = (await s.post('/api/v1/agent/xfer/dial').send({ number: '15553334444', park: true })).body;
  assert.equal(st.xfer.state, 'PARKED_DIALING');
  assert.ok(driver.log_.some(x => x.action === 'hold' && x.callId === c2));
  const t2 = driver.log_.filter(x => x.action === 'originateThird').pop();
  assert.equal(t2.dialString, 'PJSIP/915553334444@trunk1');
  driver.xferHangup(t2.xferId, 'NA');
  await settle(engine);
  st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.xfer.state, 'PARKED');
  st = (await s.post('/api/v1/agent/xfer/grab')).body;
  assert.equal(st.xfer.state, '');

  // hang up third party, and dispo drops any leftover third leg
  st = (await s.post('/api/v1/agent/xfer/dial').send({ number: '15553334444' })).body;
  const t3 = driver.log_.filter(x => x.action === 'originateThird').pop();
  driver.xferAnswer(t3.xferId);
  await settle(engine);
  st = (await s.post('/api/v1/agent/xfer/hangup-third')).body;
  await settle(engine);
  st = (await s.get('/api/v1/agent/state')).body;
  assert.equal(st.xfer.state, '');
  await s.post('/api/v1/agent/xfer/dial').send({ number: '15553334444' });
  const t4 = driver.log_.filter(x => x.action === 'originateThird').pop();
  await s.post('/api/v1/agent/hangup');
  assert.ok(driver.log_.some(x => x.action === 'hangupThird' && x.xferId === t4.xferId), 'agent hangup drops the third leg');
  await s.post('/api/v1/agent/dispo').send({ status: 'A' });
  await s.post('/api/v1/agent/logout');
});
