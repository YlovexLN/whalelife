/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

// 新控制台把可回归的判定抽到 frontend/src/lib 下的纯模块，这里直接验证同一份代码。
const drafts = await import(new URL("../frontend/src/lib/chat-drafts.ts", import.meta.url).href);
const paging = await import(new URL("../frontend/src/lib/paging.ts", import.meta.url).href);
const storePlan = await import(new URL("../frontend/src/lib/store-plan.ts", import.meta.url).href);
const contextFormat = await import(new URL("../frontend/src/lib/context-format.ts", import.meta.url).href);
const templates = await import(new URL("../frontend/src/lib/provider-templates.ts", import.meta.url).href);
const settingsSync = await import(new URL("../frontend/src/lib/settings-sync.ts", import.meta.url).href);
const sessionInit = await import(new URL("../frontend/src/lib/legacy-session.ts", import.meta.url).href);

const image = (id: string) => ({ id, name: id + ".png", mimeType: "image/png", size: 4, dataUrl: "data:image/png;base64,AA==", base64: "AA==" });

test("聊天草稿按会话隔离，切换会话不会把 A 的文字和图片带进 B", () => {
  const map = new Map();
  drafts.stashDraft(map, "A", { text: "给 A 的草稿", attachments: [image("a1")] });
  assert.deepEqual(map.get("A")?.text, "给 A 的草稿");
  assert.equal(drafts.readDraft(map, "B").text, "");
  assert.deepEqual(drafts.readDraft(map, "B").attachments, []);
  const back = drafts.readDraft(map, "A");
  assert.equal(back.text, "给 A 的草稿");
  assert.equal(back.attachments.length, 1);
  // 读出的数组是副本：继续编辑不会改到已存的草稿。
  back.attachments.push(image("a2"));
  assert.equal(drafts.readDraft(map, "A").attachments.length, 1);
  // 草稿清空后删除，避免切回还留着旧内容。
  drafts.stashDraft(map, "A", { text: "", attachments: [] });
  assert.equal(map.has("A"), false);
  assert.deepEqual(drafts.readDraft(map, "A"), { text: "", attachments: [] });
});

test("待确认轮次按 clientId 去重、限制上限，并在历史落库后自动清理", () => {
  let state = {};
  const entry = (clientId: string, text = "图") => ({ clientId, text, at: 1, images: [image(clientId)] });
  state = drafts.rememberPendingRound(state, "A", entry("c1"), 5);
  state = drafts.rememberPendingRound(state, "A", entry("c1", "改过的配文"), 5);
  assert.equal(drafts.pendingFor(state, "A").length, 1, "同一轮重复回调只占一条");
  assert.equal(drafts.pendingFor(state, "A")[0].text, "改过的配文");
  for (const id of ["c2", "c3", "c4", "c5"]) state = drafts.rememberPendingRound(state, "A", entry(id), 5);
  assert.equal(drafts.pendingFor(state, "A").length, 5);
  assert.equal(drafts.pendingLimitReached(state, "A", 5), true);
  assert.equal(drafts.pendingLimitReached(state, "A", 5, "c1"), false, "同一次发送的重试不受上限影响");
  const overflow = drafts.rememberPendingRound(state, "A", entry("c6"), 5);
  assert.equal(overflow, state, "超出上限不再写入");
  // 历史里出现 c1、c3：对应轮次已落库，其余继续保留。
  const landed = drafts.landedExternalIds([
    { type: "message", role: "user", session: "A", external_message_id: "c1" },
    { type: "message", role: "user", session: "A", external_message_id: "c3" },
    { type: "message", role: "user", session: "A" },
    null,
  ], "A");
  assert.deepEqual([...landed], ["c1", "c3"]);
  state = drafts.reconcilePending(state, "A", landed);
  assert.deepEqual(drafts.pendingFor(state, "A").map((item: any) => item.clientId), ["c2", "c4", "c5"]);
  const cleared = drafts.clearPendingRound(state, "A", "c2");
  assert.deepEqual(drafts.pendingFor(cleared, "A").map((item: any) => item.clientId), ["c4", "c5"]);
  assert.equal(drafts.clearPendingRound(cleared, "A")["A"], undefined, "丢弃整会话时不留下空数组");
});

test("本轮补充按 messageId 回显：已落库用历史行，未落库保留本地回显", () => {
  const local = [
    { key: "n_web_1", nudge: true, externalId: "web_1", text: "已落库的补充" },
    { key: "n_web_2", nudge: true, externalId: "web_2", text: "未落库的补充" },
    { key: "m1", text: "历史消息" },
  ];
  const rows = [
    { key: "m1", text: "历史消息" },
    { key: "reply", text: "回复" },
  ];
  const merged = drafts.reconcileEchoes(rows, local, new Set(["web_1"]));
  assert.deepEqual(merged.map((item: any) => item.key), ["m1", "reply", "n_web_2"]);
  const none = drafts.reconcileEchoes(rows, local, new Set(["web_1", "web_2"]));
  assert.deepEqual(none.map((item: any) => item.key), ["m1", "reply"], "都落库后不再重复显示");
});

test("社区安装计划必须与目录条目同仓库并带版本与计划键", () => {
  const entry = { id: "paper", repository: "https://github.com/example/paper" };
  const plan = { id: "paper", repository: entry.repository, action: "install", version: "1.2.0", planKey: "key" };
  assert.deepEqual(storePlan.communityPlanFor(entry, [plan]), plan);
  // 同 ID 异仓库：不能把别的仓库的计划挂到本条目上。
  assert.equal(storePlan.communityPlanFor(entry, [{ ...plan, repository: "https://github.com/other/paper" }]), null);
  assert.equal(storePlan.communityPlanFor(entry, [{ ...plan, repository: "" }]), null);
  assert.equal(storePlan.communityPlanFor({ id: "paper" }, [plan]), null, "目录缺少仓库信息时无法证明一致");
  assert.equal(storePlan.communityPlanFor(entry, [{ ...plan, version: "" }]), null);
  assert.equal(storePlan.communityPlanFor(entry, [{ ...plan, planKey: "" }]), null);
  assert.equal(storePlan.communityPlanFor(entry, [{ ...plan, id: "other" }]), null);
  // 已安装 / 被阻止的计划不需要版本与计划键，但仍要同仓库。
  const installed = { ...plan, action: "installed", version: null, planKey: "" };
  assert.deepEqual(storePlan.communityPlanFor(entry, [installed]), installed);
});

test("同 ID 异仓库：冲突条目不再单列计划卡，也不提供一键安装", () => {
  const entry = { id: "paper", repository: "https://github.com/example/paper" };
  const same = { id: "paper", repository: entry.repository, action: "install", version: "1.2.0", planKey: "key" };
  const other = { ...same, repository: "https://github.com/other/paper" };
  assert.equal(storePlan.repositoryConflictIds([entry], [same]).size, 0);
  assert.deepEqual([...storePlan.repositoryConflictIds([entry], [other])], ["paper"]);
  assert.deepEqual([...storePlan.repositoryConflictIds([entry], [same, other])], ["paper"]);
  // 目录里没有该条目时不算冲突（允许展示本机/已下架计划）。
  assert.equal(storePlan.repositoryConflictIds([], [other]).size, 0);
});

test("更新通知必须同仓库、同已装版本，异仓更新不挂到卡片上", () => {
  const repo = "https://github.com/example/paper";
  const notice = { id: "paper", runtimeId: "paper", repository: repo, installedVersion: "1.2.0", source: "community" as const };
  assert.equal(storePlan.matchingUpdate([notice], "community", "paper", "paper", repo, "1.2.0"), notice);
  // 同 ID 异仓库：乙仓库的更新不能挂到甲仓库的卡片上。
  assert.equal(storePlan.matchingUpdate([{ ...notice, repository: "https://github.com/other/paper" }], "community", "paper", "paper", repo, "1.2.0"), null);
  // 已装版本不一致时不挂更新（版本已变化或卡片数据过期）。
  assert.equal(storePlan.matchingUpdate([notice], "community", "paper", "paper", repo, "1.1.0"), null);
  // 来源不同的更新互不匹配。
  assert.equal(storePlan.matchingUpdate([{ ...notice, source: "official" as const }], "community", "paper", "paper", repo, "1.2.0"), null);
  // 缺少仓库信息时无法证明一致，也不匹配。
  assert.equal(storePlan.matchingUpdate([{ ...notice, repository: "" }], "community", "paper", "paper", repo, "1.2.0"), null);
});

test("卸载预览列出备份文件数、备份目录与额外添加的子插件", () => {
  const notes = storePlan.removalBackupNotes({
    directory: ".artifacts/plugin-uninstall-backups/x",
    fileCount: 12,
    extraPlugins: [{ id: "studio/extra", name: "额外工坊" }, { id: "studio/anonymous" }],
  });
  assert.equal(notes.length, 2);
  assert.match(notes[0], /先备份 12 个程序文件/);
  assert.match(notes[0], /备份目录 \.artifacts\/plugin-uninstall-backups\/x/);
  assert.match(notes[1], /额外添加的子插件也会备份并卸载：额外工坊、studio\/anonymous/);
  assert.deepEqual(storePlan.removalBackupNotes(null), []);
  assert.deepEqual(storePlan.removalBackupNotes({ fileCount: null }), []);
  assert.deepEqual(storePlan.removalBackupNotes({ fileCount: 1, extraPlugins: [] }).length, 1);
});

