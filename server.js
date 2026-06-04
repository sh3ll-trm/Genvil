const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "127.0.0.1";
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const SCHEMA_VERSION = 3;
const PASSWORD_ITERATIONS = 120000;
const REACTIONS = ["\u{1F44D}", "\u2764\uFE0F", "\u{1F525}", "\u{1F602}", "\u{1F44F}"];
const MAX_JSON_BODY_BYTES = 8 * 1024 * 1024;
const MAX_ATTACHMENT_DATA_URL_BYTES = 2_200_000;
const MAX_PROFILE_PHOTO_DATA_URL_BYTES = 900_000;
const MAX_WS_FRAME_BYTES = MAX_JSON_BODY_BYTES;
const MAX_WS_BUFFER_BYTES = MAX_WS_FRAME_BYTES + 1024;

const ALLOWED_PROFILE_PHOTO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const ALLOWED_ATTACHMENT_TYPES = new Set([
  "application/json",
  "application/octet-stream",
  "application/pdf",
  "application/zip",
  "audio/mp4",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "audio/x-wav",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/csv",
  "text/plain",
  "video/mp4",
  "video/quicktime",
  "video/webm"
]);

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=()",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' ws: wss:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join("; ")
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

fs.mkdirSync(DATA_DIR, { recursive: true });

let db = migrateDb(loadDb());
saveDb();

const clients = new Set();
const clientsByUser = new Map();
const typingTimers = new Map();

function defaultSettings() {
  return {
    theme: "light",
    accent: "#119c77",
    compact: false,
    notifications: true,
    sound: true,
    enterToSend: true,
    onlineVisible: true,
    readReceipts: true
  };
}

function createEmptyDb() {
  return {
    schemaVersion: SCHEMA_VERSION,
    users: [],
    sessions: {},
    friendships: [],
    friendRequests: [],
    conversations: [],
    messages: [],
    drafts: []
  };
}

function loadDb() {
  if (!fs.existsSync(DB_FILE)) return createEmptyDb();
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch (error) {
    const backup = `${DB_FILE}.${Date.now()}.broken`;
    fs.renameSync(DB_FILE, backup);
    console.warn(`Could not parse db.json. Moved it to ${backup} and created fresh data.`);
    return createEmptyDb();
  }
}

function migrateDb(raw) {
  const next = {
    schemaVersion: SCHEMA_VERSION,
    users: Array.isArray(raw.users) ? raw.users : [],
    sessions: raw.sessions && typeof raw.sessions === "object" ? raw.sessions : {},
    friendships: Array.isArray(raw.friendships) ? raw.friendships : [],
    friendRequests: Array.isArray(raw.friendRequests) ? raw.friendRequests : [],
    conversations: Array.isArray(raw.conversations) ? raw.conversations : [],
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    drafts: Array.isArray(raw.drafts) ? raw.drafts : []
  };

  const botIds = new Set(
    next.users
      .filter((user) => user && (user.bot || String(user.id || "").startsWith("bot_")))
      .map((user) => user.id)
  );

  const usedHandles = new Set();
  next.users = next.users
    .filter((user) => user && user.id && !botIds.has(user.id))
    .map((user) => normalizeUserForStorage(user, usedHandles));

  const userIds = new Set(next.users.map((user) => user.id));
  next.sessions = Object.fromEntries(
    Object.entries(next.sessions).filter(([, userId]) => userIds.has(userId))
  );

  next.conversations = next.conversations
    .map((conversation) => normalizeConversationForStorage(conversation, userIds, botIds))
    .filter(Boolean);
  const conversationIds = new Set(next.conversations.map((conversation) => conversation.id));

  next.messages = next.messages
    .map((message) => normalizeMessageForStorage(message, userIds, conversationIds, botIds))
    .filter(Boolean);

  next.drafts = next.drafts
    .map((draft) => normalizeDraftForStorage(draft))
    .filter((draft) => draft && userIds.has(draft.userId) && conversationIds.has(draft.conversationId));

  next.friendRequests = next.friendRequests
    .map(normalizeFriendRequestForStorage)
    .filter((request) => request && userIds.has(request.fromId) && userIds.has(request.toId));

  const friendshipKeys = new Set();
  next.friendships = next.friendships
    .map(normalizeFriendshipForStorage)
    .filter((friendship) => {
      if (!friendship) return false;
      const [a, b] = friendship.userIds;
      if (!userIds.has(a) || !userIds.has(b) || a === b) return false;
      const key = pairKey(a, b);
      if (friendshipKeys.has(key)) return false;
      friendshipKeys.add(key);
      return true;
    });

  for (const conversation of next.conversations) {
    if (conversation.type !== "direct" || conversation.members.length !== 2) continue;
    const key = pairKey(conversation.members[0], conversation.members[1]);
    if (friendshipKeys.has(key)) continue;
    friendshipKeys.add(key);
    next.friendships.push({
      id: makeId("fr"),
      userIds: conversation.members.slice().sort(),
      createdAt: conversation.createdAt || nowIso()
    });
  }

  for (const user of next.users) {
    ensureSavedConversation(user.id, next);
  }

  return next;
}

function normalizeUserForStorage(user, usedHandles) {
  const cleanName = cleanText(user.name || user.handle || "Genvil User", 48) || "Genvil User";
  const handle = normalizeHandle(user.handle || cleanName, usedHandles);
  return {
    id: user.id || makeId("usr"),
    name: cleanName,
    handle,
    avatar: initials(cleanName),
    photo: sanitizeStoredProfilePhoto(user.photo),
    color: sanitizeColor(user.color, colorForName(cleanName)),
    about: cleanText(user.about || "Available on Genvil.", 180),
    createdAt: user.createdAt || nowIso(),
    lastSeen: user.lastSeen || nowIso(),
    passwordHash: user.passwordHash || null,
    passwordSalt: user.passwordSalt || null,
    passwordIterations: user.passwordIterations || PASSWORD_ITERATIONS,
    settings: sanitizeSettings(user.settings || {}, defaultSettings()),
    blockedIds: Array.isArray(user.blockedIds) ? unique(user.blockedIds) : [],
    pinnedConversationIds: Array.isArray(user.pinnedConversationIds) ? unique(user.pinnedConversationIds) : [],
    mutedConversationIds: Array.isArray(user.mutedConversationIds) ? unique(user.mutedConversationIds) : [],
    archivedConversationIds: Array.isArray(user.archivedConversationIds) ? unique(user.archivedConversationIds) : []
  };
}

function normalizeConversationForStorage(conversation, userIds, botIds) {
  if (!conversation || !conversation.id) return null;
  const members = unique((conversation.members || []).filter((id) => userIds.has(id) && !botIds.has(id)));
  if (conversation.type === "direct" && members.length !== 2) return null;
  if (conversation.type !== "direct" && members.length < 1) return null;
  const type = ["direct", "group", "channel", "saved"].includes(conversation.type) ? conversation.type : "group";
  const admins = unique((conversation.admins || []).filter((id) => members.includes(id)));
  return {
    id: conversation.id,
    type,
    title: cleanText(conversation.title || "Conversation", 70) || "Conversation",
    description: cleanText(conversation.description || "", 180),
    color: sanitizeColor(conversation.color, colorForName(conversation.title || "Conversation")),
    members,
    admins: admins.length ? admins : [members[0]],
    inviteCode: conversation.inviteCode || null,
    pinnedMessageIds: Array.isArray(conversation.pinnedMessageIds) ? unique(conversation.pinnedMessageIds) : [],
    slowModeSeconds: Number(conversation.slowModeSeconds) || 0,
    createdAt: conversation.createdAt || nowIso(),
    updatedAt: conversation.updatedAt || conversation.createdAt || nowIso()
  };
}

function normalizeMessageForStorage(message, userIds, conversationIds, botIds) {
  if (!message || !message.id || !conversationIds.has(message.conversationId)) return null;
  if (!userIds.has(message.senderId) || botIds.has(message.senderId)) return null;
  return {
    id: message.id,
    conversationId: message.conversationId,
    senderId: message.senderId,
    text: cleanText(message.text || "", 4000),
    kind: message.kind === "system" ? "system" : "text",
    attachments: sanitizeAttachments(message.attachments || [], true),
    replyTo: message.replyTo || null,
    forwardedFrom: message.forwardedFrom || null,
    spoiler: Boolean(message.spoiler),
    poll: normalizePollForStorage(message.poll, { allowVotes: true, userIds }),
    scheduledFor: message.scheduledFor || null,
    deliveredAt: message.deliveredAt || (message.scheduledFor ? null : (message.createdAt || nowIso())),
    reactions: sanitizeReactions(message.reactions),
    reads: Array.isArray(message.reads) ? unique(message.reads.filter((id) => userIds.has(id))) : [message.senderId],
    deletedAt: message.deletedAt || null,
    editedAt: message.editedAt || null,
    createdAt: message.createdAt || nowIso(),
    updatedAt: message.updatedAt || message.createdAt || nowIso()
  };
}

