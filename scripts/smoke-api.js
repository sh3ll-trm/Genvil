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
      // Smoke cleanup is best effort; the test result above is what matters.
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

async function main() {
  const suffix = Date.now().toString(36);
  const alpha = await register("Smoke Alpha", `smoke_a_${suffix}`);
  const beta = await register("Smoke Beta", `smoke_b_${suffix}`);

  const indexResponse = await fetch(`${base}/`);
  assert(
    (indexResponse.headers.get("content-security-policy") || "").includes("object-src 'none'"),
    "static security headers missing content security policy"
  );

  const settings = {
    theme: "dark",
    accent: "#4f7cff",
    compact: true,
    notifications: true,
    sound: true,
    enterToSend: false,
    onlineVisible: false,
    readReceipts: false
  };
  const savedSettings = await req("/api/settings", { method: "PATCH", token: alpha.token, body: { settings } });
  assert(savedSettings.user.settings.theme === "dark", "dark theme setting did not persist");
  assert(savedSettings.user.settings.accent === "#4f7cff", "accent setting did not persist");
  assert(savedSettings.user.settings.enterToSend === false, "enter-to-send setting did not persist");
  const partialSettings = await req("/api/settings", { method: "PATCH", token: alpha.token, body: { accent: "#ef4444" } });
  assert(partialSettings.user.settings.theme === "dark", "partial settings PATCH reset theme");
  assert(partialSettings.user.settings.accent === "#ef4444", "partial settings PATCH did not update accent");
  assert(partialSettings.user.settings.enterToSend === false, "partial settings PATCH reset enter-to-send");

  const tinyPhoto = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";
  const photoSaved = await req("/api/me", { method: "PATCH", token: alpha.token, body: { photo: tinyPhoto } });
  assert(photoSaved.user.photo === tinyPhoto, "profile photo was not saved");
  const photoRemoved = await req("/api/me", { method: "PATCH", token: alpha.token, body: { photo: null } });
  assert(photoRemoved.user.photo === null, "profile photo was not removed");
  let rejectedUnsafePhoto = false;
  try {
    await req("/api/me", {
      method: "PATCH",
      token: alpha.token,
      body: { photo: "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+" }
    });
  } catch (error) {
    rejectedUnsafePhoto = error.message.includes("400");
  }
  assert(rejectedUnsafePhoto, "unsafe SVG profile photo was accepted");

  await makeFriends(alpha, beta);

  const direct = await req("/api/conversations", {
    method: "POST",
    token: alpha.token,
    body: { type: "direct", members: [beta.user.id] }
  });
  assert(direct.conversation.type === "direct", "direct conversation was not created");

  const channel = await req("/api/conversations", {
    method: "POST",
    token: alpha.token,
    body: { type: "channel", title: `Smoke Channel ${suffix}`, members: [], color: "red;position:fixed" }
  });
  assert(channel.conversation.type === "channel", "channel was not created");
  assert(/^#[0-9a-f]{6}$/i.test(channel.conversation.color), "unsafe conversation color was not sanitized");

  const invite = await req(`/api/conversations/${channel.conversation.id}/invite`, {
    method: "POST",
    token: alpha.token
  });
  assert(invite.code, "invite code was not created");
  const joined = await req(`/api/invites/${invite.code}/join`, { method: "POST", token: beta.token });
  assert(joined.conversation.memberIds.includes(beta.user.id), "invite join did not add member");

  const message = await req("/api/messages", {
    method: "POST",
    token: alpha.token,
    body: { conversationId: direct.conversation.id, text: "Smoke message" }
  });
  assert(message.message.text === "Smoke message", "message was not sent");

  const reply = await req("/api/messages", {
    method: "POST",
    token: beta.token,
    body: { conversationId: direct.conversation.id, text: "Smoke reply", replyTo: message.message.id }
  });
  assert(reply.message.replyTo === message.message.id, "reply link was not saved");

  const edited = await req(`/api/messages/${message.message.id}`, {
    method: "PATCH",
    token: alpha.token,
    body: { text: "Smoke message edited" }
  });
  assert(edited.message.text === "Smoke message edited", "message edit failed");
  assert(edited.message.editedAt, "message edit timestamp missing");

  const reaction = await req(`/api/messages/${message.message.id}/reactions`, {
    method: "POST",
    token: beta.token,
    body: { emoji: "\u{1F44D}" }
  });
  assert(reaction.message.reactions["\u{1F44D}"].includes(beta.user.id), "reaction was not saved");

  const poll = await req("/api/messages", {
    method: "POST",
    token: alpha.token,
    body: {
      conversationId: direct.conversation.id,
      text: "Poll check",
      poll: { question: "Pick one", options: ["A", "B"], quizIndex: null, votes: { [beta.user.id]: 1 } }
    }
  });
  assert(Object.keys(poll.message.poll.votes).length === 0, "client-supplied poll votes were accepted");
  const vote = await req(`/api/messages/${poll.message.id}/vote`, {
    method: "POST",
    token: beta.token,
    body: { optionIndex: 1 }
  });
  assert(vote.message.poll.votes[beta.user.id] === 1, "poll vote was not saved");

  let rejectedUnsafeAttachment = false;
  try {
    await req("/api/messages", {
      method: "POST",
      token: alpha.token,
      body: {
        conversationId: direct.conversation.id,
        attachments: [{
          name: "xss.html",
          type: "text/html",
          size: 28,
          dataUrl: "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="
        }]
      }
    });
  } catch (error) {
    rejectedUnsafeAttachment = error.message.includes("400");
  }
  assert(rejectedUnsafeAttachment, "unsafe HTML attachment was accepted");

  const quiz = await req("/api/messages", {
    method: "POST",
    token: alpha.token,
    body: {
      conversationId: direct.conversation.id,
      text: "Quiz check",
      poll: { question: "Correct?", options: ["No", "Yes"], quizIndex: 1 }
    }
  });
  assert(quiz.message.poll.quizIndex === 1, "quiz answer index was not saved");

  const scheduledFor = new Date(Date.now() + 120000).toISOString();
  const scheduled = await req("/api/messages", {
    method: "POST",
    token: alpha.token,
    body: { conversationId: direct.conversation.id, text: "Scheduled check", scheduledFor }
  });
  assert(scheduled.scheduled === true, "scheduled message was delivered immediately");
  assert(scheduled.message.scheduledFor === scheduledFor, "scheduled time was not saved");

  const forwarded = await req(`/api/messages/${message.message.id}/forward`, {
    method: "POST",
    token: alpha.token,
    body: { conversationId: channel.conversation.id }
  });
  assert(forwarded.message.forwardedFrom === message.message.id, "forwarded message did not reference source");

  const pinned = await req(`/api/messages/${message.message.id}/pin`, { method: "POST", token: alpha.token });
  assert(pinned.conversation.pinnedMessageIds.includes(message.message.id), "pin action failed");

  const prefs = await req(`/api/conversations/${direct.conversation.id}/preferences`, {
    method: "PATCH",
    token: alpha.token,
    body: { pinned: true, muted: true, archived: true }
  });
  assert(prefs.conversation.pinned && prefs.conversation.muted && prefs.conversation.archived, "conversation preferences failed");

  const draft = await req(`/api/drafts/${direct.conversation.id}`, {
    method: "PUT",
    token: alpha.token,
    body: { text: "Draft check", replyTo: reply.message.id }
  });
  assert(draft.draft.text === "Draft check", "draft was not saved");
  await req(`/api/drafts/${direct.conversation.id}`, { method: "DELETE", token: alpha.token });

  const deleted = await req(`/api/messages/${message.message.id}`, { method: "DELETE", token: alpha.token });
  assert(deleted.message.deletedAt, "message delete failed");

  const result = {
    ok: true,
    base,
    users: [alpha.user.handle, beta.user.handle],
    direct: direct.conversation.id,
    channel: channel.conversation.id,
    checked: [
      "settings",
      "security-headers",
      "partial-settings",
      "profile-photo",
      "profile-photo-remove",
      "unsafe-profile-photo-reject",
      "friends",
      "direct",
      "channel",
      "unsafe-color-sanitize",
      "invite",
      "send",
      "reply",
      "edit",
      "reaction",
      "poll",
      "poll-vote-forgery-reject",
      "unsafe-attachment-reject",
      "quiz",
      "schedule",
      "forward",
      "pin",
      "preferences",
      "draft",
      "delete"
    ]
  };
  await cleanupUsers([beta, alpha]);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
