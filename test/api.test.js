'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { setup, addUser, login } = require('./helpers');

let ctx, admin;

before(async () => {
  ctx = await setup();
  await addUser(ctx.knex, 'boss', 9);
  await addUser(ctx.knex, 'mgr', 8);
  await addUser(ctx.knex, 'agent1', 1, { group: 'ADMIN' });
  admin = await login(ctx.app, 'boss');
});
after(async () => { await ctx.close(); });

test('login rejects bad passwords, locks after repeated failures, and requires the CSRF header', async () => {
  const bad = await request(ctx.app).post('/api/v1/auth/login').set('X-Wave-CSRF', '1').send({ username: 'agent1', password: 'nope' });
  assert.equal(bad.status, 401);
  const noHeader = await request(ctx.app).post('/api/v1/auth/login').send({ username: 'agent1', password: 'password123' });
  assert.equal(noHeader.status, 403);
  await addUser(ctx.knex, 'locky', 1);
  for (let i = 0; i < 3; i++) await request(ctx.app).post('/api/v1/auth/login').set('X-Wave-CSRF', '1').send({ username: 'locky', password: 'wrong' });
  const locked = await request(ctx.app).post('/api/v1/auth/login').set('X-Wave-CSRF', '1').send({ username: 'locky', password: 'password123' });
  assert.equal(locked.status, 429);
  const anon = await request(ctx.app).get('/api/v1/bootstrap');
  assert.equal(anon.status, 401);
});

test('bootstrap returns every collection the admin UI uses', async () => {
  const res = await admin.get('/api/v1/bootstrap');
  assert.equal(res.status, 200);
  const s = res.body.state;
  for (const key of ['users', 'groups', 'campaigns', 'lists', 'scripts', 'filters', 'inboundGroups', 'dids', 'callMenus', 'fpgGroups', 'remoteAgents', 'extensionGroups', 'punches', 'servers', 'leads', 'dnc']) {
    assert.ok(Array.isArray(s[key]), key);
  }
  for (const key of ['callTimes', 'shifts', 'phones', 'carriers', 'servers', 'conferences', 'systemSettings', 'systemStatuses', 'statusGroups', 'cidGroups', 'queueGroups']) assert.ok(Array.isArray(s.admin[key]), 'admin.' + key);
  for (const key of ['statuses', 'hotkeys', 'leadRecycle', 'autoAltDial', 'listMix', 'pauseCodes', 'presets', 'acCid']) assert.ok(Array.isArray(s.campaignConfig[key]), 'campaignConfig.' + key);
  assert.ok(s.admin.systemStatuses.find(x => x.id === 'SALE'));
  assert.ok(s.lists.find(l => l.id === '998'));
  assert.ok(!JSON.stringify(s.users).includes('scrypt'), 'password hashes never leave the server');
});

