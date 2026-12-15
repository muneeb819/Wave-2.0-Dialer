'use strict';
const { EventEmitter } = require('node:events');

// In-process pub/sub with a Server-Sent Events adapter.
// Channels: "admin" (managers), "agent:<user>" (one agent), "chat".
class Bus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(0);
    this.clients = new Set();
  }

  publish(channel, payload) {
    this.emit('message', channel, payload);
    const data = `event: ${payload.type || 'message'}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const c of this.clients) {
      if (c.channels.has(channel)) {
        try { c.res.write(data); } catch { this.clients.delete(c); }
      }
    }
  }

  sse(req, res, channels) {
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders?.();
    res.write('retry: 3000\n\n');
    const client = { res, channels: new Set(channels) };
    this.clients.add(client);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, 20000);
    req.on('close', () => { clearInterval(ping); this.clients.delete(client); });
  }

  closeAll() {
    for (const c of this.clients) { try { c.res.end(); } catch { /* ignore */ } }
    this.clients.clear();
  }
}

module.exports = { Bus };
