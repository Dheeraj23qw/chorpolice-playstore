/* global Buffer */
// Minimal in-process fake of react-native-tcp-socket for transport tests.
// Tests drive behaviour through the exported `__fake` controls.
const { EventEmitter } = require("events");

class FakeSocket extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.remoteAddress = opts.remoteAddress;
    this._destroyed = false;
    this._readyState = opts.readyState || "open";
    this.writes = [];
  }
  get destroyed() { return this._destroyed; }
  get readyState() { return this._readyState; }
  write(data) { this.writes.push(Buffer.from(data)); return true; }
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.emit("close");
  }
  /** Simulates a late OS-level close without marking destroyed first. */
  __lateClose() { this.emit("close"); }
}

class FakeServer extends EventEmitter {
  constructor(onConnection) {
    super();
    this.onConnection = onConnection;
    this.listening = false;
    this._port = 0;
    fake.servers.push(this);
  }
  listen({ port }) {
    this._port = port || 50000;
    this.listening = true;
    setImmediate(() => this.emit("listening"));
    return this;
  }
  address() { return { port: this._port }; }
  close(cb) {
    if (cb) this.once("close", cb);
    this.listening = false;
    // Real library emits synchronously when there are no tracked connections.
    this.emit("close");
    return this;
  }
  /** Simulate an inbound client connection. */
  __connect(ip) {
    const s = new FakeSocket({ remoteAddress: ip });
    this.onConnection(s);
    return s;
  }
}

const fake = {
  servers: [],
  clients: [],
  connectReadyState: "opening",
  autoConnect: true,
  reset() { this.servers = []; this.clients = []; this.connectReadyState = "opening"; this.autoConnect = true; },
};

const createServer = (onConnection) => new FakeServer(onConnection);
const createConnection = (opts, onConnect) => {
  const s = new FakeSocket({ remoteAddress: opts.host, readyState: fake.connectReadyState });
  fake.clients.push(s);
  if (fake.autoConnect) setImmediate(() => { s._readyState = "open"; onConnect && onConnect(); });
  return s;
};

module.exports = { __esModule: true, default: { createServer, createConnection }, createServer, createConnection, __fake: fake, FakeSocket };
