/* Kimi发现页 — 完整功能 SPA
 *
 * 路由（hash）：
 *   #/feed              推荐信息流
 *   #/mine              关注流
 *   #/search            搜索（动态/用户/话题 + 热搜榜）
 *   #/notify            通知
 *   #/me                我的主页
 *   #/block             本地屏蔽名单
 *   #/moment/:id        动态详情（网页预览 + 评论 + 相似推荐）
 *   #/user/:id          他人主页（动态 + 关注/取关/拉黑）
 *   #/follows/:id       关注列表
 *   #/hashtag/:id       话题页
 *
 * 接口覆盖 moment.v1 全量：Feed / Moment / Comment / User / Search /
 *   Hashtag / Notification / Favorite / Follow / Mute / Complaint / Config
 *
 * 本次改动：
 *   · 全站图标 → Softicons 图标字体
 *   · 新增浅色 / 深色主题切换（localStorage + 跟随系统）
 */

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

// ══════════════════════════════════════════
//  官方枚举常量
//  来源：Kimi Android 逆向文档 附录 B（158 enums）+ 各接口请求体定义
// ══════════════════════════════════════════
const E = {
  // FeedService/ListFeeds · category
  FEED_RECOMMEND: "FEED_CATEGORY_RECOMMEND",
  FEED_FOLLOW: "FEED_CATEGORY_FOLLOW",
  FEED_HASHTAG: "FEED_CATEGORY_HASHTAG",
  FEED_USER_PUBLISH: "FEED_CATEGORY_USER_PUBLISH",
  FEED_USER_LIKES: "FEED_CATEGORY_USER_LIKES",
  FEED_USER_FAVORITE: "FEED_CATEGORY_USER_FAVORITE",

  // FeedService/GetFeed · feedType
  FEED_TYPE_MOMENT: "FEED_TYPE_MOMENT",

  // MomentService/VoteMoment · voteAction
  VOTE_LIKE: "MOMENT_VOTE_ACTION_LIKE",
  VOTE_CANCEL_LIKE: "MOMENT_VOTE_ACTION_CANCEL_LIKE",
  VOTE_DISLIKE: "MOMENT_VOTE_ACTION_DISLIKE",
  VOTE_CANCEL_DISLIKE: "MOMENT_VOTE_ACTION_CANCEL_DISLIKE",

  // CommentService/VoteComment · voteAction
  CMT_LIKE: "COMMENT_VOTE_ACTION_LIKE",
  CMT_CANCEL_LIKE: "COMMENT_VOTE_ACTION_CANCEL_LIKE",
  CMT_DISLIKE: "COMMENT_VOTE_ACTION_DISLIKE",
  CMT_CANCEL_DISLIKE: "COMMENT_VOTE_ACTION_CANCEL_DISLIKE",

  // MuteService · objectType
  MUTE_MOMENT: "MUTE_OBJECT_TYPE_MOMENT",
  MUTE_BOT_COMMENT: "MUTE_OBJECT_TYPE_BOT_COMMENT",
  MUTE_AIGC: "MUTE_OBJECT_TYPE_AIGC_MOMENT_CONTENT",

  // FollowService/ModifyBlock · action
  BLOCK: "BLOCK_ACTION_BLOCK",
  UNBLOCK: "BLOCK_ACTION_UNBLOCK",
  // ModifyBlockResponse · blockStatus
  BLOCKED: "BLOCK_STATUS_BLOCKED",
  NOT_BLOCKED: "BLOCK_STATUS_NOT_BLOCKED",

  // FollowService/ModifyFollow · action
  FOLLOW: "FOLLOW_ACTION_FOLLOW",
  UNFOLLOW: "FOLLOW_ACTION_UNFOLLOW",
  // UserRelationStatus · followStatus
  FS_MUTUAL: "FOLLOW_STATUS_MUTUAL_FOLLOWING",
  FS_FOLLOWING: "FOLLOW_STATUS_FOLLOWING",
  FS_FOLLOWED: "FOLLOW_STATUS_FOLLOWED",
  FS_NONE: "FOLLOW_STATUS_NOT_FOLLOWING",

  // FollowService/ListFollows · followType
  FOLLOWINGS: "FOLLOW_TYPE_FOLLOWINGS",
  FOLLOWERS: "FOLLOW_TYPE_FOLLOWERS",

  // ComplaintService · objectType
  COMPLAIN_MOMENT: "COMPLAINT_OBJECT_TYPE_MOMENT",
  COMPLAIN_COMMENT: "COMPLAINT_OBJECT_TYPE_COMMENT",
  COMPLAIN_USER: "COMPLAINT_OBJECT_TYPE_USER",

  // UserService/GetMe · view
  VIEW_FULL: "USER_PROFILE_VIEW_FULL",

  // MomentService/CreateMoment · visibility
  VIS_PUBLIC: "MOMENT_VISIBILITY_PUBLIC",
  VIS_SELF: "MOMENT_VISIBILITY_SELF",
};

// ══════════════════════════════════════════
//  实测确认：各接口返回数组字段名
// ══════════════════════════════════════════
const LIST_KEYS = {
  "moment.v1.FeedService/ListFeeds": "feeds",
  "moment.v1.CommentService/ListComments": "comments",
  "moment.v1.CommentService/ListSubComments": "subComments",
  "moment.v1.MomentService/ListSimilarMoments": "items",
  "moment.v1.FollowService/ListFollows": "userInfos",
  "moment.v1.SearchService/SearchMoments": "moments",
  "moment.v1.SearchService/SearchUsers": "users",
  "moment.v1.SearchService/SearchHashtags": "hashtags",
  "moment.v1.SearchService/SuggestSearchQuery": "suggestedQueries",
  "moment.v1.SearchService/ListHotHashtagsInSearch": "hashtags",
  "moment.v1.HashtagService/ListHashtags": "allHashtags",
  "moment.v1.NotificationService/ListNotification": "notifications",
  "kimi.gateway.device.v1.DeviceService/ListDevices": "devices",
  "kimi.gateway.membership.v2.MembershipService/GetSubscription": "balances",
};

// 取数组：按实测字段名，同时保留若干历史别名兜底
function pickList(d, method) {
  if (!d || typeof d !== "object") return [];
  const key = LIST_KEYS[method];
  if (key && Array.isArray(d[key])) return d[key];
  for (const k of ["items", "list", "data", "results"]) {
    if (Array.isArray(d[k])) return d[k];
  }
  return [];
}

// 剥掉搜索结果的外包层：item.moment / item.userInfo / item.hashtag
function unwrap(item) {
  if (!item || typeof item !== "object") return item;
  return item.moment || item.userInfo || item.hashtag || item;
}

// 分页游标：官方字段是 pageToken / nextPageToken
const PT = "pageToken";
const NPT = "nextPageToken";

// ══════════════════════════════════════════
//  全局状态
// ══════════════════════════════════════════
const S = {
  me: null,
  cache: {},        // momentId -> 动态对象
  userCache: {},    // userId -> 用户资料
  block: [],        // 本地屏蔽名单
  route: null,
  lists: {},
  cmtIndex: {},     // commentId -> {userId, name}
};

// 列表统一使用小红书式多排错开小卡片（不再提供切回单列大卡片的入口）
function feedRenderer() { return tileHtml; }

function listState(key) {
  if (!S.lists[key]) {
    S.lists[key] = { items: [], token: "", loaded: false, scroll: 0, loading: false, extra: null };
  }
  return S.lists[key];
}

// ══════════════════════════════════════════
//  滚动预取
//  --------------------------------------------
//  以前是「距底部 400px 才发请求」，网络往返的那段时间用户已经滚到底，
//  就会卡一下才接上。现在距底部还有约 1.5 屏就提前发，并且一页加载完
//  会自动复查：若仍处在预取区且还有游标，接着补下一页，直到内容足够长。
//  信息流/关注/通知/搜索/用户主页/关注列表/详情页相似动态共用这一套。
// ══════════════════════════════════════════
const PREFETCH_VIEWS = new Set(["feed", "mine", "notify", "search", "user", "follows"]);
const PREFETCH_MAX_RUNS = 4;   // 一次滚动链最多连补 4 页，防空页 / 短内容死循环
let prefetchRuns = 0;
let prefetchRaf = 0;

function prefetchAhead() {
  // 1.5 屏：足够覆盖一次网络往返，又不会一进页面就把整个列表拉完
  return Math.max(800, Math.round(window.innerHeight * 1.5));
}
function pageBottom() {
  return Math.max(document.body.offsetHeight,
    document.documentElement.scrollHeight || 0);
}
/** 加载完成后排一次复查（不用等用户再滚动） */
function schedulePrefetch() {
  if (prefetchRaf) return;
  prefetchRaf = requestAnimationFrame(() => {
    prefetchRaf = 0;
    maybePrefetch(true);
  });
}

function maybePrefetch(fromAuto) {
  const r = S.route;
  if (!r) return;
  const V = r.view;
  if (V === "moment") { simMaybeMore(r.id, fromAuto); return; }
  if (!PREFETCH_VIEWS.has(V)) return;

  let key = r.key;
  if (V === "search") key = searchKey(r.q || "");
  else if (V === "user") key = "uMoments_" + r.id;
  else if (V === "follows") key = followsKey(r.id);
  const st = S.lists[key];
  if (!st || st.loading || !st.token) return;
  // 上一次补页返回 0 条：别再自动空转，用户主动滚动仍可重试
  if (fromAuto && st.emptyAppend) return;

  const remain = pageBottom() - (window.innerHeight + window.scrollY);
  if (remain > prefetchAhead()) return;
  if (fromAuto && prefetchRuns >= PREFETCH_MAX_RUNS) return;
  if (fromAuto) prefetchRuns++;

  if (V === "notify") viewNotifyAppend();
  else if (V === "search") searchAppend(r.q || "");
  else if (V === "user") viewUserAppend(r.id);
  else if (V === "follows") viewFollowsMore(r.id);
  else viewFeedAppend(V);
}

// 从任意形态的用户对象里挖 userId
function myIdFrom(me) {
  if (!me || typeof me !== "object") return "";
  const cands = [
    me.userId,
    me.userBase && me.userBase.userId,
    me.id,
    me.globalId,
    me.userInfo && me.userInfo.userId,
    me.userInfo && me.userInfo.userBase && me.userInfo.userBase.userId,
    me.userInfo && me.userInfo.id,
    me.user && (me.user.id || me.user.userId || me.user.globalId),
  ];
  for (const v of cands) {
    if (typeof v === "string" && v) return v;
    if (typeof v === "number" && v) return String(v);
  }
  return "";
}

function myId() {
  return myIdFrom(S.me);
}

// ══════════════════════════════════════════
//  主题：浅色 / 深色
// ══════════════════════════════════════════
const THEME_KEY = "theme";

function currentTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

/** 标签页图标跟着站点主题走（浅/深各一份官方 ICO） */
function syncSiteIcon(dark) {
  const f = document.getElementById("siteIcon");
  if (f) f.href = f.getAttribute(dark ? "data-icon-dark" : "data-icon-light");
}

/** 应用主题：写 data-theme + localStorage + 按钮图标 + 标签页图标 */
function applyTheme(t) {
  const dark = t === "dark";
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  try { localStorage.setItem(THEME_KEY, dark ? "dark" : "light"); } catch (e) { /* 隐私模式 */ }
  syncSiteIcon(dark);

  const b = document.getElementById("btnTheme");
  if (b) {
    b.innerHTML = dark
      ? '<i class="si si-sun"></i>'
      : '<i class="si si-moon"></i>';
    b.title = dark ? "切换到浅色" : "切换到深色";
    b.setAttribute("aria-label", b.title);
  }
  // 同步移动端浏览器地址栏颜色（没有该 meta 就跳过）
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#0f1115" : "#ffffff");
}

/** 顶栏图标：192 PNG 挂了就退回当前主题的 ICO，还挂就隐藏（不留破图） */
function initBrandIcon() {
  const img = document.querySelector(".brand-ico");
  if (!img) return;
  img.addEventListener("error", function () {
    const f = document.getElementById("siteIcon");
    const url = f && f.getAttribute(
      currentTheme() === "dark" ? "data-icon-dark" : "data-icon-light");
    if (this.dataset.fallback || !url) { this.style.display = "none"; return; }
    this.dataset.fallback = "1";
    this.src = url;
  });
  // 外链可能在本脚本执行前就已经失败，主动补一次
  if (img.complete && img.naturalWidth === 0) img.dispatchEvent(new Event("error"));
}

/** 初始化主题：本地存储 > 系统偏好；未手动选过时跟随系统变化 */
function initTheme() {
  initBrandIcon();
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* 忽略 */ }

  let t = saved;
  if (t !== "light" && t !== "dark") {
    t = (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches)
      ? "dark" : "light";
  }
  applyTheme(t);

  const b = document.getElementById("btnTheme");
  if (b) b.onclick = () => applyTheme(currentTheme() === "dark" ? "light" : "dark");

  if (window.matchMedia) {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      let cur = null;
      try { cur = localStorage.getItem(THEME_KEY); } catch (e) { /* 忽略 */ }
      // 用户手动选过就不跟随系统
      if (cur !== "light" && cur !== "dark") applyTheme(mq.matches ? "dark" : "light");
    };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
}

// ══════════════════════════════════════════
//  网络
// ══════════════════════════════════════════
async function rpc(method, body = {}, filter = true) {
  const r = await fetch("/api/rpc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ method, body, filter }),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.msg || "请求失败");
  return j.data;
}

/** 读接口：默认过滤（把被屏蔽的人删掉） */
const read = (m, b) => rpc(m, b, true);
/** 写接口：不过滤响应 */
const write = (m, b) => rpc(m, b, false);

async function api(path, body) {
  const r = await fetch(path, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  return r.json();
}

// ══════════════════════════════════════════
//  工具
// ══════════════════════════════════════════
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove("on"), 2200);
}

function esc(s) {
  const d = document.createElement("div");
  d.textContent = String(s == null ? "" : s);
  return d.innerHTML;
}

function toMs(v) {
  if (!v && v !== 0) return 0;
  if (typeof v === "object") {
    if (typeof v.seconds === "number") v = v.seconds;
    else if (typeof v.nanos === "number") v = v.nanos / 1e6;
    else return 0;
  }
  if (typeof v === "boolean") return 0;
  if (typeof v === "number") return isFinite(v) ? (v > 1e12 ? v : v * 1000) : 0;
  if (typeof v !== "string") return 0;
  const s = v.trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) { const n = Number(s); return n > 1e12 ? n : n * 1000; }
  let d = Date.parse(s);
  if (isNaN(d)) d = Date.parse(s.replace(/\.(\d{3})\d+/, ".$1"));
  if (isNaN(d)) d = Date.parse(s.replace(" ", "T"));
  return isNaN(d) ? 0 : d;
}

function fmtTime(v) {
  const ms = toMs(v);
  if (!ms) return "";
  const d = (Date.now() - ms) / 1000;
  if (d < 60) return "刚刚";
  if (d < 3600) return Math.floor(d / 60) + " 分钟前";
  if (d < 86400) return Math.floor(d / 3600) + " 小时前";
  if (d < 2592000) return Math.floor(d / 86400) + " 天前";
  const t = new Date(ms), p = (n) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

function num(n) {
  n = Number(n) || 0;
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, "") + "万";
  return String(n);
}

// ── 图标小工具（Softicons） ──
const ICON = {
  like:  '<i class="si si-thumbs-up"></i>',
  cmt:   '<i class="si si-message-circle"></i>',
  star:  '<i class="si si-star"></i>',
  more:  '<i class="si si-more-horizontal"></i>',
  trash: '<i class="si si-trash"></i>',
  close: '<i class="si si-x"></i>',
  plus:  '<i class="si si-plus"></i>',
  caretR:'<i class="si si-chevron-right"></i>',
  caretD:'<i class="si si-chevron-down"></i>',
  prev:  '<i class="si si-chevron-left"></i>',
  next:  '<i class="si si-chevron-right"></i>',
  reload:'<i class="si si-rotate-cw"></i>',
  up:    '<i class="si si-chevron-up"></i>',
  down:  '<i class="si si-chevron-down"></i>',
  fire:  '<i class="si si-flame"></i>',
  spark: '<i class="si si-sparkles"></i>',
  ext:   '<i class="si si-external-link"></i>',
};

// ══════════════════════════════════════════
//  原始 JSON 折叠块（懒加载）
// ══════════════════════════════════════════
const RAW_STORE = Object.create(null);
let rawSeq = 0;

function rawBlock(obj, label) {
  if (obj === undefined || obj === null) return "";
  const id = "rw" + (++rawSeq);
  RAW_STORE[id] = obj;
  return `<span class="raw-toggle" data-raw="${id}">${ICON.caretR} ${esc(label || "原始 JSON")}</span>` +
         `<pre class="raw" data-raw-pre="${id}" style="display:none"></pre>`;
}

/** 抠出 markdown 里的 ```html 代码块 */
function splitMarkdownHtml(md) {
  if (!md || typeof md !== "string") return { plain: "", htmlBlocks: [] };
  const blocks = [];
  const re = /```(?:html|HTML)?\s*([\s\S]*?)```/g;
  let plain = md.replace(re, (w, code) => {
    const t = String(code || "").trim();
    if (/^\s*<!DOCTYPE|<html[\s>]|<body[\s>]|<div[\s>]|<canvas[\s>]|<script[\s>]/i.test(t)) {
      blocks.push(t); return "\n[网页预览见下方]\n";
    }
    return "\n```\n" + t + "\n```\n";
  });
  plain = plain.replace(/\n{3,}/g, "\n\n");
  return { plain, htmlBlocks: blocks };
}

function highlightMentions(text, mentions) {
  if (!text) return "";
  let t = esc(text);
  if (Array.isArray(mentions)) {
    for (const m of mentions) {
      const n = m && m.name;
      if (!n) continue;
      const en = esc(n);
      t = t.split("@" + en).join('<span class="mention">@' + en + "</span>");
    }
  }
  return t;
}

function avatarHtml(name, url, cls) {
  const ch = esc((name || "匿").charAt(0));
  if (!url) return `<div class="avatar ${cls || ""}">${ch}</div>`;
  return `<div class="avatar ${cls || ""}" data-fallback="${ch}">
    <img src="${esc(url)}" loading="lazy" referrerpolicy="no-referrer"
         onerror="this.parentNode.textContent=this.parentNode.dataset.fallback;
                  this.parentNode.classList.add('noimg')"></div>`;
}

