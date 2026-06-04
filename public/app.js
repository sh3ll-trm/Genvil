const TOKEN_KEY = "genvil.session";
const REACTION_CHOICES = ["\u{1F44D}", "\u2764\uFE0F", "\u{1F525}", "\u{1F602}", "\u{1F44F}"];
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

const state = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  authMode: "login",
  me: null,
  users: new Map(),
  friends: [],
  incomingRequests: [],
  outgoingRequests: [],
  blockedUsers: [],
  conversations: [],
  messages: {},
  drafts: [],
  activeConversationId: "",
  onlineIds: new Set(),
  typing: new Map(),
  filter: "all",
  search: "",
  messageSearch: "",
  contactSearch: "",
  contactSelection: new Set(),
  pendingAttachments: [],
  replyTo: null,
  pollDraft: null,
  spoiler: false,
  scheduledFor: null,
  mediaRecorder: null,
  recordingChunks: [],
  activeTool: "",
  activeToolTarget: "",
  profilePhotoDraft: undefined,
  ws: null,
  reconnectTimer: null,
  typingStopTimer: null,
  toastTimer: null
};

const els = {
  loginView: document.querySelector("#loginView"),
  appView: document.querySelector("#appView"),
  authTitle: document.querySelector("#authTitle"),
  authForm: document.querySelector("#authForm"),
  authButton: document.querySelector("#authButton"),
  loginModeButton: document.querySelector("#loginModeButton"),
  registerModeButton: document.querySelector("#registerModeButton"),
  nameField: document.querySelector("#nameField"),
  nameInput: document.querySelector("#nameInput"),
  handleInput: document.querySelector("#handleInput"),
  passwordInput: document.querySelector("#passwordInput"),
  loginError: document.querySelector("#loginError"),
  profileButton: document.querySelector("#profileButton"),
  meAvatar: document.querySelector("#meAvatar"),
  meName: document.querySelector("#meName"),
  meHandle: document.querySelector("#meHandle"),
  friendsButton: document.querySelector("#friendsButton"),
  newChatButton: document.querySelector("#newChatButton"),
  settingsButton: document.querySelector("#settingsButton"),
  conversationSearch: document.querySelector("#conversationSearch"),
  conversationList: document.querySelector("#conversationList"),
  emptyState: document.querySelector("#emptyState"),
  activeChat: document.querySelector("#activeChat"),
  backButton: document.querySelector("#backButton"),
  chatAvatar: document.querySelector("#chatAvatar"),
  chatTitle: document.querySelector("#chatTitle"),
  chatSubtitle: document.querySelector("#chatSubtitle"),
  chatIdentity: document.querySelector("#chatIdentity"),
  searchMessagesButton: document.querySelector("#searchMessagesButton"),
  messageSearchBar: document.querySelector("#messageSearchBar"),
  messageSearchInput: document.querySelector("#messageSearchInput"),
  closeMessageSearchButton: document.querySelector("#closeMessageSearchButton"),
  infoButton: document.querySelector("#infoButton"),
  infoBackdrop: document.querySelector("#infoBackdrop"),
  messageList: document.querySelector("#messageList"),
  composerForm: document.querySelector("#composerForm"),
  attachButton: document.querySelector("#attachButton"),
  fileInput: document.querySelector("#fileInput"),
  attachmentTray: document.querySelector("#attachmentTray"),
  replyBar: document.querySelector("#replyBar"),
  composerMeta: document.querySelector("#composerMeta"),
  voiceButton: document.querySelector("#voiceButton"),
  videoButton: document.querySelector("#videoButton"),
  pollButton: document.querySelector("#pollButton"),
  quizButton: document.querySelector("#quizButton"),
  spoilerButton: document.querySelector("#spoilerButton"),
  scheduleButton: document.querySelector("#scheduleButton"),
  messageInput: document.querySelector("#messageInput"),
  infoPanel: document.querySelector("#infoPanel"),
  newChatModal: document.querySelector("#newChatModal"),
  newConversationForm: document.querySelector("#newConversationForm"),
  conversationTypeInput: document.querySelector("#conversationTypeInput"),
  groupTitleInput: document.querySelector("#groupTitleInput"),
  contactSearch: document.querySelector("#contactSearch"),
  selectedContacts: document.querySelector("#selectedContacts"),
  contactList: document.querySelector("#contactList"),
  createConversationButton: document.querySelector("#createConversationButton"),
  friendsModal: document.querySelector("#friendsModal"),
  friendSearchForm: document.querySelector("#friendSearchForm"),
  friendSearchInput: document.querySelector("#friendSearchInput"),
  userSearchResults: document.querySelector("#userSearchResults"),
  friendRequestsList: document.querySelector("#friendRequestsList"),
  friendsList: document.querySelector("#friendsList"),
  settingsModal: document.querySelector("#settingsModal"),
  settingsForm: document.querySelector("#settingsForm"),
  settingsPhotoPreview: document.querySelector("#settingsPhotoPreview"),
  settingsPhotoInput: document.querySelector("#settingsPhotoInput"),
  choosePhotoButton: document.querySelector("#choosePhotoButton"),
  removePhotoButton: document.querySelector("#removePhotoButton"),
  settingsNameInput: document.querySelector("#settingsNameInput"),
  settingsHandleInput: document.querySelector("#settingsHandleInput"),
  settingsAboutInput: document.querySelector("#settingsAboutInput"),
  settingsPasswordInput: document.querySelector("#settingsPasswordInput"),
  settingsAccentInput: document.querySelector("#settingsAccentInput"),
  settingsThemeInput: document.querySelector("#settingsThemeInput"),
  settingsCompactInput: document.querySelector("#settingsCompactInput"),
  settingsNotificationsInput: document.querySelector("#settingsNotificationsInput"),
  settingsSoundInput: document.querySelector("#settingsSoundInput"),
  settingsEnterInput: document.querySelector("#settingsEnterInput"),
  settingsOnlineInput: document.querySelector("#settingsOnlineInput"),
  settingsReadsInput: document.querySelector("#settingsReadsInput"),
  settingsStatus: document.querySelector("#settingsStatus"),
  testSoundButton: document.querySelector("#testSoundButton"),
  blockedUsersList: document.querySelector("#blockedUsersList"),
  exportDataButton: document.querySelector("#exportDataButton"),
  logoutButton: document.querySelector("#logoutButton"),
  deleteAccountButton: document.querySelector("#deleteAccountButton"),
  toolModal: document.querySelector("#toolModal"),
  toolModalEyebrow: document.querySelector("#toolModalEyebrow"),
  toolModalTitle: document.querySelector("#toolModalTitle"),
  toolForm: document.querySelector("#toolForm"),
  toolFields: document.querySelector("#toolFields"),
  toolStatus: document.querySelector("#toolStatus"),
  toolSubmitButton: document.querySelector("#toolSubmitButton"),
  toast: document.querySelector("#toast")
};

bindEvents();
init();

function bindEvents() {
  els.loginModeButton.addEventListener("click", () => setAuthMode("login"));
  els.registerModeButton.addEventListener("click", () => setAuthMode("register"));
  els.authForm.addEventListener("submit", handleAuth);
  els.profileButton.addEventListener("click", openSettings);
  els.settingsButton.addEventListener("click", openSettings);
  els.friendsButton.addEventListener("click", openFriends);
  els.newChatButton.addEventListener("click", openNewChat);

  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-close-modal]")) closeModals();
  });

  els.conversationSearch.addEventListener("input", () => {
    state.search = els.conversationSearch.value.trim().toLowerCase();
    renderConversationList();
  });

  document.querySelectorAll(".filter-tab").forEach((button) => {
    button.addEventListener("click", () => {
      state.filter = button.dataset.filter;
      document.querySelectorAll(".filter-tab").forEach((item) => item.classList.toggle("active", item === button));
      renderConversationList();
    });
  });

  els.conversationList.addEventListener("click", (event) => {
    const item = event.target.closest("[data-conversation-id]");
    if (!item) return;
    setActiveConversation(item.dataset.conversationId);
  });

  els.backButton.addEventListener("click", () => document.body.classList.remove("chat-open"));
  els.chatIdentity.addEventListener("click", openInfoDrawer);
  els.infoButton.addEventListener("click", openInfoDrawer);
  els.infoBackdrop.addEventListener("click", closeInfoDrawer);
  els.searchMessagesButton.addEventListener("click", () => {
    els.messageSearchBar.hidden = false;
    els.messageSearchInput.focus();
  });
  els.closeMessageSearchButton.addEventListener("click", () => {
    state.messageSearch = "";
    els.messageSearchInput.value = "";
    els.messageSearchBar.hidden = true;
    renderChat();
  });
  els.messageSearchInput.addEventListener("input", () => {
    state.messageSearch = els.messageSearchInput.value.trim().toLowerCase();
    renderChat();
  });

  els.composerForm.addEventListener("submit", sendCurrentMessage);
  els.messageInput.addEventListener("input", () => {
    resizeComposer();
    sendTyping(true);
    saveDraftDebounced();
  });
  els.messageInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && settings().enterToSend) {
      event.preventDefault();
      sendCurrentMessage(event);
    }
  });
  els.attachButton.addEventListener("click", () => els.fileInput.click());
  els.fileInput.addEventListener("change", handleAttachmentPick);
  els.voiceButton.addEventListener("click", () => toggleRecording("audio"));
  els.videoButton.addEventListener("click", () => toggleRecording("video"));
  els.pollButton.addEventListener("click", () => openPollTool(false));
  els.quizButton.addEventListener("click", () => openPollTool(true));
  els.spoilerButton.addEventListener("click", () => {
    state.spoiler = !state.spoiler;
    renderComposerMeta();
  });
  els.scheduleButton.addEventListener("click", openScheduleTool);
  document.addEventListener("dragover", (event) => {
    event.preventDefault();
    document.body.classList.add("drop-active");
  });
  document.addEventListener("dragleave", () => document.body.classList.remove("drop-active"));
  document.addEventListener("drop", (event) => {
    event.preventDefault();
    document.body.classList.remove("drop-active");
    if (event.dataTransfer?.files?.length) addFiles([...event.dataTransfer.files]);
  });
  els.attachmentTray.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-attachment]");
    if (!button) return;
    state.pendingAttachments = state.pendingAttachments.filter((item) => item.localId !== button.dataset.removeAttachment);
    renderAttachmentTray();
  });
  els.replyBar.addEventListener("click", (event) => {
    if (!event.target.closest("[data-clear-reply]")) return;
    state.replyTo = null;
    renderReplyBar();
  });
  els.composerMeta.addEventListener("click", (event) => {
    const button = event.target.closest("[data-clear-composer]");
    if (!button) return;
    if (button.dataset.clearComposer === "poll") state.pollDraft = null;
    if (button.dataset.clearComposer === "spoiler") state.spoiler = false;
    if (button.dataset.clearComposer === "schedule") state.scheduledFor = null;
    renderComposerMeta();
  });
  els.messageList.addEventListener("click", handleMessageAction);

  els.newConversationForm.addEventListener("submit", createConversationFromModal);
  els.contactSearch.addEventListener("input", () => {
    state.contactSearch = els.contactSearch.value.trim().toLowerCase();
    renderContactPicker();
  });
  els.contactList.addEventListener("click", (event) => {
    const row = event.target.closest("[data-contact-id]");
    if (!row) return;
    const userId = row.dataset.contactId;
    if (state.contactSelection.has(userId)) state.contactSelection.delete(userId);
    else state.contactSelection.add(userId);
    renderContactPicker();
  });
  els.groupTitleInput.addEventListener("input", renderContactPicker);
  els.conversationTypeInput.addEventListener("change", renderContactPicker);

  els.friendSearchForm.addEventListener("submit", searchUsers);
  els.userSearchResults.addEventListener("click", handleFriendAction);
  els.friendRequestsList.addEventListener("click", handleFriendAction);
  els.friendsList.addEventListener("click", handleFriendAction);
  els.settingsForm.addEventListener("submit", saveSettings);
  els.choosePhotoButton.addEventListener("keydown", handlePhotoChooserKeydown);
  els.settingsPhotoInput.addEventListener("change", handleProfilePhotoPick);
  els.removePhotoButton.addEventListener("click", removeProfilePhotoDraft);
  els.settingsNameInput.addEventListener("input", renderProfilePhotoPreview);
  els.settingsAccentInput.addEventListener("input", previewSettings);
  els.settingsThemeInput.addEventListener("change", previewSettings);
  els.settingsCompactInput.addEventListener("change", previewSettings);
  els.testSoundButton.addEventListener("click", playNotificationSound);
  els.exportDataButton.addEventListener("click", exportLocalData);
  els.logoutButton.addEventListener("click", logout);
  els.deleteAccountButton.addEventListener("click", deleteAccount);
  els.blockedUsersList.addEventListener("click", handleFriendAction);
  els.infoPanel.addEventListener("click", handleInfoAction);
  els.toolForm.addEventListener("submit", applyToolModal);
  window.addEventListener("resize", () => {
    if (window.innerWidth > 1100) els.infoBackdrop.hidden = true;
  });
  configureFeatureAvailability();
}