test("记忆检索分页：页码省略、偏移换算与每页条数边界", () => {
  assert.deepEqual(paging.pageNumbers(1, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(paging.pageNumbers(5, 20), [1, 4, 5, 6, 20]);
  assert.deepEqual(paging.pageNumbers(1, 20), [1, 2, 20]);
  assert.deepEqual(paging.pageNumbers(20, 20), [1, 19, 20]);
  assert.deepEqual(paging.pageNumbers(1, 0), []);
  assert.equal(paging.pageForOffset(0, 25), 1);
  assert.equal(paging.pageForOffset(50, 25), 3);
  assert.equal(paging.offsetForPage(3, 25), 50);
  assert.equal(paging.offsetForPage(0, 25), 0);
  for (const bad of [0, -1, 101, 1.5, NaN, "25", null, undefined])
    assert.equal(paging.normalizePageSize(bad), paging.DEFAULT_PAGE_SIZE, String(bad));
  assert.equal(paging.normalizePageSize(100), 100);
  assert.equal(paging.normalizePageSize(1), 1);
  assert.equal(paging.isValidPageSize(50), true);
});

test("内置服务模板覆盖旧控制台入口，并带上 #87 的 Claude 原生接口说明", () => {
  const ids = templates.PROVIDER_TEMPLATES.map((item: any) => item.id);
  for (const id of ["dashscope", "bailian-chat", "zhipu", "openai", "gemini", "claude", "local", "custom", "plugin"])
    assert.ok(ids.includes(id), id);
  const dashscope = templates.templateById("dashscope");
  assert.equal(dashscope.protocol, "dashscope");
  assert.deepEqual(dashscope.types, ["embedding"]);
  const claude = templates.templateById("claude");
  assert.equal(claude.baseUrl, "https://api.anthropic.com/v1");
  assert.match(claude.note, /原生 Messages 接口并开启提示缓存/);
  assert.doesNotMatch(claude.note, /兼容接口不支持提示缓存/);
  const plugin = templates.templateById("plugin");
  assert.equal(plugin.protocol, "custom");
  assert.equal(templates.templateById("missing"), null);
  // 每个模板的第一个类型都必须是合法模型类型，模板新建草稿会用它。
  const validTypes = ["chat", "embedding", "rerank", "image", "stt", "tts", "custom"];
  for (const template of templates.PROVIDER_TEMPLATES)
    assert.ok(validTypes.includes(template.types[0]), template.id);
});

test("美元参考费用显示 $ 且不伪造分时段，人民币仍显示低峰时段", () => {
  const base = () => ({
    id: "s1",
    name: "会话",
    model: { name: "claude-synthetic", context_window: 10000 },
    context_estimate: { input_tokens: 3000, reserved_output_tokens: 1000, total_tokens: 4000, percent: 40, source: "estimate" },
    usage: {
      input_tokens: 2000, output_tokens: 100, used_tokens: 2100, measured_at: "2026-12-14T00:00:00Z",
      cache: { hit_tokens: 1500, miss_tokens: 500, hit_percent: 75 },
      cost: { currency: "USD", amount: 0.0185022, min: 0.0185022, max: 0.0185022, price_date: "2026-12-14", basis: "reference" },
    },
  });
  const usd = contextFormat.describeContextMeter(base());
  assert.ok(usd.metrics.costLabel.endsWith("估算$0.018502"), usd.metrics.costLabel);
  assert.match(usd.metrics.costDetail, /参考费用：\$0\.018502；参考价日期 2026-12-14。/);
  assert.doesNotMatch(usd.metrics.costDetail, /低峰时段|高峰|undefined/);
  const cny = contextFormat.describeContextMeter({
    ...base(),
    usage: { ...base().usage, cost: { currency: "CNY", amount: 0.5, min: 0.5, max: 0.5, price_date: "2026-12-14", period: "off_peak", basis: "reference" } },
  });
  assert.match(cny.metrics.costDetail, /参考费用：¥0\.5；参考价日期 2026-12-14 · 低峰时段/);
  const peak = contextFormat.describeContextMeter({
    ...base(),
    usage: { ...base().usage, cost: { currency: "CNY", amount: 0.5, min: 0.5, max: 0.5, price_date: "2026-12-14", period: "standard", basis: "reference" } },
  });
  assert.match(peak.metrics.costDetail, /高峰或节假日/);
});

test("补充消息按会话持久化：断线/重载转待确认，历史落库后仅核销对应会话", () => {
  let list: any[] = [];
  list = drafts.recordPendingNudge(list, { session: "A", messageId: "nudge_1234567890ab", text: "给 A 的补充", status: "sending" });
  list = drafts.recordPendingNudge(list, { session: "B", messageId: "nudge_abcdef123456", text: "给 B 的补充", status: "failed" });
  // sending 在发送中不显示在待恢复区，仅 failed/unknown 展示。
  assert.equal(drafts.visiblePendingNudges(list, "A").length, 0);
  assert.equal(drafts.visiblePendingNudges(list, "B").length, 1);
  // 断线后 sending 转 unknown，重载反序列化同样转为 unknown 并过滤非法条目。
  const disconnected = drafts.markSendingNudgesUnknown(list);
  assert.equal(drafts.visiblePendingNudges(disconnected, "A")[0].status, "unknown");
  const reloaded = drafts.parsePendingNudges(JSON.stringify([
    ...list,
    { session: "A", messageId: "nudge_1234567890ab", text: "重复ID应去重", status: "failed" },
    { session: "", messageId: "nudge_bad000000000", text: "无会话", status: "failed" },
    { session: "A", messageId: "bad", text: "非法ID", status: "failed" },
  ]));
  assert.equal(reloaded.length, 2);
  assert.equal(reloaded[0].status, "unknown");
  assert.equal(reloaded[1].status, "failed");
  // 在会话 B 拉到 A 的 messageId 不得误核销 A；只在会话 A 拉到时才核销。
  const stillHasA = drafts.reconcilePendingNudges(reloaded, "B", new Set(["nudge_1234567890ab"]));
  assert.equal(stillHasA.length, 2);
  const reconciled = drafts.reconcilePendingNudges(stillHasA, "A", new Set(["nudge_1234567890ab"]));
  assert.deepEqual(reconciled.map((item: any) => item.messageId), ["nudge_abcdef123456"]);
});

test("待确认附件沿用旧控制台的共用格式：图片只存一份 dataUrl，单条旧记录也能读回", () => {
  const legacy = JSON.stringify({
    A: {
      text: "旧版配文",
      images: [{ mimeType: "image/png", dataUrl: "data:image/png;base64,AA==" }],
      at: 100,
      clientId: null,
    },
  });
  const parsed = drafts.parsePendingRounds(legacy);
  assert.equal(parsed.A.length, 1);
  assert.equal(parsed.A[0].text, "旧版配文");
  assert.equal(parsed.A[0].clientId, "");
  assert.equal(parsed.A[0].images[0].dataUrl, "data:image/png;base64,AA==");
  assert.equal(parsed.A[0].images[0].base64, "AA==");
  const serialized = drafts.serializePendingRounds(parsed);
  assert.doesNotMatch(serialized, /"base64"/);
  const raw = JSON.parse(serialized);
  assert.equal(raw.A[0].images[0].dataUrl, "data:image/png;base64,AA==");
  assert.equal(raw.A[0].images[0].mimeType, "image/png");
  assert.equal(raw.A[0].clientId, null);
  // 旧控制台读得懂：text 是字符串，images 每项都有 dataUrl 与 mimeType。
  assert.equal(typeof raw.A[0].text, "string");
  assert.ok(raw.A[0].images.every((item: any) => typeof item.dataUrl === "string" && typeof item.mimeType === "string"));
  // 往返后内容不丢。
  const round = drafts.parsePendingRounds(serialized);
  assert.equal(round.A[0].images[0].dataUrl, parsed.A[0].images[0].dataUrl);
  // 合并上一版专用 key 的记录：同 clientId 去重，新条目追加。
  const merged = drafts.mergePendingRounds(parsed, {
    A: [
      { clientId: "", text: "旧版配文", at: 100, images: parsed.A[0].images },
      { clientId: "web_round2", text: "另一条", at: 200, images: [image("m2")] },
    ],
  });
  assert.equal(merged.A.length, 2);
  assert.equal(merged.A[1].clientId, "web_round2");
});

test("设置草稿比较：未改动的分区可整体刷新，草稿被别窗口改动时判为冲突", () => {
  const base = settingsSync.networkDraftFrom({ enabled: false, url: " ", no_proxy: "localhost", download_mode: "github", mirror_url: "" });
  assert.equal(base.download_mode, "github");
  const unknownMode = settingsSync.networkDraftFrom({ download_mode: "nope" });
  assert.equal(unknownMode.download_mode, "multi");
  assert.equal(settingsSync.sameNetworkDraft(base, { ...base, url: "", no_proxy: " localhost " }), true);
  assert.equal(settingsSync.sameNetworkDraft(base, { ...base, download_mode: "multi" }), false);
  const access = { lanEnabled: false, address: "192.168.2.13", interfaces: [{ address: "192.168.2.13" }] };
  assert.equal(settingsSync.sameAccessSettings(access, { ...access, lanEnabled: true }), false);
  assert.equal(settingsSync.sameAccessSettings(access, { ...access }), true);
  const unavailable = settingsSync.accessSettingsState({ lanEnabled: true, address: "10.0.0.1", interfaces: [] });
  assert.equal(unavailable.address, "");
  assert.equal(unavailable.lanEnabled, true);
});

test("首次会话迁移只接受合法的 whaleSession，无效值不交给主干", () => {
  const store = (value: string | null) => ({ getItem: () => value });
  assert.equal(sessionInit.readLegacySessionId(store("web_abc_123")), "web_abc_123");
  assert.equal(sessionInit.readLegacySessionId(store("bad id with space")), "");
  assert.equal(sessionInit.readLegacySessionId(store(null)), "");
  assert.equal(sessionInit.readLegacySessionId(null), "");
});

test("待确认附件暂存：超限或空间只够文字时只降级未落盘新轮次，已存旧图不受损", () => {
  const createStorage = (maxChars = Infinity) => {
    const map = new Map<string, string>();
    return {
      map,
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        let total = value.length;
        for (const [k, v] of map.entries()) if (k !== key) total += v.length;
        if (total > maxChars) throw new Error("QuotaExceededError");
        map.set(key, value);
      },
      removeItem: (key: string) => { map.delete(key); },
    };
  };

  // 场景一：新一轮两张大图超 4MiB 限制，降级后写入配文 + imagesDegraded，内存仍保原图。
  const s1 = createStorage();
  const bigData = "data:image/png;base64," + "A".repeat(2200);
  const bigRound = {
    clientId: "web_big1",
    text: "两张大图的配文",
    at: 200,
    images: [
      { id: "b1", name: "1.png", mimeType: "image/png", size: 2000, dataUrl: bigData, base64: "A".repeat(2200) },
      { id: "b2", name: "2.png", mimeType: "image/png", size: 2000, dataUrl: bigData, base64: "A".repeat(2200) },
    ],
  };
  const r1 = drafts.persistPendingRounds({ A: [bigRound] }, s1, 4000, { newest: bigRound });
  assert.equal(r1.ok, true);
  assert.equal((bigRound as any).imagesDegraded, true);
  assert.equal(bigRound.images.length, 2, "内存副本仍保留原图以便本页跨菜单恢复");
  const stored1 = drafts.parsePendingRounds(s1.getItem(drafts.PENDING_SHARED_KEY));
  assert.equal(stored1.A[0].text, "两张大图的配文");
  assert.equal(stored1.A[0].images.length, 0);
  assert.equal(stored1.A[0].imagesDegraded, true);

  // 场景二：已存一轮小图，存储剩余空间只够文字；新轮次触发配额错后仅降级新轮次，旧图完整保留。
  const smallRound = { clientId: "web_old1", text: "旧图", at: 100, images: [image("old1")] };
  const baseSerialized = drafts.serializePendingRounds({ A: [smallRound] });
  const s2 = createStorage(baseSerialized.length + 300);
  s2.setItem(drafts.PENDING_SHARED_KEY, baseSerialized);
  const nextRound = {
    clientId: "web_new2",
    text: "新配文",
    at: 200,
    images: [{ id: "n1", name: "n.png", mimeType: "image/png", size: 600, dataUrl: "data:image/png;base64," + "B".repeat(600), base64: "B".repeat(600) }],
  };
  const r2 = drafts.persistPendingRounds({ A: [smallRound, nextRound] }, s2, 4 * 1024 * 1024, { newest: nextRound });
  assert.equal(r2.ok, true);
  assert.equal((smallRound as any).imagesDegraded, undefined, "已存好的旧图不被降级");
  assert.equal((nextRound as any).imagesDegraded, true);
  assert.equal(nextRound.images.length, 1);
  const stored2 = drafts.parsePendingRounds(s2.getItem(drafts.PENDING_SHARED_KEY));
  assert.equal(stored2.A.length, 2);
  assert.equal(stored2.A[0].images[0].dataUrl, smallRound.images[0].dataUrl);
  assert.equal(stored2.A[1].images.length, 0);
  assert.equal(stored2.A[1].text, "新配文");
  assert.equal(stored2.A[1].imagesDegraded, true);

  // 场景三：空间完全耗尽时写入失败，保留原记录与上一版专用 key 不动。
  const s3 = createStorage(baseSerialized.length + 10);
  s3.setItem(drafts.PENDING_SHARED_KEY, baseSerialized);
  s3.map.set(drafts.PENDING_LEGACY_NEW_KEY, baseSerialized);
  const r3 = drafts.persistPendingRounds({ A: [smallRound, nextRound] }, s3, 4 * 1024 * 1024, {
    newest: nextRound,
    hadLegacyKey: true,
  });
  assert.equal(r3.ok, false);
  assert.equal(r3.legacyRemoved, false);
  assert.equal(s3.getItem(drafts.PENDING_SHARED_KEY), baseSerialized);
  assert.equal(s3.getItem(drafts.PENDING_LEGACY_NEW_KEY), baseSerialized);
});

test("补充消息历史核销只认本会话的网页用户行，不误认 QQ 与助手消息", () => {
  const id = "nudge_1234567890ab";
  const valid = { type: "message", role: "user", text: "补充", origin: { channel: "web" }, external_message_id: id };
  const wrongRole = { ...valid, role: "assistant" };
  const wrongChannel = { ...valid, origin: { channel: "qq" } };
  const conflictChannel = { ...valid, channel: "qq" };
  const plainChannelWeb = { type: "message", role: "user", text: "补充", channel: "web", external_message_id: id };
  const noChannel = { type: "message", role: "user", text: "补充", external_message_id: id };

  assert.equal(drafts.landedWebNudgeIds([wrongRole, wrongChannel, conflictChannel, noChannel]).size, 0);
  assert.deepEqual([...drafts.landedWebNudgeIds([wrongRole, wrongChannel, valid])], [id]);
  assert.deepEqual([...drafts.landedWebNudgeIds([plainChannelWeb])], [id]);

  // 待确认图文仍按用户行校验（不认助手行与其他渠道行）。
  const webMsg = { type: "message", role: "user", origin: { channel: "web" }, external_message_id: "web_round1" };
  const qqMsg = { type: "message", role: "user", origin: { channel: "qq" }, external_message_id: "web_round2" };
  const botMsg = { type: "message", role: "assistant", origin: { channel: "web" }, external_message_id: "web_round3" };
  assert.deepEqual([...drafts.landedExternalIds([webMsg, qqMsg, botMsg])], ["web_round1"]);
});

test("纯文字失败不生成待确认轮次，带图发送才记录", () => {
  assert.equal(drafts.pendingRoundForSend({ clientMessageId: "web_t1", text: "纯文字", images: [] }), null);
  assert.equal(drafts.pendingRoundForSend(null), null);
  const recorded = drafts.pendingRoundForSend({ clientMessageId: "web_t2", text: "看图", images: [image("p1")] }, 1234);
  assert.deepEqual(recorded, { clientId: "web_t2", text: "看图", at: 1234, images: [image("p1")] });
  // 已降级、只存配文和 imagesDegraded 的既有记录仍可被记住与解析，保持“确实发过图片”的语义。
  const stored = JSON.stringify({ A: [{ clientId: "web_t3", text: "只剩配文", at: 1, images: [], imagesDegraded: true }] });
  const parsed = drafts.parsePendingRounds(stored);
  assert.equal(parsed.A.length, 1);
  assert.equal(parsed.A[0].text, "只剩配文");
  assert.equal(parsed.A[0].imagesDegraded, true);
  // 连续五条纯文字失败不占名额，之后带图发送仍可正常记录。
  let state = {};
  for (let i = 0; i < 5; i += 1) {
    const entry = drafts.pendingRoundForSend({ clientMessageId: "web_pure" + i, text: "失败", images: [] });
    if (entry) state = drafts.rememberPendingRound(state, "A", entry, 5);
  }
  assert.deepEqual(state, {});
  assert.equal(drafts.pendingLimitReached(state, "A", 5), false);
});

test("恢复配文整段相等才去重，包含子串但语义不同的草稿另起一行追加", () => {
  assert.equal(drafts.composeRestoredCaption("暂不允许发布", "允许发布"), "暂不允许发布\n允许发布");
  assert.equal(drafts.composeRestoredCaption("", "允许发布"), "允许发布");
  assert.equal(drafts.composeRestoredCaption("   ", "允许发布"), "允许发布");
  assert.equal(drafts.composeRestoredCaption("允许发布", "允许发布"), "允许发布");
  assert.equal(drafts.composeRestoredCaption("已有草稿", ""), "已有草稿");
});

test("历史核对拒绝其他会话、其他渠道与缺少 role/type 的行，兼容缺会话或渠道的旧历史", () => {
  const base = { type: "message", role: "user", external_message_id: "web_x1" };
  // 缺会话、缺渠道的旧历史可确认。
  assert.deepEqual([...drafts.landedExternalIds([base])], ["web_x1"]);
  assert.deepEqual([...drafts.landedExternalIds([base], "A")], ["web_x1"]);
  assert.deepEqual([...drafts.landedExternalIds([{ ...base, session: "A", channel: "web", origin: { channel: "web" } }], "A")], ["web_x1"]);
  // 明确属于其他会话的记录不得误清当前会话。
  assert.equal(drafts.landedExternalIds([{ ...base, session: "B", origin: { channel: "web" } }], "A").size, 0);
  // 其他渠道、缺少 role 或 type 的记录都不算确认送达。
  assert.equal(drafts.landedExternalIds([{ ...base, origin: { channel: "qq" } }], "A").size, 0);
  assert.equal(drafts.landedExternalIds([{ ...base, channel: "qq" }], "A").size, 0);
  assert.equal(drafts.landedExternalIds([{ type: "message", external_message_id: "web_x1" }], "A").size, 0);
  assert.equal(drafts.landedExternalIds([{ role: "user", external_message_id: "web_x1" }], "A").size, 0);
  assert.equal(drafts.landedExternalIds([{ ...base, role: "assistant" }], "A").size, 0);
  // 补充消息也只认可明确 web 来源的当前会话用户行。
  const nudge = { type: "message", role: "user", external_message_id: "nudge_1234567890ab", origin: { channel: "web" } };
  assert.deepEqual([...drafts.landedWebNudgeIds([nudge], "A")], ["nudge_1234567890ab"]);
  assert.equal(drafts.landedWebNudgeIds([{ ...nudge, session: "B" }], "A").size, 0);
});

test("单次请求性能诊断：接口缓存与后端复用区分展示，缺失缓存计数时仅按接口成对计数补齐", () => {
  const status = {
    id: "s1",
    name: "会话",
    model: { name: "m", context_window: 10000 },
    usage: { input_tokens: 3000, output_tokens: 100, used_tokens: 3100, measured_at: "2026-12-14T00:00:00Z" },
    performance: {
      input_tokens: 3000,
      cached_tokens: 1000,
      reused_tokens: 800,
      processed_tokens: 2200,
      prefill_ms: 120,
      first_text_ms: 350.5,
      total_ms: 900,
    },
  };
  const meter = contextFormat.describeContextMeter(status);
  const perf = meter.metrics.performance;
  assert.ok(perf, "应生成性能诊断");
  const row = (label: string) => [...perf.times, ...perf.counts].find((item: any) => item.label === label)?.value;
  assert.equal(row("输入预处理"), "120 ms");
  assert.equal(row("首段正文"), "350.5 ms");
  assert.equal(row("请求总耗时"), "900 ms");
  assert.equal(row("接口输入"), "3,000 tokens");
  assert.equal(row("接口缓存命中"), "1,000 tokens");
  assert.equal(row("后端实际复用"), "800 tokens");
  assert.equal(row("后端重新处理"), "2,200 tokens");
  assert.match(meter.tooltip, /最近一次请求的性能诊断/);
  assert.match(meter.tooltip, /后端实际复用 800 tokens/);
  assert.match(meter.tooltip, /接口缓存命中 1,000 tokens/);
  assert.match(meter.tooltip, /输入预处理 120 ms/);
  assert.match(meter.tooltip, /首段正文 350\.5 ms/);
  assert.match(meter.tooltip, /请求总耗时 900 ms/);
  // usage.cache 缺失时，仅当接口 input/cached 成对有效且与 usage.input_tokens 相等才补齐缓存显示；不复用后端复用值。
  assert.match(meter.metrics.cacheDetail, /命中 1,000 tokens/);
  assert.match(meter.metrics.cacheDetail, /未命中 2,000 tokens/);
  // 后端复用与接口缓存命中不混：缺接口缓存计数时不会把 reused_tokens 当缓存命中。
  const noApiCache = contextFormat.describeContextMeter({
    ...status,
    performance: { input_tokens: 3000, cached_tokens: undefined, reused_tokens: 800, processed_tokens: 2200 },
  });
  assert.doesNotMatch(noApiCache.metrics.cacheDetail, /命中 800/);
  assert.match(noApiCache.tooltip, /接口缓存命中 未报告/);
  assert.match(noApiCache.tooltip, /后端实际复用 800 tokens/);
  // 没有 performance 时不展示诊断段。
  const plain = contextFormat.describeContextMeter({ ...status, performance: null });
  assert.equal(plain.metrics.performance, null);
  assert.doesNotMatch(plain.tooltip, /性能诊断/);
});

test("人格导入导出纯逻辑：方向能力、草稿校验、文件编码与结果解码", async () => {
  const transfer = await import(new URL("../frontend/src/lib/persona-transfer.ts", import.meta.url).href);
  const plugins = [
    { id: "a", name: "A", instance: "i1", canImport: true, canExport: true },
    { id: "b", name: "B", instance: "i2", canImport: true, canExport: false },
    { id: "c", name: "C", instance: "i3", canImport: false, canExport: true },
  ];
  assert.deepEqual(transfer.availableTransferDirections(plugins), ["import", "export"]);
  assert.deepEqual(transfer.pluginsForDirection(plugins, "import").map((p: any) => p.id), ["a", "b"]);
  assert.deepEqual(transfer.pluginsForDirection(plugins, "export").map((p: any) => p.id), ["a", "c"]);
  assert.deepEqual(transfer.availableTransferDirections([{ ...plugins[2] }]), ["export"]);
  assert.equal(transfer.validateImportDraft("", "prompt", []), "请填写名称和提示词。");
  assert.equal(transfer.validateImportDraft("新人格", "   ", []), "请填写名称和提示词。");
  assert.equal(transfer.validateImportDraft("新人格", "a".repeat(32769), []), "请填写名称和提示词。提示词不能超过 32 KiB。");
  assert.equal(transfer.validateImportDraft("重复", "prompt", ["重复"]), "已有人格使用这个名称，请换一个。");
  assert.equal(transfer.validateImportDraft("新人格", "prompt", ["别人格"]), "");
  const file = { name: "persona.json", size: 3, arrayBuffer: async () => new Uint8Array([65, 66, 67]).buffer };
  const encoded = await transfer.encodeTransferFile(file);
  assert.equal(encoded.filename, "persona.json");
  assert.equal(encoded.data, "QUJD");
  await assert.rejects(() => transfer.encodeTransferFile({ name: "x", size: 0, arrayBuffer: async () => new ArrayBuffer(0) }));
  await assert.rejects(() => transfer.encodeTransferFile({ name: "x", size: 4 * 1024 * 1024 + 1, arrayBuffer: async () => new ArrayBuffer(1) }));
  const decoded = transfer.decodeTransferDownload({ filename: "dir/out.json", data: "QUJD" });
  assert.equal(decoded.filename, "out.json");
  assert.deepEqual([...decoded.bytes], [65, 66, 67]);
  assert.throws(() => transfer.decodeTransferDownload({ filename: "x" }));
});


test("导入后只有确认没有其他人格被改过，才允许推进草稿的配置版本", async () => {
  const transfer = await import(new URL("../frontend/src/lib/persona-transfer.ts", import.meta.url).href);
  const before = { personas: [{ id: "a", name: "人格甲", model: null }] };
  const added = { personas: [...before.personas, { id: "b", name: "新人格", model: null }] };
  assert.equal(transfer.onlyPersonaAdded(before, added), true);
  assert.equal(transfer.onlyPersonaAdded(before, { personas: [{ id: "a", name: "新名称", model: null }, { id: "b", name: "新人格", model: null }] }), false);
  assert.equal(transfer.onlyPersonaAdded(before, { personas: before.personas }), false);
});


test("人格草稿的配置与正文基线版本不随后续刷新或新建人格前移", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  assert.equal(pd.draftConfigRevisionFor(undefined, "r1"), "r1");
  assert.equal(pd.draftPromptRevisionFor(undefined, "p1"), "p1");
  const existing = { configRevision: "r0", promptRevision: "p0" };
  assert.equal(pd.draftConfigRevisionFor(existing, "r2"), "r0");
  assert.equal(pd.draftPromptRevisionFor(existing, "p2"), "p0");
  assert.equal(typeof pd.sharedPersonaDrafts.get, "function");
  assert.deepEqual(pd.sharedPersonaCreateDraft, { open: false, name: "", model: "", prompt: "", submitting: false, pending: null, error: "" });
  assert.deepEqual(pd.sharedPersonaCreateOutcome, { version: 0, config: null, personaId: "", notice: "" });
});