function skel(n = 4) {
  let h = "";
  for (let i = 0; i < n; i++) {
    h += `<div class="sk"><i style="width:30%"></i><i style="width:100%"></i>
          <i style="width:80%"></i><i style="width:45%"></i></div>`;
  }
  return h;
}

// ══════════════════════════════════════════
//  封面 URL 提取
//  ⚠️ proto JSON 里没赋值的 message 常被序列化成 {}（truthy！），
//     `m.coverImage || htmlFile.coverImage` 会被这个空对象短路，
//     导致真正放在 chatShareCard.htmlFile.coverImage 的网页封面全丢。
//     所以必须逐个候选"取到 URL 才算数"，不能用 || 短路。
// ══════════════════════════════════════════
const IMG_THUMB_KEYS = ["thumbnailUrl", "url", "originUrl", "downloadUrl",
  "previewUrl", "mobileThumbnailUrl", "fullSizeUrl"];
const IMG_FULL_KEYS = ["originUrl", "url", "thumbnailUrl", "downloadUrl",
  "fullSizeUrl", "previewUrl", "mobileThumbnailUrl"];

function imageUrlOf(o, keys) {
  if (!o) return "";
  if (typeof o === "string") return /^(https?:\/\/|\/|data:)/i.test(o) ? o : "";
  if (typeof o !== "object") return "";
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function firstImageUrl(cands, keys) {
  for (const c of cands) {
    const u = imageUrlOf(c, keys);
    if (u) return u;
  }
  return "";
}

/** 一个 Moment 里所有可能放封面的对象（按可信度排序） */
function momentCoverObjs(m) {
  const ct = m.content || {};
  const card = m.chatShareCard || {};
  const hf = card.htmlFile || {};
  const list = [m.coverImage, hf.coverImage, card.coverImage,
    ct.coverImage, card.image, hf.image];
  const il = card.imageList && card.imageList.items;
  if (Array.isArray(il)) {
    il.forEach(it => { if (it) list.push(it.imageInfo || it.image || it); });
  }
  return list;
}

function imageSizeOf(o) {
  if (!o || typeof o !== "object") return { w: 0, h: 0 };
  const ex = o.extra || o.thumbnailExtra || {};
  return {
    w: Number(o.width || ex.width || 0) || 0,
    h: Number(o.height || ex.height || 0) || 0,
  };
}

// ══════════════════════════════════════════
//  动态结构归一化
//   ① 标准 Moment  { content:{...}, author:{userBase}, ... }
//   ② 扁平形态     { title, excerpt, author:{userId,...}, images:[...] }
// ══════════════════════════════════════════
function normalizeMoment(m) {
  if (!m || typeof m !== "object") return m;
  if (m.content) return m;   // 已经是标准形态

  const flat = m;
  let imgs = Array.isArray(flat.images) ? flat.images.slice() : [];
  if (flat.image && !imgs.some(x => x && x.fileId === flat.image.fileId)) {
    imgs.unshift(flat.image);
  }
  imgs = imgs.filter(x => x && typeof x === "object").map(im => ({
    fileId: im.fileId || "",
    originUrl: im.url || im.originUrl || "",
    thumbnailUrl: im.thumbnailUrl || im.url || "",
    extra: {
      width: Number(im.width || (im.extra && im.extra.width) || 0) || 0,
      height: Number(im.height || (im.extra && im.extra.height) || 0) || 0,
    },
  }));

  const au = flat.author || {};
  const base = au.userBase || au;

  return {
    id: flat.id || "",
    content: {
      title: flat.title || "",
      excerpt: flat.excerpt || "",
      text: flat.text || "",
      type: flat.type || (imgs.length ? "MOMENT_TYPE_IMAGE" : ""),
      media: { images: imgs },
      mentions: Array.isArray(flat.mentions) ? flat.mentions : [],
    },
    author: {
      userBase: {
        userId: base.userId || "",
        name: base.name || "",
        bio: base.bio || "",
        avatarImage: base.avatarImage || (base.avatarUrl ? { url: base.avatarUrl } : {}),
      },
    },
    stat: flat.stat || {},
    hashtags: Array.isArray(flat.hashtags) ? flat.hashtags : [],
    createTime: flat.createTime || "",
    publishTime: flat.publishTime || flat.createTime || "",
    interactionStatus: flat.interactionStatus || {},
    chatShareCard: flat.chatShareCard || {},
    commentPresets: flat.commentPresets || [],
    coverImage: flat.coverImage || "",
    via: flat.via || "",
    trackVia: flat.trackVia || "",
    __raw: flat,
  };
}

function parseMoment(raw) {
  const wrap = raw && typeof raw === "object" ? raw : {};
  const m = normalizeMoment(wrap.moment || wrap.momentCard || wrap);
  const content = m.content || {};
  const stat = m.stat || m.stats || {};
  const author = m.author || {};
  const base = author.userBase || author;
  const chatInfo = content.chatInfo || {};
  const card = m.chatShareCard || {};
  const htmlFile = card.htmlFile || {};

  const media = content.media || {};
  const images = (Array.isArray(media.images) ? media.images : [])
    .map(im => {
      if (!im || typeof im !== "object") return null;
      const ex = im.extra || {};
      return {
        fileId: im.fileId || "",
        thumb: im.thumbnailUrl || im.originUrl || im.downloadUrl || "",
        full: im.originUrl || im.thumbnailUrl || im.downloadUrl || "",
        w: ex.width || (im.thumbnailExtra && im.thumbnailExtra.width) || 0,
        h: ex.height || (im.thumbnailExtra && im.thumbnailExtra.height) || 0,
      };
    })
    .filter(x => x && (x.thumb || x.full));

  const mtype = content.type || "";
  const isChatPost = mtype === "MOMENT_TYPE_CHAT";
  const isImagePost = mtype === "MOMENT_TYPE_IMAGE" || (!mtype && images.length > 0);

  // 封面候选逐个试，跳过空 message；网页帖的封面通常在
  // chatShareCard.htmlFile.coverImage 或 imageList.items[].imageInfo
  const coverObjs = momentCoverObjs(m);
  const coverUrl = firstImageUrl(coverObjs, IMG_THUMB_KEYS);
  const coverFullUrl = firstImageUrl(coverObjs, IMG_FULL_KEYS);
  let coverW = 0, coverH = 0;
  for (const o of coverObjs) {
    if (!imageUrlOf(o, IMG_THUMB_KEYS)) continue;
    const sz = imageSizeOf(o);
    if (sz.w > 0 && sz.h > 0) { coverW = sz.w; coverH = sz.h; break; }
  }

  const htmlUrl = htmlFile.cdnUrl || "";
  let htmlCode = "";
  if (!htmlUrl && Array.isArray(chatInfo.segments)) {
    for (const s of chatInfo.segments) {
      const r = splitMarkdownHtml(s && s.text);
      if (r.htmlBlocks.length) { htmlCode = r.htmlBlocks[0]; break; }
    }
  }
  const inter = m.interactionStatus || {};
  return {
    id: m.id || wrap.feedId || "",
    title: content.title || "",
    excerpt: content.excerpt || "",
    segments: Array.isArray(chatInfo.segments) ? chatInfo.segments : [],
    authorId: base.userId || author.userId || "",
    authorName: base.name || author.name || "",
    authorBio: base.bio || "",
    avatar: (base.avatarImage && (base.avatarImage.url || base.avatarImage.thumbnailUrl)) || "",
    like: stat.likeNum ?? stat.likeCount ?? 0,
    comment: stat.commentNum ?? stat.commentCount ?? 0,
    collect: stat.collectNum ?? stat.collectCount ?? 0,
    time: m.publishTime || m.createTime || "",
    hashtags: Array.isArray(m.hashtags) ? m.hashtags : [],
    images,
    isImagePost,
    isChatPost,
    isWebPost: !!(htmlUrl || htmlCode) || (!isImagePost && !!coverUrl),
    cover: isImagePost ? "" : (
      (images.length && (images[0].thumb || images[0].full)) || coverUrl),
    coverFull: isImagePost ? "" : (
      (images.length && (images[0].full || images[0].thumb)) || coverFullUrl),
    coverW, coverH,
    coverColor: htmlFile.coverImageDominantColor || "",
    htmlUrl, htmlCode,
    notice: card.notice || "",
    noticeIcon: card.noticeIconUrl || "",
    remixPrompt: htmlFile.remixPrompt || "",
    commentPresets: Array.isArray(m.commentPresets) ? m.commentPresets : [],
    mentions: Array.isArray(content.mentions) ? content.mentions : [],
    liked: !!inter.isLiked,
    collected: !!inter.isCollected,
    muted: !!inter.isMuted,
    raw: m.__raw || m,
  };
}

function parseComment(raw) {
  const wrap = raw && typeof raw === "object" ? raw : {};
  const c = wrap.comment || wrap.commentCard || wrap;
  const author = c.author || {};
  const base = author.userBase || author;
  const content = c.content || {};
  const stat = c.stat || {};
  const inter = c.interactionStatus || {};
  return {
    id: c.id || c.commentId || "",
    momentId: c.momentId || "",
    authorId: base.userId || author.userId || "",
    authorName: base.name || author.name || "",
    avatar: (base.avatarImage && (base.avatarImage.url || base.avatarImage.thumbnailUrl)) || "",
    text: typeof content.text === "string" ? content.text : "",
    like: stat.likeNum ?? stat.likeCount ?? 0,
    subNum: c.subCommentNum ?? stat.replyNum ?? 0,
    time: c.createTime || "",
    isBot: c.type === "COMMENT_TYPE_BOT",
    ai: c.aiGenerated === true,
    liked: !!inter.isLiked,
    sub: Array.isArray(c.subComments) ? c.subComments : [],
    subToken: c.subCommentPageToken || "",
    subIsLast: !!c.subCommentIsLastPage,
    replyTo: cmtReplyTo(c),
    mine: !!myId() && (base.userId || author.userId) === myId(),
    raw: c,
  };
}

function parseUser(raw) {
  const wrap = raw && typeof raw === "object" ? raw : {};
  const info = wrap.userInfo || wrap.user || {};
  const base = wrap.userBase || info.userBase || info.base || wrap.base || {};
  const stat = wrap.userStat || info.userStat || wrap.stat || null;
  const s = stat || {};
  const rel = wrap.interactionStatus || wrap.relationStatus
    || info.interactionStatus || info.relationStatus || {};
  // 实测 NOT_FOLLOWING 字面含 FOLLOWING，只能整体比对枚举
  const fs = rel.followStatus || "";
  return {
    id: base.userId || "",
    name: base.name || "",
    bio: base.bio || "",
    avatar: (base.avatarImage && (base.avatarImage.url || base.avatarImage.thumbnailUrl)) || "",
    follower: s.followerNum ?? s.followerCount ?? 0,
    following: s.followingNum ?? s.followingCount ?? 0,
    momentCount: s.momentNum ?? s.momentCount ?? 0,
    liked: s.momentLikesNum ?? 0,
    hasStat: !!stat,
    followStatus: fs,
    isFollowing: fs === E.FS_FOLLOWING || fs === E.FS_MUTUAL || rel.isFollowing === true,
    isMutual: fs === E.FS_MUTUAL || rel.isMutualFollowing === true,
    isFollowedBy: fs === E.FS_FOLLOWED || fs === E.FS_MUTUAL || rel.isFollowedBy === true,
    isBlocked: rel.blockStatus === E.BLOCKED || rel.isBlocked === true,
    deleted: wrap.isDeleted === true,
    isMe: false,
    raw: wrap,
  };
}

function parseHashtag(raw) {
  const h = (raw && (raw.hashtag || raw)) || {};
  const icon = h.icon || {};
  return {
    id: String(h.id || ""),
    name: h.name || "",
    desc: h.description || h.desc || "",
    count: Number(h.momentNum ?? h.momentCount ?? h.count ?? 0) || 0,
    icon: icon.url || "",
    isAdmin: h.type === "HASHTAG_TYPE_ADMIN",
    raw: h,
  };
}

// 官方 Notification：{ id, notificationType, momentId, commentId,
//   happenedTime, readTime, fromUsers[] }
// ⚠️ fromUsers 是 userId 字符串数组，昵称从响应里的 users[] 查
// 通知响应里的 moments[] 是简化版 Moment，抽出「所在帖子」与封面。
// 封面可能来自 content.media.images[0]、coverImage，或网页帖 chatShareCard.htmlFile.coverImage
function notifMoment(mm) {
  if (!mm || typeof mm !== "object") return null;
  const ct = mm.content || {};
  const media = ct.media || {};
  const imgs = Array.isArray(media.images) ? media.images : [];
  const first = imgs.find(x => imageUrlOf(x, IMG_THUMB_KEYS)) || null;
  const card = mm.chatShareCard || {};
  const hf = card.htmlFile || {};
  const objs = momentCoverObjs(mm);
  const fromImg = first ? imageUrlOf(first, IMG_THUMB_KEYS) : "";
  const fromCover = firstImageUrl(objs, IMG_THUMB_KEYS);
  return {
    id: String(mm.id || ""),
    title: String(ct.title || mm.title || "").replace(/\s+/g, " ").trim(),
    excerpt: String(ct.excerpt || ct.text || "").replace(/\s+/g, " ").trim(),
    cover: fromImg || fromCover,
    coverFull: (first ? imageUrlOf(first, IMG_FULL_KEYS) : "")
      || firstImageUrl(objs, IMG_FULL_KEYS),
    isHtml: !!(hf.cdnUrl || imageUrlOf(hf.coverImage, IMG_THUMB_KEYS)
      || (card.imageList && card.imageList.items && card.imageList.items.length)),
  };
}

// 拆「你的评论」/「TA 的回复」。
// commentId 指向触发通知的那条评论；顺着 repliedComment.id / rootComment.id 找回
// 被回复的那条，再反向找「谁回复了它」。
// ⚠️ comments[] 是整批通知共用的，绝不能全局扫，必须只走本条通知的关联链。
function notifCommentPair(n, lut) {
  const cs = lut.comments || {};
  const trigger = cs[String(n.commentId || "")] || null;
  if (!trigger) return { mine: "", theirs: "", label: "" };

  const me = myId();
  const type = n.notificationType || n.type || "";
  const fromIds = new Set((Array.isArray(n.fromUsers) ? n.fromUsers : []).map(x =>
    typeof x === "string" ? x
      : (x && (x.userId || (x.userBase && x.userBase.userId))) || ""
  ).filter(Boolean));
  const isMine = (c) => !!(c && me && c.authorId && c.authorId === me);
  const byId = (id) => id ? cs[String(id)] : null;
  const related = [byId(trigger.repliedId), byId(trigger.rootId)]
    .filter(c => c && c.id !== trigger.id);
  // 反向找「谁回复了 trigger」：多个通知共用 comments[]，只认作者是本条触发者的
  const backlinks = Object.keys(cs).map(k => cs[k]).filter(c =>
    c && c.id !== trigger.id &&
    (c.repliedId === trigger.id || c.rootId === trigger.id) &&
    fromIds.has(c.authorId));
  const pool = related.concat(backlinks);

  let mine = "", theirs = "";
  if (type === "NOTIFICATION_TYPE_UP_COMMENT") {
    // 赞了你的评论：commentId 就是你的评论
    mine = trigger.text;
  } else if (type === "NOTIFICATION_TYPE_COMMENT_MOMENT") {
    // 评论了你的动态：commentId 是 TA 的评论
    theirs = trigger.text;
  } else if (isMine(trigger)) {
    // 少数服务端把 commentId 指成被回复的原评论
    mine = trigger.text;
    const ta = pool.find(c => !isMine(c));
    if (ta) theirs = ta.text;
  } else {
    theirs = trigger.text;
    const my = pool.find(c => isMine(c))
      || pool.find(c => c && c.id === trigger.repliedId) || null;
    if (my) mine = my.text;
  }
  // 简化 comment 缺作者字段时按类型兜底，绝不凭空造文本
  if (!mine && !theirs) {
    if (type === "NOTIFICATION_TYPE_UP_COMMENT") mine = trigger.text;
    else theirs = trigger.text;
  }
  return {
    mine,
    theirs,
    label: type === "NOTIFICATION_TYPE_COMMENT_MOMENT" ? "TA 评论" : "TA 回复",
  };
}

function parseNotification(raw, idx) {
  const n = (raw && (raw.notification || raw)) || {};
  const lut = idx || {};
  const usersById = lut.users || {};

  const ids = (Array.isArray(n.fromUsers) ? n.fromUsers : []).map(x =>
    typeof x === "string" ? x : (x && (x.userId || (x.userBase && x.userBase.userId))) || ""
  ).filter(Boolean);

  const firstId = ids[0] || "";
  const ub = usersById[String(firstId)] || null;
  const name = ub ? (ub.name || "") : "";
  const mm = notifMoment((lut.moments || {})[String(n.momentId)]);
  const pair = notifCommentPair(n, lut);

  return {
    id: n.id || "",
    type: n.notificationType || n.type || "",
    userId: firstId,
    userIds: ids,
    userName: name,
    userCount: ids.length,
    shortId: firstId ? firstId.slice(0, 8) : "",
    avatar: ub ? ((ub.avatarImage && (ub.avatarImage.url || ub.avatarImage.thumbnailUrl)) || "") : "",
    momentId: n.momentId || "",
    commentId: n.commentId || "",
    commentText: pair.theirs || pair.mine || "",
    myComment: pair.mine,
    theirComment: pair.theirs,
    theirLabel: pair.label,
    momentTitle: mm ? mm.title : "",
    momentExcerpt: mm ? mm.excerpt : "",
    momentCover: mm ? mm.cover : "",
    momentCoverFull: mm ? mm.coverFull : "",
    momentIsHtml: mm ? mm.isHtml : false,
    time: n.happenedTime || n.time || "",
    read: !!n.readTime,
    raw: n,
  };
}

function buildNotifIndex(d) {
  const users = Object.create(null);
  const list = Array.isArray(d && d.users) ? d.users : [];
  list.forEach(u => {
    if (!u) return;
    const base = u.userBase || u;
    const id = base.userId || u.userId || "";
    if (id) users[String(id)] = base;
  });

  // 保留完整评论对象（作者 + repliedComment / rootComment 关系），
  // 不能只存文本，否则「你的评论」和「TA 的回复」分不开
  const cmts = Object.create(null);
  (Array.isArray(d && d.comments) ? d.comments : []).forEach(c => {
    if (!c) return;
    const cc = c.comment || c;
    const id = String(cc.id || c.id || "");
    if (!id) return;
    const a = cc.author || {};
    const b = a.userBase || a;
    const rc = cc.repliedComment || {};
    const rt = cc.rootComment || {};
    cmts[id] = {
      id,
      text: (cc.content && cc.content.text) || cc.text || "",
      authorId: String(b.userId || a.userId || ""),
      authorName: String(b.name || a.name || ""),
      momentId: String(cc.momentId || ""),
      repliedId: String(rc.id || ""),
      rootId: String(rt.id || ""),
    };
  });

  const moms = Object.create(null);
  (Array.isArray(d && d.moments) ? d.moments : []).forEach(m => {
    if (!m) return;
    const mm = m.moment || m;
    const id = mm.id || m.id || "";
    if (id) moms[String(id)] = mm;
  });

  return { users, comments: cmts, moments: moms };
}

// 官方 NOTIFICATION_TYPE_* → 中文动作
function notifAction(type) {
  const map = {
    NOTIFICATION_TYPE_UP_MOMENT: "赞了你的动态",
    NOTIFICATION_TYPE_UP_COMMENT: "赞了你的评论",
    NOTIFICATION_TYPE_COMMENT_MOMENT: "评论了你的动态",
    NOTIFICATION_TYPE_REPLY_COMMENT: "回复了你的评论",
    NOTIFICATION_TYPE_FAVORITE: "收藏了你的动态",
    NOTIFICATION_TYPE_FOLLOW: "关注了你",
    NOTIFICATION_TYPE_MY_KIMI: "提到了你",
    NOTIFICATION_TYPE_ACTIVITY: "活动通知",
    NOTIFICATION_TYPE_OPERATIONAL: "运营通知",
    NOTIFICATION_TYPE_TASK: "任务通知",
    NOTIFICATION_TYPE_SKILL: "技能通知",
    NOTIFICATION_TYPE_CHAT_STATUS_CHANGED: "会话状态变化",
  };
  return map[type] || type || "有新动态";
}

function bodyOf(p) {
  if (p.excerpt) return highlightMentions(p.excerpt, p.mentions);
  if (p.segments && p.segments.length) {
    return esc(p.segments.map(s => splitMarkdownHtml(s && s.text).plain).join("\n\n").trim());
  }
  return "";
}

// ══════════════════════════════════════════
//  组件
// ══════════════════════════════════════════
function emptyHintHtml(p) {
  return `<div class="c-empty">
    这条动态没有可显示的正文或图片
    <span class="c-empty-why">（type=${esc(p.isChatPost ? "CHAT" : "未知")}，未返回网页数据）</span>
    <span class="c-empty-retry" data-reload="${esc(p.id)}">重新拉取</span>
  </div>`;
}

function cardHtml(p, showRaw) {
  const name = p.authorName || "匿名";
  const body = bodyOf(p);
  const long = body.length > 220;
  const isWeb = !!(p.htmlUrl || p.htmlCode);

  let tagHtml = "";
  if (p.hashtags.length) {
    tagHtml = '<div class="c-tags">' + p.hashtags.slice(0, 4)
      .map(t => `<span class="tag" data-tag="${esc(t.id || t.name || "")}">#${esc(t.name || t.hashtagName || t)}</span>`)
      .join("") + "</div>";
  }

  // 图组：1 张大图，2 张并排，3 张及以上九宫格
  let cover = "";
  if (p.isImagePost && p.images && p.images.length) {
    const imgs = p.images.slice(0, 9);
    const n = imgs.length;
    const cls = n === 1 ? "imgs one" : (n === 2 ? "imgs two" : "imgs grid");
    cover = `<div class="${cls}">` + imgs.map((im, i) =>
      `<div class="img-cell" data-img="${esc(im.full)}" data-idx="${i}">
         <img src="${esc(im.thumb || im.full)}" loading="lazy" alt=""
              referrerpolicy="no-referrer"
              onerror="this.parentNode.classList.add('broken')">
       </div>`).join("") + "</div>";
    if (p.images.length > 9) {
      cover += `<div class="img-more">共 ${p.images.length} 张</div>`;
    }
  } else if (p.cover) {
    const full = p.coverFull || p.cover;
    cover = `<div class="c-cover"
         data-img="${esc(full)}" title="点击查看完整封面">
         <img src="${esc(p.cover)}" loading="lazy" alt=""
              referrerpolicy="no-referrer"
              onerror="this.style.visibility='hidden'"></div>`;
  }

  const noBody = !body && !p.title && !cover && !(p.images && p.images.length);

  return `<div class="card" data-id="${esc(p.id)}" data-uid="${esc(p.authorId)}"
            data-name="${esc(name)}">
    <div class="c-head">
      ${avatarHtml(name, p.avatar)}
      <div class="c-name">
        <a class="u-link" href="#/user/${esc(p.authorId)}">${esc(name)}</a>
        ${isWeb || p.isChatPost ? '<span class="badge web">网页</span>' : ""}
        ${p.isImagePost ? '<span class="badge img">图片</span>' : ""}
      </div>
      <div class="c-time">${esc(fmtTime(p.time))}</div>
    </div>
    ${p.title ? `<div class="c-title">${esc(p.title)}</div>` : ""}
    ${body ? `<div class="c-text${long ? " clamp" : ""}">${body}</div>` : ""}
    ${long ? '<div class="c-more">展开全文</div>' : ""}
    ${tagHtml}${cover}
    ${noBody ? emptyHintHtml(p) : ""}
    <div class="c-foot">
      <span class="act${p.liked ? " on" : ""}" data-like="1">${ICON.like} ${esc(num(p.like))}</span>
      <span class="act" data-cmt="1">${ICON.cmt} ${esc(num(p.comment))}</span>
      <span class="act${p.collected ? " on" : ""}" data-fav="1">${ICON.star} ${esc(num(p.collect))}</span>
      <span class="act c-more-act" data-menu="1">${ICON.more}</span>
    </div>
    ${showRaw ? rawBlock(p.raw, "原始 JSON") : ""}
  </div>`;
}

// ══════════════════════════════════════════
//  瀑布流小卡片（图片在上 / 左下头像 / 右下标题+摘要）
// ══════════════════════════════════════════
function tilePlain(p) {
  let s = "";
  if (p && p.excerpt) s = p.excerpt;
  else if (p && p.segments && p.segments.length) {
    s = p.segments.map(x => splitMarkdownHtml(x && x.text).plain).join(" ").trim();
  }
  return String(s || "").replace(/\s+/g, " ").trim();
}

function tileCut(s, n) {
  s = String(s || "");
  return s.length > n ? s.slice(0, n) + "…" : s;
}

// 右下角：标题（有标题用标题，没有就截正文开头）+ 正文后续一小段
function tileText(p) {
  const plain = tilePlain(p);
  const t = String((p && p.title) || "").replace(/\s+/g, " ").trim();
  let title, rest;
  if (t) {
    title = tileCut(t, 30);
    rest = plain;
  } else {
    // 没有独立标题时，开头 18 字当标题，后面的继续当摘要，避免两段都空
    title = tileCut(plain, 18) || "无标题";
    rest = plain.slice(18).trim();
  }
  return { title, excerpt: tileCut(rest, 52), full: plain };
}

function tileCover(p, text) {
  const im = (p.images && p.images.length && p.images[0]) || null;
  const src = im ? (im.thumb || im.full) : (p.cover || "");
  const cnt = p.images ? p.images.length : 0;
  // 竖版封面；有原图尺寸时按真实比例（限幅），高度自然参差 → 错落
  let ar = 0.75;                                     // 3:4 竖屏
  if (im && im.w > 0 && im.h > 0) ar = Math.max(0.62, Math.min(1.45, im.w / im.h));
  else if (src && p.coverW > 0 && p.coverH > 0)
    ar = Math.max(0.62, Math.min(1.45, p.coverW / p.coverH));   // 网页封面尺寸
  else if (!src) ar = 0.92;                          // 纯文字封面稍矮
  const badge = cnt > 1 ? cnt + " 图"
    : (p.isImagePost ? "图片"
      : ((p.isWebPost || p.isChatPost) ? "网页" : "文字"));
  const inner = src
    ? `<img src="${esc(src)}" loading="lazy" alt="" referrerpolicy="no-referrer"
         onerror="this.style.visibility='hidden'">`
    : `<span class="t-cover-txt">${esc(tileCut(text.full || text.title, 24))}</span>`;
  // 文字封面本身就是内容，右上角标会压住大字，干脆不显示
  const badgeHtml = src ? `<span class="t-badge">${esc(badge)}</span>` : "";
  return `<div class="t-cover${src ? "" : " text"}" data-ar="${ar.toFixed(3)}"
      style="aspect-ratio:${ar.toFixed(3)}">
      ${inner}${badgeHtml}</div>`;
}

function tileHtml(p, showRaw) {
  const name = p.authorName || "匿名";
  const text = tileText(p);
  return `<div class="card tile" data-id="${esc(p.id)}" data-uid="${esc(p.authorId)}"
        data-name="${esc(name)}">
    ${tileCover(p, text)}
    <div class="t-info">
      <div class="t-left">
        ${avatarHtml(name, p.avatar, "sm")}
        <span class="t-uname">${esc(tileCut(name, 6))}</span>
      </div>
      <div class="t-right">
        <div class="t-title">${esc(text.title)}</div>
        ${text.excerpt ? `<div class="t-excerpt">${esc(text.excerpt)}</div>` : ""}
      </div>
    </div>
    ${showRaw ? `<div class="t-raw">${rawBlock(p.raw, "原始 JSON")}</div>` : ""}
  </div>`;
}

// ── 瀑布流：短列优先分配，追加/改宽度都不打乱已有顺序 ──
const WALL_COL_MIN = 210;
const WALL_GAP = 12;

function wallColCount(box) {
  const w = box.clientWidth || window.innerWidth || 900;
  return Math.max(2, Math.min(5, Math.floor((w + WALL_GAP) / (WALL_COL_MIN + WALL_GAP)) || 2));
}

function wallReset(box) {
  if (!box) return;
  box.classList.remove("tile-wall");
  if (box.id === "view") box.classList.remove("wall-view");
}

function wallNodes(html, start) {
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  const nodes = Array.from(tmp.querySelectorAll(".tile"));
  nodes.forEach((el, i) => { el.dataset.wallOrder = String(start + i); });
  return nodes;
}

function wallOrderMax(box) {
  let m = -1;
  box.querySelectorAll(".tile").forEach(el => { m = Math.max(m, +(el.dataset.wallOrder || 0)); });
  return m;
}

// mode: append（只加新卡） / replace（整页重排） / relayout（窗口变宽重排）
function wallPlace(box, newNodes, mode) {
  box.classList.add("tile-wall");
  if (box.id === "view") box.classList.add("wall-view");   // 信息流整页加宽
  const n = wallColCount(box);
  let cols = Array.from(box.children).filter(el => el.classList.contains("tile-col"));
  let nodes = newNodes;

  if (mode === "append" && cols.length === n) {
    // 沿用现有列，已有卡片不挪位置
  } else {
    const old = [];
    cols.forEach(c => Array.from(c.children).forEach(el => old.push(el)));
    nodes = old.concat(newNodes).sort((a, b) =>
      (+(a.dataset.wallOrder || 0)) - (+(b.dataset.wallOrder || 0)));
    box.innerHTML = "";
    cols = [];
    for (let i = 0; i < n; i++) {
      const c = document.createElement("div");
      c.className = "tile-col";
      box.appendChild(c);
      cols.push(c);
    }
  }

  const heights = cols.map(c => mode === "append" ? c.getBoundingClientRect().height : 0);
  const colW = (cols.length && cols[0].clientWidth) ? cols[0].clientWidth
    : (box.clientWidth || 900) / n;
  for (const el of nodes) {
    const cv = el.querySelector(".t-cover");
    const ar = Math.max(0.5, Math.min(2, cv ? (parseFloat(cv.dataset.ar) || 0.75) : 0.75));
    let k = 0;
    for (let i = 1; i < heights.length; i++) if (heights[i] < heights[k]) k = i;
    cols[k].appendChild(el);
    // 封面高 + 底部信息区 +（相似动态卡里的 JSON 折叠条）+ 间距
    heights[k] += colW / ar + 86 + (el.querySelector(".t-raw") ? 22 : 0) + WALL_GAP;
  }
}

function wallRender(box, html, append) {
  wallPlace(box, wallNodes(html, append ? wallOrderMax(box) + 1 : 0),
    append ? "append" : "replace");
}

function userRowHtml(u, extra) {
  const stat = u.hasStat ? `<div class="u-stat">
        <span>粉丝 <b>${esc(num(u.follower))}</b></span>
        <span>动态 <b>${esc(num(u.momentCount))}</b></span>
      </div>` : "";
  return `<div class="u-row${u.deleted ? " off" : ""}" data-uid="${esc(u.id)}" data-name="${esc(u.name)}">
    ${avatarHtml(u.name, u.avatar)}
    <div class="u-main">
      <a class="u-name" href="#/user/${esc(u.id)}">${esc(u.name || "未知用户")}</a>${relBadgeHtml(u)}
      ${u.bio ? `<div class="u-bio">${esc(u.bio)}</div>` : ""}
      ${stat}
    </div>
    <div class="u-ops">${extra || ""}</div>
  </div>`;
}

function hashtagRowHtml(h) {
  return `<div class="h-row" data-hid="${esc(h.id)}" data-hname="${esc(h.name)}">
    <div class="h-main">
      <div class="h-name">#${esc(h.name)}</div>
      ${h.desc ? `<div class="h-desc">${esc(h.desc)}</div>` : ""}
    </div>
    <div class="h-count">${esc(num(h.count))} 条</div>
  </div>`;
}

function notifBadge(type) {
  const map = {
    NOTIFICATION_TYPE_REPLY_COMMENT: "回复评论",
    NOTIFICATION_TYPE_UP_COMMENT: "赞了评论",
    NOTIFICATION_TYPE_COMMENT_MOMENT: "评论动态",
    NOTIFICATION_TYPE_UP_MOMENT: "赞了动态",
    NOTIFICATION_TYPE_FAVORITE: "收藏",
    NOTIFICATION_TYPE_FOLLOW: "关注",
    NOTIFICATION_TYPE_MY_KIMI: "提到了你",
  };
  return map[type] || "";
}

function notifHtml(n) {
  const who = n.userName || (n.shortId ? "用户 " + n.shortId : "未知");
  const act = notifAction(n.type);
  const badge = notifBadge(n.type);
  const more = n.userCount > 1 ? `<span class="n-more">等 ${n.userCount} 人</span>` : "";
  const mid = n.momentId || "";
  const badgeHtml = badge ? `<span class="n-badge">${esc(badge)}</span>` : "";
  const when = `<span class="n-when">${esc(fmtTime(n.time))}${n.read ? "" : " · 未读"}</span>`;

  // 「你的评论：」引用块；「TA 回复：」正文行
  const quote = n.myComment
    ? `<div class="n-quote"><span class="n-k">你的评论：</span>`
      + `<span class="n-q">${esc(tileCut(n.myComment, 120))}</span></div>`
    : "";
  const reply = n.theirComment
    ? `<div class="n-reply"><span class="n-k">${esc(n.theirLabel || "TA 回复")}：</span>`
      + `${esc(tileCut(n.theirComment, 160))}</div>`
    : "";
  // 老数据兜底：既没拆出你的评论也没拆出 TA 回复，但确实有评论文本
  const legacy = (!n.myComment && !n.theirComment && n.commentText)
    ? `<div class="n-txt">${esc(tileCut(n.commentText, 160))}</div>` : "";

  // 帖子标题/摘要：优先标题，其次正文摘要
  const momText = tileCut(n.momentTitle || n.momentExcerpt, 40);
  const hasCover = !!n.momentCover;
  // 没有封面时标题摘要交给右侧方块承载，左侧不再重复一行
  const mom = (mid && hasCover)
    ? `<div class="n-mom"><span class="n-mom-k">所在帖子</span>`
      + `${esc(momText || "动态 #" + mid)}</div>`
    : "";
  const metaBits = [];
  if (mid) metaBits.push(`动态 #${esc(mid)}`);
  if (n.commentId) metaBits.push(`评论 #${esc(n.commentId)}`);
  const meta = metaBits.length
    ? `<div class="n-meta">${metaBits.join('<span class="n-dot">·</span>')}</div>` : "";

  // 帖子封面（右侧）：有图显示图；没图显示标题/摘要文字（纯黑白底）；
  // 连标题摘要都没有时才退化成图标占位。网页帖标「网页」，图片帖标「图片」。
  const tag = n.momentIsHtml ? "网页" : (hasCover ? "图片" : "");
  const coverInner = hasCover
    ? `<img src="${esc(n.momentCover)}" loading="lazy" alt=""
          referrerpolicy="no-referrer"
          onerror="this.style.visibility='hidden'">`
    : (momText
      ? `<span class="n-cover-txt">${esc(momText)}</span>`
      : (mid ? `<span class="n-cover-txt">动态 #${esc(mid)}</span>`
             : `<i class="si si-file-text"></i>`));
  const cover = mid
    ? `<div class="n-cover${hasCover ? "" : " text"}">
         ${coverInner}
         ${tag ? `<span class="n-cover-tag">${esc(tag)}</span>` : ""}
       </div>`
    : "";

  return `<div class="n-row${n.read ? "" : " unread"}" data-nid="${esc(n.id)}"
            data-uid="${esc(n.userId)}" data-name="${esc(who)}"
            ${mid ? `data-mid="${esc(mid)}"` : ""}>
    ${avatarHtml(who, n.avatar, "sm")}
    <div class="n-main">
      <div class="n-top"><b>${esc(who)}</b>${more}${badgeHtml}${when}</div>
      <div class="n-act-line">${esc(act)}</div>
      ${quote}${reply}${legacy}
      ${mom}${meta}
    </div>
    ${cover}
    ${rawBlock(n.raw, "原始 JSON")}
  </div>`;
}

// ══════════════════════════════════════════
//  通用分页列表
// ══════════════════════════════════════════
async function loadPage(key, fetcher, renderer, opts = {}) {
  const st = listState(key);
  if (st.loading) return;
  st.loading = true;
  const append = !!opts.append;

  const box = () => (opts.container ? $(opts.container) : $("#view"));
  const active = () => {
    if (!box()) return false;
    if (opts.container) return true;
    return !!(S.route && S.route.key === key);
  };
  if (!append && active()) {
    wallReset(box());
    box().innerHTML = skel(opts.skel || 4);
  }

  // 非追加 = 全新加载，必须从头开始。
  // 之前不清游标，会带着上次滚动残留的 token 去请求，
  // 表现就是：第二次进个人主页看到的是"八百年前"的旧动态。
  if (!append) { st.token = ""; st.items = []; }

  try {
    const { items, token } = await fetcher(st.token, append);
    st.token = token || "";
    st.loaded = true;
    if (append) {
      st.emptyAppend = !items.length;   // 空页就不再自动连补，避免空转
      st.items = st.items.concat(items);
      if (active()) {
        if (renderer === tileHtml) {
          // 必须用箭头函数：Array.map 会把索引当第二个参数传给 tileHtml(p, showRaw)，
          // 直接写 .map(tileHtml) 会让第 2 张起每张都多出「原始 JSON」折叠块
          wallRender(box(), items.map(p => tileHtml(p)).join(""), true);
        } else {
          box().insertAdjacentHTML("beforeend", items.map(x => renderer(x)).join(""));
        }
        bindDynamic(); bindRawToggle();
      }
    } else {
      st.items = items;
      if (active()) renderItems(items, renderer, opts.empty, opts.container);
    }
  } catch (e) {
    st.loaded = true;
    if (append) {
      // 提前预取失败时绝不能把整页列表冲成一句错误：保留已有内容，
      // 游标还在，用户继续滚动会自动重试。
      st.emptyAppend = true;
      if (active()) toast("加载更多失败，继续滚动可重试");
    } else if (active()) {
      box().innerHTML = `<div class="err">加载失败：${esc(e.message)}</div>`;
    }
  } finally {
    st.loading = false;
    // 一页接上后立刻复查：仍在预取区就继续补，不用等用户再滚一下
    schedulePrefetch();
  }
}

function renderItems(items, renderer, emptyMsg, container) {
  const box = container ? $(container) : $("#view");
  if (!box) return;
  wallReset(box);
  if (!items.length) {
    box.innerHTML = `<div class="empty">${emptyMsg || "这里什么都没有"}</div>`;
    bindDynamic(); bindRawToggle();
    return;
  }
  if (renderer === tileHtml) {
    wallRender(box, items.map(p => tileHtml(p)).join(""), false);
  } else {
    box.innerHTML = items.map(x => renderer(x)).join("");
  }
  bindDynamic();
  bindRawToggle();
}

// ══════════════════════════════════════════
//  视图：信息流（推荐 / 关注）
// ══════════════════════════════════════════
async function viewFeed(kind) {
  const key = kind === "mine" ? "mine" : "feed";
  const category = kind === "mine" ? E.FEED_FOLLOW : E.FEED_RECOMMEND;

  let uid = "";
  if (kind === "mine") {
    try {
      const me = S.me || (S.me = await read("moment.v1.UserService/GetMe", { view: E.VIEW_FULL }));
      uid = myIdFrom(me);
    } catch (e) { /* 取不到就空着 */ }
  }

  const st = listState(key);
  if (st.loaded && st.items.length && S.route && S.route.key === key) {
    renderItems(st.items, feedRenderer(), kind === "mine" ? "关注的人还没发动态" : "没有内容");
    return;
  }

  await loadPage(key, async (token) => {
    const body = { pageSize: 20, category };
    if (kind === "mine" && uid) body.userId = uid;
    if (token) body[PT] = token;
    const d = await read("moment.v1.FeedService/ListFeeds", body);
    const items = pickList(d, "moment.v1.FeedService/ListFeeds")
      .map(f => (f && f.moment) || f)
      .map(parseMoment).filter(x => x.id || x.title || x.excerpt);
    items.forEach(x => { if (x.id) S.cache[x.id] = x; });
    return { items, token: d[NPT] || "" };
  }, feedRenderer(), { empty: "没有内容", skel: 4 });
}

// ══════════════════════════════════════════
//  视图：搜索
// ══════════════════════════════════════════
let searchTab = "moment";

async function viewSearch() {
  const q = (S.route && S.route.q) || "";
  $("#view").innerHTML = `
    <div class="search-bar">
      <input id="qInput" placeholder="搜动态 / 用户 / 话题" value="${esc(q)}" autocomplete="off">
      <button id="qBtn">搜索</button>
    </div>
    <div class="seg-tabs">
      <button class="s-tab${searchTab === "moment" ? " on" : ""}" data-s="moment">动态</button>
      <button class="s-tab${searchTab === "user" ? " on" : ""}" data-s="user">用户</button>
      <button class="s-tab${searchTab === "hashtag" ? " on" : ""}" data-s="hashtag">话题</button>
    </div>
    <div id="sugBox" class="sug-box" style="display:none"></div>
    <div id="hotBox"></div>
    <div id="resultBox"></div>`;

  const inp = $("#qInput");
  const run = () => {
    const v = inp.value.trim();
    if (!v) { toast("输入点什么再搜"); return; }
    const next = "#/search/" + encodeURIComponent(v);
    if (location.hash === next) {
      const st = listState(searchKey(v));
      st.token = ""; st.items = []; st.loaded = false; st.kind = searchTab;
      renderSearchResult(v);
      return;
    }
    location.hash = next;
  };
  $("#qBtn").onclick = run;
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });

  // 输入联想：SuggestSearchQuery（防抖 300ms）
  let sugT = null;
  inp.addEventListener("input", () => {
    clearTimeout(sugT);
    const v = inp.value.trim();
    const box = $("#sugBox");
    if (!box) return;
    if (!v) { box.innerHTML = ""; box.style.display = "none"; return; }
    sugT = setTimeout(async () => {
      try {
        const d = await read("moment.v1.SearchService/SuggestSearchQuery", { query: v, count: 10 });
        const list = pickList(d, "moment.v1.SearchService/SuggestSearchQuery")
          .map(x => (typeof x === "string" ? x : (x && x.suggestedQuery)))
          .filter(Boolean);
        if (!list.length) { box.style.display = "none"; return; }
        box.innerHTML = list.map(s =>
          `<a class="sug-item" href="#/search/${encodeURIComponent(s)}">${esc(s)}</a>`).join("");
        box.style.display = "block";
      } catch (e) { box.style.display = "none"; }
    }, 300);
  });

  $$(".s-tab").forEach(b => {
    b.onclick = () => {
      searchTab = b.dataset.s;
      $$(".s-tab").forEach(x => x.classList.toggle("on", x.dataset.s === searchTab));
      if (q) {
        const st = listState(searchKey(q));
        st.token = ""; st.items = []; st.loaded = false; st.kind = searchTab;
      }
      renderSearchResult(q);
    };
  });

  // 热搜话题榜
  try {
    const d = await read("moment.v1.SearchService/ListHotHashtagsInSearch", {});
    const tags = pickList(d, "moment.v1.SearchService/ListHotHashtagsInSearch")
      .map(unwrap).map(parseHashtag);
    if (tags.length) {
      $("#hotBox").innerHTML = `<div class="sec-hd">${ICON.fire} 热搜话题</div>
        <div class="hot-list">${tags.map(t =>
          `<a class="hot-tag" href="#/hashtag/${esc(t.id || t.name)}">#${esc(t.name)}</a>`).join("")}</div>`;
    }
  } catch (e) { /* 热搜拿不到就算了 */ }

  if (q) await renderSearchResult(q);
}

