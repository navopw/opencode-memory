import { describe, expect, test } from "bun:test"
import {
	cosine,
	differsInDetail,
	diversify,
	isComparable,
	isRelevant,
	keywordHits,
	queryParts,
	score,
	selectMemories,
	stem,
	tokenize,
} from "../src/scoring.ts"
import { memory, tmpConfig, TEST_SIGNATURE } from "./helpers.ts"

const config = tmpConfig()

describe("tokenizing", () => {
	test("drops short tokens and stopwords, and de-duplicates", () => {
		expect(tokenize("The user is a user of pnpm", true)).toEqual(["user", "pnpm"])
	})

	test("finds words in every script, with or without accents", () => {
		// Regression: everything but a-z and 0-9 was dropped, so a memory in Russian
		// or Japanese could never be found by keyword.
		expect(tokenize("Übersetzungen prüfen")).toEqual(["ubersetzungen", "prufen"])
		expect(tokenize("отступы в четыре пробела")).toEqual(["отступы", "четыре", "пробела"])
		for (const [memoryText, question] of [
			["Las facturas se envían por correo", "como se envian las facturas"],
			["Сервер базы данных находится во Франкфурте", "где находится сервер"],
			["レビューは必ず二人の承認が必要です", "レビューには何人の承認が必要ですか"],
			["接口文档放在 docs 目录，用pnpm安装", "接口文档 pnpm"],
			["배포는 매주 화요일 오전에만 진행합니다", "배포 화요일"],
		])
			expect(keywordHits(memory({ content: memoryText, tags: [] }), tokenize(question, true))).toBeGreaterThan(1)
		// Endings shared by half of all Japanese sentences are not words.
		expect(keywordHits(memory({ content: "必要です", tags: [] }), tokenize("元気ですか"))).toBe(0)
	})

	test("stems plurals and common suffixes without over-reaching", () => {
		expect(stem("editors")).toBe("editor")
		expect(stem("running")).toBe("runn")
		expect(stem("cat")).toBe("cat")
		expect(stem("class")).toBe("class")
	})

	test("counts keyword hits across content and tags", () => {
		expect(keywordHits(memory(), ["packages", "management"])).toBe(2)
		expect(keywordHits(memory(), ["unrelated"])).toBe(0)
	})
})

describe("cosine", () => {
	test("is a dot product for normalized vectors, and 0 for mismatches", () => {
		expect(cosine([1, 0], [1, 0])).toBe(1)
		expect(cosine([1, 0], [0, 1])).toBe(0)
		expect(cosine([1, 0], [])).toBe(0)
		expect(cosine([1, 0], [1, 0, 0])).toBe(0)
	})
})

describe("score", () => {
	test("ignores vectors produced by a different embedding model", () => {
		expect(score(config, memory(), [1, 0], [])).toBe(1)
		expect(score(config, memory({ embeddingModel: "another/model" }), [1, 0], [])).toBe(0)
		expect(score(config, memory({ embedding: [] }), [1, 0], [])).toBe(0)
	})

	test("adds a bounded keyword boost and a pinned boost", () => {
		expect(score(config, memory({ embedding: [] }), null, ["packages"])).toBeCloseTo(0.06)
		expect(score(config, memory({ embedding: [], pinned: true }), null, ["packages"])).toBeCloseTo(0.11)
		// Boost is capped regardless of how many tokens match.
		const many = memory({ embedding: [], content: "a b c d e f g h i j".split(" ").join(" ") })
		expect(score(config, many, null, [])).toBe(0)
	})
})

describe("relevance", () => {
	test("uses the cosine threshold when the vector is comparable", () => {
		expect(isComparable(memory(), config)).toBe(true)
		expect(isRelevant(config, memory(), 0.6, [1, 0], [])).toBe(true)
		expect(isRelevant(config, memory(), 0.4, [1, 0], [])).toBe(false)
	})

	test("falls back to keywords for a memory whose vector cannot be compared", () => {
		// Regression: these can never reach injectThreshold on cosine, because
		// their similarity is forced to 0. Without a keyword path they would be
		// permanently unreachable after an embedder outage or a model change.
		const stale = memory({ embeddingModel: "another/model" })
		const missing = memory({ embedding: [], embeddingModel: null })
		const tokens = ["pnpm", "package"]

		expect(score(config, stale, [1, 0], tokens)).toBeLessThan(config.injectThreshold)
		expect(isRelevant(config, stale, score(config, stale, [1, 0], tokens), [1, 0], tokens)).toBe(true)
		expect(isRelevant(config, missing, 0, [1, 0], tokens)).toBe(true)
		expect(isRelevant(config, missing, 0, [1, 0], ["unrelated", "words"])).toBe(false)
	})

	test("requires fewer keyword hits than configured when the query is short", () => {
		const missing = memory({ embedding: [] })
		expect(config.keywordMinHits).toBe(2)
		expect(isRelevant(config, missing, 0, [1, 0], ["pnpm"])).toBe(true)
	})
})