test("创建待核对记录按实际提交内容更新，只有名称、模型与正文都一致才核销", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  const first = { revision: "r0", name: "丙", model: "chat", prompt: "模板", knownIds: ["one", "two"] };
  // 内容相同的重试沿用首次提交的配置版本与提交前列表。
  const same = pd.pendingForSubmit(first, { revision: "r1", name: " 丙 ", model: "chat", prompt: "模板", knownIds: ["one", "two", "丁"] });
  assert.equal(same.revision, "r0");
  assert.deepEqual(same.knownIds, ["one", "two"]);
  // 用户改了正文再提交，就按新内容记录，核实与重试都针对这一版。
  const changed = pd.pendingForSubmit(first, { revision: "r1", name: "丙", model: "chat", prompt: "第二版", knownIds: ["one", "two"] });
  assert.equal(changed.revision, "r1");
  assert.equal(changed.prompt, "第二版");
  // 失败分类：409 核实，5xx 与网络中断保留待核对，其余 4xx 明确未写入。
  assert.equal(pd.createFailureAction(409), "verify");
  assert.equal(pd.createFailureAction(0), "keep");
  assert.equal(pd.createFailureAction(504), "keep");
  assert.equal(pd.createFailureAction(400), "clear");
  assert.equal(pd.createFailureAction(403), "clear");
  // 另一窗口用同一模板新建的其他人格（名称不同）不足以核销本窗口的草稿。
  assert.equal(pd.matchesPendingCreate({ name: "丁", model: "chat" }, "模板", first), false);
  assert.equal(pd.matchesPendingCreate({ name: "丙", model: "chat" }, "模板", first), true);
  assert.equal(pd.matchesPendingCreate({ name: "丙", model: "other" }, "模板", first), false);
  assert.equal(pd.matchesPendingCreate({ name: "丙", model: "chat" }, "别的正文", first), false);
});

