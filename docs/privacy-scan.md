# Privacy scan

`scripts/scan.mjs` stops personal data before it leaves your machine.

```sh
node scripts/scan.mjs --tree --history [--terms <file>]
npm test        # unit tests, then the scan
npm run hooks   # run the scan before every push
```

## What it reads

- Tree: every tracked text file, and file names.
- History: every commit on all refs: messages, added lines, file names, author and committer
  e-mail. Also ref names and tag messages.

## Generic rules

| Rule | Finds |
| --- | --- |
| `home-path` | A home folder path with a real name. `you`, `me`, `user` and `<…>` are allowed. |
| `private-ip` | Private and carrier-grade IPv4 ranges. |
| `tailnet-name` | Private network host names. |
| `email` | E-mail addresses, except `noreply` ones and `@example.com`. |
| `token`, `private-key` | Common secret shapes. |
| `identity` | An author or committer e-mail that is not a GitHub noreply address. |

The identity rule is strict on purpose. If you do not use GitHub, change it in the script.

## Your own words

Put names, project names and other private words in a plain file outside the repository,
one per line. Lines that start with `#` are comments. The scan looks for each one without
regard to case. It takes the file from `--terms`, else `SHIPYARD_SCAN_TERMS`, else
`~/.config/shipyard-scan/terms.txt`. The repository holds no such words, plain or hashed.

A line that starts with `!` allows a word you are glad to publish, such as a brand that
contains one of your terms. A term is not a hit when it is inside that word, and the word
stands as a whole word (any case). The term alone, or in a path, still hits. The allowed
word changes no generic rule: a home path that contains it still hits.

A hit shows the place, the rule and a masked snippet. It never prints the word.
In CI, put the file content in the secret `SCAN_TERMS`.