function searchKey(q) { return "search_" + searchTab + "_" + q; }

async function renderSearchResult(q) {
  if (!q) return;
  const key = searchKey(q);
  const st = listState(key);
  if (st.loaded && st.items.length && st.kind === searchTab) {
    renderItems(st.items, searchRenderer(), searchEmptyMsg(), "#resultBox");
    return;
  }
  st.token = ""; st.items = []; st.loaded = false; st.kind = searchTab;

  await loadPage(key, async (token) => {
    const body = { query: q, pageSize: 20 };
    if (token) body[PT] = token;
    if (searchTab === "user") {
      const d = await read("moment.v1.SearchService/SearchUsers", body);
      const items = pickList(d, "moment.v1.SearchService/SearchUsers")
        .map(unwrap).map(parseUser);
      return { items, token: d[NPT] || "" };
    }
    if (searchTab === "hashtag") {
      const d = await read("moment.v1.SearchService/SearchHashtags", body);
      const items = pickList(d, "moment.v1.SearchService/SearchHashtags")
        .map(unwrap).map(parseHashtag);
      return { items, token: d[NPT] || "" };
    }
    const d = await read("moment.v1.SearchService/SearchMoments", body);
    const items = pickList(d, "moment.v1.SearchService/SearchMoments")
      .map(unwrap).map(parseMoment);
    items.forEach(x => { if (x.id) S.cache[x.id] = x; });
    return { items, token: d[NPT] || "" };
  }, searchRenderer(), { empty: searchEmptyMsg(), skel: 3, container: "#resultBox" });
}

