import { randomUUID } from "node:crypto"
import * as fs from "node:fs"

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException)?.code

const readOwner = (lock: string): { pid?: unknown; token?: unknown } => {
	try {
		return Object(JSON.parse(fs.readFileSync(lock, "utf8")))
	} catch {
		return {}
	}
}

const isRunning = (pid: unknown): boolean => {
	if (!Number.isSafeInteger(pid) || (pid as number) <= 0) return false
	try {
		return process.kill(pid as number, 0)
	} catch (error) {
		return codeOf(error) === "EPERM"
	}
}

const ageOf = (file: string): number => Date.now() - (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Infinity)

/**
 * Old, and its process is gone. A process id is used again after a restart, so
 * a very old lock is abandoned even if a process with that id is running.
 */
const isAbandoned = (lock: string, staleMs: number): boolean => {
	const age = ageOf(lock)
	return age > staleMs && (age > 20 * staleMs || !isRunning(readOwner(lock).pid))
}

/**
 * Removes an abandoned lock. One process at a time, or the second one could
 * remove the new lock that the first one has just created.
 */
function recover(lock: string, staleMs: number): boolean {
	const guard = `${lock}.recovery`
	try {
		fs.mkdirSync(guard)
	} catch (error) {
		if (codeOf(error) !== "EEXIST") throw error
		// Left behind by a process that died right here.
		if (ageOf(guard) <= Math.max(5000, staleMs)) return false
		fs.rmSync(guard, { recursive: true, force: true })
		return recover(lock, staleMs)
	}
	try {
		if (!isAbandoned(lock, staleMs)) return false
		fs.rmSync(lock, { force: true })
		return true
	} finally {
		fs.rmSync(guard, { recursive: true, force: true })
	}
}

export type Lock = {
	/** False once another process has taken this one for dead, because it was suspended for a long time. */
	isHeld: () => boolean
	release: () => void
}

/** Takes the lock file, or returns null if another process has it. */
export function tryLock(lock: string, staleMs: number): Lock | null {
	let descriptor: number
	try {
		descriptor = fs.openSync(lock, "wx", 0o600)
	} catch (error) {
		if (codeOf(error) !== "EEXIST") throw error
		return isAbandoned(lock, staleMs) && recover(lock, staleMs) ? tryLock(lock, staleMs) : null
	}
	const token = randomUUID()
	try {
		fs.writeFileSync(descriptor, JSON.stringify({ pid: process.pid, token }))
	} catch (error) {
		fs.rmSync(lock, { force: true })
		throw error
	} finally {
		fs.closeSync(descriptor)
	}
	const isHeld = () => readOwner(lock).token === token
	return {
		isHeld,
		release: () => {
			if (isHeld()) fs.rmSync(lock, { force: true })
		},
	}
}
