# Security

## What StudyBook touches

- It reads the Markdown and canvas files of the vault it is opened in.
- It writes to its own `data.json` beside the plugin, and to a note only through the two
  actions that say so, each of which shows the change before anything is written.
- It makes no network request of its own, and bundles no code that does. The typeface it
  draws with is embedded, so even that is not fetched.
- With the Ask feature, it runs the `claude` command-line tool already installed on the
  machine, with read-only tools, and sends it only the passage, the note's name and the
  place in the book that the question needs. See *Asking Claude* in the README.

## Reporting a problem

Report privately, not in a public issue:

- GitHub → the repository → **Security** → **Report a vulnerability** (private advisory), or
- a private message to [@thekarandeveloper](https://github.com/thekarandeveloper).

Please include what you did, what you expected, and what happened, with a vault layout that
shows it if one is needed. You will have a first reply within a week. A fix goes out as a
patch release with the problem described in `CHANGELOG.md` once it is out, with credit if
you would like it.

## Supported versions

The latest release is the supported one. StudyBook is small enough that a fix is a patch on
top of it rather than a backport.
