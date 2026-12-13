// Tooltip — DOM element showing the hovered/pinned commit's details.

class Tooltip {
  constructor() {
    this.el = createDiv('');
    this.el.style('position', 'absolute');
    this.el.style('display', 'none');
    this.el.style('z-index', '20');
    this.el.style('background', 'rgba(10,10,10,0.9)');
    this.el.style('color', '#eee');
    this.el.style('border', '1px solid #555');
    this.el.style('border-radius', '4px');
    this.el.style('padding', '6px 10px');
    this.el.style('font', '12px monospace');
    this.el.style('pointer-events', 'none');
    this.el.style('max-width', '320px');
    this.pinned = null;
  }

  show(commit, x, y) {
    const firstLine = commit.message.split('\n')[0];
    // Org-mode data: which repo the commit belongs to, as org/repo.
    const repo = commit.repo
      ? `<span style="color:#9cf">${escapeHtml(store.org ? `${store.org}/${commit.repo}` : commit.repo)}</span><br>`
      : '';
    this.el.html(
      repo +
      `<b>${commit.hash.slice(0, 7)}</b> ${kindLabel(commit)}<br>` +
      `${escapeHtml(firstLine)}<br>` +
      `<span style="color:#999">+${commit.insertions} -${commit.deletions} · ${commit.filesChanged.length} files</span>`
    );
    this.el.style('display', 'block');
    this.el.position(x + 14, y + 14);
  }

  hide() {
    if (!this.pinned) this.el.style('display', 'none');
  }

  pin(commit, x, y) {
    this.pinned = commit;
    if (commit) this.show(commit, x, y);
  }

  unpin() {
    this.pinned = null;
    this.el.style('display', 'none');
  }
}

// 🤖 for AI-assisted commits, a blue "bot" label for bot commits.
function kindLabel(commit) {
  if (commit.kind === 'ai') return '🤖';
  if (commit.kind === 'bot') return `<span style="color:rgb(${KIND_RGB.bot.join(',')})">bot</span>`;
  return '';
}

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
