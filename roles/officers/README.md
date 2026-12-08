# Officers

An officer is a standing rulebook for one field, for example docs, security or releases.
It is a Markdown file in this folder. A ship reads it when you launch with:

```sh
shipyard launch <island> --brief <file> --officer docs-officer
```

The file name without `.md` is the officer name (a-z, 0-9 and -).
Keep each rulebook short. Put only rules that are true for every ship of that field.
An officer adds rules. It does not replace `../policy.md`.
