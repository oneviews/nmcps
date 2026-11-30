// scripts/check-ci-summary.mjs
// `scripts/ci-summary.sh` 的自测：把「--expect 期望结论」的语义固化成可执行断言。
//
// 背景：摘要是给人看的，抽不到结论时旧版只会静静写一句「没有小结行」，CI 依旧是绿的。
// `--expect "<正则>"` 让调用方声明「本步骤必须出现哪条结论」，缺失即 `::error` + 退出码 1，
// 由 `ci.yml` 里的 `|| status=1` 把步骤变红。这里把该行为、以及「不给 --expect 时的向后兼容」
// 和「参数错误」都钉住。
//
// 六个行为用例（跑真脚本）：
//   ① 命中：日志有「结果：967 通过 / 0 失败 / 0 告警」→ 退出码 0，无 ::error
//   ② 未命中：期望「文案自查 10/10 通过」但日志没有 → 退出码 1，::error + 摘要写「预期结论缺失」
//   ③ 向后兼容：不给 --expect、日志也没有小结行 → 退出码 0，摘要写「没有…小结行」
//   ④ 非 CI 环境（无 $GITHUB_STEP_SUMMARY）：--expect 未命中同样退出码 1 并打 ::error
//   ⑤ 参数缺值：`--expect` 后面没值 → 退出码 2 + usage
//   ⑥ 未知选项：第三个参数不是 --expect → 退出码 2
//
// 五个接线断言（静态读 ci.yml + 调 scripts/ci-expectations.sh）：
//   ⑦ 每处 ci-summary.sh 调用都带 `--expect "$(sh scripts/ci-expectations.sh <key>)"`
//   ⑧ 每处调用都以 `|| status=1` 收尾（已红分支里允许 `|| true`）
//   ⑨ ci.yml 用到的 key 与 `--list` 表双向一致（无死条目、无未登记 key）
//   ⑩ 表里每个 key 都能解析出非空正则
//   ⑪ unknown key 有明确报错（退出码 2 + 可用 key 提示）
//
// 三个回放断言（拿真实日志尾部当样本，措辞一变就红）：
//   ⑫ 每个 key 都有样本 `scripts/fixtures/ci-logs/<key>.log`，且样本与 key 双向一致
//   ⑬ 每条正则在对应样本上用 `grep -aE` 命中（与 ci-summary.sh 同工具同参数）
//   ⑭ 每份样本都带 `# source:` 出处行（防止编造样本冒充真实输出）
//
// 三个清单断言（SHA256 + source 双源互证，手改样本不重新封存就红）：
//   ⑮ 样本清单 `scripts/fixtures/ci-logs/.manifest.json` 与样本文件双向一致
//   ⑯ 清单里每条 sha256 与样本字节一致
//   ⑰ 清单里的 source 与样本 `# source:` 行一致（两个来源互相印证）
//
// 一个回填断言（样本来源不能随手编）：
//   ⑱ `--from-ci` 表里的步骤名与产物名都在 ci.yml 里存在（改名即红，回填不会写出假出处）
//
// 一个注解断言（红的地方要能在 Checks 页上自己说话）：
//   ⑲ 断言失败必须打出 `::error title=步骤摘要自测失败 …::…`：标题里的 `,` `:` 转义、正文折成单行
//      （`%0A`），且 `wiring()` 里真的打印它。没有这条时，Runner 上只看到通用的一句
//      `Process completed with exit code 1.`，「哪份样本、哪个哈希漂了」得展开日志才找得到
//      （实测 2026-11-04 的真红演练 run 41937577101 就是这个形态）。
//
// 一个演练断言（唯一会自动推提交的那条路不能接歪）：
//   ⑳ `scripts/ci-doctor.sh drill` 的接线：usage 与 dispatch 都登记、有 trap 兜底回滚、
//      没有 --yes 不推、只推 main 且永不 force push、期望注解由本地现场生成（不硬编码文案）。
//
// 一个定时断言（演练不能只靠人记得跑）：
//   ㉑ `.github/workflows/drill-nightly.yml` 的接线：有 cron 调度与 `workflow_dispatch`（排障能手动
//      重跑）、跑的是 `drill --keys all --yes`（一次漂满全部样本，⑯ 的「共 N 行明细」折行路径才被
//      覆盖）、用 PAT（`secrets.DRILL_TOKEN`）而不是 `GITHUB_TOKEN` 推（后者推的提交不会再触发
//      ci.yml，演练只能假绿）、有 `concurrency`（两次演练同时抢 main 的 HEAD）、有「只剥
//      `# drill: 注入漂移` marker 行」的残留兜底、失败时开 issue（否则红了没人知道）、绿回来时
//      把那条失败 issue 关掉（否则它永远挂着，`nightly` 每周都报「还挂着未关的失败 issue」）。
//
// 一个到期预警断言（PAT 到期那天别让人以为是代码坏了）：
//   ㉒ `drill-nightly.yml` 里 `DRILL_TOKEN` 的有效期体检：读 GitHub 回的
//      `github-authentication-token-expiration` 响应头；剩 ≤14 天只 `::warning`（本周演练照跑，
//      Checks 页点名）、401 / 已过期才红、API 抖动与「永不过期」都不许阻断演练；体检排在演练之前；
//      且该 step 的 `run:` 块里不许出现 `${{ }}` —— 那样本地把它抠出来复现会 `Bad substitution`
//      （实测踩过一次），插值一律走 env（`$GITHUB_REPOSITORY` 等）。
//
// 一个「定时演练核对」断言（下周一之后别靠手敲 gh 去核对）：
//   ㉓ `sh scripts/ci-doctor.sh nightly [run-id]`：登记在 usage 与 dispatch 里；只认 `--event schedule`
//      触发（手工 workflow_dispatch 绿了说明不了定时链路还在跑）；还没有 schedule 运行时报 ⏳ 并 exit 1
//      （「没数据」不许当「通过」）；用 `^{tree}` 对比证明回滚后净变更为零（只看 commit message 会漏掉
//      「回滚提交夹带了别的改动」）；残留 marker 扫描用 `git ls-tree -r`；到期体检取不到步骤名时必须
//      退回全文匹配（日志归档缺步骤元数据时整份日志是 `UNKNOWN STEP`，只按步骤名 grep 会把健康的定时
//      运行报成「没找到体检输出」）；且它必须只读——核对工具一旦会 git commit / git push，就会改动被
//      核对的对象。
//
// 重采样（两条路，都不需要手抄日志）：
//   `--write-fixtures [key,key]`
//                        本地重跑 lint / typecheck / i18n / governance / lab-terminal / lab-api /
//                        snmp / engines / simulation 九步，把真实输出尾部写回样本并封存清单；
//                        某步 exit≠0 就跳过该 key（失败输出绝不当样本）。带 key 列表时只重采这几份
//                        （新增样本时别把其余样本的出处从 CI 改成「本地」）；simulation 要本机装好
//                        mininet + uvicorn，engines 纯 Node。
//   `--from-ci [run-id]` 从该次运行的产物（ci.yml 里 `tee` 落盘的那份）回填，覆盖全部十二个 key，
//                        包含本地跑不了的 bff / ui / lab-bff（都要 `.output` 构建产物）；步骤名与 job 名取自这次的 `gh run view`。
// 两条路都会在写回后立刻把正则回放一遍，措辞漂移当场就报；任一不过退出码 1。
// `--seal --reason "…"` 是应急入口（只重封清单、不碰样本）：它能给任意字节盖章，所以正常流程里
// 不该用它；真用了必须给 --reason，否则直接拒绝（盘上清单原样保留，⑯ 继续红）。理由是给人看的：
// 它会被排成现成的 commit message 草稿（标题带理由、正文带改动清单），不进清单结构。它先打印
// 「本次封存改动了什么」逐条明细（字节变了 / 出处变了 / 新封 / 移除），没有任何变化就说没有。
// 四种入口（含 `ci-doctor fixtures`）的「何时允许 / 之后必须做什么 / 被哪条断言抓」只在
// quickstart 的表里维护一份：layers/content/collections/cn/documents/1.getting-started/quickstart.md
// §「CI 样本重采的四个入口」（en 同章节镜像）。改这里的行为就同步那张表，别在注释里另写一套。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = "scripts/ci-summary.sh";
const OK_LOG = "结果：967 通过 / 0 失败 / 0 告警\n文档体系自测 4/4 通过\n";
const PLAIN_LOG = "$ vue-tsc -b --pretty\n▎ TNB ACTIVE — tsconfig ok\n";
const FIXTURE_DIR = "scripts/fixtures/ci-logs";
const TABLE_SCRIPT = "scripts/ci-expectations.sh";
const MANIFEST = `${FIXTURE_DIR}/.manifest.json`;
const fixturePath = (key) => `${FIXTURE_DIR}/${key}.log`;
const fixtureKeysOnDisk = () =>
	readdirSync(join(ROOT, FIXTURE_DIR))
		.filter((f) => f.endsWith(".log"))
		.map((f) => f.replace(/\.log$/, ""))
		.sort();