function searchRenderer() {
  if (searchTab === "user") return u => userRowHtml(u, followBtnHtml(u));
  if (searchTab === "hashtag") return hashtagRowHtml;
  return feedRenderer();
}
function searchEmptyMsg() {
  if (searchTab === "user") return "没搜到用户";
  if (searchTab === "hashtag") return "没搜到话题";
  return "没搜到动态";
}

// 实测 ListFollows 每项只有 userBase + interactionStatus，不带 userStat
function followLabel(u) {
  if (u.isMutual) return "已互关";
  if (u.isFollowing) return "已关注";
  return u.isFollowedBy ? "回关" : "关注";
}

function relBadgeHtml(u) {
  if (u.deleted) return '<span class="badge bad">已注销</span>';
  if (u.isMe) return '<span class="badge web">我</span>';
  return u.isMutual ? '<span class="badge">互相关注</span>'
    : (u.isFollowedBy ? '<span class="badge">关注了你</span>' : "");
}

function renderFollowBtn(b, u) {
  b.classList.toggle("on", !!u.isFollowing);
  b.textContent = followLabel(u);
  b.dataset.status = u.followStatus || "";
}

// ModifyFollow 实测返回顶层 {userId, followStatus}
function relationOf(d) {
  if (!d || typeof d !== "object") return null;
  if (d.followStatus) return d;
  const r = d.interactionStatus || d.relationStatus
    || (d.userInfo && d.userInfo.interactionStatus)
    || (d.user && d.user.interactionStatus);
  return (r && (r.followStatus || r.isFollowing !== undefined)) ? r : null;
}

function applyRelation(u, rel) {
  const fs = rel ? (rel.followStatus || "") : "";
  u.followStatus = fs || (u.isFollowing
    ? (u.isFollowedBy ? E.FS_FOLLOWED : E.FS_NONE)
    : (u.isFollowedBy ? E.FS_MUTUAL : E.FS_FOLLOWING));
  const s = u.followStatus;
  u.isFollowing = s === E.FS_FOLLOWING || s === E.FS_MUTUAL;
  u.isMutual = s === E.FS_MUTUAL;
  u.isFollowedBy = s === E.FS_FOLLOWED || s === E.FS_MUTUAL;
  return u;
}

function syncRelationUi(u) {
  $$(`#view [data-follow="${u.id}"]`).forEach(b => renderFollowBtn(b, u));
  const badge = document.getElementById("relBadge");
  if (badge) badge.innerHTML = relBadgeHtml(u);
  const cached = S.userCache[u.id];
  if (cached && cached !== u) {
    cached.followStatus = u.followStatus;
    cached.isFollowing = u.isFollowing;
    cached.isMutual = u.isMutual;
    cached.isFollowedBy = u.isFollowedBy;
  }
}

function findUser(uid) {
  for (const k of Object.keys(S.lists)) {
    const hit = (S.lists[k].items || []).find(x =>
      x && x.id === uid && x.followStatus !== undefined);
    if (hit) return hit;
  }
  return S.userCache[uid] || { id: uid, isFollowing: false, isMutual: false,
    isFollowedBy: false, followStatus: "", deleted: false };
}

function followBtnHtml(u) {
  if (!u.id) return "";
  const mine = myId();
  if (mine && u.id === mine) return '<span class="u-mine">本人</span>';
  if (u.deleted) return '<span class="u-mine">已注销</span>';
  return `<button class="f-btn${u.isFollowing ? " on" : ""}" data-follow="${esc(u.id)}"
    data-status="${esc(u.followStatus || "")}">${followLabel(u)}</button>`;
}

// ══════════════════════════════════════════
//  视图：通知
// ══════════════════════════════════════════
async function viewNotify() {
  await loadPage("notify", async (cursor) => {
    const body = { limit: 30 };
    if (cursor) body.idLt = cursor;
    const d = await read("moment.v1.NotificationService/ListNotification", body);
    const idx = buildNotifIndex(d);
    const items = (d.notifications || []).map(n => parseNotification(n, idx));
    const last = items.length ? items[items.length - 1].id : "";
    const token = (items.length >= 30 && last) ? last : "";
    return { items, token };
  }, notifHtml, { empty: "还没有通知" });

  fillNotifNames();

  // 标记已读：MarkReadRequest 只有 idLte
  try {
    const st = S.lists.notify;
    const ids = (st && st.items ? st.items : []).map(x => x.id).filter(Boolean);
    if (ids.length) {
      const maxId = ids.reduce((a, b) => {
        const la = a.length, lb = b.length;
        if (la !== lb) return la > lb ? a : b;
        return a > b ? a : b;
      });
      await write("moment.v1.NotificationService/MarkRead", { idLte: maxId });
    }
  } catch (e) { /* 忽略 */ }
}

// 通知里查不到昵称的，按 userId 补一次资料并回填 DOM
async function fillNotifNames() {
  const st = S.lists.notify;
  if (!st || !st.items) return;
  const todo = [];
  st.items.forEach(n => {
    if (n.userName || !n.userId) return;
    if (S.userCache[n.userId]) return;
    if (todo.includes(n.userId)) return;
    todo.push(n.userId);
  });
  if (!todo.length) return;

  const batch = todo.slice(0, 12);
  await Promise.all(batch.map(async (uid) => {
    try {
      const d = await read("moment.v1.UserService/GetUserProfile", { userId: uid });
      const u = parseUser(d);
      if (u.id || u.name) S.userCache[uid] = u;
    } catch (e) { /* 单个失败不影响其他 */ }
  }));

  st.items.forEach(n => {
    if (n.userName || !n.userId) return;
    const u = S.userCache[n.userId];
    if (!u) return;
    n.userName = u.name || "";
    n.avatar = u.avatar || n.avatar;
    // 同一个用户可能在多条通知里出现，全部更新，别只改到第一条
    const rows = (window.CSS && CSS.escape)
      ? Array.from(document.querySelectorAll(`#view .n-row[data-uid="${CSS.escape(n.userId)}"]`))
      : Array.from(document.querySelectorAll("#view .n-row"))
        .filter(el => el.dataset.uid === n.userId);
    rows.forEach(row => {
      const b = row.querySelector(".n-top b");
      if (b && n.userName) b.textContent = n.userName;
      // 只改头像，不能命中右侧的帖子封面
      const img = row.querySelector(".avatar img");
      if (img && n.avatar) img.src = n.avatar;
    });
  });
}

// ══════════════════════════════════════════
//  视图：用户主页（含我的主页）
// ══════════════════════════════════════════
// 已取过完整资料的用户。不能只看 S.userCache：通知页也会往里写简略资料
const USER_FULL = Object.create(null);

async function resolveUser(id) {
  if (USER_FULL[id] && S.userCache[id]) return S.userCache[id];
  let u;
  const mine = myId();
  if (mine && id === mine) {
    const me = S.me || (S.me = await read("moment.v1.UserService/GetMe", { view: E.VIEW_FULL }));
    u = parseUser(me); u.isMe = true;
  } else {
    const d = await read("moment.v1.UserService/GetUserProfile", { userId: id });
    u = parseUser(d);
  }
  S.userCache[id] = u;
  USER_FULL[id] = true;
  return u;
}

function userMomentsFetcher(id) {
  return async (token) => {
    const body = { pageSize: 20, category: E.FEED_USER_PUBLISH, userId: id };
    if (token) body[PT] = token;
    const d = await read("moment.v1.FeedService/ListFeeds", body);
    const items = pickList(d, "moment.v1.FeedService/ListFeeds")
      .map(f => (f && f.moment) || f)
      .map(parseMoment).filter(x => x.id || x.title || x.excerpt);
    items.forEach(x => { if (x.id) S.cache[x.id] = x; });
    return { items, token: d[NPT] || "" };
  };
}