function normalizePollForStorage(poll, options = {}) {
  if (!poll || typeof poll !== "object") return null;
  const question = cleanText(poll.question, 180);
  const pollOptions = Array.isArray(poll.options)
    ? poll.options.slice(0, 10).map((option) => cleanText(option, 80)).filter(Boolean)
    : [];
  if (!question || pollOptions.length < 2) return null;
  const quizIndex = Number(poll.quizIndex);
  return {
    question,
    options: pollOptions,
    quizIndex: Number.isInteger(quizIndex) && quizIndex >= 0 && quizIndex < pollOptions.length ? quizIndex : null,
    votes: options.allowVotes ? sanitizePollVotes(poll.votes, pollOptions.length, options.userIds) : {}
  };
}

function normalizeDraftForStorage(draft) {
  if (!draft || !draft.userId || !draft.conversationId) return null;
  return {
    userId: draft.userId,
    conversationId: draft.conversationId,
    text: cleanText(draft.text || "", 4000),
    replyTo: draft.replyTo || null,
    updatedAt: draft.updatedAt || nowIso()
  };
}

function normalizeFriendRequestForStorage(request) {
  if (!request || !request.fromId || !request.toId || request.fromId === request.toId) return null;
  const status = ["pending", "accepted", "declined", "canceled"].includes(request.status) ? request.status : "pending";
  return {
    id: request.id || makeId("freq"),
    fromId: request.fromId,
    toId: request.toId,
    status,
    createdAt: request.createdAt || nowIso(),
    updatedAt: request.updatedAt || request.createdAt || nowIso()
  };
}

function normalizeFriendshipForStorage(friendship) {
  if (!friendship || !Array.isArray(friendship.userIds) || friendship.userIds.length !== 2) return null;
  return {
    id: friendship.id || makeId("fr"),
    userIds: friendship.userIds.slice().sort(),
    createdAt: friendship.createdAt || nowIso()
  };
}

function saveDb() {
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

function makeId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

function nowIso() {
  return new Date().toISOString();
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function cleanText(value, limit) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, limit);
}

function initials(name) {
  const parts = String(name || "G")
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 2);
  return (parts.map((part) => part[0]).join("") || "G").toUpperCase();
}

function colorForName(name) {
  const palette = ["#119c77", "#ff6b4a", "#4f7cff", "#f6c453", "#8b5cf6", "#14b8a6", "#ef4444"];
  const sum = String(name || "").split("").reduce((total, char) => total + char.charCodeAt(0), 0);
  return palette[sum % palette.length];
}

function sanitizeColor(value, fallback = "#119c77") {
  const color = String(value || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : fallback;
}

function normalizeHandle(input, usedHandles = new Set()) {
  const base = String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24) || "user";
  let handle = base.length >= 3 ? base : `${base}_user`;
  let suffix = 2;
  while (usedHandles.has(handle)) {
    handle = `${base.slice(0, 18)}_${suffix}`;
    suffix += 1;
  }
  usedHandles.add(handle);
  return handle;
}

function assertHandle(value) {
  const handle = String(value || "").trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(handle)) {
    const error = new Error("Handle must be 3-24 letters, numbers, or underscores");
    error.status = 400;
    throw error;
  }
  return handle;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex"), iterations = PASSWORD_ITERATIONS) {
  const hash = crypto.pbkdf2Sync(String(password), salt, iterations, 64, "sha512").toString("hex");
  return { salt, hash, iterations };
}

function verifyPassword(password, user) {
  if (!user.passwordHash || !user.passwordSalt) return false;
  const attempt = hashPassword(password, user.passwordSalt, user.passwordIterations || PASSWORD_ITERATIONS);
  return crypto.timingSafeEqual(Buffer.from(attempt.hash, "hex"), Buffer.from(user.passwordHash, "hex"));
}

function assertPassword(password) {
  const value = String(password || "");
  if (value.length < 6) {
    const error = new Error("Password must be at least 6 characters");
    error.status = 400;
    throw error;
  }
  if (value.length > 128) {
    const error = new Error("Password is too long");
    error.status = 400;
    throw error;
  }
  return value;
}

function tokenFromRequest(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice("Bearer ".length).trim();
  return "";
}

function userFromToken(token) {
  const userId = db.sessions[token];
  return userId ? findUser(userId) : null;
}

function authenticate(req) {
  return userFromToken(tokenFromRequest(req));
}

function findUser(id) {
  return db.users.find((user) => user.id === id);
}

function findUserByHandle(handle) {
  return db.users.find((user) => user.handle === String(handle || "").toLowerCase());
}

function findConversation(id) {
  return db.conversations.find((conversation) => conversation.id === id);
}

function findMessage(id) {
  return db.messages.find((message) => message.id === id);
}

function pairKey(a, b) {
  return [a, b].sort().join(":");
}

function directConversationId(a, b) {
  return `conv_direct_${[a, b].sort().join("_")}`;
}

function savedConversationId(userId) {
  return `conv_saved_${userId}`;
}

function ensureSavedConversation(userId, targetDb = db) {
  const user = targetDb.users.find((item) => item.id === userId);
  if (!user) return null;
  const id = savedConversationId(userId);
  let conversation = targetDb.conversations.find((item) => item.id === id);
  if (!conversation) {
    const createdAt = nowIso();
    conversation = {
      id,
      type: "saved",
      title: "Saved Messages",
      description: "Personal cloud notes and files.",
      color: user.color || "#119c77",
      members: [userId],
      admins: [userId],
      inviteCode: null,
      pinnedMessageIds: [],
      slowModeSeconds: 0,
      createdAt,
      updatedAt: createdAt
    };
    targetDb.conversations.push(conversation);
  }
  return conversation;
}

function getFriendship(a, b) {
  const key = pairKey(a, b);
  return db.friendships.find((friendship) => pairKey(friendship.userIds[0], friendship.userIds[1]) === key);
}

function areFriends(a, b) {
  return Boolean(getFriendship(a, b));
}

function isBlocked(a, b) {
  const userA = findUser(a);
  const userB = findUser(b);
  return Boolean(userA?.blockedIds?.includes(b) || userB?.blockedIds?.includes(a));
}

function publicUser(user, viewerId) {
  if (!user) return null;
  const settings = { ...defaultSettings(), ...(user.settings || {}) };
  const online = user.id === viewerId || (settings.onlineVisible !== false && clientsByUser.has(user.id));
  return {
    id: user.id,
    name: user.name,
    handle: user.handle,
    avatar: user.avatar,
    photo: user.photo || null,
    color: user.color,
    about: user.about,
    createdAt: user.createdAt,
    lastSeen: user.lastSeen,
    online
  };
}

function ownUser(user) {
  return {
    ...publicUser(user, user.id),
    settings: { ...defaultSettings(), ...(user.settings || {}) },
    blockedIds: user.blockedIds || [],
    pinnedConversationIds: user.pinnedConversationIds || [],
    mutedConversationIds: user.mutedConversationIds || [],
    archivedConversationIds: user.archivedConversationIds || [],
    needsPassword: !user.passwordHash
  };
}

function relationship(viewerId, targetId) {
  if (viewerId === targetId) return "self";
  const viewer = findUser(viewerId);
  if (viewer?.blockedIds?.includes(targetId)) return "blocked";
  if (findUser(targetId)?.blockedIds?.includes(viewerId)) return "blocked_by";
  if (areFriends(viewerId, targetId)) return "friend";
  const outgoing = db.friendRequests.find((request) => request.fromId === viewerId && request.toId === targetId && request.status === "pending");
  if (outgoing) return "outgoing";
  const incoming = db.friendRequests.find((request) => request.fromId === targetId && request.toId === viewerId && request.status === "pending");
  if (incoming) return "incoming";
  return "none";
}

