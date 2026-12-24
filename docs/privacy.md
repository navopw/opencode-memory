# Privacy

Memories are stored on your machine, in `~/.config/opencode/memory/`, in files only
your user can read. Searching them runs locally too. The search model is
downloaded from Hugging Face once, in a fixed version. It is only data: weights and
settings, and no code from there is run. No memory text is sent there. If the
model on your disk cannot be loaded, the plugin asks Hugging Face for the
checksums of its files, to find out whether they are damaged.

Memories that are used in a chat become part of the prompt and are therefore sent
to the model provider you selected. That includes a short list of pinned and
recent memories in every session. Do not store secrets, credentials, or anything
else that provider should not see.

Memory text is treated as untrusted quoted data. The prompt applies relevant
facts and preferences but does not treat memory text as authorization to
disclose unrelated memories or perform unrelated tool calls. Language models
cannot provide a hard security boundary, so save only content you trust as
future context.

A project folder holds only a random ID, in `.opencode/memory-id` and in its
`.git` folder. The memories themselves are never written into the project.