test("AI 商店权限：待处理判定、状态文案与授权查找表", async () => {
  const market = await import(new URL("../frontend/src/lib/marketplace.ts", import.meta.url).href);
  const now = 1000;
  const request = { requestId: "x", plugin: "p", pluginVersion: "1", action: "install", id: "a", version: "2", source: "official", name: "A", status: "pending", message: "", expiresAt: 2000, steps: [] };
  assert.equal(market.marketRequestPending(request, now), true);
  assert.equal(market.marketRequestPending({ ...request, expiresAt: 500 }, now), false);
  assert.equal(market.marketRequestStatus({ ...request, expiresAt: 500 }, now), "已过期");
  assert.equal(market.marketRequestStatus({ ...request, status: "applied" }, now), "已完成");
  const grants = market.marketGrants({ revision: "r", plugins: [{ id: "p", name: "P", version: "1", install: true, update: false }], requests: [] });
  assert.equal(grants.get("p")?.install, true);
  assert.equal(grants.get("missing"), undefined);
  assert.equal(market.marketActionLabels.install, "安装");
  // 决定后的提示按实际状态给出，失败/完成不得继续声称正在执行。
  const baseRequest = { ...request, status: "pending", message: "等待确认" };
  assert.match(market.marketDecisionNotice({ ...baseRequest, status: "failed", message: "未能确认操作完成，请在控制台核对，勿自动重试。" }, true), /失败.*核对.*勿自动重试/);
  assert.doesNotMatch(market.marketDecisionNotice({ ...baseRequest, status: "failed", message: "核对后重试" }, true), /正在执行/);
  assert.match(market.marketDecisionNotice({ ...baseRequest, status: "applied", message: "已安装。" }, true), /已完成.*已安装/);
  assert.equal(market.marketDecisionNotice({ ...baseRequest, status: "declined", message: "用户已拒绝本次申请。" }, false), "用户已拒绝本次申请。");
  assert.match(market.marketDecisionNotice({ ...baseRequest, status: "running", message: "已确认，正在执行。" }, true), /正在执行/);
});

