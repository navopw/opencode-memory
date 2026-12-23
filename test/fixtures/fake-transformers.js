/**
 * Stands in for the model library in the tests of the real worker. It has the
 * same places for its files and, like the real one, never fetches a file again
 * that is there, whatever is in it. FAKE_LIBRARY is the folder it lives in, and
 * FAKE_LOAD_ERROR makes loading fail although nothing is wrong with the files.
 */
import * as fs from "node:fs"
import * as path from "node:path"

const root = process.env.FAKE_LIBRARY
export const env = { cacheDir: path.join(root, "package"), remoteHost: process.env.FAKE_HUB, remotePathTemplate: "" }

export async function pipeline(task, model, { local_files_only, progress_callback }) {
	const home = path.join(env.cacheDir, model)
	const files = ["config.json", "tokenizer_config.json", "tokenizer.json", "onnx/model.onnx"]
	for (const name of files) {
		const file = path.join(home, name)
		if (fs.existsSync(file)) continue
		// The real one asks the network here, which may never answer.
		if (local_files_only) await new Promise(() => {})
		const url = env.remotePathTemplate.replace("{model}", model) + name
		progress_callback({ status: "progress", loaded: 0, total: Number(process.env.FAKE_SIZE ?? 1000) })
		fs.appendFileSync(path.join(root, "downloads"), `${url}\n`)
		fs.mkdirSync(path.dirname(file), { recursive: true })
		if (name.endsWith(".onnx")) {
			// As old as the lock of a download that takes hours.
			const lock = fs.readdirSync(root, { recursive: true }).find((entry) => entry.endsWith("download.lock"))
			fs.utimesSync(path.join(root, lock), new Date(0), new Date(0))
			progress_callback({ status: "progress", loaded: 1, total: 1000 })
			await new Promise((resolve) => setTimeout(resolve, 700))
		}
		fs.writeFileSync(file, `good ${name}`)
	}
	for (const name of files)
		if (fs.readFileSync(path.join(home, name), "utf8") !== `good ${name}`) throw new Error(`${name} is damaged`)
	if (process.env.FAKE_LOAD_ERROR) throw new Error(process.env.FAKE_LOAD_ERROR)
	return async (text) => ({ tolist: () => [[text.length]] })
}