const sha256 = (p) => createHash("sha256").update(readFileSync(join(ROOT, p))).digest("hex");
const sourceOf = (p) => (readFileSync(join(ROOT, p), "utf8").match(/^# source: (.*)$/m) ?? ["", ""])[1];

/**
 * GitHub 注解行：`::error title=<标题>::<正文>`。
 * 转义按 GitHub 的两套规矩来，别混：**标题（属性）**要转 `%` `\r` `\n` `:` `,`，
 * **正文（消息）**只转 `%` `\r` `\n`。正文里的 `:` 若也转成 `%3A`，Runner 不解码，
 * 注解里就会原样显示 `%3A`——比不转还糟。注解只认单行，多行明细只放首行加一句「共 N 行」，
 * 完整明细留给上面的 `❌` 块（注解会被 GitHub 截断，日志不会）。
 */
function annotationOf(title, detail) {
	const prop = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A").replace(/:/g, "%3A").replace(/,/g, "%2C");
	const msg = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
	const lines = (detail ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
	const head = lines[0] ?? "（无明细）";
	const more = lines.length > 1 ? `（共 ${lines.length} 行明细，见日志）` : "";
	return `::error title=${prop(title)}::${msg(head + more)}`;
}

/** 从一段真实日志里取要写进样本的那几行（与 ci.yml 里 `tee` 出来的文件同源） */
function pickTail(text, { tail, keepBanner = false, keep }) {
	return text
		.split("\n")
		.map((l) => l.replace(/\s+$/, ""))
		.filter((l) => l.length > 0 && (keepBanner || !l.startsWith("$ ")) && (!keep || keep.test(l)))
		.slice(-tail);
}

function writeFixture(key, source, hint, body) {
	const header = [`# key: ${key}`, `# source: ${source}`, `# 更新方式：${hint}`];
	writeFileSync(join(ROOT, fixturePath(key)), `${header.join("\n")}\n${body.join("\n")}\n`);
}

/** 把刚写回的样本立刻喂回表里的正则：措辞漂移要在这里喊，而不是等下一次跑断言 */
function replayFixture(key) {
	const re = spawnSync("sh", [TABLE_SCRIPT, key], { cwd: ROOT, encoding: "utf8" }).stdout?.trim() ?? "";
	return { re, hit: spawnSync("grep", ["-aE", re, join(ROOT, fixturePath(key))]).status === 0 };
}

// `--from-ci` 表：key → 产物名 + 产物内文件名 + 该步骤在 ci.yml 里的 name。
// 步骤名写进 `# source:`，所以它必须与 ci.yml 一致（⑱ 静态校验），回填时还要在这次运行里
// 真的找到同名步骤（证明出处不是编的）。产物名同理。
const CI_ARTIFACTS = [
	{ key: "lint", artifact: "check-logs-quality", file: "lint.log", step: "Lint", tail: 6, keepBanner: true },
	{ key: "typecheck", artifact: "check-logs-quality", file: "typecheck.log", step: "Typecheck", tail: 6, keepBanner: true },
	{ key: "i18n", artifact: "check-logs-quality", file: "i18n.log", step: "Text (i18n) guard", tail: 8 },
	{
		key: "governance",
		artifact: "check-logs-quality",
		file: "governance.log",
		step: "Governance guard",
		tail: 12,
		keep: /结果：|自测|项通过/
	},
	{ key: "bff", artifact: "check-logs-runtime", file: "check-bff.log", step: "Gateway contract checks", tail: 8 },
	{
		key: "lab-bff",
		artifact: "check-logs-runtime",
		file: "check-lab-bff.log",
		step: "Lab BFF channel checks",
		tail: 8
	},
	{ key: "ui", artifact: "check-logs-runtime", file: "check-ui.log", step: "Page UI checks", tail: 8 },
	{
		key: "lab-terminal",
		artifact: "check-logs-runtime",
		file: "lab-terminal.log",
		step: "Lab terminal PTY checks",
		tail: 8
	},
	{
		key: "lab-api",
		artifact: "check-logs-quality",
		file: "lab-api.log",
		step: "Mininet API source guard",
		tail: 8
	},
	{
		key: "snmp",
		artifact: "check-logs-quality",
		file: "snmp.log",
		step: "SNMP agent self-check",
		tail: 10
	},
	{
		key: "engines",
		artifact: "check-logs-quality",
		file: "engines.log",
		step: "Engines self-check",
		tail: 10
	},
	{
		key: "simulation",
		artifact: "check-logs-simulation",
		file: "simulation.log",
		step: "Simulation session checks",
		tail: 12,
		keep: /✅|❌|项通过/
	}
];

/** 读当前清单（文件缺失 / JSON 坏掉都当空清单：断言层会把「清单为空」判红） */
function readManifest() {
	try {
		return JSON.parse(readFileSync(join(ROOT, MANIFEST), "utf8"));
	} catch {
		return {};
	}
}

/** 新旧清单的差异，说人话（谁新封、谁被删、谁的字节或出处变了） */
function manifestDiff(before, after) {
	const out = [];
	for (const key of Object.keys(after).sort()) {
		const old = before[key];
		if (!old) {
			out.push(`${key}: 新封存（清单里原先没有这条）`);
			continue;
		}
		if (old.sha256 !== after[key].sha256)
			out.push(`${key}: 字节变了 ${String(old.sha256 ?? "(无)").slice(0, 12)}… → ${after[key].sha256.slice(0, 12)}…`);
		if (old.source !== after[key].source)
			out.push(`${key}: 出处变了\n     旧「${old.source ?? "(无)"}」\n     新「${after[key].source}」`);
	}
	for (const key of Object.keys(before).sort()) {
		if (!after[key])
			out.push(`${key}: 已从清单移除（样本文件不在了）`);
	}
	return out;
}

/** 盘上全部样本的清单快照（还没落盘） */
function snapshotManifest() {
	const rows = {};
	for (const key of fixtureKeysOnDisk())
		rows[key] = { sha256: sha256(fixturePath(key)), source: sourceOf(fixturePath(key)) };
	return rows;
}

/** 把快照封存进清单并打印改动；样本任何字节改动都会与清单对不上 */
function seal(rows = snapshotManifest()) {
	const keys = Object.keys(rows);
	const changes = manifestDiff(readManifest(), rows);
	writeFileSync(join(ROOT, MANIFEST), `${JSON.stringify(rows, null, "\t")}\n`);
	console.log(`✅ 已封存 ${MANIFEST}（${keys.length} 条：${keys.join(" / ")}）`);
	if (changes.length === 0)
		console.log("   清单无变化（样本字节与出处都与原清单一致）");
	else
		console.log(`   本次封存改动 ${changes.length} 处：\n${changes.map((c) => `   · ${c}`).join("\n")}`);
	return changes;
}

// `--seal --reason "…"`：只重封清单、不跑任何命令 —— 应急入口，样本正常不该由人来写。
// 没给理由就拒绝封存（盘上清单保持原样、⑯ 继续红），给了就把理由整理成现成的 commit message。
if (process.argv.includes("--seal")) {
	console.log("⚠️  --seal 是应急入口：正常重采请用 --write-fixtures（本地九步）或 --from-ci [run-id]（全部十二份）。");
	console.log("    它能给任何字节盖章，也就能把篡改合法化，所以这次封存必须留下理由（--reason），");
	console.log(`    理由是写给人看的：它被排成 commit message 草稿，不进清单结构（清单仍只有 ${fixtureKeysOnDisk().length} 条 key）。`);
	const argv = process.argv.slice(2);
	const at = argv.indexOf("--reason");
	const reason = at === -1 ? "" : (argv[at + 1] ?? "").trim();
	const rows = snapshotManifest();
	const pending = manifestDiff(readManifest(), rows);

	if (pending.length > 0 && !reason) {
		console.log(`\n❌ 这次 --seal 会改动 ${pending.length} 处，但没给理由，拒绝封存（盘上清单原样保留，⑯ 继续红）：`);
		for (const c of pending) console.log(`   · ${c}`);
		console.log("\n   手工封存要写明改了哪一份、为什么 --write-fixtures / --from-ci 都走不了：");
		console.log("   例：node scripts/check-ci-summary.mjs --seal --reason \"CI 产物已过期，ui.log 按 run 41928777512 第三次重试的日志手工补齐\"");
		process.exit(1);
	}

	seal(rows);
	if (pending.length === 0) {
		console.log("\n😐 样本本来就和清单一致：没有变化就没有要提交的东西，这次不需要 --reason。");
		process.exit(0);
	}

	// 出处那条差异自带换行，排进 commit 正文时压回一行，免得正文被断成两段
	const body = pending.map((c) => `- ${c.replace(/\s*\n\s*/g, " ")}`).join("\n");
	const keys = [...new Set(pending.map((c) => c.slice(0, c.indexOf(":"))))];
	console.log(`\n📝 commit message 草稿（复制即用，理由已排进标题、改动清单已排进正文）：\n`);
	console.log(`chore(ci): 手工重封 ${keys.join(" / ")} 样本 — ${reason}\n\n${body}\n`);
	process.exit(0);
}

// `--write-fixtures`：重采样本后退出，不跑断言（断言要求样本非空且最新）
// 不绿不写：失败的输出一旦写成样本，就成了「真实日志」的赝品，后面谁也看不出来。
// `--write-fixtures` 看退出码，`--from-ci` 看该步骤在这次运行里的结论——两条路径共用这一句，措辞不许分叉
const NO_RED_SAMPLE = "不把失败输出固化成样本";

if (process.argv.includes("--write-fixtures")) {
	const jobs = [
		// lint / typecheck 成功时只有 pnpm 回显的 `$ eslint .` 一行，banner 必须留（正则就指着它）
		{ key: "lint", cmd: "pnpm lint", tail: 6, keepBanner: true },
		{ key: "typecheck", cmd: "pnpm typecheck", tail: 6, keepBanner: true },
		{ key: "i18n", cmd: "pnpm check:i18n", tail: 8 },
		{ key: "governance", cmd: "pnpm check:governance", tail: 12, keep: /结果：|自测|项通过/ },
		// 需要 POSIX 的 `pty` 与 bash：非 POSIX 平台会跳过（缺小结行 → 这一步在本地就该红）
		{ key: "lab-terminal", cmd: "pnpm check:lab-terminal", tail: 8 },
		// 零第三方依赖的源码守卫（与 CI 的 `lab-api` 步骤同一条命令）
		{ key: "lab-api", cmd: "python3 scripts/check-mininet-api.py --source-only", tail: 8 },
		// SNMP 采集面（与 CI 的 `snmp` 步骤同一条命令；真子进程用例要几秒，无 root）
		{ key: "snmp", cmd: "python3 scripts/check-snmp.py", tail: 10 },
		// 引擎分层（纯 Node，与 CI 的 `engines` 步骤同一条命令）
		{ key: "engines", cmd: "pnpm check:engines", tail: 10 },
		// 真后端会话（与 CI 的 `simulation` 步骤同一条命令）：要本机装好 mininet + uvicorn，
		// `LAB_SKIP_STARTUP_CLEANUP=1` 与非 root 环境一致（否则 `mn -c` 会卡住启动）。
		{
			key: "simulation",
			cmd: "LAB_SKIP_STARTUP_CLEANUP=1 python3 scripts/check-simulation-api.py",
			tail: 12,
			keep: /✅|❌|项通过/
		}
	];
	// 可选 key 过滤：`--write-fixtures engines,simulation` 只重采这几份，别为了两份新样本
	// 把 lint / typecheck / governance 一并重跑（那会把它们的出处从 CI 改成「本地」）。
	const at = process.argv.indexOf("--write-fixtures");
	const onlyArg = process.argv[at + 1];
	const only = onlyArg && !onlyArg.startsWith("--") ? onlyArg.split(",").map((k) => k.trim()).filter(Boolean) : null;
	const unknown = (only ?? []).filter((k) => !jobs.some((j) => j.key === k));
	if (unknown.length) {
		console.log(`❌ 未知 key：${unknown.join(", ")}（可用：${jobs.map((j) => j.key).join(" / ")}）`);
		process.exit(2);
	}
	const selected = only ? jobs.filter((j) => only.includes(j.key)) : jobs;
	if (only)
		console.log(`只重采 ${selected.map((j) => j.key).join(" / ")}（其余样本不动）`);
	// 先跑完、再统一落盘：check:governance 会跑本脚本读样本，跑到一半改样本会让它假红
	const collected = [];
	for (const { key, cmd, tail, keep, keepBanner } of selected) {
		const r = spawnSync("sh", ["-c", cmd], { cwd: ROOT, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
		collected.push({ key, cmd, status: r.status, body: pickTail(`${r.stdout ?? ""}${r.stderr ?? ""}`, { tail, keep, keepBanner }) });
	}

	let problems = 0;
	for (const { key, cmd, status, body } of collected) {
		// 不绿不写（规矩见 NO_RED_SAMPLE）：失败的输出一旦写成样本，就成了「真实日志」的赝品
		if (status !== 0) {
			problems++;
			console.log(`❌ 跳过 ${fixturePath(key)}：\`${cmd}\` exit ${status}，${NO_RED_SAMPLE}（先让这步本地变绿再重采）`);
			continue;
		}
		const source = `本地 \`${cmd}\` 真实输出尾部（${new Date().toISOString().slice(0, 10)} 重采）`;
		writeFixture(key, source, "node scripts/check-ci-summary.mjs --write-fixtures", body);
		console.log(`✅ 已刷新 ${fixturePath(key)}（${cmd} exit 0，${body.length} 行）`);
		const { re, hit } = replayFixture(key);
		if (!hit) {
			problems++;
			console.log(`   ⚠️ 正则不再命中新样本：key=${key} 正则=${JSON.stringify(re)} — 同步更新 ${TABLE_SCRIPT} 里这条正则`);
		}
	}
	console.log("\n⚠️  bff / ui 需构建产物 + 真浏览器，本地跑不了：用 `--from-ci [run-id]` 从 CI 产物回填（别再手抄）。");
	seal();
	process.exit(problems > 0 ? 1 : 0);
}

// `--from-ci`：把「机器抓的日志」回填成样本 —— 从该次运行的产物里取 ci.yml 用 tee 落盘的那份，
// 所以样本出处不再是「某人从 gh run view 里挑了几行粘过来」（唯一能手工伪造的环节）。
if (process.argv.includes("--from-ci")) {
	const argv = process.argv.slice(2);
	const at = argv.indexOf("--from-ci");
	const explicit = argv[at + 1];
	// 子进程失败要能干净地报错，而不是抛栈
	const gh = (...args) => spawnSync("gh", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
	const fail = (msg) => {
		console.log(`❌ ${msg}`);
		process.exit(1);
	};

	const runId = explicit && /^\d+$/.test(explicit)
		? explicit
		: (gh("run", "list", "--limit", "1", "--json", "databaseId", "--jq", ".[0].databaseId").stdout ?? "").trim();
	if (!runId)
		fail("拿不到 run id：gh 未登录、无运行记录，或参数不是数字（用法：--from-ci [run-id]）");

	// 该运行里真实存在的「步骤名 → job 名」：`# source:` 要写这两个名字，必须是这次真跑过的
	const view = gh("run", "view", runId, "--json", "jobs,headSha");
	if (view.status !== 0)
		fail(`gh run view ${runId} 失败：${(view.stderr ?? "").trim().split("\n")[0]}`);
	let jobsMeta = [];
	try {
		jobsMeta = JSON.parse(view.stdout).jobs ?? [];
	} catch {
		fail(`gh run view ${runId} 的输出不是 JSON`);
	}
	// 步骤名 → { job 名, 结论 }：`# source:` 要写 job 名，而结论决定这一步的日志能不能当样本
	// （失败步骤的日志同样被 ci.yml 的 tee 落盘并上传，直接回填就等于把红输出固化下来）
	const stepMeta = new Map();
	for (const job of jobsMeta) {
		for (const step of job.steps ?? [])
			stepMeta.set(step.name, { job: job.name, conclusion: step.conclusion ?? step.status });
	}

	const dir = join(ROOT, "ci-logs/downloads", runId);
	rmSync(dir, { recursive: true, force: true });
	const dl = gh("run", "download", runId, "-D", dir);
	if (dl.status !== 0)
		fail(`gh run download ${runId} 失败（产物可能已过期）：${(dl.stderr ?? "").trim().split("\n")[0]}`);

	/** 产物布局随 upload-artifact 版本变过（v4 起剥掉公共前缀），按 basename 兜底找 */
	const findArtifactFile = (artifact, file) => {
		const root = join(dir, artifact);
		const walk = (d) => {
			let entries = [];
			try {
				entries = readdirSync(d, { withFileTypes: true });
			} catch {
				return null;
			}
			for (const e of entries) {
				const p = join(d, e.name);
				if (e.isDirectory()) {
					const found = walk(p);
					if (found) return found;
				} else if (e.name === file) {
					return p;
				}
			}
			return null;
		};
		return walk(root);
	};

	let problems = 0;
	for (const { key, artifact, file, step, tail, keep, keepBanner } of CI_ARTIFACTS) {
		const meta = stepMeta.get(step);
		if (!meta) {
			problems++;
			console.log(`❌ 跳过 ${fixturePath(key)}：run ${runId} 里找不到名为「${step}」的步骤（步骤改名了？同步 CI_ARTIFACTS）`);
			continue;
		}
		// 与 --write-fixtures 同一条规矩（NO_RED_SAMPLE），只是这里读的是步骤结论而不是退出码：
		// 产物里那份 log 是真的，但它是红的
		if (meta.conclusion !== "success") {
			problems++;
			console.log(`❌ 跳过 ${fixturePath(key)}：run ${runId} 里「${step}」的结论是 ${meta.conclusion}，${NO_RED_SAMPLE}（换一次该步骤 success 的运行）`);
			continue;
		}
		const path = findArtifactFile(artifact, file);
		if (!path) {
			problems++;
			console.log(`❌ 跳过 ${fixturePath(key)}：产物 ${artifact}/${file} 不存在（产物过期？或 ci.yml 改了产物路径）`);
			continue;
		}
		const body = pickTail(readFileSync(path, "utf8"), { tail, keep, keepBanner });
		const source = `CI run ${runId} 步骤 "${step}"（job: ${meta.job}）产物 ${artifact}/${file} 尾部（${new Date().toISOString().slice(0, 10)} 回填）`;
		writeFixture(key, source, "node scripts/check-ci-summary.mjs --from-ci [run-id]", body);
		console.log(`✅ 已回填 ${fixturePath(key)}（run ${runId} / ${step}，${body.length} 行）`);
		const { re, hit } = replayFixture(key);
		if (!hit) {
			problems++;
			console.log(`   ⚠️ 正则不再命中回填的样本：key=${key} 正则=${JSON.stringify(re)} — 同步更新 ${TABLE_SCRIPT} 里这条正则`);
		}
	}
	console.log(`\n📦 产物留在 ${dir.replace(`${ROOT}/`, "")}（已 gitignore）`);
	seal();
	process.exit(problems > 0 ? 1 : 0);
}

const dir = mkdtempSync(join(tmpdir(), "ci-summary-selftest-"));
const okLog = join(dir, "ok.log");
const plainLog = join(dir, "plain.log");
writeFileSync(okLog, OK_LOG);
writeFileSync(plainLog, PLAIN_LOG);

let seq = 0;
/** 跑一次摘要脚本，返回 { status, out, summary }；summary 为 null 表示本次不提供 $GITHUB_STEP_SUMMARY */
function run(args, { withSummary = true } = {}) {
	const summary = join(dir, `summary-${seq++}.md`);
	writeFileSync(summary, "");
	const env = { ...process.env };
	if (withSummary)
		env.GITHUB_STEP_SUMMARY = summary;
	else
		delete env.GITHUB_STEP_SUMMARY;
	const r = spawnSync("sh", [SCRIPT, ...args], { cwd: ROOT, env, encoding: "utf8" });
	return {
		status: r.status,
		out: `${r.stdout ?? ""}${r.stderr ?? ""}`,
		summary: withSummary ? readFileSync(summary, "utf8") : null
	};
}

const CASES = [
	{
		name: "命中：--expect 找到「结果：967 通过」",
		run: () => run(["governance guard", okLog, "--expect", "结果：[0-9]+ 通过"]),
		expect: ({ status, out, summary }) => status === 0
			&& !out.includes("::error")
			&& summary.includes("**关键结论**")
			&& summary.includes("结果：967 通过 / 0 失败 / 0 告警")
			&& !summary.includes("预期结论缺失")
	},
	{
		name: "未命中：--expect 找不到「文案自查 10/10 通过」→ 红",
		run: () => run(["i18n guard", okLog, "--expect", "文案自查 [0-9]+/[0-9]+ 通过"]),
		expect: ({ status, out, summary }) => status === 1
			&& out.includes("::error title=预期结论缺失 (i18n guard)::")
			&& summary.includes("**预期结论缺失**")
			&& summary.includes("文案自查 [0-9]+/[0-9]+ 通过")
	},
	{
		name: "向后兼容：不给 --expect、日志无小结行 → 仍然绿",
		run: () => run(["typecheck", plainLog]),
		expect: ({ status, out, summary }) => status === 0
			&& !out.includes("::error")
			&& summary.includes("日志里没有「N/N 项通过 / 结果：…」小结行")
			&& !summary.includes("预期结论缺失")
	},
	{
		name: "非 CI 环境：--expect 未命中也要 ::error + 退出码 1",
		run: () => run(["governance guard", plainLog, "--expect", "结果：[0-9]+ 通过"], { withSummary: false }),
		expect: ({ status, out, summary }) => status === 1
			&& out.includes("::error title=预期结论缺失")
			&& out.includes("（非 CI 环境：跳过步骤摘要）")
			&& summary === null
	},
	{
		name: "参数缺值：--expect 后面没值 → usage + 退出码 2",
		run: () => run(["lint", okLog, "--expect"]),
		expect: ({ status, out }) => status === 2 && out.includes("usage: sh scripts/ci-summary.sh")
	},
	{
		name: "未知选项：第三个参数不是 --expect → usage + 退出码 2",
		run: () => run(["lint", okLog, "--bogus", "x"]),
		expect: ({ status, out }) => status === 2 && out.includes("unknown option: --bogus")
	}
];

let pass = 0;
let fail = 0;
try {
	for (const c of CASES) {
		let result = null;
		let err = null;
		try {
			result = c.run();
		} catch (e) {
			err = e;
		}
		const ok = !err && c.expect(result);
		if (ok) {
			pass++;
			console.log(`  ✅ ${c.name}`);
		} else {
			fail++;
			console.log(`  ❌ ${c.name}${result ? `（exit ${result.status}）` : ""}`);
			console.log(`     ${err ? err.message : (result.summary ?? result.out).split("\n").slice(0, 6).join("\n     ")}`);
		}
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}

// ── 接线断言：ci.yml 的每个调用点都必须走 --expect 表（scripts/ci-expectations.sh） ──
// 为什么不只测脚本本身：正则原先内联在 ci.yml 六处，改小结措辞时要同步改六处，
// 漏一处就静默退化。这层断言让「漏写 --expect / 漏写 || status=1 / key 写错 / 表里的
// key 没调用点」在本地就变红。
const CI_YML = ".github/workflows/ci.yml";
const EXPECT_CALL = /--expect "\$\(sh scripts\/ci-expectations\.sh ([a-z0-9-]+)\)"/;

const ciLines = readFileSync(join(ROOT, CI_YML), "utf8").split("\n");
const callSites = ciLines
	.map((line, idx) => ({ line: line.trim(), idx }))
	.filter(({ line }) => line.includes("sh scripts/ci-summary.sh ") && !line.startsWith("#"));

/** 最近的上一层 `if [ "$status" -ne 0 ]` 分支里？（用于放行已红分支的 `|| true`） */
function inFailedBranch(lines, idx) {
	for (let i = idx - 1; i >= 0; i--) {
		const t = lines[i].trim();
		if (t === "if [ \"$status\" -ne 0 ]; then")
			return true;
		if (t === "fi" || t === "done" || t.startsWith("for "))
			return false;
	}
	return false;
}

function table(key) {
	const r = spawnSync("sh", [TABLE_SCRIPT, key], { cwd: ROOT, encoding: "utf8" });
	return { status: r.status, out: (r.stdout ?? "").trim(), err: r.stderr ?? "" };
}

function wiring(name, ok, detail) {
	if (ok) {
		pass++;
		console.log(`  ✅ ${name}`);
	} else {
		fail++;
		console.log(`  ❌ ${name}`);
		if (detail)
			console.log(`     ${detail}`);
		// 注解放在明细之后：Checks 页读注解，日志读完整的 ❌ 明细，两处说的是同一件事。
		// 标题只写「第 N 条」不写「n/N」：分母是「已评估的断言数」，会被误读成「共 N 项」
		// （真红演练实测出过这个歧义：⑯ 是第 17 条，却显示成 1/17）
		console.log(annotationOf(`步骤摘要自测失败（第 ${pass + fail} 条）：${name}`, detail));
	}
	return ok;
}

const tableKeys = spawnSync("sh", [TABLE_SCRIPT, "--list"], { cwd: ROOT, encoding: "utf8" })
	.stdout
	.trim()
	.split("\n")
	.map((l) => l.split("\t")[0]);
const usedKeys = [
	...new Set(
		callSites
			.map(({ line }) => (line.match(EXPECT_CALL) ?? [])[1])
			.filter(Boolean)
	)
];

wiring(
	`${CI_YML} 每处 ci-summary.sh 调用都带 --expect "$(sh ${TABLE_SCRIPT} <key>)"（${callSites.length} 处）`,
	callSites.length > 0 && callSites.every(({ line }) => EXPECT_CALL.test(line)),
	callSites.filter(({ line }) => !EXPECT_CALL.test(line)).map(({ idx, line }) => `L${idx + 1}: ${line}`).join("\n")
);

wiring(
	"每处调用都以 `|| status=1` 收尾（已红分支里允许 `|| true`）",
	callSites.every(({ line, idx }) => line.endsWith("|| status=1") || (line.endsWith("|| true") && inFailedBranch(ciLines, idx))),
	callSites
		.filter(({ line, idx }) => !(line.endsWith("|| status=1") || (line.endsWith("|| true") && inFailedBranch(ciLines, idx))))
		.map(({ idx, line }) => `L${idx + 1}: ${line}`)
		.join("\n")
);

wiring(
	`ci.yml 用到的 key 与 \`--list\` 表双向一致（${usedKeys.join(" / ")}）`,
	usedKeys.length === tableKeys.length && usedKeys.every((k) => tableKeys.includes(k)),
	`used=[${usedKeys.join(", ")}] table=[${tableKeys.join(", ")}]`
);

wiring(
	"表里每个 key 都能解析出非空正则",
	tableKeys.length > 0 && tableKeys.every((k) => {
		const r = table(k);
		return r.status === 0 && r.out.length > 0;
	}),
	tableKeys.map((k) => `${k}=${JSON.stringify(table(k).out)}`).join(" ")
);

const bogus = table("bogus-key");
wiring(
	"unknown key 有明确报错（退出码 2 + 可用 key 提示）",
	bogus.status === 2 && /unknown key: bogus-key/.test(bogus.err) && /可用 key/.test(bogus.err),
	`exit=${bogus.status} stderr=${JSON.stringify(bogus.err.trim())}`
);

// ── 回放断言：每条正则都要在「真实输出」样本上命中 ──
// 为什么还不够：⑦～⑪ 只保证接线对，正则可以写对形式却匹配不上今天的措辞
// （例如小结从「N/N 项通过」改成「N/N cases passed」）。fixtures 是各步骤真实日志尾部，
// 用 `grep -E`（与 ci-summary.sh 用的同一工具、同一选项）回放，措辞一变这里就红。
const fixtureKeys = fixtureKeysOnDisk();
const missingFixture = tableKeys.filter((k) => !fixtureKeys.includes(k));
const orphanFixture = fixtureKeys.filter((k) => !tableKeys.includes(k));

wiring(
	`每个 key 都有真实输出样本 ${FIXTURE_DIR}/<key>.log（${fixtureKeys.length} 份）`,
	tableKeys.length > 0 && missingFixture.length === 0 && orphanFixture.length === 0,
	[
		missingFixture.length ? `缺样本: ${missingFixture.join(", ")}` : "",
		orphanFixture.length ? `无对应 key: ${orphanFixture.join(", ")}` : ""
	]
		.filter(Boolean)
		.join("\n")
);

const replayMiss = tableKeys
	.filter((k) => spawnSync("grep", ["-aE", table(k).out, join(ROOT, fixturePath(k))]).status !== 0);
wiring(
	"每条正则都在对应样本上命中（grep -aE，与 ci-summary.sh 同参数）",
	tableKeys.length > 0 && replayMiss.length === 0,
	replayMiss.map((k) => `grep -E ${JSON.stringify(table(k).out)} ${fixturePath(k)} → 未命中`).join("\n")
);

const noSource = fixtureKeys.filter((k) => !/^# source: /m.test(readFileSync(join(ROOT, fixturePath(k)), "utf8")));
wiring(
	"每份样本都带 `# source:` 出处（防止凭空编造的样本冒充真实输出）",
	fixtureKeys.length > 0 && noSource.length === 0,
	noSource.map((k) => `${fixturePath(k)} 缺 \`# source:\` 行`).join("\n")
);

// ⑱ 回填表 ↔ ci.yml：`--from-ci` 把步骤名与产物名写进 `# source:`，两者都必须在 ci.yml 里存在，
// 否则改完 workflow 就会「从产物里回填出一份出处编造的样本」（或者直接下载失败）。
const ciText = ciLines.join("\n");
const backfillMiss = CI_ARTIFACTS.flatMap(({ key, artifact, step }) => {
	const miss = [];
	if (!ciText.includes(`\n      - name: ${step}\n`))
		miss.push(`${key}: ci.yml 没有名为「${step}」的步骤`);
	if (!ciText.includes(`name: ${artifact}`))
		miss.push(`${key}: ci.yml 没有上传名为 ${artifact} 的产物`);
	return miss;
});
wiring(
	`--from-ci 回填表里的步骤名与产物名都在 ${CI_YML} 里存在（${CI_ARTIFACTS.length} 条）`,
	CI_ARTIFACTS.length > 0 && backfillMiss.length === 0,
	backfillMiss.join("\n")
);

// ── 清单断言：SHA256 与 source 双源互证 ──
// 为什么还要清单：⑭ 的 `# source:` 只是样本里的一行文字，改样本的人顺手也能改它。
// 清单独立记录「样本字节的 sha256 + 它声称的出处」，任何不经过 --seal 的样本改动都会
// 让哈希对不上，任何只改头部不改正文的操作也会让两处 source 打架。
const manifest = readManifest();
const manifestKeys = Object.keys(manifest).sort();

wiring(
	`样本清单 ${MANIFEST} 与样本文件双向一致（${manifestKeys.length} 条）`,
	manifestKeys.length > 0 && fixtureKeys.length === manifestKeys.length && fixtureKeys.every((k) => manifestKeys.includes(k)),
	[
		...fixtureKeys.filter((k) => !manifestKeys.includes(k)).map((k) => `缺清单记录: ${k}（修复：node scripts/check-ci-summary.mjs --seal）`),
		...manifestKeys.filter((k) => !fixtureKeys.includes(k)).map((k) => `清单多出记录: ${k}（样本已删，修复：--seal）`)
	].join("\n")
);

const hashDrift = fixtureKeys.filter((k) => manifest[k]?.sha256 !== sha256(fixturePath(k)));
wiring(
	"清单里每条 sha256 与样本字节一致（手改样本未重新封存即红）",
	manifestKeys.length > 0 && hashDrift.length === 0,
	hashDrift
		.map((k) => `${k}: 清单 ${String(manifest[k]?.sha256 ?? "(无)").slice(0, 12)}… ≠ 实际 ${sha256(fixturePath(k)).slice(0, 12)}…（改完样本请跑 --seal）`)
		.join("\n")
);

const sourceDrift = fixtureKeys.filter((k) => (manifest[k]?.source ?? "") !== sourceOf(fixturePath(k)));
wiring(
	"清单里的 source 与样本 `# source:` 行互证一致",
	manifestKeys.length > 0 && sourceDrift.length === 0,
	sourceDrift
		.map((k) => `${k}: 清单「${manifest[k]?.source ?? "(无)"}」≠ 样本「${sourceOf(fixturePath(k))}」`)
		.join("\n")
);

// ⑲ 注解契约：红的地方必须能在 Checks 页上自己说话。
// 断言的是四件会真的坏掉的事：多行明细（GitHub 只认单行，未折行时注解直接失效）、
// 标题里的 `,` `:` 未转义（注解头被截断，标题后半截跑到正文里）、正文被**过度**转义
// （`%3A` 会原样显示给用户）、以及 wiring() 干脆不打印注解（改造时把 console.log 删掉，
// 前面几条再对也没人看见）。
const annotationSample = annotationOf("步骤摘要自测失败（第 17 条）：⑯ a, b: c", "ui: 清单 aaa… ≠ 实际 bbb…\n治理: 第二行");
const wiringSource = readFileSync(fileURLToPath(import.meta.url), "utf8");
const printsAnnotation = /console\.log\(annotationOf\(/.test(wiringSource);
wiring(
	"断言失败打出可注解的 ::error（单行、标题转义、正文不过度转义、wiring() 真的打印）",
	annotationSample.startsWith("::error title=步骤摘要自测失败（第 17 条）：⑯ a%2C b%3A c::")
	&& annotationSample.endsWith("ui: 清单 aaa… ≠ 实际 bbb…（共 2 行明细，见日志）")
	&& !annotationSample.includes("\n")
	&& printsAnnotation,
	[
		`annotationOf 产出: ${annotationSample}`,
		printsAnnotation ? "" : "wiring(): 没找到 console.log(annotationOf(...))，注解不会出现在日志里"
	].filter(Boolean).join("\n")
);

// ⑳ 真红演练的接线：`sh scripts/ci-doctor.sh drill` 是唯一会自动往 main 推提交的路径 ——
// 接错要么往主干留垃圾，要么把「注解真的上到了 Checks 页」这件事降级成无人验证。静态钉六件事：
// 子命令在 usage 与 dispatch 里都登记、有 trap 兜底回滚、没有 --yes 不推、只推 DRILL_BRANCH=main
// 且永不 force push、期望注解由本地 check-ci-summary.mjs 现场生成（不硬编码文案，改措辞不会让演练失效）。
const DOCTOR = "scripts/ci-doctor.sh";
let doctorSrc = "";
try {
	doctorSrc = readFileSync(join(ROOT, DOCTOR), "utf8");
} catch {}
const drillAt = doctorSrc.indexOf("cmd_drill()");
const drillBody = drillAt === -1 ? "" : doctorSrc.slice(drillAt);
// dispatch 的 case 列表会随子命令增长（`status | logs | … | nightly | all`），所以按结构取成员，
// 不钉字面量——新增一个子命令不该让「drill 已登记」这条断言变红
const dispatchArms = [...doctorSrc.matchAll(/^\t([a-z]+(?: \| [a-z]+)*)\)$/gm)]
	.flatMap((m) => m[1].split(" | "));
const drillMiss = [
	/^\s*drill\s+真红演练/m.test(doctorSrc) ? "" : "usage 里没有 drill 子命令的说明（sh scripts/ci-doctor.sh --help 应列出它）",
	dispatchArms.includes("drill") ? "" : "dispatch 的 case 列表没接纳 drill（子命令会落进「未知子命令」）",
	/^\s*trap drill_cleanup EXIT$/m.test(doctorSrc) ? "" : "缺 trap drill_cleanup EXIT：中途失败会把漂移留在 main 上",
	/--yes/.test(drillBody) && /必须显式同意/.test(drillBody) ? "" : "没有 --yes 闸门：不加确认就会往 main 推提交",
	/^DRILL_BRANCH=main$/m.test(doctorSrc) ? "" : "DRILL_BRANCH 不是 main（ci.yml 只在 push main 时跑）",
	/git push -[a-z-]*f\b|--force/.test(doctorSrc) ? "出现了 force push：演练永远不许强推，回滚要用一次正常提交" : "",
	/--keys/.test(drillBody) ? "" : "没有 --keys 批量演练：一次只能验一份样本，⑯ 的「共 N 行明细」折行路径永远验不到",
	/diff -q "\$tmp_exp"/.test(drillBody) ? "" : "注解比对退化成单条匹配：批量演练时「少一条 / 多一条 / 明细折行丢了」都不会被发现",
	/git checkout "\$drill_pre" -- \$drill_files/.test(drillBody) ? "" : "回滚只还原一份样本：批量演练会把剩下的漂移留在 main 上",
	/check-ci-summary\.mjs/.test(drillBody) && !/::error title=步骤摘要自测失败/.test(doctorSrc) ? "" : "期望注解不是本地现场生成（drill 应调 check-ci-summary.mjs，且不许硬编码注解文案）"
].filter(Boolean);
wiring(
	`${DOCTOR} 的 drill 接线（usage / dispatch / trap 回滚 / --yes / 只推 main / --keys 批量 / 期望文案现场生成）`,
	drillMiss.length === 0,
	drillMiss.join("\n")
);

// ㉑ 定时演练：人工 drill 能覆盖「注解真的落到 Checks 页」，但只有人记得跑时才跑。定时化以后最怕
// 的不是红，是**假绿**——用 GITHUB_TOKEN 推的提交不会再触发 ci.yml，演练会「等不到运行」而判无效，
// 所以 PAT 是硬要求；另外两次演练同时往 main 推会互相抢 HEAD，兜底还得能在 runner 被杀时只剥 marker 行。
const NIGHTLY = ".github/workflows/drill-nightly.yml";
let nightlySrc = "";
try {
	nightlySrc = readFileSync(join(ROOT, NIGHTLY), "utf8");
} catch {}
// 判据只认代码行：注释里也会出现 `if: success()` / `gh issue close` 这些字样 —— 实测把门禁改成
// `if: always()`、只留注释里那句引用时，按原文匹配的断言照样绿（连注释一起剥掉才算真的钉住）
const nightlyCode = nightlySrc.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
const nightlyMiss = [
	/cron:\s*['"]?[0-9*/, -]+['"]?/.test(nightlyCode) ? "" : "没有 cron 调度：定时演练根本没被排上",
	/workflow_dispatch/.test(nightlyCode) ? "" : "没有 workflow_dispatch：出问题只能等下周才能手动重跑",
	/drill --keys all --yes/.test(nightlyCode) ? "" : "不是 `drill --keys all --yes`：一次漂不满全部样本，⑯ 的「共 N 行明细」折行路径覆盖不到",
	/GH_TOKEN:\s*\$\{\{\s*secrets\.DRILL_TOKEN\s*\}\}/.test(nightlyCode) ? "" : "演练没用 PAT（secrets.DRILL_TOKEN）：GITHUB_TOKEN 推的提交不会触发 ci.yml，演练只能假绿",
	/^concurrency:/m.test(nightlyCode) ? "" : "没有 concurrency：两次演练会同时往 main 推提交，抢 HEAD",
	/sed -i [^\n]*\^# drill: 注入漂移/.test(nightlyCode) && /ls-tree -r/.test(nightlyCode)
		? ""
		: "没有残留漂移兜底：runner 在演练中途退出会把漂移留在 main 上（兜底要 `git ls-tree -r` 展开全部 .log，只剥 `# drill: 注入漂移` marker 行；少 `-r` 时只会吐出目录名，循环扫不到文件，「没有残留漂移」变成假话）",
	/if: failure\(\)[\s\S]{0,2000}?gh issue create/.test(nightlyCode) ? "" : "失败时不开 issue：定时检查红了没人知道（开 issue 的那一步必须是 `if: failure()`）",
	/if: success\(\)[\s\S]{0,2000}?gh issue close/.test(nightlyCode)
		? ""
		: "绿了不关旧的失败 issue：失败那一轮开的 issue 会一直挂着，`ci-doctor.sh nightly` 每周都报「还挂着未关的失败 issue」，久了就没人当真了（关 issue 的那一步必须是 `if: success()`）",
	/git push -[a-z-]*f\b|--force/.test(nightlyCode) ? "出现 force push：兜底回滚也要走一次正常提交" : ""
].filter(Boolean);
wiring(
	`${NIGHTLY} 的接线（cron / 手动可重跑 / --keys all / 用 PAT 推 / concurrency / 残留漂移兜底 / 失败开 issue / 绿了关旧 issue）`,
	nightlyMiss.length === 0,
	nightlyMiss.join("\n")
);

// ㉒ PAT 到期预警：`DRILL_TOKEN` 到期那天，演练会红在 checkout/push —— 那一刻离上次绿只有 7 天，
// 人第一反应会是「代码坏了」。所以工作流自己先体检：读 GitHub 在响应头里回的到期时间，
// 剩 ≤14 天只 warn（本周演练照跑），401/已过期才红，API 抖动或永不过期的 token 不许阻断演练。
// 另外钉住「run 块里不许出现 `${{ }}`」：里面有 `${{` 时本地把它抠出来跑会 `Bad substitution`
// （实测过一次），而这段正需要能脱离 Runner 复现——值一律走 env（`$GITHUB_REPOSITORY` 等）。
const expiryName = "Warn early when DRILL_TOKEN is about to expire";
const expiryAt = nightlySrc.indexOf(expiryName);
const drillStepAt = nightlySrc.indexOf("name: Drill all six samples");
const expiryBlock = expiryAt === -1 ? "" : nightlySrc.slice(expiryAt, drillStepAt === -1 ? nightlySrc.length : drillStepAt);
// 只钉 `run:` 块：`env:` 里的 `${{ secrets.DRILL_TOKEN }}` 是正常写法，插值出现在 shell 里才有问题
const expiryRunAt = expiryBlock.indexOf("run: |");
const expiryRun = expiryRunAt === -1 ? "" : expiryBlock.slice(expiryRunAt);
const warnDays = Number((nightlySrc.match(/WARN_DAYS:\s*(\d+)/) ?? [])[1] ?? NaN);
const expiryMiss = [
	expiryAt === -1 ? "没有 DRILL_TOKEN 有效期体检步骤：token 到期只会红在 push，看不出是权限问题" : "",
	drillStepAt !== -1 && expiryAt !== -1 && expiryAt > drillStepAt
		? "体检排在演练之后：等它说话时提交已经推上去了"
		: "",
	/github-authentication-token-expiration/.test(expiryBlock)
		? ""
		: "没读 `github-authentication-token-expiration` 响应头：拿不到到期时间，预警就无从谈起",
	/\[\s*"\$code"\s*=\s*'401'\s*\]/.test(expiryRun) && /::error title=drill-nightly DRILL_TOKEN 已失效/.test(expiryRun)
		? ""
		: "401（token 失效/被吊销/拼错）没有单独的硬红分支：那不划算，演练反正会挂，早点说清楚能省一轮排查",
	/\[\s*"\$left"\s*-le\s*0\s*\]/.test(expiryRun) && /::error title=drill-nightly DRILL_TOKEN 已过期/.test(expiryRun)
		? ""
		: "已过期的分支没有硬红（只靠 401 兜不住：GitHub 对「已过期但格式合法」的 token 有时仍回 200）",
	Number.isFinite(warnDays) && warnDays >= 1 && warnDays <= 30
		? ""
		: `WARN_DAYS 阈值不像是提前量（读到 ${warnDays}）：要么没做成 env，要么大到等于没有预警`,
	/if \[ "\$left" -le "\$\{WARN_DAYS:-\d+\}" \]; then/.test(expiryRun) && /::warning title=drill-nightly DRILL_TOKEN 还有/.test(expiryRun)
		? ""
		: "剩几天到期没有单独的 `::warning` 通道（或阈值没做成 env、或被短路成永不触发）：提前量若改成红，会把一次本来能跑完的演练提前判死",
	/if \[ "\$code" != '200' \]; then/.test(expiryRun) && /::warning title=drill-nightly 无法体检/.test(expiryRun)
		? ""
		: "API 抖动/无到期头时没有「不阻断」分支：一次网络抖动就会红掉整周演练",
	/\$\{\{/.test(expiryRun) ? `体检步骤的 run 块里出现了 \${{ }}：本地抠出来跑会 Bad substitution，改成 env（如 $GITHUB_REPOSITORY 这类变量）` : ""
].filter(Boolean);
wiring(
	`${NIGHTLY} 的 DRILL_TOKEN 有效期体检（读 expiration 头 / ≤N 天只 warn / 401 或已过期才红 / 抖动不阻断 / 排在演练前 / run 块无 \${{ }}）`,
	expiryMiss.length === 0,
	expiryMiss.join("\n")
);

// ㉓ 定时演练的「核对」入口：`sh scripts/ci-doctor.sh nightly` 把「下周一之后人工核对」从五个手敲的
// gh 调用变成一句命令。钉八件事——登记在 usage 与 dispatch 里；只认 `--event schedule`（手工
// workflow_dispatch 绿了说明不了定时链路还在跑）；还没有 schedule 运行时报 ⏳ 并 exit 1（「没数据」
// 不许当「通过」，同 `--expect` 的原则）；用 `^{tree}` 对比证明回滚后净变更为零（只看 commit message
// 会漏掉「回滚提交里夹带了别的改动」）；残留 marker 扫描用 `ls-tree -r`（少 `-r` 只吐目录名，
// 「没有残留漂移」会变成假话）；到期体检在步骤名不可用时退回全文匹配（`gh run view --log` 的日志归档
// 缺步骤元数据时整份日志的步骤列是 `UNKNOWN STEP` —— 2026-11-23 的 `#45166946240` 实测，只按步骤名
// grep 会把一次健康的定时运行报成「没找到体检输出」）；只读——它自己不能 git commit / git push，
// 否则核对工具会改动被核对的对象。
const auditAt = doctorSrc.indexOf("cmd_nightly()");
// 结束边界取 drill 那一节的标题注释，不是 `cmd_drill()`：`drill_cleanup()` 定义在 cmd_drill 之前，
// 按 `cmd_drill()` 切会把「git commit / git push」那些行算进 nightly 的只读检查里
const auditEndAt = doctorSrc.indexOf("# ── drill：");
const auditBody = auditAt === -1
	? ""
	: doctorSrc.slice(auditAt, auditEndAt === -1 ? undefined : auditEndAt);
// 「还没有 schedule 运行」那条分支要从**带 ⏳ 的那个** if 块取：文件里还有一处同名判断是
// 「解析 run-id」，它当然没有 exit 1
const auditNoRunBlock = (() => {
	for (let from = 0; ;) {
		const at = auditBody.indexOf("if [ -z \"$run_id\" ]; then", from);
		if (at === -1)
			return "";
		const end = auditBody.indexOf("\n\tfi\n", at);
		const block = end === -1 ? "" : auditBody.slice(at, end);
		if (block.includes("⏳"))
			return block;
		from = at + 1;
	}
})();
const auditMiss = [
	/^\s*nightly\s+核对每周一定时演练/m.test(doctorSrc) ? "" : "usage 里没有 nightly 子命令的说明",
	dispatchArms.includes("nightly") ? "" : "dispatch 的 case 列表没接纳 nightly（子命令会落进「未知子命令」）",
	auditBody === "" ? "找不到 cmd_nightly()：核对入口根本没实现" : "",
	/--event schedule/.test(auditBody)
		? ""
		: "没有把运行范围限到 `--event schedule`：手工 workflow_dispatch 的绿也会被当成「定时链路正常」",
	auditNoRunBlock !== "" && /exit 1/.test(auditNoRunBlock)
		? ""
		: "还没有 schedule 运行时的分支不是 exit 1：没数据会被显示成通过（与 `--expect` 同一条原则）",
	// 光报 ⏳ 分不清「没到时间」和「定时任务早被停了 / 默认分支上没有 cron」，那这只待办会一直挂着
	// 没人能判。诊断可以只读：工作流 state 走 API，cron 从默认分支上的工作流文件里读。
	/disabled_inactivity/.test(auditNoRunBlock) && /git show/.test(auditNoRunBlock)
		? ""
		: "⏳ 分支没自查「定时被停用 / 默认分支上没有 cron」：没触发时分不清是还没到时间，还是定时任务早就停了",
	/rev\^\{tree\}/.test(auditBody) && /pre\^\{tree\}/.test(auditBody)
		? ""
		: "没有用 `^{tree}` 对比回滚前后的树：只看 commit message 会漏掉「回滚提交夹带了别的改动」",
	/ls-tree -r/.test(auditBody)
		? ""
		: "残留 marker 扫描没用 `git ls-tree -r`：少 `-r` 时只吐目录名，循环扫不到 .log，「没有残留漂移」是假话",
	// 日志归档缺步骤元数据时 `gh run view --log` 的步骤列整份都是 `UNKNOWN STEP`，只按步骤名 grep
	// 会一条不剩：一次真打过「还剩 71 天」的健康定时运行会被报成「没找到体检输出」＝假红。
	// 数 `grep -aoE` 的条数而不是找「全文匹配」四个字——那条路只剩注释、只剩 echo 都算没实现
	(auditBody.match(/grep -aoE/g) ?? []).length >= 2 && /UNKNOWN STEP/.test(auditBody)
		? ""
		: "到期体检只有一条按步骤名取日志的路：步骤列变成 `UNKNOWN STEP` 时取不到，健康的定时运行会被报成「没找到体检输出」",
	/\bgit\s+(?:push|commit|add)\b/.test(auditBody)
		? "nightly 会往仓库写东西：核对工具不许改动被核对的对象（它必须是只读的）"
		: ""
].filter(Boolean);
wiring(
	`${DOCTOR} 的 nightly 核对入口（登记 / 只认 schedule / 没数据不假绿 / ⏳ 时自查定时是否被停用 / ^{tree} 证净变更为零 / ls-tree -r / 步骤名缺失时退回全文取体检输出 / 只读）`,
	auditMiss.length === 0,
	auditMiss.join("\n")
);

console.log(`\n步骤摘要自测 ${pass}/${pass + fail} 通过`);
// exitCode 而非 process.exit()：避免截断尚未刷出的 stdout
process.exitCode = fail > 0 ? 1 : 0;