function configureFeatureAvailability() {
  const canRecord = Boolean(navigator.mediaDevices && window.MediaRecorder);
  for (const button of [els.voiceButton, els.videoButton]) {
    button.disabled = !canRecord;
    button.title = canRecord ? "" : "Recording is not supported in this browser.";
  }
}

function handlePhotoChooserKeydown(event) {
  if (!["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  els.settingsPhotoInput.click();
}

async function init() {
  if (!state.token) {
    showLogin();
    return;
  }
  try {
    const data = await api("/api/bootstrap");
    ingestBootstrap(data);
    showApp();
    connectSocket();
  } catch {
    localStorage.removeItem(TOKEN_KEY);
    state.token = "";
    showLogin();
  }
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isRegister = mode === "register";
  els.authTitle.textContent = isRegister ? "Register" : "Log in";
  els.authButton.textContent = isRegister ? "Create account" : "Log in";
  els.nameField.hidden = !isRegister;
  els.nameInput.required = isRegister;
  els.passwordInput.autocomplete = isRegister ? "new-password" : "current-password";
  els.loginModeButton.classList.toggle("active", !isRegister);
  els.registerModeButton.classList.toggle("active", isRegister);
  els.loginError.textContent = "";
}

async function handleAuth(event) {
  event.preventDefault();
  els.loginError.textContent = "";
  els.authButton.disabled = true;
  els.authButton.textContent = state.authMode === "register" ? "Creating..." : "Opening...";
  try {
    const body = {
      name: els.nameInput.value,
      handle: els.handleInput.value,
      password: els.passwordInput.value
    };
    const path = state.authMode === "register" ? "/api/auth/register" : "/api/auth/login";
    const data = await api(path, { method: "POST", body, skipAuth: true });
    state.token = data.token;
    localStorage.setItem(TOKEN_KEY, state.token);
    ingestBootstrap(data);
    showApp();
    connectSocket();
  } catch (error) {
    els.loginError.textContent = error.message;
  } finally {
    els.authButton.disabled = false;
    els.authButton.textContent = state.authMode === "register" ? "Create account" : "Log in";
  }
}

function showLogin() {
  els.loginView.hidden = false;
  els.appView.hidden = true;
  document.body.classList.remove("chat-open");
  setAuthMode(state.authMode);
  setTimeout(() => els.handleInput.focus(), 0);
}

function showApp() {
  els.loginView.hidden = true;
  els.appView.hidden = false;
  renderAll();
}

async function logout() {
  try {
    if (state.token) await api("/api/auth/logout", { method: "POST" });
  } catch {
    // The local token is still cleared.
  }
  if (state.ws) state.ws.close();
  localStorage.removeItem(TOKEN_KEY);
  resetState();
  showLogin();
}

async function deleteAccount() {
  if (!confirm("Delete this account and its local data?")) return;
  await api("/api/me", { method: "DELETE" });
  if (state.ws) state.ws.close();
  localStorage.removeItem(TOKEN_KEY);
  resetState();
  showLogin();
}

function resetState() {
  state.token = "";
  state.me = null;
  state.users = new Map();
  state.friends = [];
  state.incomingRequests = [];
  state.outgoingRequests = [];
  state.blockedUsers = [];
  state.conversations = [];
  state.messages = {};
  state.activeConversationId = "";
}

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  if (state.token && !options.skipAuth) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(path, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function ingestBootstrap(data) {
  state.me = data.user;
  state.users = new Map((data.users || []).map((user) => [user.id, user]));
  state.friends = data.friends || [];
  state.incomingRequests = data.incomingRequests || [];
  state.outgoingRequests = data.outgoingRequests || [];
  state.blockedUsers = data.blockedUsers || [];
  for (const user of [...state.friends, ...state.blockedUsers]) state.users.set(user.id, user);
  for (const request of state.incomingRequests) if (request.from) state.users.set(request.from.id, request.from);
  for (const request of state.outgoingRequests) if (request.to) state.users.set(request.to.id, request.to);
  state.conversations = data.conversations || [];
  state.messages = data.messages || {};
  state.drafts = data.drafts || [];
  state.onlineIds = new Set(data.onlineIds || []);
  updateOnlineFlags();
  if (!state.activeConversationId && state.conversations.length) state.activeConversationId = state.conversations[0].id;
  applySettings();
}

function ingestFriendState(data) {
  state.friends = data.friends || state.friends;
  state.incomingRequests = data.incomingRequests || state.incomingRequests;
  state.outgoingRequests = data.outgoingRequests || state.outgoingRequests;
  state.blockedUsers = data.blockedUsers || state.blockedUsers;
  if (data.conversations) state.conversations = data.conversations;
  for (const user of [...state.friends, ...state.blockedUsers]) state.users.set(user.id, user);
  for (const request of state.incomingRequests) if (request.from) state.users.set(request.from.id, request.from);
  for (const request of state.outgoingRequests) if (request.to) state.users.set(request.to.id, request.to);
}

function settings() {
  return state.me?.settings || {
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

function applySettings() {
  applySettingsObject(settings());
}

function applySettingsObject(current) {
  document.body.classList.toggle("dark", current.theme === "dark");
  document.body.classList.toggle("compact", Boolean(current.compact));
  const accent = current.accent || "#119c77";
  const targets = [document.documentElement, document.body];
  for (const target of targets) {
    target.style.setProperty("--accent", accent);
    target.style.setProperty("--accent-dark", shadeColor(accent, -24));
    target.style.setProperty("--accent-soft", hexToRgba(accent, current.theme === "dark" ? 0.22 : 0.16));
  }
}

function previewSettings() {
  applySettingsObject({
    ...settings(),
    theme: els.settingsThemeInput.checked ? "dark" : "light",
    accent: els.settingsAccentInput.value,
    compact: els.settingsCompactInput.checked
  });
  renderProfilePhotoPreview();
}

function updateOnlineFlags() {
  for (const user of state.users.values()) user.online = state.onlineIds.has(user.id);
  for (const friend of state.friends) friend.online = state.onlineIds.has(friend.id);
}

function renderAll() {
  renderMe();
  renderConversationList();
  renderChat();
  renderInfoPanel();
  renderFriends();
  renderContactPicker();
}

function renderMe() {
  if (!state.me) return;
  els.meName.textContent = state.me.name;
  els.meHandle.textContent = `@${state.me.handle}`;
  paintAvatar(els.meAvatar, state.me);
}

function renderConversationList() {
  const conversations = filteredConversations();
  els.conversationList.innerHTML = conversations.length
    ? conversations.map(renderConversationItem).join("")
    : `<div class="empty-list">No conversations yet. Add a friend to start chatting.</div>`;
}

function filteredConversations() {
  const query = state.search;
  return state.conversations
    .filter((conversation) => {
      if (state.filter === "archive") return conversation.archived;
      if (conversation.archived) return false;
      if (state.filter === "unread" && !conversation.unreadCount) return false;
      if (state.filter === "groups" && conversation.type === "direct") return false;
      return true;
    })
    .filter((conversation) => {
      if (!query) return true;
      const messageText = (state.messages[conversation.id] || []).map((message) => message.text).join(" ");
      const haystack = `${conversationTitle(conversation)} ${conversation.description || ""} ${messageText}`.toLowerCase();
      return haystack.includes(query);
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
}

function renderConversationItem(conversation) {
  const active = conversation.id === state.activeConversationId ? " active" : "";
  const last = conversation.lastMessage;
  const typingText = typingLabel(conversation.id, true);
  const draft = state.drafts.find((item) => item.conversationId === conversation.id);
  const preview = typingText || (draft?.text ? `Draft: ${draft.text}` : (last ? messagePreview(last, conversation) : "No messages yet"));
  const flags = [conversation.pinned ? "Pinned" : "", conversation.muted ? "Muted" : "", conversation.archived ? "Archived" : ""].filter(Boolean).join(" · ");
  const unread = conversation.unreadCount ? `<span class="unread-badge">${conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}</span>` : "";
  return `
    <button class="conversation-item${active}" type="button" data-conversation-id="${conversation.id}">
      ${conversationAvatarMarkup(conversation)}
      <span class="conversation-main">
        <span class="conversation-title-row">
          <span class="conversation-title">${escapeHtml(conversationTitle(conversation))}</span>
          <span class="conversation-time">${escapeHtml(last ? formatRelative(last.createdAt) : formatRelative(conversation.updatedAt))}</span>
        </span>
        <span class="conversation-meta">
          <span class="conversation-preview ${typingText ? "typing" : ""}">${escapeHtml(preview)}</span>
        </span>
        ${flags ? `<span class="conversation-flags">${escapeHtml(flags)}</span>` : ""}
      </span>
      ${unread}
    </button>
  `;
}

function renderChat() {
  const conversation = activeConversation();
  if (!conversation) {
    els.emptyState.hidden = false;
    els.activeChat.hidden = true;
    renderInfoPanel();
    return;
  }
  els.emptyState.hidden = true;
  els.activeChat.hidden = false;
  els.chatTitle.textContent = conversationTitle(conversation);
  els.chatSubtitle.textContent = chatSubtitle(conversation);
  paintAvatarForConversation(els.chatAvatar, conversation);
  els.composerForm.hidden = conversation.type === "channel" && !conversation.admins.includes(state.me.id);
  const wasNearBottom = els.messageList.scrollHeight - (els.messageList.scrollTop + els.messageList.clientHeight) < 160;
  const messages = sortedMessages(conversation.id).filter((message) => {
    if (!state.messageSearch) return true;
    return `${message.text} ${message.sender?.name || ""}`.toLowerCase().includes(state.messageSearch);
  });
  els.messageList.innerHTML = renderMessages(messages, conversation);
  renderReplyBar();
  if (wasNearBottom || messages.length < 20) scrollMessagesToBottom();
  markActiveConversationRead();
}

function renderMessages(messages, conversation) {
  if (!messages.length) return `<div class="empty-list">No matching messages.</div>`;
  let lastDay = "";
  const parts = [];
  for (const message of messages) {
    const day = dayLabel(message.createdAt);
    if (day !== lastDay) {
      parts.push(`<div class="day-divider">${escapeHtml(day)}</div>`);
      lastDay = day;
    }
    parts.push(renderMessage(message, conversation));
  }
  const typing = typingLabel(conversation.id, false);
  if (typing) {
    parts.push(`<div class="typing-line"><span class="typing-dots"><i></i><i></i><i></i></span>${escapeHtml(typing)}</div>`);
  }
  return parts.join("");
}

function renderMessage(message, conversation) {
  if (message.kind === "system") return `<div class="system-message">${formatMessageText(message.text)}</div>`;
  const own = message.senderId === state.me.id;
  const sender = state.users.get(message.senderId) || message.sender || fallbackUser(message.senderId);
  const avatar = own ? "" : avatarMarkup(sender);
  const groupSender = conversation.type !== "direct" && !own ? `<div class="message-sender">${escapeHtml(sender.name)}</div>` : "";
  const deleted = Boolean(message.deletedAt);
  const reply = message.replyTo ? renderReplyPreview(message.replyTo) : "";
  const forwarded = message.forwardedFrom ? `<div class="forwarded-label">Forwarded</div>` : "";
  const attachments = !deleted ? renderMessageAttachments(message.attachments || []) : "";
  const poll = !deleted && message.poll ? renderPoll(message) : "";
  const textClass = message.spoiler ? "message-text spoiler-content" : "message-text";
  const text = deleted ? `<div class="message-text deleted">Message deleted</div>` : (message.text ? `<div class="${textClass}" data-action="${message.spoiler ? "reveal-spoiler" : ""}">${formatMessageText(message.text)}</div>` : "");
  const reactions = !deleted ? renderReactions(message) : "";
  const reactionButtons = REACTION_CHOICES.map((emoji) => {
    const active = ((message.reactions || {})[emoji] || []).includes(state.me.id) ? " active" : "";
    return `<button class="reaction-button${active}" type="button" data-action="react" data-message-id="${message.id}" data-emoji="${escapeAttribute(emoji)}">${escapeHtml(emoji)}</button>`;
  }).join("");
  const actions = !deleted
    ? `
      <div class="message-action-row">
        <button type="button" data-action="reply" data-message-id="${message.id}">Reply</button>
        ${own ? `<button type="button" data-action="edit" data-message-id="${message.id}">Edit</button>` : ""}
        <button type="button" data-action="copy" data-message-id="${message.id}">Copy</button>
        <button type="button" data-action="forward" data-message-id="${message.id}">Forward</button>
        <button type="button" data-action="pin" data-message-id="${message.id}">Pin</button>
        ${own || conversation.admins.includes(state.me.id) ? `<button type="button" data-action="delete" data-message-id="${message.id}">Delete</button>` : ""}
      </div>
    `
    : "";
  return `
    <div class="message-row ${own ? "own" : ""}" data-message-row-id="${message.id}">
      ${avatar}
      <article class="message-bubble">
        <div class="reaction-bar">${reactionButtons}</div>
        ${groupSender}
        ${forwarded}
        ${reply}
        ${attachments}
        ${text}
        ${poll}
        ${reactions}
        <div class="message-meta">
          <span>${escapeHtml(formatTime(message.createdAt))}${message.editedAt ? " · edited" : ""}</span>
          ${own ? `<span class="read-state">${escapeHtml(readState(message, conversation))}</span>` : ""}
        </div>
        ${actions}
      </article>
    </div>
  `;
}

function renderReplyPreview(messageId) {
  const conversation = activeConversation();
  const message = (state.messages[conversation?.id] || []).find((item) => item.id === messageId);
  if (!message) return "";
  const sender = state.users.get(message.senderId) || message.sender || fallbackUser(message.senderId);
  return `<div class="reply-preview"><strong>${escapeHtml(sender.name)}</strong><span>${escapeHtml(truncate(message.text || attachmentLabel(message), 90))}</span></div>`;
}

function renderReactions(message) {
  const entries = Object.entries(message.reactions || {}).filter(([, users]) => users && users.length);
  if (!entries.length) return "";
  return `<div class="message-reactions">${entries.map(([emoji, users]) => `<span class="reaction-pill">${escapeHtml(emoji)} ${users.length}</span>`).join("")}</div>`;
}

function renderMessageAttachments(attachments) {
  if (!attachments.length) return "";
  return `<div class="message-attachments">${attachments.map(renderMessageAttachment).join("")}</div>`;
}

function renderMessageAttachment(attachment) {
  const name = escapeHtml(attachment.name || "Attachment");
  const dataUrl = escapeAttribute(attachment.dataUrl || "");
  if ((attachment.type || "").startsWith("image/")) {
    return `<a href="${dataUrl}" download="${name}" target="_blank" rel="noreferrer"><img class="message-attachment-image" src="${dataUrl}" alt="${name}"></a>`;
  }
  if ((attachment.type || "").startsWith("video/")) {
    return `<video class="message-attachment-image" controls src="${dataUrl}"></video>`;
  }
  if ((attachment.type || "").startsWith("audio/")) {
    return `<audio controls src="${dataUrl}"></audio>`;
  }
  return `
    <a class="message-attachment-file" href="${dataUrl}" download="${name}">
      <span class="file-icon">${escapeHtml(fileExtension(attachment.name))}</span>
      <span><strong>${name}</strong><small>${escapeHtml(formatBytes(attachment.size || 0))}</small></span>
    </a>
  `;
}

function renderPoll(message) {
  const poll = message.poll;
  const votes = poll.votes || {};
  const total = Object.keys(votes).length;
  const myVote = votes[state.me.id];
  return `
    <div class="poll-box">
      <strong>${escapeHtml(poll.question)}${Number.isInteger(poll.quizIndex) ? " · Quiz" : ""}</strong>
      ${poll.options.map((option, index) => {
        const count = Object.values(votes).filter((vote) => vote === index).length;
        const percent = total ? Math.round((count / total) * 100) : 0;
        const correct = Number.isInteger(poll.quizIndex) && poll.quizIndex === index ? " correct" : "";
        return `
          <button class="poll-option${correct}" type="button" data-action="vote-poll" data-message-id="${message.id}" data-option-index="${index}">
            <span>${escapeHtml(option)}${myVote === index ? " · your vote" : ""}</span>
            <span>${count} · ${percent}%</span>
          </button>
        `;
      }).join("")}
    </div>
  `;
}

function renderReplyBar() {
  if (!state.replyTo) {
    els.replyBar.hidden = true;
    els.replyBar.innerHTML = "";
    return;
  }
  const conversation = activeConversation();
  const message = (state.messages[conversation?.id] || []).find((item) => item.id === state.replyTo);
  if (!message) {
    state.replyTo = null;
    renderReplyBar();
    return;
  }
  els.replyBar.hidden = false;
  els.replyBar.innerHTML = `
    <span><strong>Replying</strong>${escapeHtml(truncate(message.text || attachmentLabel(message), 90))}</span>
    <button type="button" data-clear-reply aria-label="Cancel reply">x</button>
  `;
}

function renderInfoPanel() {
  const conversation = activeConversation();
  if (!conversation) {
    els.infoPanel.innerHTML = `<div class="info-empty">No conversation selected.</div>`;
    return;
  }
  const members = getMembers(conversation);
  const isAdmin = conversation.admins.includes(state.me.id);
  const directOther = conversation.type === "direct" ? members.find((user) => user.id !== state.me.id) : null;
  const memberRows = members.map((user) => `
    <div class="member-row">
      ${avatarMarkup(user)}
      <span><strong>${escapeHtml(user.name)}</strong><small>@${escapeHtml(user.handle)} · ${user.online ? "Online" : `Last seen ${formatRelative(user.lastSeen)}`}</small></span>
      ${conversation.type === "group" && isAdmin && user.id !== state.me.id ? `<button class="tiny-button danger" type="button" data-info-action="remove-member" data-user-id="${user.id}">Remove</button>` : ""}
    </div>
  `).join("");
  const groupEditor = conversation.type === "group" && isAdmin ? `
    <section class="detail-block">
      <h3>Group controls</h3>
      <input id="infoGroupTitle" type="text" value="${escapeAttribute(conversation.title)}" maxlength="70">
      <input id="infoGroupDescription" type="text" value="${escapeAttribute(conversation.description || "")}" maxlength="180" placeholder="Description">
      <button class="ghost-button" type="button" data-info-action="save-group">Save group</button>
      <button class="ghost-button" type="button" data-info-action="add-members">Add selected friends</button>
      <div class="mini-picker">${state.friends.map((friend) => conversation.memberIds.includes(friend.id) ? "" : `<label><input type="checkbox" data-add-member-id="${friend.id}"> ${escapeHtml(friend.name)}</label>`).join("") || "No friends to add."}</div>
    </section>
  ` : "";
  const directControls = directOther ? `
    <button class="ghost-button" type="button" data-friend-action="unfriend" data-user-id="${directOther.id}">Unfriend</button>
    <button class="ghost-button danger" type="button" data-friend-action="block" data-user-id="${directOther.id}">Block</button>
  ` : "";
  const pinnedRows = (conversation.pinnedMessages || []).length
    ? conversation.pinnedMessages.map((message) => `<button class="ghost-button" type="button" data-info-action="jump-pin" data-message-id="${message.id}">${escapeHtml(truncate(message.text || attachmentLabel(message), 70))}</button>`).join("")
    : `<div class="empty-list">No pinned messages.</div>`;
  const mediaRows = sortedMessages(conversation.id)
    .flatMap((message) => (message.attachments || []).map((attachment) => ({ attachment, message })))
    .slice(-12)
    .map(({ attachment }) => `<a class="ghost-button" href="${escapeAttribute(attachment.dataUrl)}" download="${escapeAttribute(attachment.name)}">${escapeHtml(truncate(attachment.name, 32))}</a>`)
    .join("") || `<div class="empty-list">No media or files.</div>`;
  els.infoPanel.innerHTML = `
    <button class="info-close icon-button" type="button" data-info-action="close-info" aria-label="Close info">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"></path></svg>
    </button>
    <div class="info-hero">
      ${conversationAvatarMarkup(conversation)}
      <div><h2>${escapeHtml(conversationTitle(conversation))}</h2><p>${escapeHtml(conversation.description || chatSubtitle(conversation))}</p></div>
    </div>
    <section class="detail-block">
      <h3>Chat actions</h3>
      <div class="action-row">
        <button class="ghost-button" type="button" data-info-action="toggle-pin">${conversation.pinned ? "Unpin" : "Pin"}</button>
        <button class="ghost-button" type="button" data-info-action="toggle-mute">${conversation.muted ? "Unmute" : "Mute"}</button>
        <button class="ghost-button" type="button" data-info-action="toggle-archive">${conversation.archived ? "Unarchive" : "Archive"}</button>
        <button class="ghost-button danger" type="button" data-info-action="clear-history">Clear history</button>
        <button class="ghost-button danger" type="button" data-info-action="leave-chat">${conversation.type === "direct" ? "Close chat" : "Leave"}</button>
        ${conversation.type !== "direct" && conversation.type !== "saved" && isAdmin ? `<button class="ghost-button" type="button" data-info-action="invite-link">Invite link</button>` : ""}
        ${directControls}
      </div>
    </section>
    <section class="detail-block"><h3>Pinned messages</h3><div class="action-row">${pinnedRows}</div></section>
    <section class="detail-block"><h3>Media and files</h3><div class="action-row">${mediaRows}</div></section>
    ${groupEditor}
    <section class="detail-block"><h3>Members</h3><div class="member-list">${memberRows}</div></section>
  `;
}

function renderFriends() {
  els.friendsList.innerHTML = state.friends.length
    ? state.friends.map((friend) => friendRow(friend, "friend")).join("")
    : `<div class="empty-list">No friends yet. Search by handle to add someone.</div>`;
  const requests = [
    ...state.incomingRequests.map((request) => requestRow(request, "incoming")),
    ...state.outgoingRequests.map((request) => requestRow(request, "outgoing"))
  ];
  els.friendRequestsList.innerHTML = requests.length ? requests.join("") : `<div class="empty-list">No pending requests.</div>`;
  els.blockedUsersList.innerHTML = state.blockedUsers.length
    ? `<h4>Blocked users</h4>${state.blockedUsers.map((user) => friendRow(user, "blocked")).join("")}`
    : "";
}

function friendRow(user, mode) {
  const actions = {
    friend: `<button data-friend-action="chat" data-user-id="${user.id}">Chat</button><button data-friend-action="unfriend" data-user-id="${user.id}">Unfriend</button><button data-friend-action="block" data-user-id="${user.id}">Block</button>`,
    blocked: `<button data-friend-action="unblock" data-user-id="${user.id}">Unblock</button>`
  }[mode] || "";
  return `
    <div class="stack-row">
      ${avatarMarkup(user)}
      <span><strong>${escapeHtml(user.name)}</strong><small>@${escapeHtml(user.handle)}</small></span>
      <span class="row-actions">${actions}</span>
    </div>
  `;
}

function requestRow(request, mode) {
  const user = mode === "incoming" ? request.from : request.to;
  const actions = mode === "incoming"
    ? `<button data-friend-action="accept" data-request-id="${request.id}">Accept</button><button data-friend-action="decline" data-request-id="${request.id}">Decline</button>`
    : `<button data-friend-action="cancel" data-request-id="${request.id}">Cancel</button>`;
  return `
    <div class="stack-row">
      ${avatarMarkup(user)}
      <span><strong>${escapeHtml(user.name)}</strong><small>${mode === "incoming" ? "Incoming" : "Outgoing"} · @${escapeHtml(user.handle)}</small></span>
      <span class="row-actions">${actions}</span>
    </div>
  `;
}

function renderContactPicker() {
  if (!state.me) return;
  const friends = state.friends
    .filter((friend) => `${friend.name} ${friend.handle}`.toLowerCase().includes(state.contactSearch))
    .sort((a, b) => a.name.localeCompare(b.name));
  els.selectedContacts.innerHTML = state.contactSelection.size
    ? [...state.contactSelection].map((id) => state.users.get(id) || state.friends.find((friend) => friend.id === id)).filter(Boolean).map((user) => `<span class="selected-chip">${escapeHtml(user.name)}</span>`).join("")
    : "";
  els.contactList.innerHTML = friends.length ? friends.map((friend) => {
    const selected = state.contactSelection.has(friend.id);
    return `
      <button class="contact-row ${selected ? "selected" : ""}" type="button" data-contact-id="${friend.id}">
        ${avatarMarkup(friend)}
        <span><strong>${escapeHtml(friend.name)}</strong><small>@${escapeHtml(friend.handle)}</small></span>
        <span class="check-dot" aria-hidden="true"></span>
      </button>
    `;
  }).join("") : `<div class="empty-list">No friends found.</div>`;
  const selectedCount = state.contactSelection.size;
  const hasTitle = Boolean(els.groupTitleInput.value.trim());
  const type = els.conversationTypeInput.value;
  els.groupTitleInput.required = type !== "direct";
  els.createConversationButton.disabled = selectedCount === 0 && type !== "channel";
  els.createConversationButton.textContent = type === "channel" ? "Create channel" : type === "group" || selectedCount > 1 || hasTitle ? "Create group" : "Start chat";
}

function openNewChat() {
  state.contactSelection.clear();
  state.contactSearch = "";
  els.contactSearch.value = "";
  els.conversationTypeInput.value = "direct";
  els.groupTitleInput.value = "";
  els.newChatModal.hidden = false;
  renderContactPicker();
  setTimeout(() => els.contactSearch.focus(), 0);
}

function openFriends() {
  els.friendsModal.hidden = false;
  renderFriends();
  setTimeout(() => els.friendSearchInput.focus(), 0);
}

function openSettings() {
  populateSettingsForm();
  els.settingsStatus.textContent = "";
  els.settingsModal.hidden = false;
}

function closeModals() {
  document.querySelectorAll(".modal").forEach((modal) => {
    modal.hidden = true;
  });
  state.activeTool = "";
  state.activeToolTarget = "";
  els.toolStatus.textContent = "";
  els.toolFields.innerHTML = "";
  applySettings();
}

function openInfoDrawer() {
  if (!activeConversation()) {
    showToast("Select a conversation first.");
    return;
  }
  renderInfoPanel();
  document.body.classList.add("info-open");
  els.infoBackdrop.hidden = window.innerWidth > 1100;
}

function closeInfoDrawer() {
  document.body.classList.remove("info-open");
  els.infoBackdrop.hidden = true;
}

async function createConversationFromModal(event) {
  event.preventDefault();
  const members = [...state.contactSelection];
  if (!members.length) return;
  try {
    const title = els.groupTitleInput.value.trim();
    const requestedType = els.conversationTypeInput.value;
    const type = requestedType === "direct" && members.length === 1 && !title ? "direct" : requestedType === "channel" ? "channel" : "group";
    const data = await api("/api/conversations", {
      method: "POST",
      body: { type, title: title || (type === "channel" ? "New channel" : "New group"), members }
    });
    upsertConversation(data.conversation);
    state.messages[data.conversation.id] = data.messages || [];
    closeModals();
    setActiveConversation(data.conversation.id);
  } catch (error) {
    showToast(error.message);
  }
}

async function searchUsers(event) {
  event.preventDefault();
  const q = els.friendSearchInput.value.trim();
  if (!q) return;
  try {
    const data = await api(`/api/users/search?q=${encodeURIComponent(q)}`);
    els.userSearchResults.innerHTML = data.users.length ? data.users.map(searchUserRow).join("") : `<div class="empty-list">No users found.</div>`;
  } catch (error) {
    showToast(error.message);
  }
}

function searchUserRow(user) {
  const actions = {
    none: `<button data-friend-action="request" data-user-id="${user.id}">Add friend</button>`,
    incoming: `<button data-friend-action="accept-by-user" data-user-id="${user.id}">Accept</button>`,
    outgoing: `<span class="status-pill">Requested</span>`,
    friend: `<button data-friend-action="chat" data-user-id="${user.id}">Chat</button>`,
    blocked: `<button data-friend-action="unblock" data-user-id="${user.id}">Unblock</button>`,
    blocked_by: `<span class="status-pill">Unavailable</span>`
  }[user.relationship] || "";
  return `
    <div class="stack-row">
      ${avatarMarkup(user)}
      <span><strong>${escapeHtml(user.name)}</strong><small>@${escapeHtml(user.handle)} · ${escapeHtml(user.relationship)}</small></span>
      <span class="row-actions">${actions}</span>
    </div>
  `;
}

async function handleFriendAction(event) {
  const button = event.target.closest("[data-friend-action]");
  if (!button) return;
  const action = button.dataset.friendAction;
  const userId = button.dataset.userId;
  const requestId = button.dataset.requestId;
  try {
    if (action === "request") await api("/api/friends/requests", { method: "POST", body: { toId: userId } });
    if (["accept", "decline", "cancel"].includes(action)) await api(`/api/friends/requests/${requestId}`, { method: "PATCH", body: { action } });
    if (action === "accept-by-user") {
      const request = state.incomingRequests.find((item) => item.fromId === userId);
      if (request) await api(`/api/friends/requests/${request.id}`, { method: "PATCH", body: { action: "accept" } });
    }
    if (action === "unfriend") await api(`/api/friends/${userId}`, { method: "DELETE" });
    if (action === "block") await api("/api/blocks", { method: "POST", body: { userId } });
    if (action === "unblock") await api(`/api/blocks/${userId}`, { method: "DELETE" });
    if (action === "chat") {
      await startDirectChat(userId);
      closeModals();
      return;
    }
    const data = await api("/api/bootstrap");
    ingestBootstrap(data);
    renderAll();
    if (els.friendSearchInput.value.trim()) await searchUsers(new Event("submit"));
  } catch (error) {
    showToast(error.message);
  }
}

async function startDirectChat(userId) {
  const data = await api("/api/conversations", { method: "POST", body: { type: "direct", members: [userId] } });
  upsertConversation(data.conversation);
  state.messages[data.conversation.id] = data.messages || state.messages[data.conversation.id] || [];
  setActiveConversation(data.conversation.id);
}

function populateSettingsForm() {
  const current = settings();
  state.profilePhotoDraft = undefined;
  els.settingsPhotoInput.value = "";
  els.settingsNameInput.value = state.me.name;
  els.settingsHandleInput.value = state.me.handle;
  els.settingsAboutInput.value = state.me.about || "";
  els.settingsPasswordInput.value = "";
  els.settingsAccentInput.value = current.accent || "#119c77";
  els.settingsThemeInput.checked = current.theme === "dark";
  els.settingsCompactInput.checked = Boolean(current.compact);
  els.settingsNotificationsInput.checked = current.notifications !== false;
  els.settingsSoundInput.checked = current.sound !== false;
  els.settingsEnterInput.checked = current.enterToSend !== false;
  els.settingsOnlineInput.checked = current.onlineVisible !== false;
  els.settingsReadsInput.checked = current.readReceipts !== false;
  renderProfilePhotoPreview();
  renderFriends();
}

function renderProfilePhotoPreview() {
  if (!state.me || !els.settingsPhotoPreview) return;
  const photo = state.profilePhotoDraft !== undefined ? state.profilePhotoDraft : state.me.photo;
  paintAvatar(els.settingsPhotoPreview, {
    ...state.me,
    name: els.settingsNameInput.value || state.me.name,
    color: els.settingsAccentInput.value || state.me.color,
    photo
  });
  els.removePhotoButton.disabled = !photo;
}

async function handleProfilePhotoPick() {
  const file = els.settingsPhotoInput.files?.[0];
  els.settingsPhotoInput.value = "";
  if (!file) return;
  try {
    state.profilePhotoDraft = await fileToProfilePhoto(file);
    renderProfilePhotoPreview();
    els.settingsStatus.textContent = "Photo ready. Save settings to apply.";
  } catch (error) {
    els.settingsStatus.textContent = error.message;
    showToast(error.message);
  }
}

function removeProfilePhotoDraft() {
  state.profilePhotoDraft = null;
  els.settingsPhotoInput.value = "";
  renderProfilePhotoPreview();
  els.settingsStatus.textContent = "Photo removed. Save settings to apply.";
}

async function saveSettings(event) {
  event.preventDefault();
  els.settingsStatus.textContent = "Saving...";
  try {
    if (els.settingsNotificationsInput.checked && "Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
    const profileBody = {
      name: els.settingsNameInput.value,
      handle: els.settingsHandleInput.value,
      about: els.settingsAboutInput.value,
      color: els.settingsAccentInput.value
    };
    if (state.profilePhotoDraft !== undefined) profileBody.photo = state.profilePhotoDraft;
    if (els.settingsPasswordInput.value) profileBody.password = els.settingsPasswordInput.value;
    await api("/api/me", { method: "PATCH", body: profileBody });
    const data = await api("/api/settings", {
      method: "PATCH",
      body: {
        theme: els.settingsThemeInput.checked ? "dark" : "light",
        accent: els.settingsAccentInput.value,
        compact: els.settingsCompactInput.checked,
        notifications: els.settingsNotificationsInput.checked,
        sound: els.settingsSoundInput.checked,
        enterToSend: els.settingsEnterInput.checked,
        onlineVisible: els.settingsOnlineInput.checked,
        readReceipts: els.settingsReadsInput.checked
      }
    });
    ingestBootstrap(data);
    renderAll();
    populateSettingsForm();
    els.settingsStatus.textContent = "Saved.";
    showToast("Settings saved.");
  } catch (error) {
    applySettings();
    els.settingsStatus.textContent = error.message;
    showToast(error.message);
  }
}

function exportLocalData() {
  const payload = {
    exportedAt: new Date().toISOString(),
    user: state.me,
    friends: state.friends,
    conversations: state.conversations,
    messages: state.messages
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `genvil-export-${Date.now()}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function loadDraftForActive() {
  const conversation = activeConversation();
  if (!conversation) return;
  const draft = state.drafts.find((item) => item.conversationId === conversation.id);
  els.messageInput.value = draft?.text || "";
  state.replyTo = draft?.replyTo || null;
  resizeComposer();
  renderReplyBar();
}

function saveDraftDebounced() {
  clearTimeout(state.draftTimer);
  const conversation = activeConversation();
  if (!conversation) return;
  state.draftTimer = setTimeout(() => {
    api(`/api/drafts/${conversation.id}`, {
      method: "PUT",
      body: { text: els.messageInput.value, replyTo: state.replyTo }
    }).then((data) => {
      state.drafts = state.drafts.filter((draft) => draft.conversationId !== conversation.id);
      if (data.draft) state.drafts.push(data.draft);
      renderConversationList();
    }).catch(() => {});
  }, 350);
}

async function clearDraft(conversationId) {
  state.drafts = state.drafts.filter((draft) => draft.conversationId !== conversationId);
  try {
    await api(`/api/drafts/${conversationId}`, { method: "DELETE" });
  } catch {
    // Draft clearing is best effort after send.
  }
}

function openPollTool(isQuiz) {
  state.activeTool = isQuiz ? "quiz" : "poll";
  state.activeToolTarget = "";
  els.toolModalEyebrow.textContent = "Compose";
  els.toolModalTitle.textContent = isQuiz ? "Create quiz" : "Create poll";
  els.toolSubmitButton.textContent = isQuiz ? "Add quiz" : "Add poll";
  els.toolStatus.textContent = "";
  els.toolFields.innerHTML = `
    <label>Question<input id="toolQuestionInput" type="text" maxlength="180" placeholder="${isQuiz ? "What is the correct answer?" : "What do you want to ask?"}" required></label>
    <label>Options<textarea id="toolOptionsInput" rows="4" placeholder="One option per line" required>A\nB</textarea></label>
    ${isQuiz ? `<label>Correct answer number<input id="toolAnswerInput" type="number" min="1" max="10" value="1" required></label>` : ""}
  `;
  els.toolModal.hidden = false;
  setTimeout(() => document.querySelector("#toolQuestionInput")?.focus(), 0);
}

function openScheduleTool() {
  state.activeTool = "schedule";
  state.activeToolTarget = "";
  els.toolModalEyebrow.textContent = "Compose";
  els.toolModalTitle.textContent = "Schedule message";
  els.toolSubmitButton.textContent = "Set schedule";
  els.toolStatus.textContent = "";
  const min = new Date(Date.now() + 60000).toISOString().slice(0, 16);
  els.toolFields.innerHTML = `
    <label>Send at<input id="toolScheduleInput" type="datetime-local" min="${min}" value="${min}" required></label>
    <p class="helper-text">The backend stores this message and delivers it when it is due.</p>
  `;
  els.toolModal.hidden = false;
}

function openEditTool(message) {
  state.activeTool = "edit-message";
  state.activeToolTarget = message.id;
  els.toolModalEyebrow.textContent = "Message";
  els.toolModalTitle.textContent = "Edit message";
  els.toolSubmitButton.textContent = "Save edit";
  els.toolStatus.textContent = "";
  els.toolFields.innerHTML = `
    <label>Message<textarea id="toolEditInput" rows="5" maxlength="3000" required>${escapeHtml(message.text || "")}</textarea></label>
    <p class="helper-text">The edit updates the message for everyone in this conversation.</p>
  `;
  els.toolModal.hidden = false;
  setTimeout(() => document.querySelector("#toolEditInput")?.focus(), 0);
}

function openForwardTool(messageId) {
  const options = state.conversations.filter((conversation) => conversation.id !== state.activeConversationId);
  if (!options.length) {
    showToast("No other conversations to forward to.");
    return;
  }
  state.activeTool = "forward-message";
  state.activeToolTarget = messageId;
  els.toolModalEyebrow.textContent = "Message";
  els.toolModalTitle.textContent = "Forward message";
  els.toolSubmitButton.textContent = "Forward";
  els.toolStatus.textContent = "";
  els.toolFields.innerHTML = `
    <div class="choice-list" role="radiogroup" aria-label="Forward destination">
      ${options.map((conversation, index) => `
        <label class="choice-row">
          <input type="radio" name="forwardConversation" value="${escapeAttribute(conversation.id)}" ${index === 0 ? "checked" : ""}>
          ${conversationAvatarMarkup(conversation, "small")}
          <span><strong>${escapeHtml(conversationTitle(conversation))}</strong><small>${escapeHtml(conversation.type)}</small></span>
        </label>
      `).join("")}
    </div>
  `;
  els.toolModal.hidden = false;
}

function openDeleteTool(messageId) {
  state.activeTool = "delete-message";
  state.activeToolTarget = messageId;
  els.toolModalEyebrow.textContent = "Message";
  els.toolModalTitle.textContent = "Delete message";
  els.toolSubmitButton.textContent = "Delete for everyone";
  els.toolStatus.textContent = "";
  els.toolFields.innerHTML = `
    <p class="helper-text">This removes the message from the conversation for everyone. The backend records it as deleted so replies stay stable.</p>
  `;
  els.toolModal.hidden = false;
}

async function applyToolModal(event) {
  event.preventDefault();
  els.toolStatus.textContent = "";
  try {
    if (state.activeTool === "poll" || state.activeTool === "quiz") {
      const question = document.querySelector("#toolQuestionInput").value.trim();
      const options = document.querySelector("#toolOptionsInput").value.split("\n").map((option) => option.trim()).filter(Boolean).slice(0, 10);
      if (!question || options.length < 2) {
        els.toolStatus.textContent = "Add a question and at least two options.";
        return;
      }
      let quizIndex = null;
      if (state.activeTool === "quiz") {
        const answer = Number(document.querySelector("#toolAnswerInput").value);
        if (!Number.isInteger(answer) || answer < 1 || answer > options.length) {
          els.toolStatus.textContent = "Correct answer number must match an option.";
          return;
        }
        quizIndex = answer - 1;
      }
      state.pollDraft = { question, options, quizIndex };
      renderComposerMeta();
      closeModals();
      return;
    }
    if (state.activeTool === "schedule") {
      const value = document.querySelector("#toolScheduleInput").value;
      const when = value ? new Date(value) : null;
      if (!when || !Number.isFinite(when.getTime()) || when.getTime() <= Date.now() + 5000) {
        els.toolStatus.textContent = "Choose a future time.";
        return;
      }
      state.scheduledFor = when.toISOString();
      renderComposerMeta();
      closeModals();
      return;
    }
    if (state.activeTool === "edit-message") {
      const text = document.querySelector("#toolEditInput").value.trim();
      if (!text) {
        els.toolStatus.textContent = "Message text cannot be empty.";
        return;
      }
      els.toolStatus.textContent = "Saving...";
      sendSocket({ type: "message:edit", messageId: state.activeToolTarget, text }) ||
        await api(`/api/messages/${state.activeToolTarget}`, { method: "PATCH", body: { text } });
      closeModals();
      return;
    }
    if (state.activeTool === "forward-message") {
      const target = document.querySelector("input[name='forwardConversation']:checked")?.value;
      if (!target) {
        els.toolStatus.textContent = "Choose a conversation.";
        return;
      }
      els.toolStatus.textContent = "Forwarding...";
      const data = await api(`/api/messages/${state.activeToolTarget}/forward`, { method: "POST", body: { conversationId: target } });
      upsertConversation(data.conversation);
      upsertMessage(data.message);
      closeModals();
      renderAll();
      showToast("Forwarded.");
      return;
    }
    if (state.activeTool === "delete-message") {
      els.toolStatus.textContent = "Deleting...";
      sendSocket({ type: "message:delete", messageId: state.activeToolTarget }) ||
        await api(`/api/messages/${state.activeToolTarget}`, { method: "DELETE" });
      closeModals();
    }
  } catch (error) {
    els.toolStatus.textContent = error.message;
  }
}

async function toggleRecording(kind) {
  if (state.mediaRecorder) {
    state.mediaRecorder.stop();
    return;
  }
  if (!navigator.mediaDevices || !window.MediaRecorder) {
    showToast("Recording is not supported in this browser.");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia(kind === "video" ? { audio: true, video: true } : { audio: true });
    state.recordingChunks = [];
    const recorder = new MediaRecorder(stream);
    state.mediaRecorder = recorder;
    recorder.ondataavailable = (event) => {
      if (event.data.size) state.recordingChunks.push(event.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(state.recordingChunks, { type: recorder.mimeType || (kind === "video" ? "video/webm" : "audio/webm") });
      const file = new File([blob], `${kind}-${Date.now()}.webm`, { type: blob.type });
      await addFiles([file]);
      state.mediaRecorder = null;
      renderComposerMeta();
    };
    recorder.start();
    renderComposerMeta();
    showToast(`${kind === "video" ? "Video" : "Voice"} recording started. Press the button again to stop.`);
  } catch (error) {
    showToast(error.message || "Could not start recording.");
  }
}

function renderComposerMeta() {
  const chips = [];
  if (state.pollDraft) chips.push(`<span class="meta-chip">${state.pollDraft.quizIndex === null ? "Poll" : "Quiz"}: ${escapeHtml(state.pollDraft.question)} <button type="button" data-clear-composer="poll">x</button></span>`);
  if (state.spoiler) chips.push(`<span class="meta-chip">Spoiler enabled <button type="button" data-clear-composer="spoiler">x</button></span>`);
  if (state.scheduledFor) chips.push(`<span class="meta-chip">Scheduled ${escapeHtml(formatRelative(state.scheduledFor))} <button type="button" data-clear-composer="schedule">x</button></span>`);
  if (state.mediaRecorder) chips.push(`<span class="meta-chip">Recording...</span>`);
  els.composerMeta.classList.toggle("has-items", chips.length > 0);
  els.composerMeta.innerHTML = chips.join("");
  els.spoilerButton.classList.toggle("active", state.spoiler);
  els.pollButton.classList.toggle("active", Boolean(state.pollDraft && state.pollDraft.quizIndex === null));
  els.quizButton.classList.toggle("active", Boolean(state.pollDraft && state.pollDraft.quizIndex !== null));
  els.scheduleButton.classList.toggle("active", Boolean(state.scheduledFor));
  els.voiceButton.classList.toggle("active", Boolean(state.mediaRecorder));
  els.videoButton.classList.toggle("active", Boolean(state.mediaRecorder));
}

function connectSocket() {
  if (!state.token) return;
  if (state.ws) state.ws.close();
  clearTimeout(state.reconnectTimer);
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(`${scheme}://${location.host}/ws?token=${encodeURIComponent(state.token)}`);
  state.ws = socket;
  socket.addEventListener("message", (event) => {
    try {
      handleSocketEvent(JSON.parse(event.data));
    } catch {
      showToast("Unreadable realtime event.");
    }
  });
  socket.addEventListener("close", () => {
    if (!state.token) return;
    state.reconnectTimer = setTimeout(connectSocket, 1200);
  });
  socket.addEventListener("error", () => socket.close());
}

function handleSocketEvent(event) {
  if (event.type === "ready") {
    ingestBootstrap(event);
    renderAll();
    return;
  }
  if (event.type === "presence") {
    state.onlineIds = new Set(event.onlineIds || []);
    updateOnlineFlags();
    renderAll();
    return;
  }
  if (event.type === "user:update") {
    state.users.set(event.user.id, event.user);
    state.friends = state.friends.map((friend) => friend.id === event.user.id ? event.user : friend);
    renderAll();
    return;
  }
  if (event.type === "friends:update") {
    ingestFriendState(event);
    renderAll();
    return;
  }
  if (event.type === "conversation:upsert") {
    upsertConversation(event.conversation);
    if (event.messages) state.messages[event.conversation.id] = event.messages;
    renderAll();
    return;
  }
  if (event.type === "conversation:delete") {
    state.conversations = state.conversations.filter((conversation) => conversation.id !== event.conversationId);
    delete state.messages[event.conversationId];
    if (state.activeConversationId === event.conversationId) state.activeConversationId = "";
    renderAll();
    return;
  }
  if (event.type === "history:clear") {
    state.messages[event.conversationId] = [];
    renderAll();
    return;
  }
  if (event.type === "message:new") {
    upsertConversation(event.conversation);
    upsertMessage(event.message);
    notifyMessage(event.message);
    renderAll();
    if (event.message.conversationId === state.activeConversationId) markActiveConversationRead();
    return;
  }
  if (event.type === "message:scheduled") {
    upsertConversation(event.conversation);
    showToast("Message scheduled.");
    renderAll();
    return;
  }
  if (event.type === "message:update") {
    upsertConversation(event.conversation);
    upsertMessage(event.message);
    renderAll();
    return;
  }
  if (event.type === "read") {
    upsertConversation(event.conversation);
    const ids = new Set(event.messageIds || []);
    for (const message of state.messages[event.conversationId] || []) {
      if (!ids.has(message.id)) continue;
      message.reads = Array.isArray(message.reads) ? message.reads : [];
      if (!message.reads.includes(event.userId)) message.reads.push(event.userId);
    }
    renderAll();
    return;
  }
  if (event.type === "typing") {
    setRemoteTyping(event.conversationId, event.userId, event.isTyping);
    renderConversationList();
    if (event.conversationId === state.activeConversationId) renderChat();
  }
}

function sendSocket(payload) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
  state.ws.send(JSON.stringify(payload));
  return true;
}

async function sendCurrentMessage(event) {
  event.preventDefault();
  const conversation = activeConversation();
  const text = els.messageInput.value.trim();
  const attachments = state.pendingAttachments.map(({ localId, ...attachment }) => attachment);
  if (!conversation || (!text && !attachments.length && !state.pollDraft)) return;
  const payload = {
    type: "message:create",
    conversationId: conversation.id,
    text,
    attachments,
    replyTo: state.replyTo,
    poll: state.pollDraft,
    spoiler: state.spoiler,
    scheduledFor: state.scheduledFor
  };
  els.messageInput.value = "";
  state.pendingAttachments = [];
  state.replyTo = null;
  state.pollDraft = null;
  state.spoiler = false;
  state.scheduledFor = null;
  renderAttachmentTray();
  renderReplyBar();
  renderComposerMeta();
  resizeComposer();
  sendTyping(false);
  await clearDraft(conversation.id);
  if (!sendSocket(payload)) {
    try {
      const data = await api("/api/messages", { method: "POST", body: payload });
      upsertConversation(data.conversation);
      if (!data.scheduled) upsertMessage(data.message);
      else showToast("Message scheduled.");
      renderAll();
    } catch (error) {
      showToast(error.message);
    }
  }
}

function sendTyping(isTyping) {
  const conversation = activeConversation();
  if (!conversation) return;
  sendSocket({ type: "typing", conversationId: conversation.id, isTyping });
  clearTimeout(state.typingStopTimer);
  if (isTyping) state.typingStopTimer = setTimeout(() => sendTyping(false), 1300);
}

async function handleMessageAction(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "reveal-spoiler") {
    button.classList.add("revealed");
    return;
  }
  const messageId = button.dataset.messageId;
  const conversation = activeConversation();
  const message = (state.messages[conversation.id] || []).find((item) => item.id === messageId);
  if (!message) return;
  try {
    if (action === "react") {
      sendSocket({ type: "reaction:toggle", messageId, emoji: button.dataset.emoji }) ||
        await api(`/api/messages/${messageId}/reactions`, { method: "POST", body: { emoji: button.dataset.emoji } });
    }
    if (action === "reply") {
      state.replyTo = messageId;
      renderReplyBar();
      els.messageInput.focus();
    }
    if (action === "edit") {
      openEditTool(message);
    }
    if (action === "delete") {
      openDeleteTool(messageId);
    }
    if (action === "copy") {
      await navigator.clipboard.writeText(message.text || attachmentLabel(message));
      showToast("Copied.");
    }
    if (action === "forward") openForwardTool(messageId);
    if (action === "pin") {
      sendSocket({ type: "message:pin", messageId }) ||
        await api(`/api/messages/${messageId}/pin`, { method: "POST" });
    }
    if (action === "vote-poll") {
      sendSocket({ type: "poll:vote", messageId, optionIndex: Number(button.dataset.optionIndex) }) ||
        await api(`/api/messages/${messageId}/vote`, { method: "POST", body: { optionIndex: Number(button.dataset.optionIndex) } });
    }
  } catch (error) {
    showToast(error.message);
  }
}

async function handleInfoAction(event) {
  const friendButton = event.target.closest("[data-friend-action]");
  if (friendButton) {
    await handleFriendAction({ target: friendButton });
    return;
  }
  const button = event.target.closest("[data-info-action]");
  if (!button) return;
  const conversation = activeConversation();
  const action = button.dataset.infoAction;
  try {
    if (action === "close-info") {
      closeInfoDrawer();
      return;
    }
    if (action === "toggle-pin" || action === "toggle-mute" || action === "toggle-archive") {
      const body = {};
      if (action === "toggle-pin") body.pinned = !conversation.pinned;
      if (action === "toggle-mute") body.muted = !conversation.muted;
      if (action === "toggle-archive") body.archived = !conversation.archived;
      const data = await api(`/api/conversations/${conversation.id}/preferences`, { method: "PATCH", body });
      upsertConversation(data.conversation);
    }
    if (action === "clear-history" && confirm("Clear this conversation history?")) {
      await api(`/api/conversations/${conversation.id}/messages`, { method: "DELETE" });
      state.messages[conversation.id] = [];
    }
    if (action === "leave-chat" && confirm("Leave or close this chat?")) {
      await api(`/api/conversations/${conversation.id}/members/${state.me.id}`, { method: "DELETE" });
      state.conversations = state.conversations.filter((item) => item.id !== conversation.id);
      delete state.messages[conversation.id];
      state.activeConversationId = state.conversations[0]?.id || "";
    }
    if (action === "remove-member") {
      await api(`/api/conversations/${conversation.id}/members/${button.dataset.userId}`, { method: "DELETE" });
    }
    if (action === "save-group") {
      const data = await api(`/api/conversations/${conversation.id}`, {
        method: "PATCH",
        body: {
          title: document.querySelector("#infoGroupTitle").value,
          description: document.querySelector("#infoGroupDescription").value
        }
      });
      upsertConversation(data.conversation);
    }
    if (action === "add-members") {
      const userIds = [...document.querySelectorAll("[data-add-member-id]:checked")].map((item) => item.dataset.addMemberId);
      if (userIds.length) await api(`/api/conversations/${conversation.id}/members`, { method: "POST", body: { userIds } });
    }
    if (action === "invite-link") {
      const data = await api(`/api/conversations/${conversation.id}/invite`, { method: "POST" });
      await navigator.clipboard.writeText(`${location.origin}${data.url}`);
      showToast("Invite link copied.");
    }
    if (action === "jump-pin") {
      const node = document.querySelector(`[data-message-row-id="${button.dataset.messageId}"]`);
      if (node) node.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    const data = await api("/api/bootstrap");
    ingestBootstrap(data);
    renderAll();
  } catch (error) {
    showToast(error.message);
  }
}

async function handleAttachmentPick() {
  const files = [...els.fileInput.files];
  els.fileInput.value = "";
  await addFiles(files);
}

async function addFiles(files) {
  files = files.slice(0, 4 - state.pendingAttachments.length);
  for (const file of files) {
    if (file.size > 1_400_000) {
      showToast(`${file.name} is over the 1.4 MB local attachment limit.`);
      continue;
    }
    if (!isAllowedAttachmentFile(file)) {
      showToast(`${file.name} uses an unsupported file type.`);
      continue;
    }
    state.pendingAttachments.push(await fileToAttachment(file));
  }
  renderAttachmentTray();
}

function normalizedMimeType(type) {
  return String(type || "application/octet-stream").split(";")[0].trim().toLowerCase() || "application/octet-stream";
}

function isAllowedAttachmentFile(file) {
  return ALLOWED_ATTACHMENT_TYPES.has(normalizedMimeType(file.type));
}

function fileToAttachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const type = normalizedMimeType(file.type);
      resolve({
        localId: `${Date.now()}_${Math.random().toString(16).slice(2)}`,
        name: file.name,
        type,
        size: file.size,
        dataUrl: normalizeAttachmentDataUrl(reader.result, type)
      });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function normalizeAttachmentDataUrl(value, type) {
  const dataUrl = String(value || "");
  if (dataUrl.startsWith("data:;base64,")) return `data:${type};base64,${dataUrl.slice("data:;base64,".length)}`;
  return dataUrl;
}

async function fileToProfilePhoto(file) {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  if (file.size > 6_000_000) throw new Error("Profile photo must be under 6 MB before resizing.");
  const dataUrl = await readFileAsDataUrl(file);
  const image = await loadImage(dataUrl);
  const size = 320;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  const sourceSize = Math.min(image.naturalWidth || image.width, image.naturalHeight || image.height);
  const sourceX = ((image.naturalWidth || image.width) - sourceSize) / 2;
  const sourceY = ((image.naturalHeight || image.height) - sourceSize) / 2;
  context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, size, size);
  const resized = canvas.toDataURL("image/jpeg", 0.86);
  if (resized.length > 900_000) throw new Error("Profile photo is too large after resizing.");
  return resized;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read that image."));
    image.src = src;
  });
}

function renderAttachmentTray() {
  els.attachmentTray.classList.toggle("has-items", state.pendingAttachments.length > 0);
  els.attachmentTray.innerHTML = state.pendingAttachments.map((attachment) => {
    const preview = attachment.type.startsWith("image/")
      ? `<img class="pending-thumb" src="${escapeAttribute(attachment.dataUrl)}" alt="">`
      : `<span class="pending-file">${escapeHtml(fileExtension(attachment.name))}</span>`;
    return `
      <div class="pending-attachment">
        ${preview}
        <span><strong>${escapeHtml(attachment.name)}</strong><small>${escapeHtml(formatBytes(attachment.size))}</small></span>
        <button class="remove-attachment" type="button" data-remove-attachment="${escapeAttribute(attachment.localId)}" aria-label="Remove attachment">x</button>
      </div>
    `;
  }).join("");
}

function markActiveConversationRead() {
  const conversation = activeConversation();
  if (!conversation) return;
  const unread = sortedMessages(conversation.id)
    .filter((message) => message.senderId !== state.me.id && !message.deletedAt && !(message.reads || []).includes(state.me.id))
    .map((message) => message.id);
  if (!unread.length) return;
  for (const message of sortedMessages(conversation.id)) {
    if (unread.includes(message.id)) {
      message.reads = Array.isArray(message.reads) ? message.reads : [];
      message.reads.push(state.me.id);
    }
  }
  conversation.unreadCount = 0;
  renderConversationList();
  if (settings().readReceipts) sendSocket({ type: "read", conversationId: conversation.id, messageIds: unread });
}

function setRemoteTyping(conversationId, userId, isTyping) {
  if (!state.typing.has(conversationId)) state.typing.set(conversationId, new Set());
  const users = state.typing.get(conversationId);
  if (isTyping) {
    users.add(userId);
    clearTimeout(users[`${userId}Timer`]);
    users[`${userId}Timer`] = setTimeout(() => {
      users.delete(userId);
      renderConversationList();
      if (conversationId === state.activeConversationId) renderChat();
    }, 3200);
  } else {
    users.delete(userId);
  }
}

function setActiveConversation(conversationId) {
  state.activeConversationId = conversationId;
  state.replyTo = null;
  state.pollDraft = null;
  state.spoiler = false;
  state.scheduledFor = null;
  document.body.classList.add("chat-open");
  renderAll();
  loadDraftForActive();
  renderComposerMeta();
  setTimeout(() => els.messageInput.focus(), 0);
}

function activeConversation() {
  return state.conversations.find((conversation) => conversation.id === state.activeConversationId) || null;
}

function upsertConversation(conversation) {
  if (!conversation) return;
  const index = state.conversations.findIndex((item) => item.id === conversation.id);
  if (index >= 0) state.conversations[index] = conversation;
  else state.conversations.unshift(conversation);
  if (!state.activeConversationId) state.activeConversationId = conversation.id;
}

function upsertMessage(message) {
  if (!message) return;
  if (!state.messages[message.conversationId]) state.messages[message.conversationId] = [];
  const messages = state.messages[message.conversationId];
  const index = messages.findIndex((item) => item.id === message.id);
  if (index >= 0) messages[index] = message;
  else messages.push(message);
  messages.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (message.sender) state.users.set(message.sender.id, message.sender);
}

function sortedMessages(conversationId) {
  return [...(state.messages[conversationId] || [])].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

function getMembers(conversation) {
  const ids = conversation.memberIds || (conversation.members || []).map((member) => member.id || member);
  return ids.map((id) => state.users.get(id) || (conversation.members || []).find((member) => member.id === id)).filter(Boolean);
}

function conversationTitle(conversation) {
  if (conversation.type === "direct") {
    const other = getMembers(conversation).find((user) => user.id !== state.me.id);
    return other ? other.name : conversation.title;
  }
  return conversation.title;
}

function avatarText(conversation) {
  if (conversation.type === "direct") {
    const other = getMembers(conversation).find((user) => user.id !== state.me.id);
    return other ? other.avatar || initials(other.name) : initials(conversation.title);
  }
  return initials(conversation.title);
}

function avatarContent(user) {
  if (user?.photo) return `<img src="${escapeAttribute(user.photo)}" alt="">`;
  return escapeHtml(user?.avatar || initials(user?.name || "G"));
}

function avatarMarkup(user, extraClass = "") {
  const classes = ["avatar", extraClass, user?.online ? "online" : ""].filter(Boolean).join(" ");
  return `<span class="${classes}" style="background:${escapeAttribute(user?.color || "#14201f")}">${avatarContent(user)}</span>`;
}

function conversationAvatarContent(conversation) {
  if (conversation.type === "direct") {
    const other = getMembers(conversation).find((user) => user.id !== state.me.id);
    if (other) return avatarContent(other);
  }
  return escapeHtml(avatarText(conversation));
}

function conversationAvatarMarkup(conversation, extraClass = "") {
  const classes = ["avatar", extraClass, conversationOnline(conversation) ? "online" : ""].filter(Boolean).join(" ");
  return `<span class="${classes}" style="background:${escapeAttribute(conversationColor(conversation))}">${conversationAvatarContent(conversation)}</span>`;
}

function conversationColor(conversation) {
  if (conversation.type === "direct") {
    const other = getMembers(conversation).find((user) => user.id !== state.me.id);
    return other ? other.color : conversation.color;
  }
  return conversation.color || "#14201f";
}

function conversationOnline(conversation) {
  if (conversation.type === "direct") {
    const other = getMembers(conversation).find((user) => user.id !== state.me.id);
    return Boolean(other?.online);
  }
  return getMembers(conversation).some((user) => user.id !== state.me.id && user.online);
}

function chatSubtitle(conversation) {
  const typing = typingLabel(conversation.id, false);
  if (typing) return typing;
  if (conversation.type === "direct") {
    const other = getMembers(conversation).find((user) => user.id !== state.me.id);
    if (!other) return "Direct chat";
    return other.online ? "Online" : `Last seen ${formatRelative(other.lastSeen)}`;
  }
  if (conversation.type === "channel") {
    return `${getMembers(conversation).length} subscribers · ${conversation.admins.includes(state.me.id) ? "you can post" : "read only"}`;
  }
  if (conversation.type === "saved") return "Personal cloud notes";
  const members = getMembers(conversation);
  const onlineCount = members.filter((user) => user.online).length;
  return `${members.length} members · ${onlineCount} online`;
}

function typingLabel(conversationId, short) {
  const ids = [...(state.typing.get(conversationId) || [])].filter((id) => id !== state.me?.id);
  if (!ids.length) return "";
  const names = ids.map((id) => state.users.get(id)).filter(Boolean).map((user) => user.name.split(" ")[0]);
  if (!names.length) return "";
  if (short || names.length === 1) return `${names[0]} is typing...`;
  return `${names.slice(0, 2).join(", ")} are typing...`;
}

function messagePreview(message, conversation) {
  if (message.deletedAt) return "Message deleted";
  const prefix = conversation.type !== "direct" && message.senderId !== state.me.id && message.sender
    ? `${message.sender.name.split(" ")[0]}: `
    : message.senderId === state.me.id ? "You: " : "";
  if (message.text) return `${prefix}${message.text}`;
  return `${prefix}${attachmentLabel(message)}`;
}

function readState(message, conversation) {
  const otherIds = (conversation.memberIds || []).filter((id) => id !== state.me.id);
  if (!otherIds.length) return "Sent";
  const readBy = (message.reads || []).filter((id) => id !== state.me.id && otherIds.includes(id));
  if (readBy.length >= otherIds.length) return "Seen";
  if (readBy.length) return `${readBy.length} read`;
  return "Sent";
}

function paintAvatar(element, user) {
  element.innerHTML = avatarContent(user);
  element.style.background = user.color || "#14201f";
  element.classList.toggle("online", Boolean(user.online));
}

function paintAvatarForConversation(element, conversation) {
  element.innerHTML = conversationAvatarContent(conversation);
  element.style.background = conversationColor(conversation);
  element.classList.toggle("online", conversationOnline(conversation));
}

function resizeComposer() {
  els.messageInput.style.height = "auto";
  els.messageInput.style.height = `${Math.min(160, els.messageInput.scrollHeight)}px`;
}

function scrollMessagesToBottom() {
  requestAnimationFrame(() => {
    els.messageList.scrollTop = els.messageList.scrollHeight;
  });
}

function notifyMessage(message) {
  if (message.senderId === state.me.id || message.conversationId === state.activeConversationId) return;
  const conversation = state.conversations.find((item) => item.id === message.conversationId);
  if (conversation?.muted) return;
  const title = conversation ? conversationTitle(conversation) : "Genvil";
  showToast(`${title}: ${truncate(message.text || attachmentLabel(message), 80)}`);
  if (settings().sound) playNotificationSound();
  if (settings().notifications && "Notification" in window && Notification.permission === "granted") {
    new Notification(title, { body: truncate(message.text || attachmentLabel(message), 120) });
  }
}

function playNotificationSound() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 720;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    // Sound is optional and browser-policy dependent.
  }
}

function fallbackUser(id) {
  return { id, name: "Unknown", handle: "unknown", avatar: "?", color: "#687672", online: false };
}

function initials(name) {
  return (String(name || "G").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("") || "G").toUpperCase();
}

function attachmentLabel(message) {
  const attachment = (message.attachments || [])[0];
  if (!attachment) return "Message";
  return `${(attachment.type || "").startsWith("image/") ? "Photo" : "File"}: ${attachment.name}`;
}

function formatTime(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function formatRelative(value) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return formatTime(value);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

function dayLabel(value) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(date);
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function fileExtension(name) {
  const match = String(name || "").match(/\.([a-z0-9]{1,5})$/i);
  return match ? match[1].toUpperCase() : "FILE";
}

function formatMessageText(text) {
  return String(text ?? "")
    .split("\n")
    .map(linkifyTextLine)
    .join("<br>");
}

function linkifyTextLine(line) {
  const pattern = /https?:\/\/[^\s<>"']+/g;
  let result = "";
  let lastIndex = 0;
  for (const match of line.matchAll(pattern)) {
    const rawUrl = match[0];
    const index = match.index || 0;
    result += escapeHtml(line.slice(lastIndex, index));
    const href = safeHttpUrl(rawUrl);
    result += href
      ? `<a href="${escapeAttribute(href)}" target="_blank" rel="noreferrer">${escapeHtml(rawUrl)}</a>`
      : escapeHtml(rawUrl);
    lastIndex = index + rawUrl.length;
  }
  result += escapeHtml(line.slice(lastIndex));
  return result;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

function truncate(value, max) {
  const text = String(value || "").replace(/\s+/g, " ");
  return text.length > max ? `${text.slice(0, max - 1)}...` : text;
}

function shadeColor(color, percent) {
  const hex = String(color || "#119c77").replace("#", "");
  const num = parseInt(hex, 16);
  const amt = Math.round(2.55 * percent);
  const r = Math.max(0, Math.min(255, (num >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00ff) + amt));
  const b = Math.max(0, Math.min(255, (num & 0x0000ff) + amt));
  return `#${(0x1000000 + r * 0x10000 + g * 0x100 + b).toString(16).slice(1)}`;
}

function hexToRgba(color, alpha) {
  const hex = String(color || "#119c77").replace("#", "");
  const num = parseInt(hex, 16);
  if (!Number.isFinite(num)) return `rgba(17, 156, 119, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function showToast(message) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add("show");
  state.toastTimer = setTimeout(() => els.toast.classList.remove("show"), 2600);
}