function friendshipPayload(user) {
  const friendIds = new Set();
  for (const friendship of db.friendships) {
    if (friendship.userIds.includes(user.id)) {
      friendIds.add(friendship.userIds.find((id) => id !== user.id));
    }
  }
  const friends = [...friendIds].map(findUser).filter(Boolean).map((friend) => publicUser(friend, user.id));
  const incomingRequests = db.friendRequests
    .filter((request) => request.toId === user.id && request.status === "pending")
    .map((request) => ({ ...request, from: publicUser(findUser(request.fromId), user.id) }));
  const outgoingRequests = db.friendRequests
    .filter((request) => request.fromId === user.id && request.status === "pending")
    .map((request) => ({ ...request, to: publicUser(findUser(request.toId), user.id) }));
  const blockedUsers = (user.blockedIds || []).map(findUser).filter(Boolean).map((blocked) => publicUser(blocked, user.id));
  return { friends, incomingRequests, outgoingRequests, blockedUsers };
}

function conversationMessages(conversationId) {
  const now = Date.now();
  return db.messages
    .filter((message) => message.conversationId === conversationId)
    .filter((message) => !message.scheduledFor || message.deliveredAt || new Date(message.scheduledFor).getTime() <= now)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

function canAccessConversation(userId, conversation) {
  if (!conversation || !conversation.members.includes(userId)) return false;
  if (conversation.type === "direct") {
    const otherId = conversation.members.find((id) => id !== userId);
    return otherId && areFriends(userId, otherId) && !isBlocked(userId, otherId);
  }
  return true;
}

function enrichMessage(message, viewerId) {
  return {
    ...message,
    sender: publicUser(findUser(message.senderId), viewerId)
  };
}

function summarizeConversation(conversation, userId) {
  const user = findUser(userId);
  const messages = conversationMessages(conversation.id);
  const lastMessage = messages[messages.length - 1] || null;
  const unreadCount = messages.filter(
    (message) => message.senderId !== userId && !message.deletedAt && !(message.reads || []).includes(userId)
  ).length;
  const members = conversation.members.map(findUser).filter(Boolean).map((member) => publicUser(member, userId));
  return {
    ...conversation,
    members,
    memberIds: conversation.members,
    admins: conversation.admins || [],
    pinnedMessages: (conversation.pinnedMessageIds || [])
      .map(findMessage)
      .filter(Boolean)
      .map((message) => enrichMessage(message, userId)),
    lastMessage: lastMessage ? enrichMessage(lastMessage, userId) : null,
    unreadCount,
    pinned: Boolean(user?.pinnedConversationIds?.includes(conversation.id)),
    muted: Boolean(user?.mutedConversationIds?.includes(conversation.id)),
    archived: Boolean(user?.archivedConversationIds?.includes(conversation.id))
  };
}

function bootstrapPayload(user) {
  ensureSavedConversation(user.id);
  const conversations = db.conversations
    .filter((conversation) => canAccessConversation(user.id, conversation))
    .sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));

  const users = new Map();
  users.set(user.id, publicUser(user, user.id));
  for (const friend of friendshipPayload(user).friends) users.set(friend.id, friend);
  for (const conversation of conversations) {
    for (const memberId of conversation.members) {
      const member = findUser(memberId);
      if (member) users.set(member.id, publicUser(member, user.id));
    }
  }

  const messages = {};
  for (const conversation of conversations) {
    messages[conversation.id] = conversationMessages(conversation.id).slice(-200).map((message) => enrichMessage(message, user.id));
  }

  return {
    user: ownUser(user),
    users: [...users.values()],
    conversations: conversations.map((conversation) => summarizeConversation(conversation, user.id)),
    messages,
    onlineIds: [...clientsByUser.keys()],
    drafts: db.drafts.filter((draft) => draft.userId === user.id),
    ...friendshipPayload(user)
  };
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > MAX_JSON_BODY_BYTES) {
        reject(new Error("Request body is too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString("hex");
  db.sessions[token] = user.id;
  user.lastSeen = nowIso();
  return token;
}

function createUser({ name, handle, password }) {
  const cleanName = cleanText(name, 48);
  if (cleanName.length < 2) {
    const error = new Error("Name must be at least 2 characters");
    error.status = 400;
    throw error;
  }
  const cleanHandle = assertHandle(handle || cleanName);
  const cleanPassword = assertPassword(password);
  const existing = findUserByHandle(cleanHandle);
  const passwordData = hashPassword(cleanPassword);

  if (existing && existing.passwordHash) {
    const error = new Error("Handle is already taken");
    error.status = 409;
    throw error;
  }

  if (existing && !existing.passwordHash) {
    existing.name = cleanName;
    existing.avatar = initials(cleanName);
    existing.passwordHash = passwordData.hash;
    existing.passwordSalt = passwordData.salt;
    existing.passwordIterations = passwordData.iterations;
    existing.updatedAt = nowIso();
    return existing;
  }

  const createdAt = nowIso();
  const user = {
    id: makeId("usr"),
    name: cleanName,
    handle: cleanHandle,
    avatar: initials(cleanName),
    photo: null,
    color: sanitizeColor(null, colorForName(cleanName)),
    about: "Available on Genvil.",
    createdAt,
    lastSeen: createdAt,
    passwordHash: passwordData.hash,
    passwordSalt: passwordData.salt,
    passwordIterations: passwordData.iterations,
    settings: defaultSettings(),
    blockedIds: [],
    pinnedConversationIds: [],
    mutedConversationIds: [],
    archivedConversationIds: []
  };
  db.users.push(user);
  ensureSavedConversation(user.id);
  return user;
}

function loginUser({ handle, password }) {
  const cleanHandle = assertHandle(handle);
  const user = findUserByHandle(cleanHandle);
  if (!user || !verifyPassword(password, user)) {
    const error = new Error("Invalid handle or password");
    error.status = 401;
    throw error;
  }
  return user;
}

function parseDataUrl(value) {
  const dataUrl = String(value || "");
  const lower = dataUrl.toLowerCase();
  if (!lower.startsWith("data:")) return null;
  const marker = lower.indexOf(";base64,");
  if (marker < 0) return null;
  const meta = dataUrl.slice(5, marker);
  const mime = meta.split(";")[0].toLowerCase();
  const base64 = dataUrl.slice(marker + ";base64,".length);
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(mime)) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 === 1) return null;
  return { mime, base64 };
}

function sanitizeStoredProfilePhoto(input) {
  if (!input) return null;
  try {
    return sanitizeProfilePhoto(input);
  } catch {
    return null;
  }
}

function sanitizePollVotes(input, optionCount, userIds) {
  const votes = {};
  if (!input || typeof input !== "object") return votes;
  for (const [userId, optionIndex] of Object.entries(input)) {
    if (userIds && !userIds.has(userId)) continue;
    const index = Number(optionIndex);
    if (Number.isInteger(index) && index >= 0 && index < optionCount) votes[userId] = index;
  }
  return votes;
}

function sanitizeAttachments(input) {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 4).map((item) => {
    const name = cleanText(item.name || "Attachment", 120) || "Attachment";
    const dataUrl = String(item.dataUrl || "");
    const size = Number.isFinite(Number(item.size)) ? Number(item.size) : 0;
    const parsed = parseDataUrl(dataUrl);
    if (!parsed || dataUrl.length > MAX_ATTACHMENT_DATA_URL_BYTES || !ALLOWED_ATTACHMENT_TYPES.has(parsed.mime)) return null;
    return {
      id: item.id || makeId("att"),
      name,
      type: parsed.mime,
      size,
      dataUrl
    };
  }).filter(Boolean);
}

function sanitizeProfilePhoto(input) {
  if (input === null || input === "") return null;
  if (typeof input !== "string") {
    const error = new Error("Profile photo must be an image");
    error.status = 400;
    throw error;
  }
  const parsed = parseDataUrl(input);
  if (!parsed || !ALLOWED_PROFILE_PHOTO_TYPES.has(parsed.mime) || input.length > MAX_PROFILE_PHOTO_DATA_URL_BYTES) {
    const error = new Error("Profile photo must be a PNG, JPG, or WEBP under 900 KB");
    error.status = 400;
    throw error;
  }
  return input;
}

function sanitizeReactions(input) {
  const reactions = {};
  if (!input || typeof input !== "object") return reactions;
  for (const [emoji, users] of Object.entries(input)) {
    if (!REACTIONS.includes(emoji) || !Array.isArray(users)) continue;
    reactions[emoji] = unique(users);
  }
  return reactions;
}

function assertFriendshipAllowed(userId, targetId) {
  if (userId === targetId) {
    const error = new Error("You cannot add yourself");
    error.status = 400;
    throw error;
  }
  if (!findUser(targetId)) {
    const error = new Error("User not found");
    error.status = 404;
    throw error;
  }
  if (isBlocked(userId, targetId)) {
    const error = new Error("Friend request is blocked");
    error.status = 403;
    throw error;
  }
  if (areFriends(userId, targetId)) {
    const error = new Error("You are already friends");
    error.status = 409;
    throw error;
  }
}