describe("relevance without a vector", () => {
	const matches = (content: string, question: string) => {
		const m = memory({ content, tags: [], embedding: [] })
		return isRelevant(config, m, 0, null, tokenize(question, true))
	}

	test("does not count German function words", () => {
		const rule = "Am Freitag wird nicht mehr ausgerollt, das ist mit dem Team so abgesprochen"
		expect(matches(rule, "das ist mir zu kompliziert, geht das nicht auch mit weniger Code")).toBe(false)
		expect(matches(rule, "wird am Freitag ausgerollt")).toBe(true)
	})

	test("asks for more shared words the longer the message is", () => {
		const rule = "Deploys use the staging cluster"
		expect(matches(rule, "staging cluster?")).toBe(true)
		const story = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ")
		expect(matches(rule, `${story} staging cluster`)).toBe(false)
	})
})

describe("long messages", () => {
	const paste = "    at renderRootSync (/app/node_modules/react-dom/index.js:27358:7)\n".repeat(20)

	test("are also searched by their first and last line", () => {
		expect(queryParts("short")).toEqual(["short"])
		expect(queryParts(`why does this fail\n${paste}}\n`)[1]).toBe("why does this fail")
		expect(queryParts(`${paste}\nwhere do deploys go first\n}\n`)[2]).toBe("where do deploys go first")
		expect(queryParts("\n".repeat(2000))).toHaveLength(1)
	})

	test("add a memory once, however many parts it matches", () => {
		const m = memory({ embedding: [] })
		const query = { vector: null, tokens: ["pnpm", "package"] }
		expect(selectMemories(config, [{ m }], [query, query, query])).toEqual([{ m }])
	})
})

describe("two texts that differ in a detail", () => {
	test("state two things, whatever the language", () => {
		for (const [a, b] of [
			["Redis keeps sessions for 30 minutes", "Sessions stay in Redis for 60 minutes"],
			["Uses pnpm", "Uses npm"],
			["Mira is responsible for the billing service", "Tom is responsible for the billing service"],
			["The user wants emojis in commit messages", "The user does not want emojis in commit messages"],
			["Generated files are committed", "Generated files are not committed"],
			["Die Migrationen laufen automatisch beim Start", "Die Migrationen laufen nicht automatisch beim Start"],
			["可以直接推送到主分支", "不可以直接推送到主分支"],
			["The user prefers tabs over spaces for indentation", "The user prefers spaces over tabs for indentation"],
			["The gateway calls the auth service", "The auth service calls the gateway"],
			["3 retries with a pause of 5 seconds", "5 retries with a pause of 3 seconds"],
			["The driver is written in C#", "The driver is written in C++"],
			["Retry when latency is < 200 ms", "Retry when latency is > 200 ms"],
			[
				"The staging database runs on db1 in Frankfurt and is backed up every night by the ops team",
				"The production database runs on db1 in Dublin and is backed up every hour by the ops team",
			],
		])
			expect([a, differsInDetail(a, b)]).toEqual([a, true])
	})

	test("are not what the same text in other words looks like", () => {
		for (const [a, b] of [
			["User prefers short commit messages.", "The user prefers short commit messages"],
			["This project uses pnpm", "The project uses pnpm"],
			["Deploys never happen on a Friday", "We never deploy on Fridays"],
			["Logs are kept for 14 days and then deleted", "After 14 days logs are deleted"],
			["Im Backend wird Kotlin verwendet, kein Java", "Das Backend ist in Kotlin geschrieben, nicht in Java"],
			["发布之前必须先在预发布环境测试", "上线前一定要先在预发布环境里测试"],
		])
			expect([a, differsInDetail(a, b)]).toEqual([a, false])
	})
})

describe("diversify", () => {
	test("shows two memories next to each other that differ in a number", () => {
		const hits = [
			{ m: memory({ id: "a", content: "Staging logs are kept for 14 days", embedding: [1, 0] }) },
			{ m: memory({ id: "b", content: "Staging logs are kept for 90 days", embedding: [0.999, 0.0447] }) },
		]
		expect(diversify(config, hits, 5)).toHaveLength(2)
	})

	test("skips near-duplicates but keeps distinct memories", () => {
		const hits = [
			{ m: memory({ id: "a", embedding: [1, 0] }) },
			{ m: memory({ id: "b", embedding: [0.999, 0.0447] }) },
			{ m: memory({ id: "c", embedding: [0, 1] }) },
		]
		expect(diversify(config, hits, 5).map((h) => h.m.id)).toEqual(["a", "c"])
	})

	test("cannot compare across models, so it keeps both", () => {
		const hits = [
			{ m: memory({ id: "a", embedding: [1, 0] }) },
			{ m: memory({ id: "b", embedding: [1, 0], embeddingModel: "another/model" }) },
		]
		expect(diversify(config, hits, 5)).toHaveLength(2)
	})

	test("honours the requested limit", () => {
		const vectors = [
			[1, 0],
			[0, 1],
			[0.6, 0.8],
		]
		const hits = vectors.map((embedding, i) => ({
			m: memory({ id: `m${i}`, embedding, embeddingModel: TEST_SIGNATURE }),
		}))
		expect(diversify(config, hits, 2)).toHaveLength(2)
	})
})