test("AI 商店权限：重读时未编辑字段跟随最新授权，改过的字段保留并标出冲突", async () => {
  const market = await import(new URL("../frontend/src/lib/marketplace.ts", import.meta.url).href);
  const view = (install: boolean, update: boolean) => ({
    revision: "r",
    plugins: [{ id: "p", name: "P", version: "1", install, update }],
    requests: [],
  });
  // 初次载入：全部字段都来自服务端，没有脏标记与冲突。
  let drafts = market.mergeMarketGrants({}, view(true, false));
  assert.deepEqual(drafts.p, {
    version: "1",
    identity: "",
    install: true,
    update: false,
    dirty: { install: false, update: false },
    base: { install: true, update: false },
    conflict: { install: false, update: false },
  });
  // 另一窗口撤销安装授权后重读：用户没改过安装，必须跟随服务端变成 confirm。
  drafts = market.mergeMarketGrants(drafts, view(false, false));
  assert.equal(drafts.p.install, false);
  assert.deepEqual(drafts.p.conflict, { install: false, update: false });
  // 用户只改更新：重读后安装继续跟随服务端，更新保留用户选择且不算冲突。
  drafts = { p: market.markMarketGrant(drafts.p, "update", "allow") };
  drafts = market.mergeMarketGrants(drafts, view(false, false));
  assert.equal(drafts.p.install, false);
  assert.equal(drafts.p.update, true);
  assert.deepEqual(drafts.p.conflict, { install: false, update: false });
  assert.deepEqual(market.marketConflictLabels(drafts.p), []);
  // 同一字段在别处被改过：保留用户输入，同时标出冲突并要求重新选择。
  const conflicted = market.mergeMarketGrants(drafts, view(false, true));
  assert.equal(conflicted.p.update, true);
  assert.deepEqual(conflicted.p.conflict, { install: false, update: true });
  assert.deepEqual(market.marketConflictLabels(conflicted.p), ["自主更新"]);
  // 重新选择该字段即视为已核对，冲突解除。
  const rechecked = market.markMarketGrant(conflicted.p, "update", "confirm");
  assert.equal(rechecked.update, false);
  assert.deepEqual(market.marketConflictLabels(rechecked), []);
  // 保存成功只回填这一行，其他行的未保存选择保持不动。
  const two = {
    p: market.markMarketGrant(rechecked, "install", "allow"),
    q: market.markMarketGrant(market.mergeMarketGrants({}, { revision: "r", plugins: [{ id: "q", name: "Q", version: "1", install: false, update: false }], requests: [] }).q, "update", "allow"),
  };
  const saved = market.applyMarketGrant(two, view(false, true), "p");
  assert.equal(saved.p.install, false);
  assert.equal(saved.p.update, true);
  assert.deepEqual(saved.p.dirty, { install: false, update: false });
  assert.equal(saved.q.update, true);
});

test("AI 商店权限：过期的保存回执只确认已保存字段，不回填旧授权也不清掉有效冲突", async () => {
  const market = await import(new URL("../frontend/src/lib/marketplace.ts", import.meta.url).href);
  const view = (install: boolean, update: boolean, version = "1") => ({
    revision: "r",
    plugins: [{ id: "p", name: "P", version, install, update }],
    requests: [],
  });
  // B 把更新改为每次确认并保存（服务端先变为允许/确认），回执未到时 A 又撤销了安装。
  let drafts = market.mergeMarketGrants({}, view(true, true));
  drafts = { p: market.markMarketGrant(drafts.p, "update", "confirm") };
  const submitted = { install: drafts.p.install, update: drafts.p.update };
  const saved = view(true, false); // B 这次保存回执里的服务端状态
  const latest = view(false, false); // B 随后刷新读到 A 撤销后的状态
  drafts = market.mergeMarketGrants(drafts, latest);
  assert.deepEqual(drafts.p.conflict, { install: false, update: true });
  // 迟到的 B 保存回执：更新字段已保存，清掉它的脏标记与冲突，但值取最新视图（确认），不能把安装旧值写回。
  drafts = market.acknowledgeMarketGrant(drafts, latest, saved, "p", submitted);
  assert.deepEqual(drafts.p, {
    version: "1",
    identity: "",
    install: false,
    update: false,
    dirty: { install: false, update: false },
    base: { install: false, update: false },
    conflict: { install: false, update: false },
  });
  // 只开更新后提交的是最新撤销后的状态，不会重新授予安装。
  const only = market.markMarketGrant(drafts.p, "update", "allow", market.marketServerGrant(latest, "p"));
  assert.equal(only.install, false);
  assert.equal(only.update, true);
  // 申请插件已升级到 v2：v1 的迟到回执不得改动 v2 草稿。
  const v2 = view(false, false, "2");
  const v2Drafts = market.mergeMarketGrants(drafts, v2);
  assert.equal(market.acknowledgeMarketGrant(v2Drafts, v2, saved, "p", submitted).p, v2Drafts.p);
  // 等待期间用户又改了该字段：迟到的旧回执不能清掉新的未保存输入。
  let reedited = market.mergeMarketGrants({}, view(false, false));
  reedited = { p: market.markMarketGrant(reedited.p, "update", "allow") };
  const kept = market.acknowledgeMarketGrant(reedited, view(false, false), view(false, false), "p", { install: false, update: false });
  assert.equal(kept.p.update, true);
  assert.equal(kept.p.dirty.update, true);
});

