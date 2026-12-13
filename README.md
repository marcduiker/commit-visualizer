# Commit Visualizer

[![One year of commits across the dapr org, 2025 next to 2026](media/commit-visualizer-dapr-2025-2026.png)](media/commit-visualizer-dapr-2025-2026.mp4)

*One year of commits across the public repositories of the dapr org, 2025 next
to 2026. Click the image to play the [video](media/commit-visualizer-dapr-2025-2026.mp4)
(63 seconds).*

Shows a year of git commits as a clock. A hand sweeps around the year week by
week, and every commit bursts as a firework on the rim at the moment it was
made. Two clocks side by side compare two years. Commits are colored by who
made them: a person, a person assisted by AI, or a bot.

The repo has two parts:

| Folder | What it is |
|---|---|
| [`collector/`](collector/) | A Node.js command-line tool that reads the git history of one repository, or of every public repository in a GitHub org, and writes it to a `commits.json` file. |
| [`visualization/`](visualization/) | A [p5.js](https://p5js.org/) sketch that plays back a `commits.json` file as the two clocks. |

`visualization/commits.json` holds sample data, the public repositories of the
[dapr](https://github.com/dapr) org from 2024 to 2026, so the visualization
works straight after cloning.

## Requirements

- Node.js 18 or later and `git` on your `PATH`, for the collector. It has no
  npm dependencies, so there is nothing to install.
- Any static web server, for the visualization. The examples use Python's
  built-in one.

## Quick start

```sh
git clone https://github.com/marcduiker/commit-visualizer
cd commit-visualizer

# Optional: collect your own data (replaces the sample data)
node collector/collect-git-log.mjs --repo ~/src/my-repo --out visualization/commits.json --since 2025-01-01

# Serve the repo and open the visualization
python3 -m http.server 8000
open http://localhost:8000/visualization/
```

The page has to be served over HTTP; opening `index.html` from disk doesn't
work, because browsers block loading the JSON file from `file://`.

## Collector

```sh
node collector/collect-git-log.mjs --repo <path> --out <file> [options]
node collector/collect-git-log.mjs --org <github-org> --out <file> [options]
```

The collector has two modes:

- **Single repository** (`--repo`): reads a local clone.
- **Organization** (`--org`): finds every public repository of a GitHub org,
  clones them, and combines their commits into one file.

### Examples

```sh
# One local repository, everything
node collector/collect-git-log.mjs --repo ~/src/dapr --out visualization/commits.json

# One local repository, 2025 onwards (recommended for large repositories)
node collector/collect-git-log.mjs --repo ~/src/dapr --out visualization/commits.json --since 2025-01-01

# Every public repository of the dapr org, 2025 onwards
node collector/collect-git-log.mjs --org dapr --out visualization/commits.json --since 2025-01-01

# Two repositories of an org only
node collector/collect-git-log.mjs --org dapr --only dapr,cli --out visualization/commits.json
```

Progress is written to the terminal (stderr); only the JSON goes to `--out`.
The output file is written in one step at the end, so a failed run never
leaves a half-written file.

### Options

**Source**

| Option | Default | What it does |
|---|---|---|
| `--repo <path>` | `.` | The local git repository to read. Use a full clone: a shallow or partial clone is missing the data needed for line counts (see [Troubleshooting](#troubleshooting)). Ignored when `--org` is set. |
| `--org <name>` | none | Reads every public repository of this GitHub org instead of `--repo`. See [Organization mode](#organization-mode). |
| `--branch <ref>` | `HEAD` | The branch or ref whose history is read. In organization mode the default is each repository's default branch; setting `--branch` uses that name in every repository. |

**Which commits**

| Option | Default | What it does |
|---|---|---|
| `--since <date>` | none | Only commits after this date, for example `2025-01-01`. Accepts anything `git log --since` accepts. |
| `--until <date>` | none | Only commits before this date. |
| `--max-commits <n>` | none | Only the most recent `n` commits. In organization mode the limit applies to each repository. |
| `--include-merges` | off | Also include merge commits. They are left out by default, because a merge repeats changes that its commits already count. |

**Organization mode only**

| Option | Default | What it does |
|---|---|---|
| `--clone-dir <dir>` | `collector/.repos/<org>` | Where the clones of the org's repositories are kept. The folder is ignored by git. |
| `--no-fetch` | off | Reuses the clones as they are, without fetching new commits. Useful for re-running with other options. |
| `--include-forks` | off | Also reads repositories that are forks. Forks are skipped by default, because their history mostly duplicates the original. |
| `--skip-archived` | off | Skips archived repositories. They are included by default, since their commits are part of the org's history. |
| `--exclude <a,b,...>` | none | Comma-separated repository names to skip. |
| `--only <a,b,...>` | none | Comma-separated repository names to read; all others are skipped. A repository named here is read even when it is a fork or archived. |

**Output and detection**

| Option | Default | What it does |
|---|---|---|
| `--out <file>` | `commits.json` | Where the JSON file is written. Use `visualization/commits.json` to replace the data the visualization loads by default. |
| `--pretty` | off | Indents the JSON so it is easier to read. The file gets larger. |
| `--ai-patterns <file>` | built-in list | A JSON array of regular expressions (as strings) that replaces the built-in commit-message patterns for AI detection. The author check still runs. See [Commit kinds](#commit-kinds). |
| `--help` | | Shows the usage. |

### Organization mode

With `--org`, the collector:

1. Lists the org's public repositories through the GitHub REST API. If the
   `GITHUB_TOKEN` environment variable is set, it is used and the API allows
   5,000 requests an hour. Without it the limit is 60 an hour, which is enough
   for orgs with a few hundred repositories.
2. Keeps a bare clone of each repository in `--clone-dir`. The first run clones
   everything; later runs only fetch new commits. A large org can take several
   GB of disk space.
3. Reads each repository's default branch, using the same date and count limits
   as single-repository mode.
4. Writes one file with every commit, newest first. Each commit records which
   repository it came from. A commit that exists in more than one repository
   (shared history) is kept once.

Empty repositories are always skipped. If a repository fails to clone or fetch,
it is skipped, the reason is recorded in the output's `warnings`, and the run
carries on.

### Commit kinds

Every commit gets one of three kinds:

| Kind | Meaning | How it is detected |
|---|---|---|
| `ai` | AI-assisted | The commit message has a trailer or footer that names an AI tool (`Co-authored-by:`, `Assisted-by:` or `Generated-by:` with Copilot, Claude, Cursor, Gemini, ChatGPT, Codex and others, or `Generated with ...`), contains 🤖, or is signed off by Copilot. Or the author is an AI agent account, such as the Copilot coding agent. |
| `bot` | Automation | The author is an automated account that isn't AI, such as `dependabot[bot]`, `renovate[bot]` or GitHub Actions. A bot that is only named in a trailer doesn't count, so a person's squashed pull request stays `human`. |
| `human` | Everything else | |

When a commit matches both, `ai` wins, because AI agents such as the Copilot
coding agent are `[bot]` accounts too. Detection is a heuristic: an AI-assisted
commit without any of these markers counts as `human`.

### Output format

```json
{
  "repo": "dapr",
  "org": "dapr",
  "generatedAt": "2026-12-13T15:00:46.897Z",
  "repos": [{ "name": "cli", "commits": 214, "archived": false }],
  "warnings": [],
  "commits": [
    {
      "hash": "808c3a2...",
      "date": "2026-12-06T10:45:51-08:00",
      "message": "Full commit message (subject and body)",
      "author": "Jane Doe",
      "filesChanged": ["cmd/init.go"],
      "insertions": 112,
      "deletions": 20,
      "kind": "human",
      "aiAssisted": false,
      "aiConfidence": 0,
      "repo": "cli"
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `repo` | The repository folder name, or the org name in organization mode. |
| `org`, `repos` | Organization mode only: the org, and each repository read with the number of commits it contributed. |
| `warnings` | Problems that didn't stop the run, such as a repository that couldn't be cloned or a failed line count. |
| `commits[].insertions`, `deletions` | Lines added and removed, over all files. Binary files count as 0. |
| `commits[].kind` | `human`, `ai` or `bot`, see [Commit kinds](#commit-kinds). |
| `commits[].aiAssisted`, `aiConfidence` | Whether the commit is AI-assisted, and how many separate AI signals matched. |
| `commits[].repo` | Organization mode only: the repository the commit came from. |

### How it works

The collector runs two `git log` passes over each repository and reads their
output as a stream, so even very large repositories don't have to fit in
memory:

1. Commit metadata: hash, date, author and message.
2. Per-file line counts (`--numstat`).

The two passes are joined by commit hash.

### Troubleshooting

**`... is in the commit graph file but not in the object database` or `could not fetch ... from promisor remote`.**
The repository is a partial or shallow clone. The metadata pass still works,
but the line counts need the full file history. Repair the clone with
`git -C <repo> fetch --refetch origin`, or make a full clone with
`git clone --no-filter <url>`. If the line-count pass fails anyway, the
collector still writes the file, with 0 insertions and deletions and a note in
`warnings`.

**`GitHub API 403` in organization mode.** You hit the API rate limit. Set
`GITHUB_TOKEN` to a GitHub personal access token and run again.

## Visualization

Serve the repository root and open `http://localhost:8000/visualization/`. It
loads `visualization/commits.json`. To load another file from the
`visualization` folder, add `?data=<file>` to the URL, for example
`?data=my-repo.json`.

### What's on screen

**Title.** "Weekly repo commits for &lt;repo&gt;" for single-repository data, or
"Weekly commits across the &lt;org&gt; org (N repos)" for organization data,
where N is the number of repositories with commits. It says "changed lines"
instead of "commits" when the hand shows lines.

**Clock faces.** Each clock is one year, starting with January at the top and
running clockwise. The ticks mark the 52 weeks; the longer ticks fall every
four weeks. The left clock shows the year before the most recent one, and the
right clock shows the most recent year. Both hands move together, so the
clocks always show the same week.

**Fireworks.** When the hand passes a commit, a firework bursts on the rim at
that point in the year. The particle colors show the commit's kind:

- **White**: human
- **Red**: AI-assisted (these bursts also crackle)
- **Blue**: bot

Every commit is one firework. A firework has 20 particles for every digit in
the number of lines that commit changed (insertions plus deletions):

| Lines changed | Particles |
|---|---|
| 0–9 | 20 |
| 10–99 | 40 |
| 100–999 | 60 |
| 1,000–9,999 | 80 |
| 10,000 or more | 100 |

These counts are fixed: they don't depend on the data or the playback speed.
The more lines changed, the faster the particles fly as well.

Particles live 0.8 to 2.2 seconds. When many commits overlap, that life is
shortened by one factor shared by every firework on screen, so busy data
doesn't run out of particles and bursts just fade sooner. The factor is worked
out from the two years shown and the playback speed (see `DEMAND_QUANTILE`
under [Settings in the code](#settings-in-the-code)), and the info panel (**i**)
shows the current particle life. For the dapr org sample data at 1× speed,
particles live about 0.4 to 1.1 seconds.

Particles are see-through, so where many overlap the burst looks brighter.

**Year** (large, above the center). The year this clock shows.

**Weekly counts** (below the center). For the week the hand is in:

- `week N`: the week number, 1 to 52. Week 1 starts on 1 January.
- `N human · N ai · N bot`: the number of commits of each kind.
- `N lines changed`: insertions plus deletions of all commits that week, for
  all kinds together.

**Hand and trail.** The hand's length shows the current week's number of
commits, or its changed lines when the hand toggle is set to lines. The thin
line inside the clock is the hand's trail: it keeps the length of every week
the hand has passed, so by the end of the year it outlines the whole year.
Both clocks use the same scale: a week as busy as the 95th-percentile week of
the two years shown reaches full length, and busier weeks are capped at full
length.

**Row under each clock.** The year selector, followed by totals for the year
up to the hand:

- `N human`, `N ai`, `N bot`: commits of each kind so far this year.
- `N lines`: changed lines so far this year, all kinds together.
- `N lines/commit`: the average of the weekly lines-per-commit values so far.
  Each week's value is that week's changed lines divided by its commits.
  Weeks without commits are left out.

### Controls

| Control | What it does |
|---|---|
| **play/pause** (or the space bar) | Starts and pauses playback. Playback stops at the end of the year, so you can look at the finished trail. Pressing play again starts over from January. |
| **stop** | Stops and goes back to the start of the year. |
| **hand: commits / hand: lines** | Switches the hand and the trail between weekly commits and weekly changed lines. The trail is redrawn at once. |
| First slider | Moves the hand to any point in the year. |
| Second slider | Playback speed, from 0.1× to 3×. At 1× a year takes 60 seconds. |
| Year selectors | Choose the year for each clock. |
| **i** (top right) | Opens a short explanation of what's on screen. |
| Hover over a firework | Shows the commit: its repository (organization data), short hash, kind, first line of the message, lines added and removed, and number of files. Click to keep it shown; click elsewhere to hide it. |
| `s` key | Saves the canvas as a PNG. |

### Settings in the code

These constants change how the visualization looks and behaves. They are at
the top of their files.

| Constant | File | Default | What it does |
|---|---|---|---|
| `REPO_LABEL` | `sketch.js` | `'dapr/dapr'` | The name in the title for single-repository data. The collector only stores the local folder name, so set this to the repository's real name. Organization data uses the org name instead. |
| `KIND_RGB` | `js/commit.js` | white, red, blue | The color for each commit kind, used for the particles and the counts. |
| `HAND_WEIGHT` | `js/hand.js` | `2` | The hand's line width in pixels. |
| `HAND_SCALE_PERCENTILE` | `js/data-store.js` | `0.95` | Which week reaches full hand length: `1` is the busiest week, lower values give quiet weeks a longer hand. |
| `MAX_PARTICLES` | `js/particle.js` | `12000` | The most particles on screen at once, for both clocks together. |
| `PARTICLE_SIZE_MIN`, `PARTICLE_SIZE_MAX` | `js/particle.js` | `4.5`, `6.5` | A particle's diameter range in pixels when it is new. Particles shrink as they fade. |
| `PARTICLE_ALPHA` | `js/particle.js` | `0.5` | A particle's opacity when it is new, from 0 to 1. Lower values make single sparks fainter and dense bursts stand out more. |
| `PARTICLES_PER_DIGIT` | `js/particle-budget.js` | `20` | Particles per digit of a commit's changed lines. |
| `MAX_DIGITS` | `js/particle-budget.js` | `5` | The digit count where burst size stops growing: at `5`, 10,000 lines or more gives the largest burst. |
| `PARTICLE_LIFE_MIN`, `PARTICLE_LIFE_MAX` | `js/particle-budget.js` | `0.8`, `2.2` | How long a particle lives, in seconds, when the data is quiet enough for full-length lives. |
| `LIFE_SCALE_MIN` | `js/particle-budget.js` | `0.1` | The shortest particle life allowed, as a fraction of the full life. If even this doesn't fit, the busiest moments get partial bursts. |
| `DEMAND_QUANTILE` | `js/particle-budget.js` | `0.99` | How much of the playback must fit the particle budget. At `0.99`, the busiest 1% of moments may run out of particles, which lets particles live longer for the rest of the year. |
| `SECONDS_PER_YEAR` | `js/particle-budget.js` | `60` | The playback length of one year at 1× speed, used to work out the particle budget. The playback speed itself is set in `js/transport.js` (`speed`). |

### Code layout

```
visualization/
  index.html            page that loads p5.js and the scripts below
  sketch.js             entry point: loads the data, builds the controls, runs the frame loop
  commits.json          the data (from the collector)
  p5.min.js             p5.js
  js/commit.js          one commit, and the kind colors
  js/data-store.js      indexes commits by year and week; weekly and yearly totals; hand scale
  js/transport.js       playback position and speed, shared by both clocks
  js/year-compare.js    the two clocks, the year selectors and the row under each clock
  js/clock-dial.js      one clock face: rim, ticks, labels, fireworks, hand
  js/hand.js            the hand and its trail
  js/firework.js        one burst of particles
  js/particle.js        particles, the shared particle pool and batched drawing
  js/particle-budget.js burst sizes, and particle life fitted to the data
  js/tooltip.js         the commit details on hover
```

## License

[MIT](LICENSE)