test('campaign CRUD validates input and audits changes', async () => {
  const created = await admin.post('/api/v1/collections/campaigns').send({ id: 'C100', name: 'Test Campaign', active: 'Y', group: '---ALL---', dialMethod: 'RATIO', level: '2', leadOrder: 'DOWN', dialStatus: 'NEW-', dp: '' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.row.level, '2');
  const dup = await admin.post('/api/v1/collections/campaigns').send({ id: 'C100', name: 'Again' });
  assert.equal(dup.status, 409);
  const bad = await admin.put('/api/v1/collections/campaigns/C100').send({ dialMethod: 'TURBO' });
  assert.equal(bad.status, 400);
  const upd = await admin.put('/api/v1/collections/campaigns/C100').send({ name: 'Renamed', level: '3' });
  assert.equal(upd.body.row.name, 'Renamed');
  const log = await admin.get('/api/v1/admin-log');
  assert.ok(log.body.rows.some(r => r.section === 'campaigns' && r.action === 'MODIFY' && r.record_id === 'C100'));
  const del = await admin.del('/api/v1/collections/campaigns/C100');
  assert.equal(del.status, 200);
});

test('users: passwords are hashed, levels cannot be escalated, and agents cannot use admin APIs', async () => {
  const mgr = await login(ctx.app, 'mgr');
  const esc = await mgr.post('/api/v1/collections/users').send({ id: 'newbie', name: 'New', password: 'password123', level: '9', group: 'ADMIN', active: 'Y' });
  assert.equal(esc.status, 403);
  const ok = await mgr.post('/api/v1/collections/users').send({ id: 'newbie', name: 'New', password: 'password123', level: '1', group: 'ADMIN', active: 'Y' });
  assert.equal(ok.status, 201);
  const row = await ctx.knex('users').where('user', 'newbie').first();
  assert.match(row.pass_hash, /^scrypt\$/);
  const carrier = await mgr.post('/api/v1/collections/admin.carriers').send({ id: 'TRUNK', name: 'Trunk' });
  assert.equal(carrier.status, 403, 'carriers need level 9');
  const agent = await login(ctx.app, 'agent1');
  assert.equal((await agent.get('/api/v1/bootstrap')).status, 403);
  assert.equal((await agent.post('/api/v1/collections/campaigns').send({ id: 'X', name: 'X' })).status, 403);
});

test('call menu routes are parsed and counted', async () => {
  const res = await admin.post('/api/v1/collections/callMenus').send({ id: 'MENU1', name: 'Main', active: 'Y', routes: '1=GROUP:SALES; 2=AGENT:1001; t=HANGUP' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.row.options, 3);
  const bad = await admin.post('/api/v1/collections/callMenus').send({ id: 'MENU2', name: 'Bad', routes: '1=DROP TABLE' });
  assert.equal(bad.status, 400);
});

test('lead import handles headers, duplicates and DNC, and leads are searchable', async () => {
  await admin.post('/api/v1/collections/lists').send({ id: '5000', name: 'Import list', active: 'Y', campaign: '' });
  await admin.post('/api/v1/dnc').send({ phone: '15550000003', reason: 'Customer request' });
  const csv = 'Phone,First Name,Last Name,Email\n15550000001,Ann,Lee,ann@example.com\n15550000002,Bo,Ng,\n15550000003,Dnc,Person,\n15550000001,Dup,Row,\nabc,Bad,Row,\n';
  const res = await admin.post('/api/v1/leads/import').field('list', '5000').field('duplicates', 'skip').attach('file', Buffer.from(csv), 'leads.csv');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual({ inserted: res.body.inserted, dnc: res.body.dnc, duplicates: res.body.duplicates, invalid: res.body.invalid }, { inserted: 2, dnc: 1, duplicates: 1, invalid: 1 });
  const again = await admin.post('/api/v1/leads/import').field('list', '5000').field('duplicates', 'update').attach('file', Buffer.from('phone_number,first_name\n15550000002,Bobby\n'), 'x.csv');
  assert.equal(again.body.updated, 1);
  const found = await admin.get('/api/v1/leads?search=Bobby');
  assert.equal(found.body.total, 1);
  assert.equal(found.body.rows[0].phone, '15550000002');
  const boot = await admin.get('/api/v1/bootstrap');
  assert.equal(boot.body.state.lists.find(l => l.id === '5000').leadsCount, 2);
});

test('timeclock punches use server time and block double clock-in', async () => {
  const a = await admin.post('/api/v1/collections/punches').send({ user: 'agent1', in: '2000-01-01T00:00:00Z' });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.ok(new Date(a.body.row.in).getFullYear() > 2020, 'client timestamps are ignored');
  const b = await admin.post('/api/v1/collections/punches').send({ user: 'agent1' });
  assert.equal(b.status, 409);
  const out = await admin.put('/api/v1/collections/punches/' + a.body.row.id).send({ out: 'now' });
  assert.ok(out.body.row.out);
});

test('health endpoint reports database and telephony state', async () => {
  const res = await request(ctx.app).get('/healthz');
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.telephony.driver, 'sim');
});