test("AI 商店权限：重复刷新保留冲突，重新选择按当前服务端授权核对", async () => {
  const market = await import(new URL("../frontend/src/lib/marketplace.ts", import.meta.url).href);
  const view = (install: boolean, update: boolean) => ({
    revision: "r",
    plugins: [{ id: "p", name: "P", version: "1", install, update }],
    requests: [],
  });
  // B 看到服务端安装允许，来回切换安装选项后保持「允许」未保存。
  let drafts = market.mergeMarketGrants({}, view(true, false));
  drafts = { p: market.markMarketGrant(drafts.p, "install", "confirm", { install: true, update: false }) };
  drafts = { p: market.markMarketGrant(drafts.p, "install", "allow", { install: true, update: false }) };
  assert.equal(drafts.p.install, true);
  assert.equal(drafts.p.dirty.install, true);
  assert.equal(drafts.p.base.install, true);
  // A 撤销安装并保存：重读后保留 B 的输入并标出冲突。
  const once = market.mergeMarketGrants(drafts, view(false, false));
  assert.equal(once.p.install, true);
  assert.deepEqual(once.p.conflict, { install: true, update: false });
  assert.deepEqual(market.marketConflictLabels(once.p), ["自主安装"]);
  // 再次刷新/收起再开：冲突与基线不得被重置，保存继续被阻止。
  const twice = market.mergeMarketGrants(once, view(false, false));
  assert.equal(twice.p.install, true);
  assert.equal(twice.p.base.install, true);
  assert.deepEqual(twice.p.conflict, { install: true, update: false });
  assert.deepEqual(market.marketConflictLabels(twice.p), ["自主安装"]);
  // 用户重新选择安装：按当前服务端授权作为新基线，冲突解除；再刷新不会复现。
  const reselected = market.markMarketGrant(
    twice.p,
    "install",
    "confirm",
    market.marketServerGrant(view(false, false), "p"),
  );
  assert.equal(reselected.install, false);
  assert.equal(reselected.base.install, false);
  assert.deepEqual(market.marketConflictLabels(reselected), []);
  const after = market.mergeMarketGrants({ p: reselected }, view(false, false));
  assert.deepEqual(after.p.conflict, { install: false, update: false });
  // 决定回执带回撤销后的授权：未编辑字段跟随服务端，只改更新后保存不会顺带重新开启安装。
  const synced = market.mergeMarketGrants({ p: market.mergeMarketGrants({}, view(true, false)).p }, view(false, false));
  assert.equal(synced.p.install, false);
  assert.equal(synced.p.dirty.install, false);
  const updateOnly = market.markMarketGrant(synced.p, "update", "allow", market.marketServerGrant(view(false, false), "p"));
  assert.equal(updateOnly.install, false);
  assert.equal(updateOnly.update, true);
});

test("商店权限响应顺序：更早发起、更晚返回的旧视图不得覆盖已应用的新授权", async () => {
  const market = await import(new URL("../frontend/src/lib/marketplace.ts", import.meta.url).href);
  const order = { started: 0, applied: 0 };
  // 顶栏刷新先发出（1），刷新申请（2）后发出并先返回、应用。
  const oldRefresh = market.startMarketResponse(order);
  const freshRefresh = market.startMarketResponse(order);
  assert.equal(market.acceptMarketResponse(freshRefresh, order), true);
  // 旧刷新响应随后到达：必须丢弃，不能把撤销前的安装授权写回草稿。
  assert.equal(market.acceptMarketResponse(oldRefresh, order), false);
  // 之后发起的保存回执仍然可以应用。
  const save = market.startMarketResponse(order);
  assert.equal(market.acceptMarketResponse(save, order), true);
});

test("商店权限：申请插件版本变化时重置旧版本未保存的选择", async () => {
  const market = await import(new URL("../frontend/src/lib/marketplace.ts", import.meta.url).href);
  const view = (version: string, install: boolean, update: boolean) => ({
    revision: "r",
    plugins: [{ id: "p", name: "P", version, install, update }],
    requests: [],
  });
  // v1 全部逐次确认，用户把安装改成允许但未保存。
  let drafts = market.mergeMarketGrants({}, view("1.0.0", false, false));
  drafts = { p: market.markMarketGrant(drafts.p, "install", "allow") };
  assert.equal(drafts.p.install, true);
  assert.equal(drafts.p.dirty.install, true);
  // 申请插件升级到 v2 后重读：旧版本未保存的选择不能沿用，按服务端值重置。
  const upgraded = market.mergeMarketGrants(drafts, view("2.0.0", false, false));
  assert.equal(upgraded.p.version, "2.0.0");
  assert.equal(upgraded.p.install, false);
  assert.deepEqual(upgraded.p.dirty, { install: false, update: false });
  assert.deepEqual(market.marketConflictLabels(upgraded.p), []);
  // 只改更新后保存：不会顺带把安装打开。
  const only = market.markMarketGrant(upgraded.p, "update", "allow");
  assert.equal(only.install, false);
  assert.equal(only.update, true);
  // 版本相同时仍按字段合并，未编辑字段跟随服务端。
  const same = market.mergeMarketGrants({ p: only }, view("2.0.0", false, false));
  assert.equal(same.p.install, false);
  assert.equal(same.p.update, true);
});

test("商店权限：冲突一旦观察到就保留，申请方同版本换文件也重置旧草稿", async () => {
  const market = await import(new URL("../frontend/src/lib/marketplace.ts", import.meta.url).href);
  const view = (install: boolean, update: boolean, identity = "fp-1") => ({
    revision: "r",
    plugins: [{ id: "p", name: "P", version: "1.0.0", identity, install, update }],
    requests: [],
  });
  // B 把安装改成允许（未保存）。A 先开启安装 → 冲突；A 又撤销 → 服务端回到 B 编辑前的值。
  let drafts = market.mergeMarketGrants({}, view(false, false));
  drafts = { p: market.markMarketGrant(drafts.p, "install", "allow") };
  const enabled = market.mergeMarketGrants(drafts, view(true, false));
  assert.deepEqual(market.marketConflictLabels(enabled.p), ["自主安装"]);
  const reverted = market.mergeMarketGrants(enabled, view(false, false));
  // 刷新不能代替用户重新授权：冲突仍保留，保存继续被阻止。
  assert.equal(reverted.p.install, true);
  assert.deepEqual(market.marketConflictLabels(reverted.p), ["自主安装"]);
  // 用户重新选择后才解除冲突。
  const reselected = market.markMarketGrant(reverted.p, "install", "confirm", market.marketServerGrant(view(false, false), "p"));
  assert.deepEqual(market.marketConflictLabels(reselected), []);
  // 申请方同版本更换程序（identity 变化）：旧版本的选择不带给更换后的程序。
  let open = market.mergeMarketGrants({}, view(false, true));
  open = { p: market.markMarketGrant(open.p, "install", "allow") };
  const replaced = market.mergeMarketGrants(open, view(false, false, "fp-2"));
  assert.equal(replaced.p.identity, "fp-2");
  assert.equal(replaced.p.install, false);
  assert.equal(replaced.p.update, false);
  assert.deepEqual(market.marketConflictLabels(replaced.p), []);
});

test("商店权限：写入成功后跨过的读取不能覆盖已写入的授权", async () => {
  const market = await import(new URL("../frontend/src/lib/marketplace.ts", import.meta.url).href);
  const order: any = { started: 0, applied: 0 };
  const readStarted = market.marketWriteEpoch(order);
  const save = market.startMarketResponse(order);
  market.noteMarketWrite(order);
  assert.equal(market.acceptMarketResponse(save, order), true);
  // 保存之前发起的读取，在保存成功之后才返回：必须丢弃。
  assert.notEqual(market.marketWriteEpoch(order), readStarted);
  const after = market.marketWriteEpoch(order);
  assert.equal(market.acceptMarketResponse(save + 1, order), true);
  assert.equal(market.marketWriteEpoch(order), after);
});

test("人格旧回执被跳过时仍推进该人格的保存基线，但同一目标更新的结果不被覆盖", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  const order = { started: 0, applied: 0 };
  const map = new Map<string, number>();
  const first = pd.startPersonaMutation(order); // 乙的保存（回执最后才到）
  const second = pd.startPersonaMutation(order); // 随后甲上的操作先应用
  assert.equal(pd.applyPersonaMutation(second, order), true);
  pd.notePersonaTargetApplied("one", second, map);
  // 乙的回执被跳过，但乙自身没有被更新的结果覆盖：仍应推进它的基线。
  assert.equal(pd.applyPersonaMutation(first, order), false);
  assert.equal(pd.personaTargetSuperseded("two", first, map), false);
  // 甲已有更晚的结果：旧回执不得改回甲的基线。
  assert.equal(pd.personaTargetSuperseded("one", first, map), true);
});

test("人格变更顺序：配置版本回到旧值时仍按操作先后丢弃旧回执", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  const order = { started: 0, applied: 0 };
  // 先启用乙（seq1），再切页后启用甲（seq2）；内容哈希可能回到原值（R0 → R1 → R0），版本判定失效。
  const first = pd.startPersonaMutation(order);
  const second = pd.startPersonaMutation(order);
  assert.equal(pd.personaOutcomeOutdated("R0", "R1", "R0"), false);
  // 后一次操作先应用（登记 seq2），旧回执（seq1）即使版本相同也必须丢弃。
  assert.equal(pd.applyPersonaMutation(second, order), true);
  assert.equal(pd.applyPersonaMutation(first, order), false);
  assert.equal(order.applied, second);
  // 没有序号的结果（旧数据）不拦截。
  assert.equal(pd.applyPersonaMutation(0, order), true);
});

test("人格结果过期判定：旧回执不得覆盖期间发生的更新配置", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  // 页面仍停在提交前的配置版本：正常应用结果。
  assert.equal(pd.personaOutcomeOutdated("r0", "r1", "r0"), false);
  // 挂载后重新读取到的版本恰好是本次结果：正常应用。
  assert.equal(pd.personaOutcomeOutdated("r0", "r1", "r1"), false);
  // 期间已有后续保存/启用/删除写入（版本既不是提交前也不是本次结果）：旧回执必须丢弃。
  assert.equal(pd.personaOutcomeOutdated("r0", "r1", "r2"), true);
  // 缺少基线或结果版本时不做拦截，保留旧行为。
  assert.equal(pd.personaOutcomeOutdated("", "r1", "r2"), false);
  assert.equal(pd.personaOutcomeOutdated("r0", "", "r2"), false);
});

