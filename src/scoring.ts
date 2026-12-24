import { embeddingSignature, GERMAN_STOPWORDS, STOPWORDS, type Config } from "./config.ts"
import type { Memory } from "./types.ts"

// Chinese, Japanese, Korean and Thai do not put spaces between words, or attach
// particles to them.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー\p{Script=Hangul}\p{Script=Thai}]+/gu
const GRAMMAR_ONLY = /^\p{Script=Hiragana}+$/u

/** The words of a text in any script, without accents. */
export const tokenize = (text: string, filterStopwords = false): string[] => {
	const tokens = new Set<string>()
	const plain = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC")
	const spaced = plain.replace(UNSPACED, (run) => {
		// Overlapping pairs of characters stand in for words.
		for (let i = 0; i + 1 < run.length; i++) {
			const pair = run.slice(i, i + 2)
			if (!GRAMMAR_ONLY.test(pair)) tokens.add(pair)
		}
		return " "
	})
	for (const word of spaced.split(/[^\p{L}\p{M}\p{N}]+/u)) {
		if (word.length > 2 && !(filterStopwords && STOPWORDS.has(word))) tokens.add(word)
	}
	return [...tokens]
}

/**
 * Crude stemmer for keyword matching: handles plurals and common suffixes so
 * "editor" matches "editors", while "cat" still does not match "concatenate".
 */
export const stem = (t: string): string => {
	if (t.length > 5 && t.endsWith("ing")) return t.slice(0, -3)
	if (t.length > 4 && t.endsWith("ed")) return t.slice(0, -2)
	if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1)
	return t
}

export const keywordHits = (m: Memory, queryTokens: string[]): number => {
	if (!queryTokens.length) return 0
	const haystack = new Set(tokenize(`${m.content} ${m.tags.join(" ")}`).map(stem))
	let hits = 0
	for (const t of queryTokens) if (haystack.has(stem(t))) hits++
	return hits
}

/** Words that say something about the topic even without a vector to back them. */
export const contentWords = (queryTokens: string[]) => queryTokens.filter((t) => !GERMAN_STOPWORDS.has(t))

/**
 * Enough shared words to call it a match without a vector: half of a short
 * message, a tenth of a long one, where some words always match by chance.
 */
export function matchesKeywords(config: Config, m: Memory, queryTokens: string[]): boolean {
	const words = contentWords(queryTokens)
	const half = Math.min(config.keywordMinHits, Math.ceil(words.length / 2))
	return keywordHits(m, words) >= Math.max(1, half, Math.ceil(words.length / 10))
}

/** Vectors are normalized, so dot product equals cosine similarity. */
export const cosine = (a: number[], b: number[]) => {
	if (!a.length || !b.length || a.length !== b.length) return 0
	let s = 0
	for (let i = 0; i < a.length; i++) s += a[i] * b[i]
	return s
}

/** True when the memory's vector was produced by the model we are querying with. */
export const isComparable = (m: Memory, config: Config) =>
	m.embedding.length > 0 && m.embeddingModel === embeddingSignature(config)

/** Scoring: cosine + exact-token keyword boost + pinned boost. */
export function score(config: Config, m: Memory, queryEmbedding: number[] | null, queryTokens: string[]): number {
	let s = queryEmbedding && isComparable(m, config) ? cosine(queryEmbedding, m.embedding) : 0
	s += Math.min(0.18, keywordHits(m, queryTokens) * 0.06)
	if (m.pinned) s += 0.05
	return s
}

/**
 * Relevance is decided per memory, not per query. A memory whose vector is
 * missing or came from a different model can never reach the cosine threshold,
 * so it is judged on keywords alone instead of being silently unreachable.
 */
export function isRelevant(
	config: Config,
	m: Memory,
	scored: number,
	queryEmbedding: number[] | null,
	queryTokens: string[],
): boolean {
	if (queryEmbedding && isComparable(m, config)) return scored >= config.injectThreshold
	return matchesKeywords(config, m, queryTokens)
}

