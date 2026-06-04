const crypto = require("crypto");
const net = require("net");

const base = process.env.GENVIL_BASE || "http://127.0.0.1:4173";

async function req(path, options = {}) {
  const headers = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const response = await fetch(`${base}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${options.method || "GET"} ${path} ${response.status}: ${data.error || "request failed"}`);
  }
  return data;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function register(label, handle) {
  return req("/api/auth/register", {
    method: "POST",
    body: { name: label, handle, password: "secret123" }
  });
}

async function cleanupUsers(users) {
  for (const user of users.filter(Boolean)) {
    try {
      await req("/api/me", { method: "DELETE", token: user.token });
    } catch {
      // Smoke cleanup is best effort; a failed cleanup should not hide the test result.
    }
  }
}

async function makeFriends(sender, receiver) {
  await req("/api/friends/requests", {
    method: "POST",
    token: sender.token,
    body: { toId: receiver.user.id }
  });
  const receiverState = await req("/api/bootstrap", { token: receiver.token });
  const request = receiverState.incomingRequests.find((item) => item.fromId === sender.user.id);
  assert(request, "friend request was not delivered");
  await req(`/api/friends/requests/${request.id}`, {
    method: "PATCH",
    token: receiver.token,
    body: { action: "accept" }
  });
}

function createClientFrame(payload) {
  const data = Buffer.from(JSON.stringify(payload));
  const mask = crypto.randomBytes(4);
  let header;
  if (data.length < 126) {
    header = Buffer.from([0x81, 0x80 | data.length]);
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(data.length, 2);
  }
  const masked = Buffer.from(data);
  for (let i = 0; i < masked.length; i += 1) masked[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

function createUnmaskedClientFrame(payload) {
  const data = Buffer.from(JSON.stringify(payload));
  if (data.length >= 126) throw new Error("unmasked smoke payload is unexpectedly large");
  return Buffer.concat([Buffer.from([0x81, data.length]), data]);
}

function connectAndSend({ token, conversationId, text }) {
  return new Promise((resolve, reject) => {
    const url = new URL(base);
    const key = crypto.randomBytes(16).toString("base64");
    const socket = net.connect({ host: url.hostname, port: Number(url.port || 80) });
    let upgraded = false;
    let sent = false;
    let done = false;
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("websocket smoke timed out"));
    }, 5000);

    function finish(error, result) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.removeAllListeners("connect");
      socket.removeAllListeners("data");
      socket.removeAllListeners("error");
      socket.destroy();
      if (error) reject(error);
      else resolve(result);
    }

    function send(payload) {
      socket.write(createClientFrame(payload));
    }

    function parseFrames() {
      while (buffer.length >= 2) {
        const opcode = buffer[0] & 0x0f;
        let length = buffer[1] & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        } else if (length === 127) {
          if (buffer.length < 10) return;
          length = Number(buffer.readBigUInt64BE(2));
          offset = 10;
        }
        if (buffer.length < offset + length) return;
        const payload = buffer.subarray(offset, offset + length);
        buffer = buffer.subarray(offset + length);
        if (opcode !== 1) continue;
        const event = JSON.parse(payload.toString("utf8"));
        if (event.type === "ready" && !sent) {
          sent = true;
          send({ type: "message:create", conversationId, text });
        }
        if (event.type === "message:new" && event.message?.text === text) {
          finish(null, event.message);
          return;
        }
        if (event.type === "error") {
          finish(new Error(event.error || "websocket error"));
          return;
        }
      }
    }

    socket.on("connect", () => {
      socket.write([
        `GET /ws?token=${encodeURIComponent(token)} HTTP/1.1`,
        `Host: ${url.host}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Key: ${key}`,
        "Sec-WebSocket-Version: 13",
        "",
        ""
      ].join("\r\n"));
    });

    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const marker = buffer.indexOf("\r\n\r\n");
        if (marker === -1) return;
        const header = buffer.subarray(0, marker).toString("utf8");
        if (!header.includes("101 Switching Protocols")) {
          finish(new Error(header.split("\r\n")[0] || "websocket upgrade failed"));
          return;
        }
        buffer = buffer.subarray(marker + 4);
        upgraded = true;
      }
      parseFrames();
    });

    socket.on("error", (error) => finish(error));
  });
}

function assertUnmaskedFrameRejected({ token }) {
  return new Promise((resolve, reject) => {
    const url = new URL(base);
    const key = crypto.randomBytes(16).toString("base64");
    const socket = net.connect({ host: url.hostname, port: Number(url.port || 80) });
    let upgraded = false;
    let done = false;
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(() => finish(new Error("unmasked websocket frame was not rejected")), 2500);

    function finish(error) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.removeAllListeners("connect");
      socket.removeAllListeners("data");
      socket.removeAllListeners("error");
      socket.removeAllListeners("close");
      socket.removeAllListeners("end");
      socket.destroy();
      if (error) reject(error);
      else resolve();
    }

    socket.on("connect", () => {
      socket.write([
        `GET /ws?token=${encodeURIComponent(token)} HTTP/1.1`,
        `Host: ${url.host}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Key: ${key}`,
        "Sec-WebSocket-Version: 13",
        "",
        ""
      ].join("\r\n"));
    });

    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const marker = buffer.indexOf("\r\n\r\n");
        if (marker === -1) return;
        const header = buffer.subarray(0, marker).toString("utf8");
        if (!header.includes("101 Switching Protocols")) {
          finish(new Error(header.split("\r\n")[0] || "websocket upgrade failed"));
          return;
        }
        buffer = buffer.subarray(marker + 4);
        upgraded = true;
        socket.write(createUnmaskedClientFrame({ type: "typing", conversationId: "invalid", isTyping: true }));
      }
    });
    socket.on("close", () => finish());
    socket.on("end", () => finish());
    socket.on("error", () => finish());
  });
}

async function main() {
  const suffix = Date.now().toString(36);
  const alpha = await register("Realtime Alpha", `rt_a_${suffix}`);
  const beta = await register("Realtime Beta", `rt_b_${suffix}`);
  await makeFriends(alpha, beta);
  const direct = await req("/api/conversations", {
    method: "POST",
    token: alpha.token,
    body: { type: "direct", members: [beta.user.id] }
  });
  const text = `Realtime smoke ${suffix}`;
  const message = await connectAndSend({ token: alpha.token, conversationId: direct.conversation.id, text });
  assert(message.conversationId === direct.conversation.id, "realtime message conversation mismatch");
  await assertUnmaskedFrameRejected({ token: alpha.token });
  const result = { ok: true, conversation: direct.conversation.id, message: message.id, checked: ["message:create", "unmasked-frame-reject"] };
  await cleanupUsers([beta, alpha]);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