async function viewUser(id) {
  // 资料已缓存时不闪骨架；返回重绘走这条快速路径
  if (!USER_FULL[id]) $("#view").innerHTML = skel(3);
  let u = null;
  try {
    u = await resolveUser(id);
  } catch (e) {
    $("#view").innerHTML = `<div class="err">加载主页失败：${esc(e.message)}</div>`;
    return;
  }

  const ops = u.isMe
    ? `<a class="p-btn" href="#/follows/${esc(u.id)}">我的关注</a>
       <a class="p-btn" href="#/block">屏蔽名单</a>`
    : (() => {
        const inLocal = (S.block || []).some(x => (x.userId || "") === u.id);
        const blocked = !!u.isBlocked || inLocal;
        if (u.deleted) return `<span class="u-mine">该用户已注销</span>
       <button class="p-btn${blocked ? " danger" : ""}" id="btnBlockUser">${blocked ? "解除拉黑" : "拉黑"}</button>`;
        return `<button class="p-btn${u.isFollowing ? " on" : ""}" id="btnFollow"
          data-status="${esc(u.followStatus || "")}">${followLabel(u)}</button>
       <button class="p-btn${blocked ? " danger" : ""}" id="btnBlockUser">${blocked ? "解除拉黑" : "拉黑"}</button>
       <a class="p-btn" href="#/follows/${esc(u.id)}">TA 的关注</a>`;
      })();

  $("#view").innerHTML = `
    <a class="back" href="javascript:history.back()">${ICON.prev} 返回</a>
    <div class="profile">
      ${avatarHtml(u.name, u.avatar, "lg")}
      <div class="p-info">
        <div class="p-name">${esc(u.name || "未知用户")}<span id="relBadge">${relBadgeHtml(u)}</span>
          ${u.isBlocked ? '<span class="badge bad">已拉黑</span>' : ""}</div>
        ${u.bio ? `<div class="p-bio">${esc(u.bio)}</div>` : ""}
        ${u.hasStat ? `<div class="p-stat">
          <span>粉丝 <b>${esc(num(u.follower))}</b></span>
          <span>关注 <b>${esc(num(u.following))}</b></span>
          <span>动态 <b>${esc(num(u.momentCount))}</b></span>
          <span>获赞 <b>${esc(num(u.liked))}</b></span>
        </div>` : ""}
      </div>
    </div>
    <div class="p-ops">${ops}</div>
    <div class="sec-hd">TA 的动态</div>
    <div id="uMoments"></div>`;

  if ($("#btnFollow")) {
    $("#btnFollow").onclick = async () => {
      const b = $("#btnFollow");
      const on = u.isFollowing;
      b.disabled = true;
      try {
        const d = await write("moment.v1.FollowService/ModifyFollow", {
          userId: u.id, action: on ? E.UNFOLLOW : E.FOLLOW,
        });
        applyRelation(u, relationOf(d));
        renderFollowBtn(b, u);
        syncRelationUi(u);
        toast(on ? "已取关" : (u.isMutual ? "已互相关注" : "已关注"));
      } catch (e) { toast("操作失败：" + e.message); }
      b.disabled = false;
    };
  }
  if ($("#btnBlockUser")) {
    $("#btnBlockUser").onclick = async () => {
      const b = $("#btnBlockUser");
      const inLocal = (S.block || []).some(x => (x.userId || "") === u.id);
      const blocked = !!u.isBlocked || inLocal;
      if (!blocked) {
        if (!confirm(`拉黑「${u.name}」？\n\n同时会加入本地屏蔽名单，他的内容不会再出现在你的页面上。`)) return;
        b.disabled = true;
        try {
          await write("moment.v1.FollowService/ModifyBlock", {
            userId: u.id, action: E.BLOCK,
          });
        } catch (e) { /* 服务端失败也要加本地名单 */ }
        await api("/api/block/add", { userId: u.id, name: u.name });
        u.isBlocked = true;
        b.textContent = "解除拉黑"; b.classList.add("danger");
        toast("已拉黑并加入本地屏蔽");
      } else {
        b.disabled = true;
        if (u.isBlocked) {
          try {
            await write("moment.v1.FollowService/ModifyBlock", {
              userId: u.id, action: E.UNBLOCK,
            });
          } catch (e) { /* 服务端失败也继续解除本地 */ }
        }
        await api("/api/block/del", { key: u.id });
        u.isBlocked = false;
        b.textContent = "拉黑"; b.classList.remove("danger");
        toast("已解除拉黑");
      }
      await refreshBlock();
      b.disabled = false;
    };
  }

  // TA 的动态（接滚动续加载，key 用 uMoments_<uid>）
  // 关键：返回时重新生成一份干净的 DOM 再绑定事件。
  // 若把 innerHTML 字符串缓存起来还原，元素上的 data-bound / data-b 标记还在，
  // 但 onclick 是 JS 属性、不会序列化，bindDynamic() 会全部跳过 → 卡片点了没反应。
  const key = "uMoments_" + u.id;
  const st = listState(key);
  if (st.loaded) {
    renderItems(st.items, feedRenderer(), "还没有发过动态", "#uMoments");
  } else {
    await loadPage(key, userMomentsFetcher(u.id), feedRenderer(),
      { empty: "还没有发过动态", skel: 2, container: "#uMoments" });
  }
}

// 个人主页动态滚动续加载
async function viewUserAppend(id) {
  await loadPage("uMoments_" + id, userMomentsFetcher(id), feedRenderer(),
    { append: true, container: "#uMoments" });
}

let followsTab = "followings";

const followsKey = (id) => "follows_" + followsTab + "_" + id;

function followsFetcher(id) {
  return async (token) => {
    const body = {
      userId: id, pageSize: 50,
      followType: followsTab === "followers" ? E.FOLLOWERS : E.FOLLOWINGS,
    };
    if (token) body[PT] = token;
    const d = await read("moment.v1.FollowService/ListFollows", body);
    const items = pickList(d, "moment.v1.FollowService/ListFollows")
      .map(unwrap).map(parseUser);
    return { items, token: d[NPT] || "" };
  };
}

const followsRenderer = (u) => userRowHtml(u, followBtnHtml(u));

async function viewFollows(id) {
  $("#view").innerHTML = `<a class="back" href="javascript:history.back()">${ICON.prev} 返回</a>
    <div class="seg-tabs">
      <button class="s-tab${followsTab === "followings" ? " on" : ""}" data-f="followings">关注</button>
      <button class="s-tab${followsTab === "followers" ? " on" : ""}" data-f="followers">粉丝</button>
    </div>
    <div id="fList"></div>`;
  $$("#view .s-tab").forEach(b => {
    b.onclick = () => {
      if (followsTab === b.dataset.f) return;
      followsTab = b.dataset.f;
      viewFollows(id);
    };
  });
  await loadPage(followsKey(id), followsFetcher(id), followsRenderer,
    { empty: "这里还没有人", skel: 3, container: "#fList" });
}

async function viewFollowsMore(id) {
  await loadPage(followsKey(id), followsFetcher(id), followsRenderer,
    { append: true, container: "#fList" });
}

