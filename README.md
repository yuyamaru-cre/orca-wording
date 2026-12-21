# 禁止語

An Orca sidebar panel for editing Japanese wording preferences shared by Claude Code and Codex.

Enter one expression per line. Optionally write `expression → alternative`. Choose **保存** to save or **再読込** to reload the file from disk.

The worker reads and writes `~/.config/ai-wording/words.txt` on the Orca host. It runs with your account's permissions. The list stays outside the repository.

The panel edits the file only. To apply preferences to replies, configure a separate UserPromptSubmit hook to read the file for each prompt. The contents then become part of the model input.