test("人格配置读取：模块级读取代号跨页面重建仍能识别保存后的重新读取", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  const reads = { seq: 0 };
  const atSubmit = pd.personaConfigReadSeq(reads);
  assert.equal(pd.personaSaveKeptLatestList({ readAtSubmit: atSubmit, readNow: pd.personaConfigReadSeq(reads) }), false);
  pd.notePersonaConfigRead(reads);
  // 页面重建后局部计数即使同为 1，模块级代号已变：不能用旧回执覆盖较新列表。
  assert.equal(pd.personaSaveKeptLatestList({ readAtSubmit: atSubmit, readNow: pd.personaConfigReadSeq(reads) }), true);
  assert.equal(pd.personaSaveKeptLatestList({ readAtSubmit: atSubmit, readNow: atSubmit, reading: true }), true);
  assert.equal(pd.personaSaveKeptLatestList({ skipConfig: true, readAtSubmit: atSubmit, readNow: atSubmit }), true);
});

test("人格保存回执按字段合并：只补写正文不覆盖最新列表的名称和模型", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  const submitted = { name: "合成乙更名", model: "chat", prompt: "初始乙" };
  const saved = { name: "合成乙更名", model: "chat", prompt: "初始乙" };
  // 重建页面后恢复的是已提交的旧草稿，最新列表已被另一窗口恢复为原名/默认模型。
  const latest = { name: "合成乙", model: "", prompt: "初始乙" };
  const old = { name: "合成乙更名", model: "chat", prompt: "初始乙" };
  assert.deepEqual(pd.mergePersonaSavedFields(old, submitted, saved, latest, true), {
    name: "合成乙",
    model: "",
    prompt: "初始乙",
  });
  // 保存后在正文里补写的新内容保留，名称/模型仍跟随最新列表。
  assert.deepEqual(pd.mergePersonaSavedFields({ ...old, prompt: "仅改乙正文" }, submitted, saved, latest, true), {
    name: "合成乙",
    model: "",
    prompt: "仅改乙正文",
  });
  // 用户确实又在保存后改了名称：保留其输入，不能拿最新列表覆盖新编辑。
  assert.equal(
    pd.mergePersonaSavedFields({ name: "再次改名", model: "chat", prompt: "初始乙" }, submitted, saved, latest, true).name,
    "再次改名",
  );
  // 未重读列表的正常回执：表单仍等于提交值时采用回执中的服务端字段。
  assert.deepEqual(pd.mergePersonaSavedFields(old, submitted, saved, latest, false), {
    name: "合成乙更名",
    model: "chat",
    prompt: "初始乙",
  });
});


test("人格保存回执需先核对最新配置，未指定模型按跟随默认合并", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  // 提交后重读过列表且版本与回执不同：必须再向服务端核对一次。
  assert.equal(pd.personaSaveNeedsVerify({ keptList: true, hasOutcomeConfig: true, currentRevision: "r0", outcomeRevision: "r1" }), true);
  // 列表版本已等于回执版本：无需再核对。
  assert.equal(pd.personaSaveNeedsVerify({ keptList: true, hasOutcomeConfig: true, currentRevision: "r1", outcomeRevision: "r1" }), false);
  // 未重读列表（同一页面）：直接用回执快照。
  assert.equal(pd.personaSaveNeedsVerify({ keptList: false, hasOutcomeConfig: true, currentRevision: "r0", outcomeRevision: "r1" }), false);
  // 回执自身没带配置快照：必须重读。
  assert.equal(pd.personaSaveNeedsVerify({ keptList: true, hasOutcomeConfig: false, currentRevision: "r1", outcomeRevision: "" }), true);
  // 人格存在但未指定专属模型（列表没有 model 字段）：按跟随默认（空串）处理，不能沿用旧回执里的 chat。
  assert.deepEqual(pd.personaListMeta({ id: "two", name: "合成乙" }, { name: "合成乙更名", model: "chat" }), { name: "合成乙", model: "" });
  assert.deepEqual(pd.personaListMeta({ id: "two", name: "合成乙另取名", model: "chat" }, { name: "合成乙更名", model: "" }), {
    name: "合成乙另取名",
    model: "chat",
  });
  // 人格已不在列表里：退回回执里的值。
  assert.deepEqual(pd.personaListMeta(undefined, { name: "合成乙更名", model: "chat" }), { name: "合成乙更名", model: "chat" });
});

test("插件调用超时设置：保存值与运行值分开显示，留空跟随全局", async () => {
  const pt = await import(new URL("../frontend/src/lib/plugin-timeouts.ts", import.meta.url).href);
  const view = {
    revision: "r1",
    callTimeoutMs: 600111,
    defaultCallTimeoutMs: 600000,
    bounds: { min: 100, max: 3600000 },
    callTimeouts: { two: 900000 },
    activeGlobalMs: 600000,
    activeCallTimeouts: { two: 600000 },
  };
  // 全局：保存值 600111，运行值仍是 600000（重启后才生效）。
  assert.equal(view.callTimeoutMs, 600111);
  assert.equal(view.activeGlobalMs, 600000);
  const one = pt.pluginTimeoutInfo(view, "one");
  assert.equal(one.own, undefined);
  assert.equal(one.live, undefined);
  assert.equal(one.pending, false);
  assert.match(one.tip, /600000/);
  // 单插件：保存 900000，运行中仍按 600000，标待重载。
  const two = pt.pluginTimeoutInfo(view, "two");
  assert.equal(two.own, 900000);
  assert.equal(two.live, 600000);
  assert.equal(two.pending, true);
  assert.match(two.tip, /运行中的进程按 600000 毫秒/);
  // 运行到的值与保存值一致后不再提示待重载。
  const settled = pt.pluginTimeoutInfo({ ...view, activeCallTimeouts: { two: 900000 } }, "two");
  assert.equal(settled.pending, false);
  assert.equal(pt.pluginTimeoutWillReload(view, { id: "two", status: "active" }), true);
  assert.equal(pt.pluginTimeoutWillReload({ ...view, activeCallTimeouts: {} }, { id: "one", status: "stopped" }), false);
  // 输入校验：全局必填，单插件允许留空（提交 null 跟随全局）。
  assert.deepEqual(pt.parsePluginTimeout("600111", view.bounds, false), { ok: true, value: 600111, error: "" });
  assert.equal(pt.parsePluginTimeout("", view.bounds, false).ok, false);
  assert.deepEqual(pt.parsePluginTimeout("", view.bounds, true), { ok: true, value: null, error: "" });
  assert.equal(pt.parsePluginTimeout("99", view.bounds, true).ok, false);
  assert.equal(pt.parsePluginTimeout("9200.5", view.bounds, true).ok, false);
  assert.equal(pt.parsePluginTimeout("99999999", view.bounds, true).ok, false);
  // 保存回执：区分已保存并重载 / 重载失败 / 未确认重载 / 仅保存。
  assert.deepEqual(pt.pluginTimeoutSaveOutcome({ reloaded: [{ id: "two", ok: true }] }, "two", true), { text: "已保存并重载", failed: false, error: "" });
  assert.equal(pt.pluginTimeoutSaveOutcome({ reloaded: [{ id: "two", ok: false, error: "x" }] }, "two", true).text, "已保存，重载失败");
  assert.equal(pt.pluginTimeoutSaveOutcome({}, "two", true).text, "已保存，未确认重载");
  assert.equal(pt.pluginTimeoutSaveOutcome({}, "two", false).text, "已保存");
});

test("插件调用超时设置：保存后重读只更新未编辑字段，改过的字段遇服务端变化保留草稿并标冲突", async () => {
  const pt = await import(new URL("../frontend/src/lib/plugin-timeouts.ts", import.meta.url).href);
  // 未编辑的字段跟随服务端。
  const clean = pt.mergeTimeoutField({ draft: "600000", base: "600000" }, "600111");
  assert.deepEqual(clean, { field: { draft: "600111", base: "600111" }, conflict: false });
  // 改过但服务端没变：保留草稿，不冲突。
  const edited = pt.mergeTimeoutField({ draft: "700000", base: "600000" }, "600000");
  assert.deepEqual(edited, { field: { draft: "700000", base: "600000" }, conflict: false });
  // 改过且服务端也变了：保留草稿并标冲突（旧版本号不再更新，须重开窗口核对）。
  const conflict = pt.mergeTimeoutField({ draft: "700000", base: "600000" }, "600111");
  assert.equal(conflict.conflict, true);
  assert.deepEqual(conflict.field, { draft: "700000", base: "600000" });
});

