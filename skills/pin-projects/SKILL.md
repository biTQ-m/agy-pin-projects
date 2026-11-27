---
name: pin-projects
description: Open and manage the Project Pinboard (`agy-pin-projects`) side panel to pin favorite Antigravity projects, organize projects into collapsible groups/folders, customize project icons (built-in SVG vectors, Emoji/monogram, uploaded SVG/PNG images, or auto-detected repo logos), and jump between project conversations.
---

# Project Pinboard Skill (`agy-pin-projects`)

Use this skill whenever the user asks to:
- Open the **Project Pinboard / 置顶项目看板** side panel
- Pin or unpin an Antigravity project / workspace folder
- Create, rename, colorize, reorder, or delete **Project Groups (项目分组)**, or move projects into groups
- Customize a project's icon (vector SVG icon, Emoji, local image/SVG file, repository logo, badge color, or style) or display alias

## 1. Surface the One-Click Panel Pill

When the plugin is enabled and opening the visual Pinboard helps the user, include this clickable pill link in your reply:

```markdown
[Project Pinboard](sidecar://agy-pin-projects/pinboard/)
```

## 2. Manage Pinned Projects, Groups & Custom Icons via CLI

Run `~/.gemini/config/plugins/agy-pin-projects/scripts/pinboard-cli.mjs` with `node`:

```bash
# List all groups, pinned projects & auto-discovered projects
node ~/.gemini/config/plugins/agy-pin-projects/scripts/pinboard-cli.mjs list

# Create or customize a Project Group
node ~/.gemini/config/plugins/agy-pin-projects/scripts/pinboard-cli.mjs group create \
  --name "AGY 插件" \
  --icon "🧩" \
  --color violet

# Pin a project into a group (auto-creates group if needed) with custom icon
node ~/.gemini/config/plugins/agy-pin-projects/scripts/pinboard-cli.mjs pin \
  --path "/path/to/repo" \
  --group "核心业务" \
  --svg rocket \
  --color indigo \
  --style solid \
  --top

# Rename or delete a group (projects stay pinned under Ungrouped unless --unpin is passed)
node ~/.gemini/config/plugins/agy-pin-projects/scripts/pinboard-cli.mjs group update "Plugin" --name "AGY 插件" --icon "🧩"
node ~/.gemini/config/plugins/agy-pin-projects/scripts/pinboard-cli.mjs group delete "旧分组"
```

### Supported Built-in `--svg` Icon IDs
`rocket`, `sparkles`, `plug`, `terminal`, `code`, `braces`, `git-branch`, `layers`, `package`, `cpu`, `bot`, `wand`, `workflow`, `database`, `server`, `cloud`, `globe`, `shield`, `activity`, `compass`, `book`, `feather`, `palette`, `layout`, `zap`, `star`, `flame`, `crown`, `gem`, `cube`, `apple`, `folder`

### Supported `--color` Palettes
`indigo`, `ocean`, `emerald`, `amber`, `orange`, `rose`, `violet`, `cyan`, `slate`, `mono`, or any `#RRGGBB` hex color.