// ══════════════════════════════════════════
//  视图：话题页
// ══════════════════════════════════════════
async function viewHashtag(idOrName) {
  $("#view").innerHTML = skel(3);
  let h = null;
  try {
    const d = await read("moment.v1.HashtagService/GetHashtag", { id: idOrName });
    h = parseHashtag(d);
  } catch (e) { h = { id: idOrName, name: idOrName, count: 0 }; }

  $("#view").innerHTML = `
    <a class="back" href="javascript:history.back()">${ICON.prev} 返回</a>
    <div class="h-head">
      ${h.icon ? `<img class="h-icon" src="${esc(h.icon)}" alt="" referrerpolicy="no-referrer"
                    onerror="this.style.display='none'">` : ""}
      <div class="h-head-main">
        <div class="h-title">#${esc(h.name || idOrName)}
          ${h.isAdmin ? '<span class="badge web">官方</span>' : ""}</div>
        ${h.count ? `<div class="h-stat">${esc(num(h.count))} 条动态</div>` : ""}
      </div>
    </div>
    ${h.desc ? `<div class="h-desc2">${esc(h.desc)}</div>` : ""}
    <div id="hList">${skel(3)}</div>`;

  // 相关话题（ListHashtags）
  try {
    const d = await read("moment.v1.HashtagService/ListHashtags", {});
    const rel = [
      ...(Array.isArray(d.topUpHashtags) ? d.topUpHashtags : []),
      ...(Array.isArray(d.recentUsedHashtags) ? d.recentUsedHashtags : []),
      ...(Array.isArray(d.allHashtags) ? d.allHashtags : []),
    ].map(unwrap).map(parseHashtag)
      .filter(t => t.name && t.name !== h.name).slice(0, 8);
    if (rel.length) {
      $("#hList").insertAdjacentHTML("beforebegin",
        `<div class="sec-hd">相关话题</div>
         <div class="hot-list">${rel.map(t =>
           `<a class="hot-tag" href="#/hashtag/${esc(t.id || t.name)}">#${esc(t.name)}</a>`).join("")}</div>`);
    }
  } catch (e) { /* 拿不到就算了 */ }

  try {
    const d = await read("moment.v1.FeedService/ListFeeds", {
      pageSize: 20, category: E.FEED_HASHTAG, hashtagId: h.id || idOrName,
    });
    const items = pickList(d, "moment.v1.FeedService/ListFeeds")
      .map(f => (f && f.moment) || f)
      .map(parseMoment).filter(x => x.id || x.title || x.excerpt);
    items.forEach(x => { if (x.id) S.cache[x.id] = x; });
    renderItems(items, feedRenderer(), "这个话题下还没有动态", "#hList");
  } catch (e) {
    $("#hList").innerHTML = `<div class="err">加载失败：${esc(e.message)}</div>`;
  }
}

// ══════════════════════════════════════════
//  视图：动态详情
// ══════════════════════════════════════════
async function fetchMoment(id) {
  if (S.cache[id]) return S.cache[id];
  try {
    const d = await read("moment.v1.FeedService/GetFeed",
      { feedType: E.FEED_TYPE_MOMENT, feedId: id });
    const feed = d.feed || {};
    const m = feed.moment || d.moment || d;
    if (m && (m.id || m.content)) {
      if (Array.isArray(feed.commentPresets) && !m.commentPresets) {
        m.commentPresets = feed.commentPresets;
      }
      const p = parseMoment({ moment: m });
      if (p.id) { S.cache[p.id] = p; return p; }
    }
  } catch (e) { /* 回退到列表 */ }
  for (const k of Object.keys(S.lists)) {
    const hit = (S.lists[k].items || []).find(x => x.id === id);
    if (hit) return hit;
  }
  return null;
}

async function viewMoment(id) {
  $("#view").innerHTML = skel(3);
  const p = await fetchMoment(id);
  if (!p) {
    $("#view").innerHTML = `<div class="empty">打不开这条动态<br>
      <span style="font-size:12px">直接刷新详情页会丢缓存，先从列表点进来</span>
      <div style="margin-top:14px">
        <a class="btn gray" href="#/feed" style="width:auto;padding:8px 16px;text-decoration:none">← 回推荐</a>
      </div></div>`;
    return;
  }

  let segs = "";
  if (p.segments && p.segments.length) {
    segs = p.segments.map(s => {
      const role = s.role === "CHAT_ROLE_ASSISTANT" ? "AI"
        : (s.role === "CHAT_ROLE_USER" ? "我" : (s.role || ""));
      let plain = splitMarkdownHtml(s && s.text).plain.trim();
      if (p.htmlUrl || p.htmlCode) plain = plain.replace(/\[(网页预览|HTML 预览)[^\]]*\]/g, "").trim();
      if (!plain) return "";
      return `<div class="seg">
        ${role ? `<div class="seg-role">${esc(role)}</div>` : ""}
        <div class="seg-text">${esc(plain)}</div></div>`;
    }).join("");
  }

  let webHtml = "";
  if (p.htmlUrl || p.htmlCode) {
    const srcAttr = p.htmlUrl
      ? `src="${esc(p.htmlUrl)}" data-mode="src"`
      : `data-mode="srcdoc" data-code="${esc(p.htmlCode)}"`;
    webHtml = `<div class="web-box">
      <div class="web-bar">
        <span class="web-dot"></span><span class="web-dot"></span><span class="web-dot"></span>
        <span class="web-t">${esc(p.title || "网页预览")}</span>
        <button class="web-btn" id="webReload">${ICON.reload}</button>
        ${p.remixPrompt ? `<button class="web-btn" id="webRemix">${ICON.spark} Remix</button>` : ""}
        <button class="web-btn" id="webNew">${ICON.ext} 新窗口</button>
        <button class="web-btn" id="webClose">${ICON.up} 收起</button>
      </div>
      <div class="web-stage">
        <iframe id="webFrame" class="web-frame" ${srcAttr}
          sandbox="allow-scripts allow-popups allow-forms"
          referrerpolicy="no-referrer"></iframe>
      </div>
      ${p.notice ? `<div class="web-note">
        ${p.noticeIcon ? `<img class="note-ic" src="${esc(p.noticeIcon)}" alt="" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ""}
        ${esc(p.notice)}</div>` : ""}
    </div>`;
  }

  // 详情页：图片帖显示原图（不限宽度，按真实比例）
  let imagesHtml = "";
  if (p.images && p.images.length) {
    imagesHtml = `<div class="imgs detail">` + p.images.map((im, i) =>
      `<div class="img-cell" data-img="${esc(im.full)}" data-idx="${i}">
         <img src="${esc(im.full || im.thumb)}" loading="lazy" alt=""
              referrerpolicy="no-referrer"
              onerror="this.parentNode.classList.add('broken')">
       </div>`).join("") + "</div>";
  }

  const mine = myId();
  const isMine = mine && p.authorId === mine;

  $("#view").innerHTML = `
    <a class="back" href="javascript:history.back()">${ICON.prev} 返回</a>
    <div class="card" style="cursor:default">
      <div class="c-head">
        ${avatarHtml(p.authorName, p.avatar)}
        <div class="c-name">
          <a class="u-link" href="#/user/${esc(p.authorId)}">${esc(p.authorName || "匿名")}</a>
          ${isMine ? `<span class="act c-del" data-del="1">${ICON.trash} 删除</span>` : ""}
        </div>
        <div class="c-time">${esc(fmtTime(p.time))}</div>
      </div>
      ${p.title ? `<div class="c-title">${esc(p.title)}</div>` : ""}
      ${imagesHtml}
      ${webHtml}
      ${p.excerpt ? `<div class="c-text">${highlightMentions(p.excerpt, p.mentions)}</div>` : ""}
      ${segs}
      ${!segs && !webHtml && !p.excerpt ? `<div class="c-empty">
        未拿到这条动态的完整内容
        <span class="c-empty-why">（响应里没有 segments / chatShareCard）</span>
        <span class="c-empty-retry" data-reload="${esc(p.id)}">重新拉取</span>
      </div>` : ""}
      ${p.hashtags.length ? `<div class="c-tags">${p.hashtags.map(h =>
        `<a class="tag" href="#/hashtag/${esc(h.id || h.name || "")}">#${esc(h.name || h)}</a>`).join("")}</div>` : ""}
      <div class="c-foot">
        <span class="act${p.liked ? " on" : ""}" data-like="1">${ICON.like} ${esc(num(p.like))}</span>
        <span>${ICON.cmt} ${esc(num(p.comment))}</span>
        <span class="act${p.collected ? " on" : ""}" data-fav="1">${ICON.star} ${esc(num(p.collect))}</span>
        <span class="act c-more-act" data-menu="1">${ICON.more}</span>
      </div>
      <span class="raw-toggle">${ICON.caretR} 原始 JSON</span>
      <pre class="raw" style="display:none">${esc(JSON.stringify(p.raw, null, 2))}</pre>
    </div>
    <div class="sec-hd">评论</div>
    ${(p.commentPresets && p.commentPresets.length) ? `<div class="cmt-presets">
      ${p.commentPresets.slice(0, 6).map(cp =>
        `<span class="preset" data-preset="${esc((cp && cp.content) || cp || "")}">${esc((cp && cp.content) || cp || "")}</span>`).join("")}
    </div>` : ""}
    <div id="cmtList">${skel(2)}</div>
    <div class="cmt-send">
      <input id="cmtInput" placeholder="说点什么…" autocomplete="off">
      <button id="cmtSend">发送</button>
    </div>
    <div class="sec-hd">相似动态</div>
    <div id="simList"><div class="empty" style="padding:14px 0">—</div></div>
    <div id="simMore"></div>`;

  bindWebFrame(p);
  bindRawToggle();
  bindDynamic();
  bindCommentInput(p);
  loadComments(p.id);
  loadSimilar(p.id);
}

function bindWebFrame(p) {
  const f = document.getElementById("webFrame");
  if (!f) return;
  if (f.dataset.mode === "srcdoc" && f.dataset.code) f.srcdoc = f.dataset.code;
  f.addEventListener("load", () => {
    setTimeout(() => {
      try {
        const h = f.contentDocument && f.contentDocument.body && f.contentDocument.body.scrollHeight;
        if (h && h > 100) f.style.height = Math.min(h + 20, 700) + "px";
      } catch (e) { /* 跨域读不到 */ }
    }, 400);
  });
  const r = $("#webReload"); if (r) r.onclick = () => { f.src = f.src; };
  const o = $("#webNew"); if (o) o.onclick = () => {
    if (p.htmlUrl) { window.open(p.htmlUrl, "_blank", "noopener"); return; }
    const w = window.open("", "_blank");
    if (w) { w.document.write(p.htmlCode || ""); w.document.close(); }
  };
  const c = $("#webClose"); if (c) c.onclick = () => {
    const mini = f.closest(".web-box").classList.toggle("mini");
    c.innerHTML = mini ? `${ICON.down} 展开` : `${ICON.up} 收起`;
    if (!mini) f.style.height = "";
  };

  // Remix：把官方的 remixPrompt 复制好并打开 Kimi
  const rm = $("#webRemix");
  if (rm) rm.onclick = async () => {
    const txt = p.remixPrompt || "";
    try {
      await navigator.clipboard.writeText(txt);
      toast("提示词已复制，去 Kimi 粘贴即可");
    } catch (e) { toast("复制失败，已在新窗口展示"); }
    window.open("https://www.kimi.com/", "_blank", "noopener");
  };
}

/** 点击是否落在"原始 JSON"区域（含空值保护） */
function isRawHit(e) {
  return !!(e && e.target && e.target.closest && e.target.closest(".raw-toggle, .raw"));
}

function bindRawToggle() {
  $$("#view .raw-toggle").forEach(t => {
    if (t.dataset.b) return;
    t.dataset.b = "1";
    // 记下初始文案（含图标），收起时还原
    if (!t.dataset.label) t.dataset.label = t.innerHTML;

    t.onclick = (e) => {
      e.stopPropagation();
      e.preventDefault();
      const id = t.dataset.raw;
      let pre;
      if (id) pre = document.querySelector(`[data-raw-pre="${id}"]`);
      else pre = t.nextElementSibling;
      if (!pre || !pre.classList.contains("raw")) return;

      const show = pre.style.display === "none";
      if (show && !pre.dataset.filled && !pre.textContent.trim()) {
        const obj = id ? RAW_STORE[id] : null;
        if (obj !== undefined && obj !== null) {
          pre.textContent = JSON.stringify(obj, null, 2);
          pre.dataset.filled = "1";
        }
      }
      pre.style.display = show ? "block" : "none";
      t.innerHTML = show
        ? `${ICON.caretD} 收起 JSON`
        : (t.dataset.label || `${ICON.caretR} 原始 JSON`);
    };
  });
}

// ── 相似动态分页 ───────────────────────────────────────────
// 接口：ListSimilarMoments(momentId, pageSize, pageToken) → { items, nextPageToken }
// 之前只读第一页就丢掉 nextPageToken，永远只有 10 条且没有任何翻页入口。
// 现在按 momentId 累计已加载项与游标：按钮手动翻 + 滚到底自动续，
// 重进同一详情（点相似卡片再返回）直接重绘缓存，不掉回第一页。
const SIM_PAGE_SIZE = 10;
const SIM_MAX_PAGES = 20;          // 兜底上限，防服务端 token 异常时无限翻
const simStates = Object.create(null);

function simState(id) {
  if (!simStates[id]) {
    simStates[id] = { id, items: [], token: "", page: 0,
      loading: false, done: false, error: "" };
    // 别让缓存无限涨
    const keys = Object.keys(simStates);
    if (keys.length > 40) delete simStates[keys[0]];
  }
  return simStates[id];
}

function simCardsHtml(items) {
  return items.map(p => tileHtml(p, true)).join("");
}

/** 重绘整面墙（首屏 / 返回恢复） */
function simRenderAll(box, st) {
  if (!st.items.length) {
    wallReset(box);
    box.innerHTML = `<div class="empty" style="padding:14px 0">没有相似推荐</div>`;
    return;
  }
  wallRender(box, simCardsHtml(st.items), false);
  bindDynamic();
  bindRawToggle();
}

/** 只在「当前仍停在这个详情页」时才返回有效容器。
 *  请求在途时用户可能切到别的动态又返回，DOM 已被重建；
 *  若用调用时的闭包 box，会写到 detached 节点上，页面永远停在「—」。 */
function simLiveBox(id) {
  const r = S.route;
  if (!r || r.view !== "moment" || r.id !== id) return null;
  return $("#simList") || null;
}

/** 同步「加载更多 / 加载中 / 重试 / 已加载全部」。
 *  复用同一个 button 节点只改文案，别用 innerHTML 重建：
 *  自动续页会刷新状态，重建 DOM 会让正在进行的点击落空。 */
function simSyncMore(st) {
  const wrap = $("#simMore");
  if (!wrap) return;
  let b = wrap.querySelector("button");
  let end = wrap.querySelector(".sim-end");
  const needBtn = st.loading || !!st.error || (!st.done && !!st.token);

  if (!needBtn) {
    if (b) b.remove();
    if (!end) {
      end = document.createElement("div");
      end.className = "sim-end";
      wrap.appendChild(end);
    }
    end.textContent = st.items.length
      ? `已显示全部 ${st.items.length} 条相似动态` : "";
    return;
  }

  if (end) end.remove();
  if (!b) {
    b = document.createElement("button");
    b.className = "sim-more";
    wrap.appendChild(b);
  }
  b.className = "sim-more" + (st.error ? " retry" : "");
  b.disabled = st.loading;
  b.textContent = st.loading ? "加载中…"
    : st.error ? "加载失败，点此重试"
    : "加载更多相似动态";
  // loading 时 disabled，error / more 都走同一入口
  b.onclick = st.loading ? null : () => simFetchPage(st.id, false);
}

async function simFetchPage(id, first) {
  const st = simState(id);
  if (st.loading || st.done) return;
  st.loading = true;
  st.error = "";
  if (simLiveBox(id)) simSyncMore(st);

  try {
    const body = { momentId: id, pageSize: SIM_PAGE_SIZE };
    if (st.token) body[PT] = st.token;
    const d = await read("moment.v1.MomentService/ListSimilarMoments", body);
    const raw = pickList(d, "moment.v1.MomentService/ListSimilarMoments");
    const items = raw.map(parseMoment).filter(x => x.id);

    // 分页边界常返重复项，按 id 去重
    const seen = new Set(st.items.map(x => x.id));
    const fresh = items.filter(x => !seen.has(x.id));
    fresh.forEach(x => { S.cache[x.id] = x; });

    const next = String(d[NPT] || "");
    const badToken = !!next && next === st.token;     // token 自指 → 停
    const hitCap = st.page + 1 >= SIM_MAX_PAGES;
    const exhausted = !next || badToken || hitCap || raw.length === 0;

    st.items = st.items.concat(fresh);
    st.page += 1;
    st.token = exhausted ? "" : next;
    st.done = exhausted;
    st.emptyAppend = !fresh.length;

    // 渲染时按当前路由重取容器：切走了就只留缓存，返回时由 loadSimilar 重绘
    const live = simLiveBox(id);
    if (!live) return;
    if (!st.items.length) {
      wallReset(live);
      live.innerHTML = `<div class="empty" style="padding:14px 0">没有相似推荐</div>`;
    } else if (first) {
      simRenderAll(live, st);
    } else if (fresh.length) {
      // append：沿用现有列，已有卡片不挪位置、编号连续
      wallRender(live, simCardsHtml(fresh), true);
      bindDynamic();
      bindRawToggle();
    }
  } catch (e) {
    st.error = (e && e.message) || "加载失败";
    st.emptyAppend = true;
  } finally {
    st.loading = false;
    if (simLiveBox(id)) simSyncMore(st);
    schedulePrefetch();
  }
}

async function loadSimilar(id) {
  const box = $("#simList");
  if (!box) return;
  const st = simState(id);
  // 已加载过 → 直接重绘全部（含已翻到的页数），不重复请求
  if (st.items.length || st.done) {
    simRenderAll(box, st);
    simSyncMore(st);
    schedulePrefetch();
    return;
  }
  // 若同一 id 的请求仍在途，simFetchPage 会立即返回；
  // 但它完成时按 simLiveBox 渲染到当前 DOM，所以不会卡在空态
  await simFetchPage(id, true);
}

/** 详情页「相似动态」预取：和列表共用整页剩余距离，
 *  不再用相似区 rect.bottom（那个会随着已加载内容变多而越来越远，
 *  导致后面几页反而要滚到底才触发）。和加载更多按钮共用 loading 锁。 */
function simMaybeMore(id, fromAuto) {
  const st = simStates[id];
  const box = simLiveBox(id);
  if (!st || !box || st.loading || st.done || st.error || !st.token) return;
  if (fromAuto && st.emptyAppend) return;
  const remain = pageBottom() - (window.innerHeight + window.scrollY);
  if (remain > prefetchAhead()) return;
  if (fromAuto && prefetchRuns >= PREFETCH_MAX_RUNS) return;
  if (fromAuto) prefetchRuns++;
  simFetchPage(id, false);
}

// ══════════════════════════════════════════
//  评论
// ══════════════════════════════════════════
// 内嵌子评论带 repliedComment.user，ListSubComments 只给 id，靠索引回填
function indexComments(list) {
  for (const raw of list || []) {
    const c = (raw && raw.comment) || raw;
    const a = (c && c.author) || {};
    const id = c && c.id;
    if (id && (a.userId || a.name)) {
      S.cmtIndex[String(id)] = { userId: a.userId || "", name: a.name || "" };
    }
    if (c && Array.isArray(c.subComments)) indexComments(c.subComments);
  }
}

function cmtReplyTo(c) {
  const rc = c.repliedComment || {};
  const ru = rc.user || {};
  const hit = S.cmtIndex[String(rc.id || "")] || {};
  const uid = ru.userId || hit.userId || "";
  const au = (c.author && (c.author.userId || c.author.userBase && c.author.userBase.userId)) || "";
  if (!uid || uid === au) return null;
  return { id: rc.id || "", userId: uid, name: ru.name || hit.name || "" };
}

// ListSubComments 的请求体只认 rootCommentId / pageSize / pageToken：
// 传 count 会被静默忽略并按默认 10 条返回，翻页要读响应里的 nextPageToken。
// rootCommentId 由服务端按十进制整数解析：空串、含字母、JSON 数字型都会直接
// 400（strconv.ParseInt: parsing ""），所以发出前必须归一化并校验。
const SUB_PAGE_SIZE = 50;
const SUB_MAX_PAGES = 20;

function normalizeRootId(raw) {
  let s = "";
  if (typeof raw === "string") s = raw.trim();
  else if (typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0) s = String(raw);
  return /^\d+$/.test(s) ? s : "";
}

// 单页请求：rid 非法时直接抛错，不再把坏请求发给服务端
async function fetchSubs(mid, rid, token) {
  const rootId = normalizeRootId(rid);
  if (!rootId) {
    throw new Error("评论 ID 无效：rootCommentId 必须是非空数字串，已取消请求");
  }
  const body = { momentId: mid, rootCommentId: rootId, pageSize: SUB_PAGE_SIZE };
  if (token) body.pageToken = token;
  const d = (await read("moment.v1.CommentService/ListSubComments", body)) || {};
  const list = (Array.isArray(d.subComments) ? d.subComments : [])
    .map(x => (x && x.comment) || x);
  indexComments(list);
  return { list, next: d[NPT] ? String(d[NPT]).trim() : "" };
}

// 循环翻页取全：pageSize + nextPageToken，自带去重与死循环保护
async function fetchAllSubs(mid, rid) {
  const out = [];
  const seen = new Set();
  let token = "";
  for (let page = 0; page < SUB_MAX_PAGES; page++) {
    const { list, next } = await fetchSubs(mid, rid, token);
    for (const c of list) {
      if (!c) continue;
      const id = c.id || c.commentId || "";
      const key = id === "" ? "" : String(id);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      out.push(c);
    }
    if (!next || next === token) break;
    token = next;
  }
  return out;
}

async function loadComments(id) {
  const box = $("#cmtList");
  if (!box) return;
  try {
    const d = await read("moment.v1.CommentService/ListComments", { momentId: id, pageSize: 50 });
    S.cmtIndex = {};
    indexComments(Array.isArray(d.comments) ? d.comments : []);
    const list = pickList(d, "moment.v1.CommentService/ListComments").map(parseComment);
    box.innerHTML = list.length ? list.map(c => cmtHtml(c, false)).join("")
      : `<div class="empty" style="padding:24px 0">还没有评论</div>`;
    bindComments({ id });
  } catch (e) {
    box.innerHTML = `<div class="err">评论加载失败：${esc(e.message)}</div>`;
  }
}

function cmtHtml(c, isSub) {
  const name = c.authorName || "匿名";
  const badge = (c.isBot ? '<span class="badge bot">BOT</span>' : "")
    + (c.ai ? '<span class="badge ai">AI</span>' : "");
  const inline = Array.isArray(c.sub) ? c.sub : [];
  const inlineCnt = inline.length;
  const subTotal = Number(c.subNum || 0);
  const showN = isSub ? inlineCnt : Math.min(inlineCnt, 2);

  let subHtml = "";
  if (inlineCnt) {
    const rest = inline.slice(showN);
    subHtml = `<div class="sub" data-sublist="${esc(c.id)}">`
      + inline.slice(0, showN).map(s => cmtHtml(parseComment(s), true)).join("")
      + (rest.length ? `<div data-subrest="${esc(c.id)}" style="display:none">`
          + rest.map(s => cmtHtml(parseComment(s), true)).join("") + `</div>` : "")
      + `</div>`;
  }
  const hiddenLocal = isSub ? 0 : inlineCnt - showN;
  const missing = Math.max(0, subTotal - inlineCnt);
  const moreBtn = (!isSub && hiddenLocal + missing > 0)
    ? `<div class="sub-more" data-sub="${esc(c.id)}" data-missing="${missing}">${ICON.caretD} 查看全部 ${subTotal || inlineCnt} 条回复</div>` : "";

  return `<div class="cmt" data-cid="${esc(c.id)}" data-uid="${esc(c.authorId)}"
            data-name="${esc(name)}">
    ${avatarHtml(name, c.avatar, "sm")}
    <div class="cmt-main">
      <div class="cmt-n">
        <a class="u-link" href="#/user/${esc(c.authorId)}">${esc(name)}</a>${badge}
        ${c.replyTo ? `<span class="cmt-reply">回复 <a class="u-link" href="#/user/${esc(c.replyTo.userId)}">${esc(c.replyTo.name || "对方")}</a></span>` : ""}
      </div>
      <div class="cmt-t">${esc(c.text)}</div>
      <div class="cmt-f">
        <span class="act" data-reply="${esc(c.id)}">回复</span>
        <span class="act${c.liked ? " on" : ""}" data-clike="${esc(c.id)}">${ICON.like} ${esc(num(c.like))}</span>
        ${c.subNum ? `<span>${ICON.cmt} ${esc(num(c.subNum))}</span>` : ""}
        <span>${esc(fmtTime(c.time))}</span>
        ${c.mine ? `<span class="act c-del" data-cdel="1">${ICON.trash} 删除</span>` : ""}
      </div>
      ${subHtml}${moreBtn}
    </div>
  </div>`;
}

function bindComments(p) {
  const mid = (p && p.id) || (() => {
    const c = document.querySelector("#view .card[data-id]");
    return c ? c.dataset.id : "";
  })();

  $$("#cmtList [data-reply]").forEach(el => {
    el.onclick = () => {
      const inp = $("#cmtInput");
      if (!inp) return;
      inp.dataset.reply = el.dataset.reply;
      inp.placeholder = "回复这条评论…";
      inp.focus();
    };
  });

  $$("#cmtList [data-clike]").forEach(el => {
    el.onclick = async () => {
      const on = el.classList.contains("on");
      try {
        await write("moment.v1.CommentService/VoteComment", {
          commentId: el.dataset.clike, voteAction: on ? E.CMT_CANCEL_LIKE : E.CMT_LIKE,
        });
        el.classList.toggle("on", !on);
        const n = parseInt((el.textContent.match(/\d+/) || [0])[0], 10);
        el.innerHTML = `${ICON.like} ${Math.max(0, n + (on ? -1 : 1))}`;
      } catch (e) { toast("操作失败：" + e.message); }
    };
  });

  $$("#cmtList .sub-more").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = async () => {
      const rid = el.dataset.sub
        || (el.closest(".cmt") && el.closest(".cmt").dataset.cid) || "";
      let listEl = document.querySelector(`#cmtList [data-sublist="${rid}"]`);
      if (!listEl) {
        el.insertAdjacentHTML("beforebegin", `<div class="sub" data-sublist="${rid}"></div>`);
        listEl = document.querySelector(`#cmtList [data-sublist="${rid}"]`);
      }
      const rest = document.querySelector(`#cmtList [data-subrest="${rid}"]`);
      if (rest) rest.style.display = "block";
      const need = Number(el.dataset.missing || 0);
      if (!need) { el.remove(); return; }
      el.textContent = "加载中…";
      try {
        // 不再依赖内嵌的 subCommentPageToken：用 pageSize + nextPageToken 一次取全，
        // 再与已渲染的楼中楼按 id 去重合并
        const got = await fetchAllSubs(mid, rid);
        if (!listEl) throw new Error("回复容器创建失败");
        if (!got.length) {
          el.textContent = "没有更多回复";
          el.style.pointerEvents = "none";
          return;
        }
        const have = new Set(Array.from(listEl.querySelectorAll("[data-cid]"))
          .map(x => x.dataset.cid));
        const fresh = got.filter(x => x && x.id && !have.has(String(x.id)));
        listEl.insertAdjacentHTML("beforeend",
          fresh.map(s => cmtHtml(parseComment(s), true)).join(""));
        el.remove();
        bindComments({ id: mid });
      } catch (err) {
        toast("加载失败：" + err.message);
        el.textContent = "加载回复失败，点击重试";
        el.dataset.b = "";
      }
    };
  });

  $$("#cmtList [data-cdel]").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = async (e) => {
      e.stopPropagation();
      const box = el.closest(".cmt");
      if (!box || !confirm("确定删除这条评论？")) return;
      try {
        await write("moment.v1.CommentService/DeleteComment",
          { commentId: box.dataset.cid });
        box.remove();
        toast("已删除");
      } catch (err) { toast("删除失败：" + err.message); }
    };
  });
}

function bindCommentInput(p) {
  const inp = $("#cmtInput"), btn = $("#cmtSend");
  if (!inp || !btn) return;
  btn.onclick = async () => {
    const txt = inp.value.trim();
    if (!txt) return;
    const body = { momentId: p.id, content: { text: txt } };
    if (inp.dataset.reply) body.targetCommentId = inp.dataset.reply;
    btn.disabled = true;
    try {
      await write("moment.v1.CommentService/CreateComment", body);
      inp.value = ""; delete inp.dataset.reply;
      inp.placeholder = "说点什么…";
      toast("已发送");
      loadComments(p.id);
    } catch (e) {
      toast("发送失败：" + e.message);
    } finally { btn.disabled = false; }
  };
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); btn.click(); }
  });
}