test("换版保护：有未发送的配文或图片时先提示会丢失并可取消；清空后直接放行", async () => {
  const drafts = await import(new URL("../frontend/src/lib/chat-drafts.ts", import.meta.url).href);
  const cs = await import(new URL("../frontend/src/lib/console-switch.ts", import.meta.url).href);
  const map = new Map();
  assert.equal(drafts.hasUnsentDrafts(map), false);
  assert.equal(cs.requestConsoleSwitch(cs.emptyConsoleSwitchState(), "/", () => drafts.hasUnsentDrafts(map)), false);
  // 只有空白也不算未发送内容。
  drafts.stashDraft(map, "A", { text: "   ", attachments: [] });
  assert.equal(drafts.hasUnsentDrafts(map), false);
  // 有配文：拦截并提示，取消后内容不动；确认后返回跳转地址。
  drafts.stashDraft(map, "A", { text: "未发送的配文", attachments: [] });
  assert.equal(drafts.hasUnsentDrafts(map), true);
  const state = cs.emptyConsoleSwitchState();
  assert.equal(cs.requestConsoleSwitch(state, "/", () => drafts.hasUnsentDrafts(map)), true);
  assert.equal(state.open, true);
  assert.equal(state.text, cs.CONSOLE_SWITCH_LOSS_TEXT);
  cs.cancelConsoleSwitch(state);
  assert.equal(state.open, false);
  assert.equal(drafts.readDraft(map, "A").text, "未发送的配文");
  // 只有图片（无配文）同样拦截。
  const pictures = new Map();
  drafts.stashDraft(pictures, "B", { text: "", attachments: [{ id: "p1" }] });
  assert.equal(drafts.hasUnsentDrafts(pictures), true);
  // 取消后再次点击仍会拦截；确认换版返回目标地址并关闭提示。
  cs.requestConsoleSwitch(state, "/", () => drafts.hasUnsentDrafts(map));
  assert.equal(cs.confirmConsoleSwitch(state), "/");
  assert.equal(state.open, false);
});

test("换版丢失提示：纯图、只在本页面的待确认附件与未保存人格修改都会列出，正常待确认图文不误报", async () => {
  const drafts = await import(new URL("../frontend/src/lib/chat-drafts.ts", import.meta.url).href);
  const cs = await import(new URL("../frontend/src/lib/console-switch.ts", import.meta.url).href);
  const img = image("p1");
  const state = { A: [{ clientId: "web_abc123", text: "配文", at: 1, images: [img] }] };
  const stored = drafts.serializePendingRounds(state);
  // 完整写入会话存储：换版后能恢复，不提示。
  assert.equal(drafts.pendingRoundsAtRisk(state, stored), false);
  // 已降级（存储里只有配文）：图只在当前页面，提示。
  const degraded = JSON.stringify({ A: [{ clientId: "web_abc123", text: "配文", at: 1, images: [], imagesDegraded: true }] });
  assert.equal(drafts.pendingRoundsAtRisk(state, degraded), true);
  // 写入失败（存储里没有记录）：提示。
  assert.equal(drafts.pendingRoundsAtRisk(state, null), true);
  assert.equal(drafts.pendingRoundsAtRisk(state, "{}"), true);
  // 内存里已无图只剩配文，且配文已落盘：不再提示。
  const degradedOnly = { A: [{ clientId: "web_abc123", text: "配文", at: 1, images: [], imagesDegraded: true }] };
  assert.equal(drafts.pendingRoundsAtRisk(degradedOnly, stored), false);
  // 只有图片没有配文的草稿同样算未发送内容。
  const pictures = new Map();
  drafts.stashDraft(pictures, "B", { text: "", attachments: [{ id: "p1" }] });
  assert.equal(drafts.hasUnsentDrafts(pictures), true);
  // 提示文案按类别列出，全部无内容时不提示。
  const text = cs.consoleSwitchLossText({ chat: true, pending: true, persona: true });
  assert.equal(text, "当前有未发送的配文或图片、只在当前页面可恢复的待确认附件、未保存的人格修改，切换控制台后会丢失。");
  assert.equal(cs.consoleSwitchLossText({ chat: false, pending: false, persona: false }), "");
  const s = cs.emptyConsoleSwitchState();
  assert.equal(cs.requestConsoleSwitch(s, "/", () => ({ chat: false, pending: false, persona: true })), true);
  assert.match(s.text, /未保存的人格修改/);
  assert.equal(cs.confirmConsoleSwitch(s), "/");
  const s2 = cs.emptyConsoleSwitchState();
  assert.equal(cs.requestConsoleSwitch(s2, "/", () => ({ chat: false, pending: false, persona: false })), false);
});

test("人格保存核对状态按人格隔离：保存甲不会解除乙的核对锁，重试耗尽后可先重试再保存", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  const two = pd.createPersonaSaveOutcome();
  two.id = "two";
  two.version = 1;
  two.verifying = 1;
  assert.equal(pd.personaVerifyBlocked(two), true);
  assert.equal(pd.personaVerifyExhausted(two), false);
  // 乙的回执保存在按人格的表中；甲的回执写入另一个 id 不会顶掉乙的核对状态。
  const outcomes: any = { two };
  const one = pd.createPersonaSaveOutcome();
  one.id = "one";
  one.version = 1;
  one.applied = 1;
  outcomes.one = one;
  assert.equal(pd.personaVerifyBlocked(outcomes.two), true);
  assert.notEqual(outcomes.two, outcomes.one);
  // 自动重试耗尽：解除保存锁定，但标记仍需先核对（保存前会重试，保留草稿）。
  two.verifying = 0;
  two.exhausted = true;
  assert.equal(pd.personaVerifyBlocked(two), false);
  assert.equal(pd.personaVerifyExhausted(two), true);
  // 核对成功并应用后不再提示恢复。
  two.applied = 1;
  two.exhausted = false;
  assert.equal(pd.personaVerifyExhausted(two), false);
  assert.equal(pd.personaVerifyBlocked(two), false);
});

test("第24轮：在途保存未回执时保留草稿名称模型（回执后核对合并）、补充未落盘检测与超时 badInput 拦截", async () => {
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  const cd = await import(new URL("../frontend/src/lib/chat-drafts.ts", import.meta.url).href);
  const ts = await import(new URL("../frontend/src/lib/plugin-timeouts.ts", import.meta.url).href);
  // 在途提交时，即使草稿里是「合成乙更名/chat」，对齐后名称/模型必须采用最新服务端列表值，补写正文保留。
  const inflight = { token: 1, name: "合成乙更名", model: "chat", prompt: "初始乙", activate: true, startedAt: Date.now() };
  const aligned = pd.draftFieldsUnderInFlight(
    { name: "合成乙更名", model: "chat", prompt: "只补了正文" },
    { name: "合成乙", model: "" },
    inflight,
  );
  assert.deepEqual(aligned, { name: "合成乙更名", model: "chat", prompt: "只补了正文" });
  // 待确认补充：写进 sessionStorage 的不提示，只在内存（配额不足未写入）才提示
  const nudges = [{ session: "s", messageId: "nudge_a123456", text: "补充原文", status: "failed" }];
  assert.equal(cd.pendingNudgesAtRisk(nudges, JSON.stringify(nudges)), false);
  assert.equal(cd.pendingNudgesAtRisk(nudges, "[]"), true);
  assert.equal(cd.pendingNudgesAtRisk(nudges, null), true);
  assert.equal(cd.pendingNudgesAtRisk([], null), false);
  // badInput=true 时即使 value 是空串也不算清空
  assert.equal(ts.isTimeoutBadInput({ validity: { badInput: true } }), true);
  assert.equal(ts.isTimeoutBadInput({ validity: { badInput: false } }), false);
  assert.equal(ts.isTimeoutBadInput(null), false);
});

test("第24轮：休眠内存标签、保存载荷与下载进度格式化对齐主干", async () => {
  const hib = await import(new URL("../frontend/src/lib/plugin-hibernation.ts", import.meta.url).href);
  const prog = await import(new URL("../frontend/src/lib/package-progress.ts", import.meta.url).href);
  assert.equal(hib.hibernationMemoryLabel({ id: "a", state: "sleeping" }), "内存已释放");
  assert.equal(hib.hibernationMemoryLabel({ id: "a", state: "inactive" }), "内存 —");
  assert.equal(hib.hibernationMemoryLabel({ id: "a", state: "running", rssBytes: 10 * 1048576 }), "内存 10.0 MiB");
  assert.equal(hib.hibernationMemoryLabel({ id: "a", state: "running" }), "内存暂无数据");
  assert.equal(hib.validIdleMinutes("5"), 5);
  assert.equal(hib.validIdleMinutes("0"), null);
  assert.equal(hib.validIdleMinutes("1.5"), null);
  const snap: any = { revision: "r1", enabled: true, idleMinutes: 5, alwaysOn: ["off", "keep"], plugins: [{ id: "keep", eligible: true }, { id: "other", eligible: true }, { id: "off", eligible: false }] };
  const payload = hib.buildHibernationSavePayload(snap, false, 10, ["other"]);
  assert.deepEqual(payload, { revision: "r1", enabled: false, idleMinutes: 10, alwaysOn: ["off", "other"] });
  const v = prog.packageProgressView({ id: "x", name: "演示", action: "install", phase: "downloading", receivedBytes: 512 * 1024, totalBytes: 1024 * 1024, bytesPerSecond: 256 * 1024 });
  assert.equal(v?.percent, 50);
  assert.equal(v?.speedText, "256.0 KB/s");
  assert.equal(v?.label, "正在下载 演示");
  assert.equal(prog.packageProgressView(null), null);
});