/** Come and go between two wordings of the same sentence. */
const FILLERS = new Set("a an the this user der die das den dem dieser diese dieses nutzer el la le les los las".split(" "))

/**
 * The words in their order, without FILLERS. In scripts without spaces, each character counts as one.
 * "C#" and "C++" are words, and so are signs like < and €.
 */
const wordOrder = (text: string): string[] => {
	const spaced = text.toLowerCase().replace(UNSPACED, (run) => ` ${[...run].join(" ")} `)
	return (spaced.match(/[\p{L}\p{M}\p{N}]+[+#]*|[\p{Sm}\p{Sc}]+/gu) ?? []).filter((word) => !FILLERS.has(word)).map(stem)
}

/** Length of the longest common subsequence: words both texts have, in the same order. */
function sharedInOrder(a: string[], b: string[]): number {
	let row = new Uint16Array(b.length + 1)
	for (const word of a) {
		const next = new Uint16Array(b.length + 1)
		for (let i = 0; i < b.length; i++) next[i + 1] = word === b[i] ? row[i] + 1 : Math.max(row[i + 1], next[i])
		row = next
	}
	return row[b.length]
}

/**
 * Whether two texts that mean nearly the same still state two different things.
 * No model tells "30 minutes" from "60 minutes" or notices a "not", their vectors
 * are closer than those of many a rewording. But who writes the same thing down
 * again uses other words in another order, while another number, name or "not"
 * leaves the rest of the sentence as it is. And exactly the same words in another
 * order are two things that have changed places. Measured in bench/duplicates.ts.
 */
export function differsInDetail(a: string, b: string): boolean {
	const numbers = (text: string) => (text.match(/\d+/g) ?? []).sort().join()
	if (numbers(a) !== numbers(b)) return true
	const [first, second] = [wordOrder(a), wordOrder(b)]
	const length = Math.max(first.length, second.length)
	const changed = length - sharedInOrder(first, second)
	if (changed > 0 && first.sort().join(" ") === second.sort().join(" ")) return true
	return changed === 1 || (changed > 0 && changed <= 0.35 * length)
}

/** Skip hits that are an already-selected hit, or a near-duplicate of one. */
export function diversify<T extends { m: Memory }>(config: Config, hits: T[], k: number): T[] {
	const out: T[] = []
	for (const h of hits) {
		if (out.length >= k) break
		const dup = out.some(
			(o) =>
				o.m.id === h.m.id ||
				(isComparable(o.m, config) &&
					isComparable(h.m, config) &&
					cosine(o.m.embedding, h.m.embedding) >= config.nearDupeThreshold &&
					!differsInDetail(o.m.content, h.m.content)),
		)
		if (!dup) out.push(h)
	}
	return out
}

/** About as much as the smaller models read at once in training. */
const PART_LENGTH = 500

/**
 * What to search for. A long message is usually a paste with the question before
 * or after it. In the meaning of the whole that question disappears, so the first
 * and the last line are searched for as well.
 */
export function queryParts(text: string): string[] {
	if (text.length <= PART_LENGTH) return [text]
	const lines = text.split("\n").map((line) => line.trim())
	// Not a closing bracket.
	const written = lines.filter((line) => line.length > 1)
	return [text, written[0]?.slice(0, PART_LENGTH), written.at(-1)?.slice(-PART_LENGTH)].filter((part) => part !== undefined)
}

export type Query = { vector: number[] | null; tokens: string[] }

/** The memories worth adding to a message, best first. */
export function selectMemories<T extends { m: Memory }>(config: Config, candidates: T[], queries: Query[]): T[] {
	const hits = queries.flatMap(({ vector, tokens }) =>
		candidates
			.map((candidate) => ({ candidate, m: candidate.m, s: score(config, candidate.m, vector, tokens) }))
			.filter(({ m, s }) => isRelevant(config, m, s, vector, tokens)),
	)
	hits.sort((a, b) => b.s - a.s)
	return diversify(config, hits, config.topK).map(({ candidate }) => candidate)
}