// ══════════════════════════════════════════
//  动态交互（统一绑定，列表与详情共用）
// ══════════════════════════════════════════
function bindDynamic() {
  // 图片点击 → 放大查看
  $$("#view .img-cell").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = (e) => {
      e.stopPropagation();
      const src = el.dataset.img;
      if (!src) return;
      const box = el.closest(".imgs");
      const all = box ? Array.from(box.querySelectorAll(".img-cell"))
        .map(x => x.dataset.img).filter(Boolean) : [src];
      openLightbox(all, all.indexOf(src));
    };
  });

  // 封面点击 → 看完整原图
  $$("#view .c-cover").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = (e) => {
      e.stopPropagation();
      const src = el.dataset.img;
      if (src) openLightbox([src], 0);
    };
  });

  // 展开全文
  $$("#view .c-more").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = (e) => {
      e.stopPropagation();
      const t = el.previousElementSibling;
      t.classList.toggle("clamp");
      el.textContent = t.classList.contains("clamp") ? "展开全文" : "收起";
    };
  });

  // 点赞
  $$("#view [data-like]").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = async (e) => {
      e.stopPropagation();
      const card = el.closest(".card");
      const id = card && card.dataset.id;
      if (!id) return;
      const on = el.classList.contains("on");
      try {
        await write("moment.v1.MomentService/VoteMoment", {
          momentId: id, voteAction: on ? E.VOTE_CANCEL_LIKE : E.VOTE_LIKE,
        });
        el.classList.toggle("on", !on);
        const n = parseInt((el.textContent.match(/\d+/) || [0])[0], 10);
        el.innerHTML = `${ICON.like} ${Math.max(0, n + (on ? -1 : 1))}`;
        if (S.cache[id]) S.cache[id].liked = !on;
      } catch (err) { toast("操作失败：" + err.message); }
    };
  });

  // 收藏
  $$("#view [data-fav]").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = async (e) => {
      e.stopPropagation();
      const card = el.closest(".card");
      const id = card && card.dataset.id;
      if (!id) return;
      const on = el.classList.contains("on");
      try {
        await write(on ? "moment.v1.FavoriteService/DeleteFavorite" : "moment.v1.FavoriteService/CreateFavorite",
          { momentId: id });
        el.classList.toggle("on", !on);
        const n = parseInt((el.textContent.match(/\d+/) || [0])[0], 10);
        el.innerHTML = `${ICON.star} ${Math.max(0, n + (on ? -1 : 1))}`;
        toast(!on ? "已收藏" : "已取消收藏");
        if (S.cache[id]) S.cache[id].collected = !on;
      } catch (err) { toast("操作失败：" + err.message); }
    };
  });

  // 评论数 → 跳转详情
  $$("#view [data-cmt]").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = (e) => {
      e.stopPropagation();
      const card = el.closest(".card");
      if (card && card.dataset.id) location.hash = "#/moment/" + encodeURIComponent(card.dataset.id);
    };
  });

  // 更多菜单（不感兴趣 / 举报 / 删除）
  $$("#view [data-menu]").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = async (e) => {
      e.stopPropagation();
      const card = el.closest(".card");
      const id = card && card.dataset.id;
      if (!id) return;
      const uid = card.dataset.uid, nm = card.dataset.name;
      openMenu([
        { t: "不感兴趣", fn: async () => {
            try { await write("moment.v1.MuteService/Mute", { objectType: E.MUTE_MOMENT, objectId: id }); }
            catch (err) { toast("服务端失败，仅本地隐藏"); }
            await api("/api/block/add", { userId: uid, name: nm, objectId: id });
            toast("已隐藏该作者的内容"); card.remove();
          } },
        { t: "举报", fn: async () => {
            const reason = prompt("举报原因（可留空）：") || "";
            try {
              await write("moment.v1.ComplaintService/CreateComplaint",
                { objectType: E.COMPLAIN_MOMENT, objectId: id, reason });
              toast("已举报，平台会处理");
            } catch (err) { toast("举报失败：" + err.message); }
          } },
        { t: "复制原文链接", fn: () => {
            navigator.clipboard && navigator.clipboard.writeText(location.origin + location.pathname + "#/moment/" + id);
            toast("已复制");
          } },
      ], e);
    };
  });

  // 删除自己的动态
  $$("#view [data-del]").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = async (e) => {
      e.stopPropagation();
      const card = el.closest(".card");
      const id = card && card.dataset.id;
      if (!id || !confirm("确定删除这条动态？")) return;
      try {
        await write("moment.v1.MomentService/DeleteMoment", { momentId: id });
        toast("已删除");
        location.hash = "#/me";
      } catch (err) { toast("删除失败：" + err.message); }
    };
  });

  // 关注按钮
  $$("#view [data-follow]").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = async (e) => {
      e.stopPropagation();
      const uid = el.dataset.follow;
      const u = findUser(uid);
      if (u.deleted) { toast("该用户已注销"); return; }
      const on = u.isFollowing;
      el.disabled = true;
      try {
        const d = await write("moment.v1.FollowService/ModifyFollow", {
          userId: uid, action: on ? E.UNFOLLOW : E.FOLLOW,
        });
        applyRelation(u, relationOf(d));
        renderFollowBtn(el, u);
        syncRelationUi(u);
        toast(on ? "已取关" : (u.isMutual ? "已互相关注" : "已关注"));
      } catch (err) { toast("操作失败：" + err.message); }
      el.disabled = false;
    };
  });

  // 话题标签
  $$("#view .tag").forEach(el => {
    if (el.tagName === "A") return;
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = (e) => {
      e.stopPropagation();
      const t = el.dataset.tag;
      if (t) location.hash = "#/hashtag/" + encodeURIComponent(t);
    };
  });
  $$("#view .h-row").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = () => {
      const id = el.dataset.hid || el.dataset.hname;
      if (id) location.hash = "#/hashtag/" + encodeURIComponent(id);
    };
  });

  // 通知点击 → 跳详情
  $$("#view .n-row").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = (e) => {
      if (isRawHit(e)) return;
      const mid = el.dataset.mid, uid = el.dataset.uid;
      if (mid) location.hash = "#/moment/" + encodeURIComponent(mid);
      else if (uid) location.hash = "#/user/" + encodeURIComponent(uid);
    };
  });

  // 官方快捷评论：点一下填进输入框
  $$("#view .preset").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = () => {
      const inp = $("#cmtInput");
      if (!inp) return;
      inp.value = el.dataset.preset || "";
      inp.focus();
    };
  });

  // 空内容卡片："重新拉取"
  $$("#view .c-empty-retry").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = async (e) => {
      e.stopPropagation();
      const id = el.dataset.reload;
      if (!id) return;
      el.textContent = "拉取中…";
      try {
        const d = await read("moment.v1.FeedService/GetFeed",
          { feedType: E.FEED_TYPE_MOMENT, feedId: id });
        const m = (d.feed || {}).moment || d.moment;
        if (m) {
          const np = parseMoment({ moment: m });
          if (np.id) {
            S.cache[np.id] = np;
            toast("已拉取到完整内容");
            location.hash = "#/moment/" + encodeURIComponent(id);
            return;
          }
        }
        el.textContent = "服务端仍无内容";
      } catch (err) {
        el.textContent = "拉取失败";
      }
    };
  });

  // 卡片 → 详情（点空白区）
  $$("#view .card").forEach(el => {
    if (el.dataset.bound) return;
    el.dataset.bound = "1";
    el.onclick = (e) => {
      if (isRawHit(e)) return;
      if (el.dataset.id) location.hash = "#/moment/" + encodeURIComponent(el.dataset.id);
    };
  });
}

/** 简易弹出菜单 */
function openMenu(items, ev) {
  const old = document.getElementById("kmenu");
  if (old) old.remove();
  const m = document.createElement("div");
  m.id = "kmenu";
  m.className = "kmenu";
  m.innerHTML = items.map((it, i) => `<div class="kmenu-i" data-i="${i}">${esc(it.t)}</div>`).join("");
  document.body.appendChild(m);
  const x = Math.min(ev.clientX, window.innerWidth - 160);
  m.style.left = x + "px";
  m.style.top = ev.clientY + "px";
  m.querySelectorAll(".kmenu-i").forEach(el => {
    el.onclick = () => { m.remove(); items[+el.dataset.i].fn(); };
  });
  setTimeout(() => {
    document.addEventListener("click", function h() { m.remove(); document.removeEventListener("click", h); });
  }, 0);
}

/** 图片放大查看：支持左右翻页、Esc/点背景关闭 */
function openLightbox(srcs, idx) {
  const old = document.getElementById("klb");
  if (old) old.remove();
  let cur = Math.max(0, idx || 0);
  const box = document.createElement("div");
  box.id = "klb";
  box.className = "klb";
  box.innerHTML = `
    <button class="klb-x" id="klbX">${ICON.close}</button>
    ${srcs.length > 1 ? `<button class="klb-nav klb-prev" id="klbPrev">${ICON.prev}</button>
      <button class="klb-nav klb-next" id="klbNext">${ICON.next}</button>
      <div class="klb-count" id="klbCount"></div>` : ""}
    <img class="klb-img" id="klbImg" src="${esc(srcs[cur])}" referrerpolicy="no-referrer">`;
  document.body.appendChild(box);

  const img = box.querySelector("#klbImg");
  const cnt = box.querySelector("#klbCount");
  const show = () => {
    img.src = srcs[cur];
    if (cnt) cnt.textContent = `${cur + 1} / ${srcs.length}`;
  };
  show();

  const close = () => {
    box.remove();
    document.removeEventListener("keydown", onKey);
  };
  box.querySelector("#klbX").onclick = close;
  box.onclick = (e) => { if (e.target === box) close(); };
  if (srcs.length > 1) {
    box.querySelector("#klbPrev").onclick = (e) => {
      e.stopPropagation(); cur = (cur - 1 + srcs.length) % srcs.length; show();
    };
    box.querySelector("#klbNext").onclick = (e) => {
      e.stopPropagation(); cur = (cur + 1) % srcs.length; show();
    };
  }
  function onKey(e) {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft" && srcs.length > 1) {
      cur = (cur - 1 + srcs.length) % srcs.length; show();
    } else if (e.key === "ArrowRight" && srcs.length > 1) {
      cur = (cur + 1) % srcs.length; show();
    }
  }
  document.addEventListener("keydown", onKey);
}

// ══════════════════════════════════════════
//  视图：本地屏蔽名单
// ══════════════════════════════════════════
async function refreshBlock() {
  const j = await (await fetch("/api/block")).json();
  S.block = j.items || [];
}

// 待发布的图片（每项：{fileId, width, height, preview, status}）
let composeImgs = [];

// 读图片真实宽高（给 CreateFile 的 extra 用）
function imageSize(url) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve({ width: im.naturalWidth || 0, height: im.naturalHeight || 0 });
    im.onerror = () => resolve({ width: 0, height: 0 });
    im.src = url;
  });
}

// 渲染已选图片（本地预览 + 上传状态）
function renderComposeImgs() {
  const box = $("#cvImgs");
  if (!box) return;
  const MAXN = 9;
  box.innerHTML = composeImgs.map((x, i) => `
    <div class="cv-img${x.status === "fail" ? " bad" : ""}">
      <img src="${esc(x.preview)}" alt="">
      ${x.status === "up" ? '<div class="cv-img-mask">上传中…</div>' : ""}
      ${x.status === "ok" ? '<div class="cv-img-ok"><i class="si si-check"></i></div>' : ""}
      ${x.status === "fail" ? '<div class="cv-img-mask bad">失败</div>' : ""}
      <span class="cv-img-x" data-i="${i}">${ICON.close}</span>
    </div>`).join("")
    + (composeImgs.length < MAXN
      ? `<div class="cv-img add" id="cvAddMore">${ICON.plus}<span>${composeImgs.length}/9</span></div>` : "");

  $$("#cvImgs .cv-img-x").forEach(el => {
    if (el.dataset.b) return; el.dataset.b = "1";
    el.onclick = () => {
      composeImgs.splice(Number(el.dataset.i), 1);
      renderComposeImgs();
    };
  });
  const add = $("#cvAddMore");
  if (add) add.onclick = () => $("#cvFile").click();
}

// 选图 → 逐张上传
async function handleComposeFiles(files) {
  const tip = $("#cvUpTip");
  const MAXN = 9;
  const list = Array.from(files || []).filter(f => f && f.type && f.type.indexOf("image/") === 0);
  if (!list.length) return;

  const room = MAXN - composeImgs.length;
  if (room <= 0) { toast("最多 9 张"); return; }
  const use = list.slice(0, room);
  if (list.length > room) toast(`最多 9 张，只取前 ${room} 张`);

  for (const f of use) {
    if (f.size > 10 * 1024 * 1024) { toast(`${f.name} 超过 10MB，跳过`); continue; }
    const preview = URL.createObjectURL(f);
    const item = { fileId: "", width: 0, height: 0, preview, status: "up", name: f.name };
    composeImgs.push(item);
    renderComposeImgs();

    try {
      const sz = await imageSize(preview);
      item.width = sz.width; item.height = sz.height;
      const dataUrl = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(new Error("读取失败"));
        fr.readAsDataURL(f);
      });
      const r = await api("/api/upload", {
        name: f.name, data: dataUrl, width: sz.width, height: sz.height,
      });
      if (!r || !r.ok) throw new Error((r && r.msg) || "上传失败");
      item.fileId = r.fileId || "";
      item.status = "ok";
    } catch (e) {
      item.status = "fail";
      if (tip) tip.textContent = "「" + f.name + "」上传失败：" + e.message;
    }
    renderComposeImgs();
  }

  const okN = composeImgs.filter(x => x.status === "ok").length;
  const failN = composeImgs.filter(x => x.status === "fail").length;
  if (tip && !failN) tip.textContent = okN ? `${okN} 张图片已就绪` : "";
}

// ══════════════════════════════════════════
//  视图：发动态
// ══════════════════════════════════════════
async function viewCompose() {
  composeImgs = [];
  $("#view").innerHTML = `
    <div class="compose-view">
      <div class="sec-hd">发一条动态</div>
      <div class="cv-field">
        <span class="cv-label">标题（可留空）</span>
        <input class="cv-input" id="cvTitle" placeholder="给这条动态起个标题" maxlength="60">
      </div>
      <div class="cv-field">
        <span class="cv-label">正文</span>
        <textarea class="cv-text" id="cvText" placeholder="说点什么…"></textarea>
        <div class="cv-count" id="cvCount">0 / 2000</div>
      </div>
      <div class="cv-field">
        <span class="cv-label">图片（可选，最多 9 张）</span>
        <div class="cv-imgs" id="cvImgs"></div>
        <div class="cv-pick">
          <label class="cv-pick-btn" for="cvFile">${ICON.plus} 选择图片</label>
          <input type="file" id="cvFile" accept="image/*" multiple hidden>
          <span class="cv-pick-tip" id="cvUpTip"></span>
        </div>
      </div>
      <div class="cv-field">
        <span class="cv-label">谁可以看</span>
        <div class="cv-vis">
          <label class="on">
            <input type="radio" name="vis" value="public" checked> 公开
          </label>
          <label>
            <input type="radio" name="vis" value="self"> 仅自己可见
          </label>
        </div>
      </div>
      <div class="cv-acts">
        <button class="btn cv-ok" id="cvSend">发布</button>
        <button class="btn gray" id="cvCancel">取消</button>
      </div>
      <div class="cv-preview" id="cvTip"></div>
    </div>`;

  const title = $("#cvTitle"), text = $("#cvText"), cnt = $("#cvCount"), tip = $("#cvTip");
  const MAX = 2000;

  const fileInp = $("#cvFile");
  if (fileInp) {
    fileInp.onchange = async () => {
      await handleComposeFiles(fileInp.files);
      fileInp.value = "";
    };
  }
  renderComposeImgs();

  text.oninput = () => {
    const n = text.value.length;
    cnt.textContent = n + " / " + MAX;
    cnt.classList.toggle("over", n > MAX);
  };

  $$(".cv-vis label").forEach(lb => {
    const inp = lb.querySelector("input");
    if (!inp) return;
    inp.onchange = () => {
      $$(".cv-vis label").forEach(x => x.classList.remove("on"));
      lb.classList.add("on");
    };
  });

  $("#cvCancel").onclick = () => {
    if ((text.value || "").trim() || (title.value || "").trim()) {
      if (!confirm("放弃这条没发出去的内容？")) return;
    }
    history.back();
  };

  $("#cvSend").onclick = async () => {
    const t = (title.value || "").trim(), v = (text.value || "").trim();
    if (!v) { toast("正文不能为空"); text.focus(); return; }
    if (v.length > MAX) { toast("正文最多 " + MAX + " 字"); return; }
    const visEl = document.querySelector('.cv-vis input[name="vis"]:checked');
    const vis = (visEl && visEl.value === "self") ? E.VIS_SELF : E.VIS_PUBLIC;

    if (composeImgs.some(x => x.status === "up")) {
      toast("还有图片在上传，稍等一下");
      return;
    }
    const btn = $("#cvSend");
    btn.disabled = true; btn.textContent = "发布中…";
    tip.textContent = "";
    try {
      const body = { title: t, text: v, visibility: vis };
      if (composeImgs.length) {
        body.images = composeImgs.map(x => ({
          fileId: x.fileId,
          extra: { width: x.width || 0, height: x.height || 0 },
        }));
      }
      const d = await write("moment.v1.MomentService/CreateMoment", body);
      const m = d && (d.moment || d);
      const mid = m && (m.id || "");
      if (!mid) {
        tip.textContent = "发布成功，但没拿到动态 ID，去推荐流刷新看看";
        btn.disabled = false; btn.textContent = "发布";
        return;
      }
      if (vis === E.VIS_PUBLIC) {
        const p = parseMoment({ moment: m });
        if (p.id) S.cache[p.id] = p;
      }
      composeImgs = [];
      toast("已发布");
      location.hash = "#/moment/" + encodeURIComponent(mid);
    } catch (e) {
      btn.disabled = false; btn.textContent = "发布";
      tip.textContent = "发布失败：" + e.message;
    }
  };
}

async function viewBlock() {
  await refreshBlock();
  if (!(S.route && S.route.view === "block")) return;
  const box = $("#view");
  if (!S.block.length) {
    box.innerHTML = `<div class="empty">还没有屏蔽任何人<br>
      <span style="font-size:12.5px">进到对方主页，点「拉黑」即可</span></div>`;
    return;
  }
  box.innerHTML = `<div class="sec-hd">本地屏蔽名单（${S.block.length}）</div>
    <div class="bl-tip">点 × 解除本地屏蔽。若当初是"不感兴趣"或"拉黑"，
      会同时向服务端撤销（UnMute / UnBlock）。</div>` +
    S.block.map(x => {
      const k = x.userId || "name:" + (x.name || "");
      return `<div class="bl-row">
        ${avatarHtml(x.name || "?", "", "sm")}
        <div class="bl-main">
          <div class="bl-n">${esc(x.name || "(没拿到昵称)")}</div>
          <div class="bl-s">${x.userId ? "ID " + esc(x.userId) : "按昵称匹配"}</div>
        </div>
        <button class="bl-x" data-k="${esc(k)}"
          data-uid="${esc(x.userId || "")}" data-obj="${esc(x.objectId || "")}">${ICON.close}</button>
      </div>`;
    }).join("");
  $$("#view .bl-x").forEach(b => {
    b.onclick = async () => {
      if (b.dataset.obj) {
        try {
          await write("moment.v1.MuteService/UnMute",
            { objectType: E.MUTE_MOMENT, objectId: b.dataset.obj });
        } catch (e) { /* 服务端失败也继续解除本地 */ }
      }
      if (b.dataset.uid) {
        try {
          await write("moment.v1.FollowService/ModifyBlock",
            { userId: b.dataset.uid, action: E.UNBLOCK });
        } catch (e) { /* 忽略 */ }
      }
      await api("/api/block/del", { key: b.dataset.k });
      viewBlock();
      toast("已解除");
    };
  });
}

// ══════════════════════════════════════════
//  视图：账号设置（昵称/头像/配额/订阅/设备）
// ══════════════════════════════════════════
async function viewSettings() {
  $("#view").innerHTML = skel(3);
  const blocks = [];
  const safe = async (label, fn) => {
    try { blocks.push({ label, data: await fn() }); }
    catch (e) { blocks.push({ label, err: e.message }); }
  };

  await safe("当前用户", () =>
    read("kimi.gateway.account.v1.UserService/GetCurrentUser", {}));
  await safe("存储空间", () =>
    read("kimi.gateway.storage.v1.StorageService/GetUserStorageQuota", {}));
  await safe("订阅状态", () =>
    read("kimi.gateway.membership.v2.MembershipService/GetSubscription", {}));
  await safe("用户设置", () =>
    read("kimi.usersetting.v1.UserSettingService/GetUserSetting", {}));
  await safe("登录设备", () =>
    read("kimi.gateway.device.v1.DeviceService/ListDevices", {}));

  $("#view").innerHTML = `<div class="sec-hd">账号信息（只读）</div>` +
    blocks.map(b => b.err
      ? `<div class="card">
           <div class="c-title">${esc(b.label)}</div>
           <div class="err" style="margin:0">拿不到：${esc(b.err)}</div>
         </div>`
      : `<div class="card">
           <div class="c-title">${esc(b.label)}</div>
           <span class="raw-toggle">${ICON.caretR} 查看数据</span>
           <pre class="raw" style="display:none">${esc(JSON.stringify(b.data, null, 2))}</pre>
         </div>`).join("") +
    `<div class="bl-tip" style="margin-top:12px">
       高危操作（改绑手机、注销账号、删设备、退订）已被本地服务禁止，
       这里只做只读展示。
     </div>`;
  bindRawToggle();
}