function createFriendRequest(user, body) {
  const target = body.toId ? findUser(body.toId) : findUserByHandle(body.handle);
  if (!target) {
    const error = new Error("User not found");
    error.status = 404;
    throw error;
  }
  assertFriendshipAllowed(user.id, target.id);

  const existing = db.friendRequests.find((request) =>
    request.status === "pending" &&
    ((request.fromId === user.id && request.toId === target.id) || (request.fromId === target.id && request.toId === user.id))
  );
  if (existing) return existing;

  const request = {
    id: makeId("freq"),
    fromId: user.id,
    toId: target.id,
    status: "pending",
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  db.friendRequests.push(request);
  return request;
}

function updateFriendRequest(user, requestId, action) {
  const request = db.friendRequests.find((item) => item.id === requestId && item.status === "pending");
  if (!request) {
    const error = new Error("Friend request not found");
    error.status = 404;
    throw error;
  }

  if (action === "cancel") {
    if (request.fromId !== user.id) {
      const error = new Error("Only the sender can cancel this request");
      error.status = 403;
      throw error;
    }
    request.status = "canceled";
  } else if (action === "decline") {
    if (request.toId !== user.id) {
      const error = new Error("Only the recipient can decline this request");
      error.status = 403;
      throw error;
    }
    request.status = "declined";
  } else if (action === "accept") {
    if (request.toId !== user.id) {
      const error = new Error("Only the recipient can accept this request");
      error.status = 403;
      throw error;
    }
    if (!areFriends(request.fromId, request.toId)) {
      db.friendships.push({
        id: makeId("fr"),
        userIds: [request.fromId, request.toId].sort(),
        createdAt: nowIso()
      });
    }
    request.status = "accepted";
  } else {
    const error = new Error("Unknown friend request action");
    error.status = 400;
    throw error;
  }

  request.updatedAt = nowIso();
  return request;
}

function removeFriendship(userId, targetId) {
  const before = db.friendships.length;
  db.friendships = db.friendships.filter((friendship) => pairKey(friendship.userIds[0], friendship.userIds[1]) !== pairKey(userId, targetId));
  db.friendRequests = db.friendRequests.filter((request) =>
    !((request.fromId === userId && request.toId === targetId) || (request.fromId === targetId && request.toId === userId))
  );
  removeDirectConversation(userId, targetId);
  return before !== db.friendships.length;
}

function removeDirectConversation(a, b) {
  const id = directConversationId(a, b);
  db.conversations = db.conversations.filter((conversation) => conversation.id !== id);
  db.messages = db.messages.filter((message) => message.conversationId !== id);
  for (const user of db.users) {
    user.pinnedConversationIds = (user.pinnedConversationIds || []).filter((item) => item !== id);
    user.mutedConversationIds = (user.mutedConversationIds || []).filter((item) => item !== id);
    user.archivedConversationIds = (user.archivedConversationIds || []).filter((item) => item !== id);
  }
}

function blockUser(user, targetId) {
  if (user.id === targetId || !findUser(targetId)) {
    const error = new Error("User not found");
    error.status = 404;
    throw error;
  }
  user.blockedIds = unique([...(user.blockedIds || []), targetId]);
  removeFriendship(user.id, targetId);
}

function unblockUser(user, targetId) {
  user.blockedIds = (user.blockedIds || []).filter((id) => id !== targetId);
}

function createConversation(user, body) {
  const type = body.type === "direct" ? "direct" : body.type === "channel" ? "channel" : "group";
  const memberIds = unique([user.id, ...(Array.isArray(body.members) ? body.members : [])]).filter((id) => findUser(id));

  if (type === "direct") {
    if (memberIds.length !== 2) {
      const error = new Error("Direct chats need exactly two members");
      error.status = 400;
      throw error;
    }
    const otherId = memberIds.find((id) => id !== user.id);
    if (!areFriends(user.id, otherId) || isBlocked(user.id, otherId)) {
      const error = new Error("Direct chats require an accepted friend relationship");
      error.status = 403;
      throw error;
    }
    const id = directConversationId(memberIds[0], memberIds[1]);
    const existing = findConversation(id);
    if (existing) return existing;
    const other = findUser(otherId);
    const createdAt = nowIso();
    const conversation = {
      id,
      type,
      title: other.name,
      description: other.about,
      color: sanitizeColor(other.color, colorForName(other.name)),
      members: memberIds,
      admins: [user.id],
      createdAt,
      updatedAt: createdAt
    };
    db.conversations.push(conversation);
    return conversation;
  }

  const title = cleanText(body.title, 70);
  if (!title) {
    const error = new Error(`${type === "channel" ? "Channels" : "Groups"} need a title`);
    error.status = 400;
    throw error;
  }
  const allowedMembers = memberIds.filter((memberId) => memberId === user.id || (areFriends(user.id, memberId) && !isBlocked(user.id, memberId)));
  const createdAt = nowIso();
  const conversation = {
    id: makeId("conv"),
    type,
    title,
    description: cleanText(body.description || "", 180),
    color: sanitizeColor(body.color, colorForName(title)),
    members: unique(allowedMembers),
    admins: [user.id],
    inviteCode: null,
    pinnedMessageIds: [],
    slowModeSeconds: Number(body.slowModeSeconds) || 0,
    createdAt,
    updatedAt: createdAt
  };
  db.conversations.push(conversation);
  createSystemMessage(conversation.id, user.id, `${user.name} created the ${type}.`);
  return conversation;
}

function createSystemMessage(conversationId, senderId, text) {
  const createdAt = nowIso();
  const message = {
    id: makeId("msg"),
    conversationId,
    senderId,
    text,
    kind: "system",
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    spoiler: false,
    poll: null,
    scheduledFor: null,
    deliveredAt: createdAt,
    reactions: {},
    reads: [senderId],
    deletedAt: null,
    editedAt: null,
    createdAt,
    updatedAt: createdAt
  };
  db.messages.push(message);
  return message;
}

function assertConversationMember(userId, conversation) {
  if (!canAccessConversation(userId, conversation)) {
    const error = new Error("Conversation not found");
    error.status = 404;
    throw error;
  }
}

function assertConversationAdmin(userId, conversation) {
  assertConversationMember(userId, conversation);
  if (!conversation.admins.includes(userId)) {
    const error = new Error("Only admins can do that");
    error.status = 403;
    throw error;
  }
}

function updateConversation(user, conversationId, body) {
  const conversation = findConversation(conversationId);
  assertConversationAdmin(user.id, conversation);
  if (conversation.type === "direct") {
    const error = new Error("Direct chats cannot be renamed");
    error.status = 400;
    throw error;
  }
  if (body.title !== undefined) conversation.title = cleanText(body.title, 70) || conversation.title;
  if (body.description !== undefined) conversation.description = cleanText(body.description, 180);
  if (body.color !== undefined) conversation.color = sanitizeColor(body.color, conversation.color);
  conversation.updatedAt = nowIso();
  return conversation;
}

function addConversationMembers(user, conversationId, userIds) {
  const conversation = findConversation(conversationId);
  assertConversationAdmin(user.id, conversation);
  if (conversation.type === "direct") {
    const error = new Error("Direct chats cannot add members");
    error.status = 400;
    throw error;
  }
  const added = [];
  for (const targetId of unique(Array.isArray(userIds) ? userIds : [])) {
    if (!findUser(targetId) || conversation.members.includes(targetId)) continue;
    if (!areFriends(user.id, targetId) || isBlocked(user.id, targetId)) continue;
    conversation.members.push(targetId);
    added.push(targetId);
  }
  if (added.length) {
    conversation.updatedAt = nowIso();
    createSystemMessage(conversation.id, user.id, `${user.name} added ${added.length} member${added.length === 1 ? "" : "s"}.`);
  }
  return conversation;
}

function removeConversationMember(user, conversationId, targetId) {
  const conversation = findConversation(conversationId);
  assertConversationMember(user.id, conversation);
  if (conversation.type === "direct") {
    removeDirectConversation(conversation.members[0], conversation.members[1]);
    return null;
  }
  if (targetId !== user.id && !conversation.admins.includes(user.id)) {
    const error = new Error("Only admins can remove other members");
    error.status = 403;
    throw error;
  }
  conversation.members = conversation.members.filter((id) => id !== targetId);
  conversation.admins = conversation.admins.filter((id) => id !== targetId);
  if (!conversation.members.length) {
    db.conversations = db.conversations.filter((item) => item.id !== conversation.id);
    db.messages = db.messages.filter((message) => message.conversationId !== conversation.id);
    return null;
  }
  if (!conversation.admins.length) conversation.admins = [conversation.members[0]];
  conversation.updatedAt = nowIso();
  createSystemMessage(conversation.id, user.id, targetId === user.id ? `${user.name} left the group.` : `${user.name} removed a member.`);
  return conversation;
}

function updateConversationPreference(user, conversationId, body) {
  const conversation = findConversation(conversationId);
  assertConversationMember(user.id, conversation);
  toggleUserConversationList(user, "pinnedConversationIds", conversationId, body.pinned);
  toggleUserConversationList(user, "mutedConversationIds", conversationId, body.muted);
  toggleUserConversationList(user, "archivedConversationIds", conversationId, body.archived);
  return conversation;
}

function toggleUserConversationList(user, key, conversationId, value) {
  if (value === undefined) return;
  user[key] = Array.isArray(user[key]) ? user[key] : [];
  if (value) user[key] = unique([...user[key], conversationId]);
  else user[key] = user[key].filter((id) => id !== conversationId);
}

function clearConversationHistory(user, conversationId) {
  const conversation = findConversation(conversationId);
  assertConversationMember(user.id, conversation);
  if (conversation.type !== "direct" && !conversation.admins.includes(user.id)) {
    const error = new Error("Only admins can clear group history");
    error.status = 403;
    throw error;
  }
  db.messages = db.messages.filter((message) => message.conversationId !== conversationId);
  conversation.updatedAt = nowIso();
}

function createMessage(userId, body) {
  const conversation = findConversation(body.conversationId);
  assertConversationMember(userId, conversation);
  if (conversation.type === "channel" && !conversation.admins.includes(userId)) {
    const error = new Error("Only channel admins can post");
    error.status = 403;
    throw error;
  }
  const text = cleanText(body.text || "", 4000);
  const attachments = sanitizeAttachments(body.attachments);
  const poll = normalizePollForStorage(body.poll, { allowVotes: false });
  if (!text && !attachments.length && !poll) {
    const error = new Error("Message text, attachment, or poll is required");
    error.status = 400;
    throw error;
  }
  const createdAt = nowIso();
  const scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : null;
  const validSchedule = scheduledFor && Number.isFinite(scheduledFor.getTime()) && scheduledFor.getTime() > Date.now() + 5000;
  const message = {
    id: makeId("msg"),
    conversationId: conversation.id,
    senderId: userId,
    text,
    kind: "text",
    attachments,
    replyTo: body.replyTo && findMessage(body.replyTo)?.conversationId === conversation.id ? body.replyTo : null,
    forwardedFrom: body.forwardedFrom || null,
    spoiler: Boolean(body.spoiler),
    poll,
    scheduledFor: validSchedule ? scheduledFor.toISOString() : null,
    deliveredAt: validSchedule ? null : createdAt,
    reactions: {},
    reads: [userId],
    deletedAt: null,
    editedAt: null,
    createdAt,
    updatedAt: createdAt
  };
  db.messages.push(message);
  if (!validSchedule) conversation.updatedAt = createdAt;
  return message;
}

function isMessageDelivered(message) {
  return !message.scheduledFor || Boolean(message.deliveredAt);
}

function editMessage(userId, messageId, text) {
  const message = findMessage(messageId);
  const conversation = message ? findConversation(message.conversationId) : null;
  assertConversationMember(userId, conversation);
  if (message.senderId !== userId || message.deletedAt) {
    const error = new Error("You can only edit your own active messages");
    error.status = 403;
    throw error;
  }
  const clean = cleanText(text, 4000);
  if (!clean && !message.attachments.length) {
    const error = new Error("Message cannot be empty");
    error.status = 400;
    throw error;
  }
  message.text = clean;
  message.editedAt = nowIso();
  message.updatedAt = message.editedAt;
  return message;
}

function deleteMessage(userId, messageId) {
  const message = findMessage(messageId);
  const conversation = message ? findConversation(message.conversationId) : null;
  assertConversationMember(userId, conversation);
  if (message.senderId !== userId && !conversation.admins.includes(userId)) {
    const error = new Error("You can only delete your own messages");
    error.status = 403;
    throw error;
  }
  message.text = "";
  message.attachments = [];
  message.deletedAt = nowIso();
  message.updatedAt = message.deletedAt;
  return message;
}

function forwardMessage(userId, messageId, targetConversationId) {
  const source = findMessage(messageId);
  if (!source || source.deletedAt) {
    const error = new Error("Message not found");
    error.status = 404;
    throw error;
  }
  assertConversationMember(userId, findConversation(source.conversationId));
  return createMessage(userId, {
    conversationId: targetConversationId,
    text: source.text,
    attachments: source.attachments,
    poll: source.poll,
    spoiler: source.spoiler,
    forwardedFrom: source.id
  });
}

function toggleReaction(userId, messageId, emoji) {
  if (!REACTIONS.includes(emoji)) {
    const error = new Error("Unsupported reaction");
    error.status = 400;
    throw error;
  }
  const message = findMessage(messageId);
  const conversation = message ? findConversation(message.conversationId) : null;
  assertConversationMember(userId, conversation);
  if (message.deletedAt || !isMessageDelivered(message)) {
    const error = new Error("Cannot react to a deleted message");
    error.status = 400;
    throw error;
  }
  message.reactions = sanitizeReactions(message.reactions);
  const users = new Set(message.reactions[emoji] || []);
  if (users.has(userId)) users.delete(userId);
  else users.add(userId);
  if (users.size) message.reactions[emoji] = [...users];
  else delete message.reactions[emoji];
  message.updatedAt = nowIso();
  return message;
}

function votePoll(userId, messageId, optionIndex) {
  const message = findMessage(messageId);
  const conversation = message ? findConversation(message.conversationId) : null;
  assertConversationMember(userId, conversation);
  if (!message.poll || message.deletedAt || !isMessageDelivered(message)) {
    const error = new Error("Poll not found");
    error.status = 404;
    throw error;
  }
  const index = Number(optionIndex);
  if (!Number.isInteger(index) || index < 0 || index >= message.poll.options.length) {
    const error = new Error("Invalid poll option");
    error.status = 400;
    throw error;
  }
  message.poll.votes = message.poll.votes || {};
  message.poll.votes[userId] = index;
  message.updatedAt = nowIso();
  return message;
}

function toggleMessagePin(userId, messageId) {
  const message = findMessage(messageId);
  const conversation = message ? findConversation(message.conversationId) : null;
  assertConversationMember(userId, conversation);
  if (conversation.type !== "direct" && !conversation.admins.includes(userId)) {
    const error = new Error("Only admins can pin messages here");
    error.status = 403;
    throw error;
  }
  conversation.pinnedMessageIds = Array.isArray(conversation.pinnedMessageIds) ? conversation.pinnedMessageIds : [];
  if (conversation.pinnedMessageIds.includes(messageId)) {
    conversation.pinnedMessageIds = conversation.pinnedMessageIds.filter((id) => id !== messageId);
  } else {
    conversation.pinnedMessageIds.unshift(messageId);
    conversation.pinnedMessageIds = conversation.pinnedMessageIds.slice(0, 5);
  }
  conversation.updatedAt = nowIso();
  return conversation;
}

function saveDraft(userId, conversationId, body) {
  const conversation = findConversation(conversationId);
  assertConversationMember(userId, conversation);
  db.drafts = db.drafts.filter((draft) => !(draft.userId === userId && draft.conversationId === conversationId));
  const text = cleanText(body.text || "", 4000);
  if (text || body.replyTo) {
    db.drafts.push({
      userId,
      conversationId,
      text,
      replyTo: body.replyTo || null,
      updatedAt: nowIso()
    });
  }
  return db.drafts.find((draft) => draft.userId === userId && draft.conversationId === conversationId) || null;
}

function ensureInviteLink(user, conversationId) {
  const conversation = findConversation(conversationId);
  assertConversationAdmin(user.id, conversation);
  if (conversation.type === "direct" || conversation.type === "saved") {
    const error = new Error("Invite links are only available for groups and channels");
    error.status = 400;
    throw error;
  }
  if (!conversation.inviteCode) conversation.inviteCode = crypto.randomBytes(6).toString("base64url");
  conversation.updatedAt = nowIso();
  return conversation.inviteCode;
}

function joinByInvite(user, code) {
  const conversation = db.conversations.find((item) => item.inviteCode === code);
  if (!conversation || conversation.type === "direct" || conversation.type === "saved") {
    const error = new Error("Invite not found");
    error.status = 404;
    throw error;
  }
  if (!conversation.members.includes(user.id)) {
    conversation.members.push(user.id);
    conversation.updatedAt = nowIso();
    createSystemMessage(conversation.id, user.id, `${user.name} joined by invite.`);
  }
  return conversation;
}

function processScheduledMessages() {
  const due = db.messages.filter((message) => message.scheduledFor && !message.deliveredAt && new Date(message.scheduledFor).getTime() <= Date.now());
  if (!due.length) return;
  for (const message of due) {
    message.deliveredAt = nowIso();
    message.updatedAt = message.deliveredAt;
    const conversation = findConversation(message.conversationId);
    if (conversation) {
      conversation.updatedAt = message.deliveredAt;
      broadcastMessage(conversation, message);
    }
  }
  saveDb();
}

function markConversationRead(userId, conversationId, messageIds) {
  const conversation = findConversation(conversationId);
  assertConversationMember(userId, conversation);
  const targetIds = Array.isArray(messageIds) && messageIds.length ? new Set(messageIds) : null;
  const changed = [];
  for (const message of db.messages) {
    if (message.conversationId !== conversationId || message.senderId === userId || message.deletedAt) continue;
    if (targetIds && !targetIds.has(message.id)) continue;
    message.reads = Array.isArray(message.reads) ? message.reads : [];
    if (!message.reads.includes(userId)) {
      message.reads.push(userId);
      message.updatedAt = nowIso();
      changed.push(message.id);
    }
  }
  return changed;
}

async function handleApi(req, res, pathname) {
  try {
    if (req.method === "POST" && pathname === "/api/auth/register") {
      const body = await readJson(req);
      const user = createUser(body);
      const token = createSession(user);
      saveDb();
      sendJson(res, 201, { token, ...bootstrapPayload(user) });
      broadcastPresence();
      return;
    }

    if (req.method === "POST" && pathname === "/api/auth/login") {
      const body = await readJson(req);
      const user = loginUser(body);
      const token = createSession(user);
      saveDb();
      sendJson(res, 200, { token, ...bootstrapPayload(user) });
      broadcastPresence();
      return;
    }

    const user = authenticate(req);
    if (!user) {
      sendError(res, 401, "Authentication required");
      return;
    }

    if (req.method === "POST" && pathname === "/api/auth/logout") {
      delete db.sessions[tokenFromRequest(req)];
      user.lastSeen = nowIso();
      saveDb();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "GET" && pathname === "/api/bootstrap") {
      user.lastSeen = nowIso();
      saveDb();
      sendJson(res, 200, bootstrapPayload(user));
      return;
    }

    if (req.method === "PATCH" && pathname === "/api/me") {
      const body = await readJson(req);
      updateProfile(user, body);
      saveDb();
      broadcastUserUpdate(user);
      sendJson(res, 200, bootstrapPayload(user));
      return;
    }

    if (req.method === "DELETE" && pathname === "/api/me") {
      deleteAccount(user);
      saveDb();
      broadcastPresence();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "PATCH" && pathname === "/api/settings") {
      const body = await readJson(req);
      user.settings = sanitizeSettings(body.settings || body, user.settings);
      saveDb();
      broadcastUserUpdate(user);
      sendJson(res, 200, bootstrapPayload(user));
      return;
    }

    if (req.method === "GET" && pathname === "/api/users/search") {
      const parsed = new URL(req.url, `http://${req.headers.host || "localhost"}`);
      const q = String(parsed.searchParams.get("q") || "").trim().toLowerCase();
      const results = q
        ? db.users
            .filter((candidate) => candidate.id !== user.id)
            .filter((candidate) => `${candidate.name} ${candidate.handle}`.toLowerCase().includes(q))
            .slice(0, 30)
            .map((candidate) => ({ ...publicUser(candidate, user.id), relationship: relationship(user.id, candidate.id) }))
        : [];
      sendJson(res, 200, { users: results });
      return;
    }

    if (req.method === "POST" && pathname === "/api/friends/requests") {
      const request = createFriendRequest(user, await readJson(req));
      saveDb();
      broadcastFriendState(request.fromId);
      broadcastFriendState(request.toId);
      sendJson(res, 201, friendshipPayload(user));
      return;
    }

    let match = pathname.match(/^\/api\/friends\/requests\/([^/]+)$/);
    if (match && req.method === "PATCH") {
      const body = await readJson(req);
      const request = updateFriendRequest(user, match[1], body.action);
      saveDb();
      broadcastFriendState(request.fromId);
      broadcastFriendState(request.toId);
      sendJson(res, 200, friendshipPayload(user));
      return;
    }

    match = pathname.match(/^\/api\/friends\/([^/]+)$/);
    if (match && req.method === "DELETE") {
      removeFriendship(user.id, match[1]);
      saveDb();
      broadcastFriendState(user.id);
      broadcastFriendState(match[1]);
      sendJson(res, 200, bootstrapPayload(user));
      return;
    }

    if (req.method === "POST" && pathname === "/api/blocks") {
      const body = await readJson(req);
      blockUser(user, body.userId);
      saveDb();
      broadcastFriendState(user.id);
      broadcastFriendState(body.userId);
      sendJson(res, 200, bootstrapPayload(user));
      return;
    }

    match = pathname.match(/^\/api\/blocks\/([^/]+)$/);
    if (match && req.method === "DELETE") {
      unblockUser(user, match[1]);
      saveDb();
      broadcastFriendState(user.id);
      sendJson(res, 200, bootstrapPayload(user));
      return;
    }

    if (req.method === "POST" && pathname === "/api/conversations") {
      const conversation = createConversation(user, await readJson(req));
      saveDb();
      broadcastConversationSnapshot(conversation, "conversation:upsert");
      sendJson(res, 201, {
        conversation: summarizeConversation(conversation, user.id),
        messages: conversationMessages(conversation.id).map((message) => enrichMessage(message, user.id))
      });
      return;
    }

    match = pathname.match(/^\/api\/conversations\/([^/]+)\/invite$/);
    if (match && req.method === "POST") {
      const code = ensureInviteLink(user, match[1]);
      saveDb();
      const conversation = findConversation(match[1]);
      broadcastConversationSnapshot(conversation, "conversation:upsert");
      sendJson(res, 200, { code, url: `/invite/${code}`, conversation: summarizeConversation(conversation, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/invites\/([^/]+)\/join$/);
    if (match && req.method === "POST") {
      const conversation = joinByInvite(user, match[1]);
      saveDb();
      broadcastConversationSnapshot(conversation, "conversation:upsert");
      sendJson(res, 200, {
        conversation: summarizeConversation(conversation, user.id),
        messages: conversationMessages(conversation.id).map((message) => enrichMessage(message, user.id))
      });
      return;
    }

    match = pathname.match(/^\/api\/conversations\/([^/]+)$/);
    if (match && req.method === "PATCH") {
      const conversation = updateConversation(user, match[1], await readJson(req));
      saveDb();
      broadcastConversationSnapshot(conversation, "conversation:upsert");
      sendJson(res, 200, { conversation: summarizeConversation(conversation, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/conversations\/([^/]+)\/members$/);
    if (match && req.method === "POST") {
      const body = await readJson(req);
      const conversation = addConversationMembers(user, match[1], body.userIds);
      saveDb();
      broadcastConversationSnapshot(conversation, "conversation:upsert");
      sendJson(res, 200, { conversation: summarizeConversation(conversation, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/conversations\/([^/]+)\/members\/([^/]+)$/);
    if (match && req.method === "DELETE") {
      const conversation = removeConversationMember(user, match[1], match[2]);
      saveDb();
      if (conversation) broadcastConversationSnapshot(conversation, "conversation:upsert");
      else broadcastGlobal({ type: "conversation:delete", conversationId: match[1] });
      sendJson(res, 200, conversation ? { conversation: summarizeConversation(conversation, user.id) } : { ok: true });
      return;
    }

    match = pathname.match(/^\/api\/conversations\/([^/]+)\/preferences$/);
    if (match && req.method === "PATCH") {
      const conversation = updateConversationPreference(user, match[1], await readJson(req));
      saveDb();
      sendJson(res, 200, { conversation: summarizeConversation(conversation, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
    if (match && req.method === "DELETE") {
      clearConversationHistory(user, match[1]);
      saveDb();
      broadcastGlobal({ type: "history:clear", conversationId: match[1] });
      sendJson(res, 200, { ok: true });
      return;
    }

    match = pathname.match(/^\/api\/drafts\/([^/]+)$/);
    if (match && req.method === "PUT") {
      const draft = saveDraft(user.id, match[1], await readJson(req));
      saveDb();
      sendJson(res, 200, { draft });
      return;
    }

    if (match && req.method === "DELETE") {
      const draft = saveDraft(user.id, match[1], {});
      saveDb();
      sendJson(res, 200, { draft });
      return;
    }

    if (req.method === "POST" && pathname === "/api/messages") {
      const message = createMessage(user.id, await readJson(req));
      const conversation = findConversation(message.conversationId);
      saveDb();
      if (isMessageDelivered(message)) broadcastMessage(conversation, message);
      sendJson(res, 201, {
        message: enrichMessage(message, user.id),
        scheduled: !isMessageDelivered(message),
        conversation: summarizeConversation(conversation, user.id)
      });
      return;
    }

    match = pathname.match(/^\/api\/messages\/([^/]+)$/);
    if (match && req.method === "PATCH") {
      const message = editMessage(user.id, match[1], (await readJson(req)).text);
      saveDb();
      broadcastMessageUpdate(message);
      sendJson(res, 200, { message: enrichMessage(message, user.id) });
      return;
    }

    if (match && req.method === "DELETE") {
      const message = deleteMessage(user.id, match[1]);
      saveDb();
      broadcastMessageUpdate(message);
      sendJson(res, 200, { message: enrichMessage(message, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/messages\/([^/]+)\/forward$/);
    if (match && req.method === "POST") {
      const body = await readJson(req);
      const message = forwardMessage(user.id, match[1], body.conversationId);
      const conversation = findConversation(message.conversationId);
      saveDb();
      if (isMessageDelivered(message)) broadcastMessage(conversation, message);
      sendJson(res, 201, { message: enrichMessage(message, user.id), conversation: summarizeConversation(conversation, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/messages\/([^/]+)\/reactions$/);
    if (match && req.method === "POST") {
      const body = await readJson(req);
      const message = toggleReaction(user.id, match[1], body.emoji);
      saveDb();
      broadcastMessageUpdate(message);
      sendJson(res, 200, { message: enrichMessage(message, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/messages\/([^/]+)\/vote$/);
    if (match && req.method === "POST") {
      const body = await readJson(req);
      const message = votePoll(user.id, match[1], body.optionIndex);
      saveDb();
      broadcastMessageUpdate(message);
      sendJson(res, 200, { message: enrichMessage(message, user.id) });
      return;
    }

    match = pathname.match(/^\/api\/messages\/([^/]+)\/pin$/);
    if (match && req.method === "POST") {
      const conversation = toggleMessagePin(user.id, match[1]);
      saveDb();
      broadcastConversationSnapshot(conversation, "conversation:upsert");
      sendJson(res, 200, { conversation: summarizeConversation(conversation, user.id) });
      return;
    }

    sendError(res, 404, "Not found");
  } catch (error) {
    sendError(res, error.status || 500, error.message || "Server error");
  }
}

function sanitizeSettings(input, base = defaultSettings()) {
  const current = { ...defaultSettings(), ...(base || {}) };
  return {
    theme: ["light", "dark"].includes(input.theme) ? input.theme : current.theme,
    accent: sanitizeColor(input.accent, current.accent),
    compact: input.compact === undefined ? Boolean(current.compact) : Boolean(input.compact),
    notifications: input.notifications === undefined ? current.notifications !== false : input.notifications !== false,
    sound: input.sound === undefined ? current.sound !== false : input.sound !== false,
    enterToSend: input.enterToSend === undefined ? current.enterToSend !== false : input.enterToSend !== false,
    onlineVisible: input.onlineVisible === undefined ? current.onlineVisible !== false : input.onlineVisible !== false,
    readReceipts: input.readReceipts === undefined ? current.readReceipts !== false : input.readReceipts !== false
  };
}

function updateProfile(user, body) {
  if (body.name !== undefined) {
    const name = cleanText(body.name, 48);
    if (name.length < 2) {
      const error = new Error("Name must be at least 2 characters");
      error.status = 400;
      throw error;
    }
    user.name = name;
    user.avatar = initials(name);
  }
  if (body.handle !== undefined) {
    const handle = assertHandle(body.handle);
    const existing = findUserByHandle(handle);
    if (existing && existing.id !== user.id) {
      const error = new Error("Handle is already taken");
      error.status = 409;
      throw error;
    }
    user.handle = handle;
  }
  if (body.about !== undefined) user.about = cleanText(body.about, 180);
  if (body.color !== undefined) user.color = sanitizeColor(body.color, user.color);
  if (body.photo !== undefined) user.photo = sanitizeProfilePhoto(body.photo);
  if (body.password !== undefined) {
    const passwordData = hashPassword(assertPassword(body.password));
    user.passwordHash = passwordData.hash;
    user.passwordSalt = passwordData.salt;
    user.passwordIterations = passwordData.iterations;
  }
}

function deleteAccount(user) {
  const userId = user.id;
  db.sessions = Object.fromEntries(Object.entries(db.sessions).filter(([, id]) => id !== userId));
  db.friendships = db.friendships.filter((friendship) => !friendship.userIds.includes(userId));
  db.friendRequests = db.friendRequests.filter((request) => request.fromId !== userId && request.toId !== userId);
  db.conversations = db.conversations
    .map((conversation) => {
      if (!conversation.members.includes(userId)) return conversation;
      conversation.members = conversation.members.filter((id) => id !== userId);
      conversation.admins = conversation.admins.filter((id) => id !== userId);
      if (conversation.type === "direct" || conversation.members.length < 1) return null;
      if (!conversation.admins.length) conversation.admins = [conversation.members[0]];
      return conversation;
    })
    .filter(Boolean);
  const conversationIds = new Set(db.conversations.map((conversation) => conversation.id));
  db.messages = db.messages.filter((message) => message.senderId !== userId && conversationIds.has(message.conversationId));
  db.users = db.users.filter((item) => item.id !== userId);
}

function isPathInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function serveStatic(req, res, pathname) {
  const requestedPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  let decoded;
  try {
    decoded = decodeURIComponent(requestedPath);
  } catch {
    res.writeHead(400, SECURITY_HEADERS);
    res.end("Bad request");
    return;
  }
  if (decoded.includes("\0")) {
    res.writeHead(400, SECURITY_HEADERS);
    res.end("Bad request");
    return;
  }
  const filePath = path.resolve(PUBLIC_DIR, decoded);
  if (!isPathInside(PUBLIC_DIR, filePath)) {
    res.writeHead(403, SECURITY_HEADERS);
    res.end("Forbidden");
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      const fallback = path.join(PUBLIC_DIR, "index.html");
      fs.readFile(fallback, (fallbackError, fallbackData) => {
        if (fallbackError) {
          res.writeHead(404, SECURITY_HEADERS);
          res.end("Not found");
          return;
        }
        res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": MIME_TYPES[".html"], "Cache-Control": "no-cache" });
        res.end(fallbackData);
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600"
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (parsed.pathname.startsWith("/api/")) {
    handleApi(req, res, parsed.pathname);
    return;
  }
  serveStatic(req, res, parsed.pathname);
});

server.on("upgrade", (req, socket) => {
  const parsed = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (parsed.pathname !== "/ws") {
    socket.destroy();
    return;
  }
  const user = userFromToken(parsed.searchParams.get("token") || "");
  if (!user) {
    socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  const key = req.headers["sec-websocket-key"];
  if (!key || req.headers["sec-websocket-version"] !== "13") {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash("sha1")
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "\r\n"
    ].join("\r\n")
  );

  const client = { socket, userId: user.id, buffer: Buffer.alloc(0), closed: false };
  addClient(client);
  user.lastSeen = nowIso();
  saveDb();
  sendWs(client, { type: "ready", ...bootstrapPayload(user) });
  broadcastPresence();

  socket.on("data", (chunk) => handleFrameData(client, chunk));
  socket.on("close", () => removeClient(client));
  socket.on("error", () => removeClient(client));
});

server.listen(PORT, HOST, () => {
  console.log(`Genvil is running at http://${HOST}:${PORT}`);
});

setInterval(processScheduledMessages, 1000);

function addClient(client) {
  clients.add(client);
  if (!clientsByUser.has(client.userId)) clientsByUser.set(client.userId, new Set());
  clientsByUser.get(client.userId).add(client);
}

function removeClient(client) {
  if (client.closed) return;
  client.closed = true;
  clients.delete(client);
  const userClients = clientsByUser.get(client.userId);
  if (userClients) {
    userClients.delete(client);
    if (!userClients.size) {
      clientsByUser.delete(client.userId);
      const user = findUser(client.userId);
      if (user) {
        user.lastSeen = nowIso();
        saveDb();
      }
    }
  }
  clearTypingForUser(client.userId);
  broadcastPresence();
}

function sendWs(client, payload) {
  if (client.closed || client.socket.destroyed) return;
  const data = Buffer.from(JSON.stringify(payload));
  const header = createFrameHeader(data.length, 0x1);
  client.socket.write(Buffer.concat([header, data]));
}

function sendPong(client, payload) {
  if (client.closed || client.socket.destroyed) return;
  const header = createFrameHeader(payload.length, 0xA);
  client.socket.write(Buffer.concat([header, payload]));
}

function createFrameHeader(length, opcode) {
  if (length < 126) return Buffer.from([0x80 | opcode, length]);
  if (length < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
    return header;
  }
  const header = Buffer.alloc(10);
  header[0] = 0x80 | opcode;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(length), 2);
  return header;
}

function handleFrameData(client, chunk) {
  client.buffer = Buffer.concat([client.buffer, chunk]);
  if (client.buffer.length > MAX_WS_BUFFER_BYTES) {
    client.socket.destroy();
    removeClient(client);
    return;
  }
  while (client.buffer.length >= 2) {
    const first = client.buffer[0];
    const second = client.buffer[1];
    const fin = Boolean(first & 0x80);
    const opcode = first & 0x0f;
    const masked = Boolean(second & 0x80);
    let payloadLength = second & 0x7f;
    let offset = 2;
    if (!fin || !masked) {
      client.socket.destroy();
      removeClient(client);
      return;
    }
    if (payloadLength === 126) {
      if (client.buffer.length < offset + 2) return;
      payloadLength = client.buffer.readUInt16BE(offset);
      offset += 2;
    } else if (payloadLength === 127) {
      if (client.buffer.length < offset + 8) return;
      const bigLength = client.buffer.readBigUInt64BE(offset);
      if (bigLength > BigInt(Number.MAX_SAFE_INTEGER)) {
        client.socket.destroy();
        return;
      }
      payloadLength = Number(bigLength);
      offset += 8;
    }
    if (payloadLength > MAX_WS_FRAME_BYTES || ([0x8, 0x9, 0xA].includes(opcode) && payloadLength > 125)) {
      client.socket.destroy();
      removeClient(client);
      return;
    }
    const maskLength = masked ? 4 : 0;
    if (client.buffer.length < offset + maskLength + payloadLength) return;
    let mask;
    if (masked) {
      mask = client.buffer.subarray(offset, offset + 4);
      offset += 4;
    }
    const payload = Buffer.from(client.buffer.subarray(offset, offset + payloadLength));
    client.buffer = client.buffer.subarray(offset + payloadLength);
    if (masked) {
      for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
    }
    if (opcode === 0x8) {
      client.socket.end();
      removeClient(client);
      return;
    }
    if (opcode === 0x9) {
      sendPong(client, payload);
      continue;
    }
    if (opcode !== 0x1) continue;
    try {
      handleWsMessage(client, JSON.parse(payload.toString("utf8")));
    } catch (error) {
      sendWs(client, { type: "error", error: error.message || "Invalid websocket message" });
    }
  }
}

function handleWsMessage(client, payload) {
  const user = findUser(client.userId);
  if (!user) throw new Error("User not found");
  if (payload.type === "message:create") {
    const message = createMessage(user.id, payload);
    const conversation = findConversation(message.conversationId);
    saveDb();
    if (isMessageDelivered(message)) broadcastMessage(conversation, message);
    else sendWs(client, { type: "message:scheduled", message: enrichMessage(message, user.id), conversation: summarizeConversation(conversation, user.id) });
    return;
  }
  if (payload.type === "message:edit") {
    const message = editMessage(user.id, payload.messageId, payload.text);
    saveDb();
    broadcastMessageUpdate(message);
    return;
  }
  if (payload.type === "message:delete") {
    const message = deleteMessage(user.id, payload.messageId);
    saveDb();
    broadcastMessageUpdate(message);
    return;
  }
  if (payload.type === "reaction:toggle") {
    const message = toggleReaction(user.id, payload.messageId, payload.emoji);
    saveDb();
    broadcastMessageUpdate(message);
    return;
  }
  if (payload.type === "poll:vote") {
    const message = votePoll(user.id, payload.messageId, payload.optionIndex);
    saveDb();
    broadcastMessageUpdate(message);
    return;
  }
  if (payload.type === "message:pin") {
    const conversation = toggleMessagePin(user.id, payload.messageId);
    saveDb();
    broadcastConversationSnapshot(conversation, "conversation:upsert");
    return;
  }
  if (payload.type === "typing") {
    setTyping(user.id, payload.conversationId, Boolean(payload.isTyping));
    return;
  }
  if (payload.type === "read") {
    const changed = markConversationRead(user.id, payload.conversationId, payload.messageIds);
    if (changed.length) {
      saveDb();
      const conversation = findConversation(payload.conversationId);
      broadcastToConversation(conversation, (memberId) => ({
        type: "read",
        conversationId: payload.conversationId,
        userId: user.id,
        messageIds: changed,
        conversation: summarizeConversation(conversation, memberId)
      }));
    }
  }
}

function broadcastPresence() {
  const onlineIds = [...clientsByUser.keys()];
  for (const client of clients) sendWs(client, { type: "presence", onlineIds });
}

function broadcastGlobal(payload) {
  for (const client of clients) sendWs(client, payload);
}

function broadcastUserUpdate(user) {
  for (const client of clients) {
    sendWs(client, { type: "user:update", user: publicUser(user, client.userId) });
  }
}

function broadcastFriendState(userId) {
  const user = findUser(userId);
  if (!user) return;
  const userClients = clientsByUser.get(userId);
  if (!userClients) return;
  const payload = { type: "friends:update", ...friendshipPayload(user), conversations: bootstrapPayload(user).conversations };
  for (const client of userClients) sendWs(client, payload);
}

function broadcastConversationSnapshot(conversation, type) {
  broadcastToConversation(conversation, (memberId) => ({
    type,
    conversation: summarizeConversation(conversation, memberId),
    messages: conversationMessages(conversation.id).map((message) => enrichMessage(message, memberId))
  }));
}

function broadcastMessage(conversation, message) {
  broadcastToConversation(conversation, (memberId) => ({
    type: "message:new",
    message: enrichMessage(message, memberId),
    conversation: summarizeConversation(conversation, memberId)
  }));
}

function broadcastMessageUpdate(message) {
  const conversation = findConversation(message.conversationId);
  broadcastToConversation(conversation, (memberId) => ({
    type: "message:update",
    message: enrichMessage(message, memberId),
    conversation: summarizeConversation(conversation, memberId)
  }));
}

function broadcastToConversation(conversation, payloadFactory) {
  if (!conversation) return;
  for (const memberId of conversation.members || []) {
    const userClients = clientsByUser.get(memberId);
    if (!userClients) continue;
    const payload = payloadFactory(memberId);
    for (const client of userClients) sendWs(client, payload);
  }
}

function setTyping(userId, conversationId, isTyping) {
  const conversation = findConversation(conversationId);
  if (!conversation || !canAccessConversation(userId, conversation)) return;
  const key = `${conversationId}:${userId}`;
  const existing = typingTimers.get(key);
  if (existing) clearTimeout(existing);
  if (!isTyping) {
    typingTimers.delete(key);
    emitTyping(conversation, userId, false);
    return;
  }
  emitTyping(conversation, userId, true);
  typingTimers.set(
    key,
    setTimeout(() => {
      typingTimers.delete(key);
      emitTyping(conversation, userId, false);
    }, 2800)
  );
}

function emitTyping(conversation, userId, isTyping) {
  for (const memberId of conversation.members || []) {
    if (memberId === userId) continue;
    const userClients = clientsByUser.get(memberId);
    if (!userClients) continue;
    for (const client of userClients) sendWs(client, { type: "typing", conversationId: conversation.id, userId, isTyping });
  }
}

function clearTypingForUser(userId) {
  for (const key of typingTimers.keys()) {
    if (!key.endsWith(`:${userId}`)) continue;
    const [conversationId] = key.split(":");
    const conversation = findConversation(conversationId);
    clearTimeout(typingTimers.get(key));
    typingTimers.delete(key);
    if (conversation) emitTyping(conversation, userId, false);
  }
}
