# Demo guide: set up, record, upload

## Part 1: Make it work (about 10 minutes)

### 1. Get the code
```bash
git clone https://github.com/srikanthpyaraka/page-summarizer.git
cd page-summarizer
```

### 2. Start Ollama so Chrome may call it
Ollama blocks requests from browser extensions unless you allow them. In a Terminal window:
```bash
OLLAMA_ORIGINS="chrome-extension://*" ollama serve
```
Leave this window open. If it says the address is already in use, Ollama is already running.
Quit it (menu-bar icon → Quit, or `pkill ollama`) and run the command again, because the copy that's already running may not allow extensions.

Check that the model is there:
```bash
ollama list
```
You should see `gemma4:e4b`. If not, run `ollama pull gemma4:e4b`.

### 3. Load the extension in Chrome
1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `page-summarizer` folder (the one with `manifest.json`).
4. Click the puzzle-piece icon in the toolbar and **pin** Page Summarizer.

### 4. Set up Gemini
1. Click the Page Summarizer icon. The side panel opens on the right.
2. Click **⚙︎**. Provider: **Google Gemini**. Model: `gemini-3.1-flash-lite`.
3. Paste your API key from <https://aistudio.google.com/apikey> and click **Save**.
4. For Claude: choose **Anthropic Claude**, model `claude-haiku-5-5`, paste a key from <https://platform.claude.com> → API keys, and **Save**.
   Each provider keeps its own saved key, so you can switch back and forth.

### 5. Try it
1. Open an article, for example <https://en.wikipedia.org/wiki/Bread>.
2. Click **Summarise this page**. JSON streams into "Live model output", then the card and metrics appear.
3. Pick a second model under **Compare against** (e.g. Anthropic Claude · claude-haiku-5-5) and click **Compare ⇄**.
   Both replies stream at the same time, then a table compares valid JSON, speed, tokens and cost.
4. Optional: choose **Ollama (local)** in ⚙︎ (model `gemma4:e4b`). It's slower (about 15–40 s) but runs entirely on your Mac.

### If something goes wrong
| Message | Fix |
|---|---|
| `ollama HTTP 403` | Ollama was started without `OLLAMA_ORIGINS`. Redo step 2. |
| `Failed to fetch` with Ollama | Ollama isn't running. Redo step 2. |
| `Model busy (HTTP 503)` | Gemini is overloaded. It retries by itself; if it keeps failing, use `gemini-3.1-flash-lite`. |
| `Open a normal web page first.` | Chrome doesn't let extensions read `chrome://` pages or the Web Store. |
| Nothing happens after editing code | Click the ↻ reload icon on the extension card in `chrome://extensions`, then reopen the panel. |

## Part 2: Record (about 2–3 minutes of video)

**Before recording:** close unrelated tabs, hide your bookmarks bar (⌘⇧B), and open these tabs in advance:
1. A news or Wikipedia article.
2. The repo's `RESULTS.md` on GitHub: <https://github.com/srikanthpyaraka/page-summarizer/blob/main/RESULTS.md>
3. A Terminal in the `page-summarizer` folder.

Do one run with Gemini and one with Ollama before you record, so the model is already loaded and the first run on camera is quick.

**Start recording on a Mac:** press **⌘⇧5** → **Record Entire Screen** (or Selected Portion) → **Options** → choose your microphone → **Record**.
To stop, click ■ in the menu bar. The `.mov` file is saved to your Desktop.

### Shot list and what to say

| Time | Do this | Say something like |
|---|---|---|
| 0:00 | Show the article with the side panel open | "This is Page Summarizer, a Chrome extension that turns any page into a structured summary card using free LLMs." |
| 0:15 | Open ⚙︎ and show the provider list | "It works with Google Gemini, local Ollama models, or any OpenAI-compatible API like Groq." |
| 0:25 | Gemini 3.1 Flash-Lite: click **Summarise** | "The reply streams in as it's generated. You can see the raw JSON arriving token by token." |
| 0:40 | Point at the card and metrics | "The model must return JSON matching a schema. Every reply is validated: here it passed first try, in about 2 seconds." |
| 0:55 | Tick **Demo: make the first reply break the schema** and click **Summarise** | "To show the retry, I'm forcing the first reply to break the schema." |
| 1:05 | Point at the red ✗ block | "The validator caught four errors: a missing field, an extra field, too few key points, and a reading time of zero. Those exact errors go back to the model, and it fixes them on the single retry." |
| 1:25 | Untick the demo box. Choose **Anthropic Claude · claude-haiku-5-5** under Compare against and click **Compare ⇄** | "Now the same page on Gemini Flash and Claude Haiku at once. Both stream live, and the table compares valid JSON, speed, tokens and cost; the green cells are the winners." |
| 1:50 | Open `RESULTS.md` on GitHub | "For the full comparison I benchmarked 8 fixed pages. Gemini Flash-Lite and Claude Haiku both scored 100% valid JSON at about 2 seconds; Haiku cost a fifth of a cent for all 8." |
| 2:10 | Terminal: `npm test` | "There are offline tests for the validator and the retry loop. The code and results are on GitHub." |

Tips: speak slowly, keep the mouse still while text streams, and zoom the page with ⌘+ so the side panel is readable.

## Part 3: Upload to YouTube and link it
1. Go to <https://studio.youtube.com> → **Create** → **Upload videos** and pick the `.mov` from your Desktop.
2. Title: `Page Summarizer: streaming, schema-validated LLM output in a Chrome extension`.
   In the description, paste the repo link.
3. Visibility: **Unlisted** (only people with the link) or **Public**. Click **Publish** and copy the link.
4. In `README.md`, replace `_add YouTube link here_` with the link, then:
```bash
git commit -am "Add demo video link" && git push
```