// ══════════════════════════════════════════
//  路由
// ══════════════════════════════════════════
function parseHash() {
  const h = (location.hash || "#/feed").replace(/^#/, "");
  if (h === "" || h === "/" || h === "/feed") return { view: "feed", key: "feed" };
  if (h === "/mine") return { view: "mine", key: "mine" };
  if (h === "/search") return { view: "search", key: "search", q: "" };
  if (h === "/notify") return { view: "notify", key: "notify" };
  if (h === "/me") return { view: "me", key: "me" };
  if (h === "/compose") return { view: "compose", key: "compose" };
  if (h === "/block") return { view: "block", key: "block" };
  if (h === "/settings") return { view: "settings", key: "settings" };
  let m = h.match(/^\/search\/(.+)$/);
  if (m) return { view: "search", key: "search", q: decodeURIComponent(m[1]) };
  m = h.match(/^\/moment\/(.+)$/);
  if (m) return { view: "moment", key: "moment_" + m[1], id: decodeURIComponent(m[1]) };
  m = h.match(/^\/user\/(.+)$/);
  if (m) return { view: "user", key: "user_" + m[1], id: decodeURIComponent(m[1]) };
  m = h.match(/^\/follows\/(.+)$/);
  if (m) return { view: "follows", key: "follows_" + m[1], id: decodeURIComponent(m[1]) };
  m = h.match(/^\/hashtag\/(.+)$/);
  if (m) return { view: "hashtag", key: "hashtag_" + m[1], id: decodeURIComponent(m[1]) };
  return { view: "feed", key: "feed" };
}

// 底部 tab 的「归属」：只有真正进入某个主 tab 页时才更新。
// 详情页 / 用户主页 / 话题页 / 发文页等非 tab 页沿用最近一次的主 tab，
// 否则从「关注流 / 我 / 通知」点开帖子，指示会被硬映射回「推荐」。
const MAIN_TABS = new Set(["feed", "mine", "search", "notify", "me"]);
let mainTab = "feed";   // 冷启动直接进详情页时的兜底

function syncTab(view) {
  if (MAIN_TABS.has(view)) mainTab = view;
  $$(".tab").forEach(t => t.classList.toggle("on", t.dataset.tab === mainTab));
}

// 列表滚动位置存在哪个 state 上：路由 key 未必等于列表 key
function scrollKeyOf(r) {
  if (!r) return "";
  if (r.view === "user") return "uMoments_" + r.id;
  if (r.view === "search") return searchKey(r.q || "");
  return r.key;
}

// 返回列表页时恢复浏览位置。
// 刚写入 innerHTML / 图片懒加载时页面高度还会长，单帧 scrollTo 会被浏览器
// 钳制到当时的最大滚动值，之后不会自动补 → 表现为"直接回到顶部"。
// 所以连滚几帧，直到位置到位或重试耗尽。
function restoreScroll(key) {
  const st = key ? S.lists[key] : null;
  const y = st && Number.isFinite(st.scroll) && st.scroll > 0 ? st.scroll : 0;
  let tries = 0;
  const apply = () => {
    window.scrollTo(0, y);
    if (++tries < 12 && Math.abs(window.scrollY - y) > 1) requestAnimationFrame(apply);
  };
  requestAnimationFrame(() => requestAnimationFrame(apply));
}

async function router() {
  const r = parseHash();
  const prev = S.route;
  S.route = r;
  // 只有信息流整页是瀑布流容器；进详情/个人页等先撤掉，避免整页被 flex 拉横
  $("#view").classList.remove("wall-view", "tile-wall");

  // 换页就清掉上一页的原始 JSON 缓存，避免长期累积
  if (!prev || prev.key !== r.key) {
    for (const k in RAW_STORE) delete RAW_STORE[k];
  }

  if (prev && prev.key !== r.key) {
    // 在 DOM 被换掉之前记下离开位置；user/search 的列表 key 与路由 key 不同
    listState(scrollKeyOf(prev)).scroll = window.scrollY;
  }

  syncTab(r.view);

  try {
    if (r.view === "feed" || r.view === "mine") {
      const st = listState(r.key);
      if (st.loaded) renderItems(st.items, feedRenderer(), "没有内容");
      else await viewFeed(r.view);
      restoreScroll(scrollKeyOf(r));
      return;
    }
    if (r.view === "search") { await viewSearch(); restoreScroll(scrollKeyOf(r)); return; }
    if (r.view === "notify") {
      clearNotifFlash();                  // 进来看了就算已读，停掉 tab 闪动
      const st = listState("notify");
      if (st.loaded) renderItems(st.items, notifHtml, "还没有通知");
      else await viewNotify();
      renderNotifBar();
      restoreScroll(scrollKeyOf(r));
      return;
    }
    if (r.view === "me") {
      const me = S.me || (S.me = await read("moment.v1.UserService/GetMe", { view: E.VIEW_FULL }));
      const uid = myIdFrom(me);
      if (uid) { location.replace("#/user/" + encodeURIComponent(uid)); return; }
      $("#view").innerHTML = `<div class="err">取不到自己的 userId
        <pre class="raw" style="display:block;max-height:240px">${
          esc(JSON.stringify(me, null, 2))}</pre></div>`;
      return;
    }
    if (r.view === "compose") { await viewCompose(); window.scrollTo(0, 0); return; }
    if (r.view === "block") { await viewBlock(); window.scrollTo(0, 0); return; }
    if (r.view === "settings") { await viewSettings(); window.scrollTo(0, 0); return; }
    if (r.view === "moment") { await viewMoment(r.id); window.scrollTo(0, 0); return; }
    if (r.view === "user") {
      // 每次都重新生成 DOM 并重新绑定（缓存的是数据，不是 innerHTML 字符串）
      await viewUser(r.id);
      restoreScroll(scrollKeyOf(r));
      return;
    }
    if (r.view === "follows") { await viewFollows(r.id); restoreScroll(scrollKeyOf(r)); return; }
    if (r.view === "hashtag") { await viewHashtag(r.id); restoreScroll(scrollKeyOf(r)); return; }
  } catch (e) {
    $("#view").innerHTML = `<div class="err">页面出错：${esc(e.message)}</div>`;
  }
}

// 滚动到底续加载
// 滚动本身只做 rAF 节流 + 重置连续预取计数；真正的判断全在 maybePrefetch。
// 用 passive 监听，避免浏览器为了等我们的回调拖慢滚动。
window.addEventListener("scroll", () => {
  prefetchRuns = 0;   // 用户主动滚动 → 允许再来一轮连续补页
  if (prefetchRaf) return;
  prefetchRaf = requestAnimationFrame(() => {
    prefetchRaf = 0;
    maybePrefetch(false);
  });
}, { passive: true });

// 搜索结果滚动续加载
async function searchAppend(q) {
  if (!q) return;
  const key = searchKey(q);
  await loadPage(key, async (token) => {
    const body = { query: q, pageSize: 20 };
    if (token) body[PT] = token;
    if (searchTab === "user") {
      const d = await read("moment.v1.SearchService/SearchUsers", body);
      return { items: pickList(d, "moment.v1.SearchService/SearchUsers")
        .map(unwrap).map(parseUser), token: d[NPT] || "" };
    }
    if (searchTab === "hashtag") {
      const d = await read("moment.v1.SearchService/SearchHashtags", body);
      return { items: pickList(d, "moment.v1.SearchService/SearchHashtags")
        .map(unwrap).map(parseHashtag), token: d[NPT] || "" };
    }
    const d = await read("moment.v1.SearchService/SearchMoments", body);
    const items = pickList(d, "moment.v1.SearchService/SearchMoments")
      .map(unwrap).map(parseMoment);
    items.forEach(x => { if (x.id) S.cache[x.id] = x; });
    return { items, token: d[NPT] || "" };
  }, searchRenderer(), { append: true, container: "#resultBox" });
}

// ══════════════════════════════════════════
//  通知后台轮询（每 30 秒静默刷新）
//  --------------------------------------------
//  只请求 ListNotification 首页拿最新 id，不碰 S.lists.notify、不重绘 #view，
//  所以不会打断用户正在看的列表、滚动位置或滚动分页游标。
//  有新通知 → 底部「通知」tab 闪动 + 红点；浏览器权限允许时再发系统通知。
//  基线存 localStorage，刷新页面不会把历史通知重新推一遍。
// ══════════════════════════════════════════
const NOTIF_POLL_MS = 30 * 1000;
const NOTIF_BASELINE_KEY = "kimi_notif_baseline";
const NOTIF_PERM_ASKED_KEY = "kimi_notif_perm_asked";
const NOTIF_DESKTOP_TAG = "kimi-new-notification";
let notifPollBusy = false;
let notifBaselineReady = false;
let notifLastPollAt = 0;

/** 与 viewNotify 里 MarkRead 的口径一致：id 是数字串，先比长度再比字典序 */
function notifIdMax(a, b) {
  const A = String(a || ""), B = String(b || "");
  if (!A) return B;
  if (!B) return A;
  if (A.length !== B.length) return A.length > B.length ? A : B;
  return A > B ? A : B;
}
function notifIdGt(a, b) {
  const A = String(a || ""), B = String(b || "");
  if (!A || !B) return !!A;          // 没有基线时任何 id 都算新
  if (A === B) return false;         // 相等绝不能算「更新」，否则会重复推送
  return notifIdMax(A, B) === A;
}
function readNotifBaseline() {
  try { return localStorage.getItem(NOTIF_BASELINE_KEY) || ""; } catch (e) { return ""; }
}
function writeNotifBaseline(id) {
  try { localStorage.setItem(NOTIF_BASELINE_KEY, String(id || "")); } catch (e) { /* 隐私模式 */ }
}

function notifTabEl() {
  return document.querySelector('#tabbar .tab[data-tab="notify"]');
}
/** 闪动状态只在 tab 上加/去 class，不动页面内容 */
function setNotifFlash(on) {
  const t = notifTabEl();
  if (!t) return;
  t.classList.toggle("notify-new", !!on);
  t.title = on ? "有新通知，点击查看" : "通知";
}
function clearNotifFlash() {
  setNotifFlash(false);
  S.notifNew = 0;
}

function desktopPerm() {
  if (!("Notification" in window)) return "unsupported";
  try { return window.Notification.permission; } catch (e) { return "unsupported"; }
}

function notifSummary(items) {
  if (!items.length) return "";
  const first = items[0];
  const who = first.userName || (first.shortId ? "用户 " + first.shortId : "有人");
  if (items.length === 1) {
    const act = notifAction(first.type);
    const extra = tileCut(first.theirComment || first.myComment
      || first.momentTitle || first.momentExcerpt, 60);
    return extra ? `${who} ${act}：${extra}` : `${who} ${act}`;
  }
  return `${who} 等 ${items.length} 条新通知`;
}

/** 一批只发一条系统通知，tag 相同会替换旧的那条，不堆叠 */
function sendDesktopNotification(items) {
  if (desktopPerm() !== "granted" || !items.length) return;
  try {
    const n = new window.Notification("Kimi发现页 · 新通知", {
      body: notifSummary(items),
      tag: NOTIF_DESKTOP_TAG,
      icon: "https://www.kimi.com/pwa-192.png",
    });
    n.onclick = () => {
      try { window.focus(); } catch (e) { /* 忽略 */ }
      clearNotifFlash();
      location.hash = "#/notify";
      try { n.close(); } catch (e) { /* 忽略 */ }
    };
  } catch (e) { /* 某些平台会拒绝构造：忽略即可，tab 闪动仍在 */ }
}

async function pollNotifications() {
  if (notifPollBusy) return;
  notifPollBusy = true;
  try {
    const d = await read("moment.v1.NotificationService/ListNotification", { limit: 30 });
    const idx = buildNotifIndex(d);
    const items = (d.notifications || [])
      .map(n => parseNotification(n, idx))
      .filter(n => n.id);
    notifLastPollAt = Date.now();

    const newest = items.reduce((m, n) => notifIdMax(m, n.id), "");
    const base = readNotifBaseline();

    // 第一次运行且本地没有基线：只建立基线，不把历史通知当成新的推一遍
    if (!notifBaselineReady && !base) {
      if (newest) writeNotifBaseline(newest);
      notifBaselineReady = true;
      return;
    }
    notifBaselineReady = true;
    const fresh = items.filter(n => notifIdGt(n.id, base));
    if (newest) writeNotifBaseline(newest);
    if (!fresh.length) return;

    S.notifNew = (S.notifNew || 0) + fresh.length;
    setNotifFlash(true);
    sendDesktopNotification(fresh);
  } catch (e) {
    // 静默：网络 / 凭证异常都不打扰用户，下次轮询自动重试
  } finally {
    notifPollBusy = false;
  }
}

/** 浏览器要求权限必须在用户手势里申请：首次点「通知」tab 时问一次 */
async function requestNotifPermission() {
  const cur = desktopPerm();
  if (cur === "unsupported" || cur === "granted") return;
  try {
    const r = window.Notification.requestPermission();
    if (r && typeof r.then === "function") await r;
  } catch (e) { /* 忽略 */ }
  try { localStorage.setItem(NOTIF_PERM_ASKED_KEY, "1"); } catch (e2) { /* 忽略 */ }
  renderNotifBar();
  setTimeout(renderNotifBar, 600);   // 兼容老式 callback 版
}
function maybeAskNotifPermission() {
  if (desktopPerm() !== "default") return;
  let asked = false;
  try { asked = localStorage.getItem(NOTIF_PERM_ASKED_KEY) === "1"; } catch (e) { /* 忽略 */ }
  if (asked) return;
  requestNotifPermission();
}

/** 通知页顶部的权限状态条（只在通知页插入，不依赖 loadPage） */
function renderNotifBar() {
  // 授权是异步的，别把状态条插到已经切走的页面上
  if (!S.route || S.route.view !== "notify") return;
  const view = $("#view");
  if (!view) return;
  const old = document.getElementById("notifPermBar");
  if (old) old.remove();
  const perm = desktopPerm();
  if (perm === "unsupported") return;
  let text = "", btn = "";
  if (perm === "default") {
    text = "开启桌面通知后，有新消息会用系统通知提醒";
    btn = `<button class="nperm-btn" id="notifPermBtn">开启桌面通知</button>`;
  } else if (perm === "granted") {
    text = "桌面通知已开启 · 每 30 秒自动检查新通知";
  } else {
    text = "浏览器已拦截桌面通知，可在站点设置里改成「允许」";
  }
  const el = document.createElement("div");
  el.id = "notifPermBar";
  el.className = "nperm-bar";
  el.innerHTML = `<i class="si si-bell nperm-ic"></i>`
    + `<span class="nperm-t">${esc(text)}</span>${btn}`;
  view.insertAdjacentElement("afterbegin", el);
  const b = document.getElementById("notifPermBtn");
  if (b) b.onclick = () => requestNotifPermission();
}

function startNotifPolling() {
  // 立即跑一次：无基线则建基线，有基线则把离开期间积累的新通知提示出来
  pollNotifications();
  setInterval(pollNotifications, NOTIF_POLL_MS);
  // 后台标签页的 setInterval 会被浏览器节流到 ≥1 分钟，切回来立刻补一次
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - notifLastPollAt > 5000) pollNotifications();
  });
  const t = notifTabEl();
  if (t) t.addEventListener("click", () => {
    clearNotifFlash();
    maybeAskNotifPermission();
  });
}

// 通知滚动续加载（idLt 游标）
async function viewNotifyAppend() {
  const st = S.lists.notify;
  const cursor = st && st.token;
  if (!cursor) return;
  await loadPage("notify", async () => {
    const d = await read("moment.v1.NotificationService/ListNotification",
      { limit: 30, idLt: cursor });
    const idx = buildNotifIndex(d);
    const items = (d.notifications || []).map(n => parseNotification(n, idx));
    const last = items.length ? items[items.length - 1].id : "";
    return { items, token: (items.length >= 30 && last) ? last : "" };
  }, notifHtml, { append: true });
  fillNotifNames();
}

async function viewFeedAppend(kind) {
  const key = kind === "mine" ? "mine" : "feed";
  const category = kind === "mine" ? E.FEED_FOLLOW : E.FEED_RECOMMEND;
  let uid = "";
  if (kind === "mine") uid = myId();
  await loadPage(key, async (token) => {
    const body = { pageSize: 20, category };
    if (kind === "mine" && uid) body.userId = uid;
    if (token) body[PT] = token;
    const d = await read("moment.v1.FeedService/ListFeeds", body);
    const items = pickList(d, "moment.v1.FeedService/ListFeeds")
      .map(f => (f && f.moment) || f)
      .map(parseMoment).filter(x => x.id || x.title || x.excerpt);
    items.forEach(x => { if (x.id) S.cache[x.id] = x; });
    return { items, token: d[NPT] || "" };
  }, feedRenderer(), { append: true });
}

// 窗口宽度变化（含侧栏/缩放）重新分列，已加载的卡片不重新请求
let wallResizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(wallResizeTimer);
  wallResizeTimer = setTimeout(() => {
    $$(".tile-wall").forEach(box => wallPlace(box, [], "relayout"));
  }, 160);
});

// ══════════════════════════════════════════
//  启动
// ══════════════════════════════════════════
async function checkGate() {
  const s = await (await fetch("/api/status")).json();
  const el = $("#status");
  if (s.logged) {
    el.textContent = "已登录 · " + Math.floor(s.expireIn / 60) + "分钟";
    el.className = "ok";
    $("#gate").classList.add("hidden");
    return true;
  }
  el.textContent = "未登录";
  el.className = "bad";
  $("#gate").classList.remove("hidden");
  $("#gateStep").innerHTML = `
    <ol>
      <li>在浏览器打开 <code>kimi.com</code> 正常登录</li>
      <li>油猴脚本会自动把凭证送到本地服务</li>
      <li>回来点下面的按钮</li>
    </ol>
    <div class="warn">凭证只保存在你本机的 <code>token.json</code>，不会上传。</div>
    <button class="btn" onclick="location.reload()">我登录好了，刷新</button>`;
  return false;
}

(async function init() {
  // hash 导航的滚动位置由我们自己管，关掉浏览器的自动恢复，
  // 否则 history.back() 时它会先滚一次，和 restoreScroll 互相打架
  try { history.scrollRestoration = "manual"; } catch (e) { /* 忽略 */ }

  // 主题优先初始化，未登录也能切换
  initTheme();

  window.addEventListener("hashchange", router);
  if (!(await checkGate())) return;
  try { S.me = await read("moment.v1.UserService/GetMe", { view: E.VIEW_FULL }); } catch (e) { /* 忽略 */ }
  await refreshBlock();
  await router();
  startNotifPolling();   // 30 秒静默检查新通知（只影响 tab 与系统通知）
})();