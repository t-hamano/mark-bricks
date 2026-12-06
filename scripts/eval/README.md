# Evaluation

Sends a few fixed requests to a real model, the way the AI assistant sends them from the text editor, and checks what came of them. Use it to see whether a change to the prompt, the document context, or the tools saves tokens without making the edits worse.

The prompt, the document context, the chat loop, and the Anthropic adapter are the app's own code, run in Node. Only the editor and the native transport are replaced: the document is a string edited through the text editor's edit target, and the requests go straight to Anthropic with the key from your environment. Every case uses Claude Sonnet 5.5 (`claude-sonnet-5-5`), so runs can be compared.

## Running

1. Put your Anthropic API key in `.env` at the root of the repository, as `MARKBRICKS_EVAL_API_KEY`. The file is ignored by Git. A variable of that name in the environment is used instead, as in a cloud environment. It has its own name so that it does not change the key other tools use.

    ```sh
    MARKBRICKS_EVAL_API_KEY=sk-ant-...
    ```

2. Run the cases. Each run sends real requests and costs a little.

    ```sh
    pnpm eval
    ```

    The model does not answer the same way every time, so each case runs three times, one run after another. To run only some cases, or each case once, add promptfoo's options, such as `pnpm eval --filter-pattern "outline"` or `pnpm eval --repeat 1`.

    When every case passed, the run is added to the [history](#history).

3. Look at the results, and compare them with earlier runs.

    ```sh
    pnpm eval:view
    ```

Each result shows the model's answers and the document afterwards. Each turn also lists what each request did under `Requests`: `text` when the model wrote text, `reading` or `editing` for its tool calls, what became of its edits (`applied`, `failed`, or `dropped`) and reads (`read` or `read failed`), `invalid` for a tool call that does not match its tool, and `discarded` when its text was taken back.

promptfoo keeps every run on your computer, so the viewer can show this run next to the one before a change.

## History

[history.jsonl](history.jsonl) keeps the results of earlier runs in the repository, one line for each run, so they can be compared after promptfoo's own runs are gone.

1. Commit the change you want to evaluate, then run `pnpm eval`.
2. When every case passed, the run is added to the history. It prints how the run compares with the last run recorded for the same evaluation set and model, on the cases both runs have. When a case failed or ended in an error, the run is not added, and the command ends with an error that lists those cases.
3. Commit `history.jsonl` in the pull request of the change, so the Git history of the file is the history of the results.

Each line has the time of the run, the commit, `dirty` when the code had changes that were not committed, the version of the evaluation set (`evalSet`), the model, how many times each case ran (`runs`), the cases that passed, and the totals. Each case has whether it passed, each check under `checks`, and its average usage over its runs: the input tokens read at full price (`inputTokens`) and from the cache (`cachedInputTokens`), `totalInputTokens` for both together, the output tokens, the requests, and the retries.

Compare runs by `totalInputTokens`, `outputTokens`, and `requests`. How the input tokens split between the full price and the cache depends on whether the cache was still warm from an earlier run, but their total does not. Compare only runs of the same `evalSet` and model.

## What is checked

Only code decides whether a case passed. No model grades the answers.

- `firstTry`: no tool call failed or did not match its tool, so none had to be tried again, and no answer ended in an error.
- `answered`: the model said something in every turn.
- `edited`: the model edited the document in every turn.
- `unchanged`: the document is as it was, for a question.
- `read`: the model read the document with its read tools, for a long document sent as an outline.
- `expected`: the document has the text the case asks for (`text`), no longer has the text it should not (`absent`), has text in that order (`order`), and has each text that many times (`count`).

Each case also records, as metrics, `inputTokens`, `cachedInputTokens`, `outputTokens`, `requests`, and `retries`. These never fail a case. The cases run one at a time, so the prompt cache is used the same way in every run.

## Cases

The cases are the `tests` in [promptfooconfig.yaml](promptfooconfig.yaml), and their documents are in [documents/](documents/). Each case has:

- `request`, what the user writes, and `followUp`, optional, what they write after the first answer.
- `document`, the Markdown file. It can be empty, as for a new file.
- `select`, optional: `text` selects the first place of that text in the document. Without it, the cursor is at the end of the document, which is also where it is for a follow-up.

`long-guide.md` is longer than the limit above which the document is sent as an outline, so its case checks the read tools.

Keep the cases fixed, so that results can be compared. Add a case for a kind of request that is not covered, rather than changing one.

## Versions

The `description` in `promptfooconfig.yaml` names the version of the evaluation set, such as `eval set v1`, so `pnpm eval:view` shows which runs can be compared.

- Raise the version when an existing case changes: its document, request, selection, or expected values. Make such a change in a pull request of its own that does not change the app, and run the evaluation there to start the new version's results.
- Adding a case does not need a new version, since the other cases stay the same.

## Tests

`pnpm test:eval` checks the runner with recorded answers instead of a real model, and the checks and the history with made-up results. It sends no requests.
